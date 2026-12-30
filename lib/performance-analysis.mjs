export const PERFORMANCE_THRESHOLDS=Object.freeze({cpuPercent:85,memoryPercent:85,freePercent:10,diskBusyPercent:90,diskQueueLength:1,minimumSamples:3,sustainedFraction:0.8});
export const PERFORMANCE_STATUSES=Object.freeze({healthy:'Healthy',attention:'Attention recommended',investigate:'Needs investigation',unavailable:'Unavailable'});
const finite=value=>typeof value==='number' && Number.isFinite(value);
const percent=value=>finite(value) && value>=0 && value<=100;
const bytes=value=>finite(value) && value>=0;
const mean=values=>values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
// Keep raw Windows errors in the evidence. Only fixed explanations belong in shareable cards.
function coverageNote(source) {
  const errors=[source?.error,...(source?.errors || [])].filter(Boolean);
  const notes=[];
  if(errors.some(message=>/Windows denied access|Permission denied/i.test(message))) notes.push('Windows denied access to some or all of this source.');
  else if(errors.length) notes.push('Some measurements could not be read.');
  if(source?.capped) notes.push('The collection limit was reached.');
  if(source?.cancelled) notes.push('Collection was cancelled before this check finished.');
  return notes.join(' ');
}
export function memoryUsed(total,available) { return bytes(total) && total>0 && bytes(available) && available<=total ? (total-available)/total*100 : null; }
export function diskFree(total,free) { return bytes(total) && total>0 && bytes(free) && free<=total ? free/total*100 : null; }
export function analyzePerformance(data,overrides={}) {
  if(!data || typeof data!=='object' || Array.isArray(data) || !Number.isFinite(Date.parse(data.collectedAt))) throw new Error('The performance collector returned invalid evidence.');
  const rules={...PERFORMANCE_THRESHOLDS,...overrides};
  for(const [key,value] of Object.entries(rules)) if(!finite(value) || value<=0 || !Object.hasOwn(PERFORMANCE_THRESHOLDS,key)) throw new Error('Invalid performance threshold.');
  for(const key of ['cpuPercent','memoryPercent','freePercent','diskBusyPercent']) if(rules[key]>100)throw new Error('Percentage thresholds cannot exceed 100.');
  if(rules.sustainedFraction>1 || !Number.isInteger(rules.minimumSamples) || rules.minimumSamples<3) throw new Error('Invalid sampling threshold.');
  const diagnostics=[];
  const add=(id,name,status,reading,explanation,nextCheck,action=null,measurement=null,unit='')=>diagnostics.push({id,name,status,reading,explanation,nextCheck,action,measurement,unit});
  const cpu=(data.cpu?.samples || []).filter(s=>percent(s.percent)).map(s=>s.percent),cpuAverage=mean(cpu);
  const enoughCpu=data.cpu?.available===true && cpu.length>=rules.minimumSamples;
  const sustained=enoughCpu && cpu.filter(v=>v>rules.cpuPercent).length/cpu.length>=rules.sustainedFraction;
  add('cpu','Processor',!enoughCpu?'unavailable':sustained?'investigate':'healthy',enoughCpu?`${cpuAverage.toFixed(1)}% average across ${cpu.length} samples`:'CPU samples unavailable',!enoughCpu?(data.cpu?.error || 'A single reading cannot establish sustained CPU load.'):sustained?'CPU stayed above the configured threshold during most of this short observation. This does not identify the cause.':'CPU was below the sustained-load rule during this short observation. Intermittent problems can be missed.','Compare the listed processes with Task Manager while reproducing the reported slowdown.','task-manager.open',enoughCpu?cpuAverage:null,'%');
  const memory= data.memory?.available ? memoryUsed(data.memory.totalBytes,data.memory.availableBytes):null;
  add('memory','Memory',memory===null?'unavailable':memory>rules.memoryPercent?'investigate':'healthy',memory===null?'Memory counters unavailable':`${memory.toFixed(1)}% of physical memory in use`,memory===null?coverageNote(data.memory) || 'Windows could not provide comparable physical-memory counters.':memory>rules.memoryPercent?'High memory use may indicate pressure. Cached memory and normal workloads also contribute; paging readings are supporting context.':'Physical-memory use was below the configured threshold at collection time.','Review working sets and paging while the slowdown is occurring. Working sets can include shared pages.','task-manager.open',memory,'%');
  const free=data.storage?.available ? diskFree(data.storage.totalBytes,data.storage.freeBytes):null;
  add('capacity','System drive capacity',free===null?'unavailable':free<rules.freePercent?'attention':'healthy',free===null?'Capacity unavailable':`${free.toFixed(1)}% available on ${data.storage.drive || 'the system drive'}`,free===null?coverageNote(data.storage) || 'The system drive could not be read.':free<rules.freePercent?'Low free space may interfere with Windows updates and other operations. This measures capacity, not disk speed.':'Free space is above the configured threshold. Available capacity does not establish disk performance.','Review eligible temporary files and other storage usage before choosing what to remove.','temp.preview',free,'% free');
  const disk=(data.storage?.activitySamples || []).filter(s=>percent(s.busyPercent));
  const busy=mean(disk.map(s=>s.busyPercent)),queues=disk.filter(s=>bytes(s.queueLength)).map(s=>s.queueLength);
  const diskHigh=disk.length>=rules.minimumSamples && disk.filter(s=>s.busyPercent>rules.diskBusyPercent).length/disk.length>=rules.sustainedFraction;
  const queueHigh=queues.length>=rules.minimumSamples && mean(queues)>rules.diskQueueLength;
  add('activity','Disk activity',disk.length<rules.minimumSamples?'unavailable':diskHigh && queueHigh?'investigate':diskHigh?'attention':'healthy',disk.length<rules.minimumSamples?'Activity counters unavailable':`${busy.toFixed(1)}% average busy time`,disk.length<rules.minimumSamples?'Supported disk-activity samples were unavailable. Free-space measurements do not substitute for these counters.':diskHigh && queueHigh?'High busy time and an elevated queue were observed together. Device type and workload affect interpretation.':diskHigh?'The drive was busy during the sample; this can be normal. No supported elevated queue was established.':'No sustained elevated disk activity was identified in the collected samples.','Inspect disk activity and affected processes during the actual symptom.','task-manager.open',disk.length>=rules.minimumSamples?busy:null,'% busy');
  const restart=data.restart, detected=restart?.available && restart.state==='detected',possible=restart?.available && restart.state==='possible';
  const restartLimit=coverageNote(restart);
  const restartKnown=restart?.available && restart.state==='not-detected' && !restartLimit;
  add('restart','Restart indicators',detected || possible?'attention':restartKnown?'healthy':'unavailable',
    detected?'Windows servicing reports a pending restart':possible?'Pending file operations recorded':restartKnown?'No checked restart indicator detected':'Restart indicators unavailable',
    detected?'A servicing or Windows Update reboot flag is present. Restarting may complete pending work but is not a diagnosis of slowness.':possible?'Pending file renames are supporting context and do not by themselves prove Windows needs a restart.':'Only the documented servicing and pending-file-operation indicators were checked.',
    'Review the restart checklist, save work, and coordinate a suitable restart with the user.','restart.guide');
  const failures=(data.updates?.events || []).filter(e=>e.eventId===20),successes=(data.updates?.events || []).filter(e=>e.eventId===19);
  const updateLimit=coverageNote(data.updates);
  const updatesRead=data.updates?.available && Array.isArray(data.updates.events);
  add('updates','Windows Update',failures.length?'attention':!updatesRead || updateLimit?'unavailable':'healthy',
    updatesRead?`${failures.length} failed and ${successes.length} successful recent attempt(s)`:'Update outcomes unavailable',
    failures.length?'These are historical installation outcomes from the last seven days, not proof an update is currently failing. Successes may concern different updates.':
      !updatesRead || updateLimit?'The available evidence cannot establish whether other update attempts failed.':
      'No failed installation attempts were identified in the selected recent events. Normal updates are not classified as errors.',
    'Open Windows Update and check the current state and update history.','updates.open');
  const disks=data.health?.available && Array.isArray(data.health.disks)?data.health.disks:[];
  const supported=disks.filter(d=>[0,1,2].includes(d.HealthStatus));
  const critical=disks.some(d=>d.HealthStatus===2 || (Array.isArray(d.OperationalStatus) && d.OperationalStatus.some(v=>[5,6,7].includes(v))));
  const healthLimit=coverageNote(data.health);
  const healthIncomplete=!supported.length || supported.length!==disks.length || healthLimit;
  add('health','Storage health',critical?'investigate':supported.some(d=>d.HealthStatus===1)?'attention':healthIncomplete?'unavailable':'healthy',
    critical?'Windows reports a storage health warning':supported.length?`${supported.length} of ${disks.length} drive(s) with a reported health state`:'Supported storage health unavailable',
    'Only supported Windows storage-provider states are shown. No SMART percentage, remaining life or full hardware diagnosis is inferred.',
    'Review any reported warnings and confirm critical storage concerns using the device vendor’s diagnostics.');
  const uptime=data.uptime?.available && bytes(data.uptime.seconds)?data.uptime.seconds:null;
  add('uptime','System uptime',uptime===null?'unavailable':'healthy',uptime===null?'Uptime unavailable':`${(uptime/86400).toFixed(1)} days since kernel boot`,'Uptime alone does not establish a performance problem. Windows Fast Startup can preserve a kernel session.','Use reboot-related evidence and the user’s symptom to decide whether a coordinated restart is appropriate.',null,uptime,'seconds');
  const temp=data.temp, tempAvailable=temp && !temp.error && !temp.cancelled && bytes(temp.eligibleBytes);
  const tempLimit=coverageNote(temp);
  add('temp','Temporary files',tempAvailable && !tempLimit?'healthy':'unavailable',tempAvailable?`${(temp.eligibleBytes/1048576).toFixed(1)} MB in ${temp.candidateCount || 0} eligible file(s), bounded estimate`:'Temporary-file estimate unavailable','Temporary-file volume does not establish a cause of slowness. Only current-user Temp files meeting the age and safety policy can be reviewed.','Review a fresh file preview before any deletion. Protected, recent, locked and unsupported files are excluded.','temp.preview',tempAvailable?temp.eligibleBytes:null,'bytes');
  const startupLimit=coverageNote(data.startup);
  const startupRead=data.startup?.available && Array.isArray(data.startup.entries);
  add('startup','Startup programs',startupRead && !startupLimit?'healthy':'unavailable',
    startupRead?`${data.startup.entries.length} common startup entries`:'Startup entries unavailable',
    'Entry counts are not impact scores. Startup impact is shown only where a source actually exposes it.',
    'Open Startup Apps and review entries with the user. EventTrail never disables them.','startup.open');
  // Additional limits qualify the reading without hiding a detected warning or the usable samples.
  const limitations={
    memory:coverageNote({errors:data.memory?.pagingErrors}),
    activity:coverageNote({errors:data.storage?.activityErrors}),
    restart:restartLimit,updates:updateLimit,health:healthLimit,temp:tempLimit,startup:startupLimit
  };
  for(const item of diagnostics) if(limitations[item.id]) item.explanation+=' '+limitations[item.id];
  const rank={investigate:0,attention:1,unavailable:2,healthy:3};
  diagnostics.sort((a,b)=>rank[a.status]-rank[b.status]);
  const abnormal=diagnostics.filter(d=>['attention','investigate'].includes(d.status));
  return {...data,thresholds:rules,diagnostics,summary:abnormal.length?`Review ${abnormal.length} area${abnormal.length===1?'':'s'}, starting with ${abnormal[0].name.toLowerCase()}. These readings suggest a next check, not a root cause.`:'No sustained bottleneck was identified in this short check. Missing sources and intermittent workloads can hide problems; this does not certify device health.'};
}
export function comparePerformance(current,previous) {
  if(!previous) return {available:false,readings:[],reason:'Run Check Again to compare two observations.'};
  if(!current.device?.name || current.device.name!==previous.device?.name || current.mode!==previous.mode) return {available:false,readings:[],reason:'Only observations from the same identified device and evidence mode can be compared.'};
  return {available:true,collectedAt:previous.collectedAt,readings:current.diagnostics.filter(d=>d.unit).map(d=>({id:d.id,name:d.name,before:previous.diagnostics?.find(p=>p.id===d.id)?.measurement ?? null,after:d.measurement,unit:d.unit})),reason:'Short samples were taken under potentially different workload, power and background-task conditions. A normal follow-up reading does not establish that an action fixed the problem.'};
}
