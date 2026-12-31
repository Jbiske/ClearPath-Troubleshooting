export const PERFORMANCE_PRESETS=Object.freeze({quick:5,standard:30,extended:60});
export const PERFORMANCE_THRESHOLDS=Object.freeze({cpuPercent:85,memoryPercent:85,commitPercent:90,freePercent:10,diskBusyPercent:90,diskQueueLength:1,minimumSamples:3,sustainedFraction:0.8});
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

// New native responses use aligned nullable samples. Saved four-reading sessions
// predate presets and are checked separately by the history reader.
export function validPerformanceSample(data,preset) {
  if (typeof preset!=='string' || !Object.hasOwn(PERFORMANCE_PRESETS,preset) || data?.preset!==preset ||
      data.requestedSamples!==PERFORMANCE_PRESETS[preset] || data.sampleIntervalMs!==1000 ||
      !bytes(data.sampledMs) || !Number.isFinite(Date.parse(data.startedAt)) || typeof data.cancelled!=='boolean') return false;
  const cpu=data.cpu?.samples, memory=data.memory?.samples, disk=data.storage?.activitySamples;
  if (![cpu,memory,disk].every(rows=>Array.isArray(rows) && rows.length===cpu.length &&
      (data.cancelled ? rows.length<=data.requestedSamples : rows.length===data.requestedSamples))) return false;
  const reading=(value,valid=bytes)=>value===null || valid(value);
  if (!cpu.every((row,index)=>{
    const ram=memory[index], drive=disk[index];
    return typeof row?.at==='string' && Number.isFinite(Date.parse(row.at)) && row.at===ram?.at && row.at===drive?.at &&
      reading(row.percent,percent) && reading(ram.availableBytes) && reading(ram.totalBytes) &&
      reading(ram.committedBytes) && reading(ram.commitLimitBytes) && reading(ram.pagesPerSecond) &&
      reading(drive.busyPercent,percent) && reading(drive.queueLength);
  })) return false;
  const changes=data.memory?.processChanges;
  return Array.isArray(changes) && changes.length<=5 && changes.every(row=>typeof row?.name==='string' &&
    Number.isSafeInteger(row.pid) && bytes(row.beforeBytes) && bytes(row.afterBytes) &&
    row.deltaBytes===row.afterBytes-row.beforeBytes && percent(row.percent));
}

// A missing reading stays a gap. Legacy snapshots had no physical memory trend.
export function performanceSeries(data) {
  const bounded=rows=>Array.isArray(rows) && rows.length<=PERFORMANCE_PRESETS.extended ? rows : [];
  const cpu=bounded(data.cpu?.samples), memory=bounded(data.memory?.samples), disk=bounded(data.storage?.activitySamples);
  const points=(rows,read,valid)=>rows.map(row=>{
    const value=read(row);
    return {at:row?.at, value:valid(value)?value:null};
  });
  return {
    cpu:points(cpu,row=>row?.percent,percent),
    memory:points(memory,row=>memoryUsed(row?.totalBytes,row?.availableBytes),percent),
    commit:points(memory,row=>diskFree(row?.commitLimitBytes,row?.committedBytes),percent),
    paging:points(memory,row=>row?.pagesPerSecond,bytes),
    disk:points(disk,row=>row?.busyPercent,percent),
    queue:points(disk,row=>row?.queueLength,bytes)
  };
}

export function performanceTrends(data,rules=PERFORMANCE_THRESHOLDS) {
  const series=performanceSeries(data);
  const limits={cpu:rules.cpuPercent,memory:rules.memoryPercent,commit:rules.commitPercent,
    paging:0,disk:rules.diskBusyPercent,queue:rules.diskQueueLength};
  const expected=Object.hasOwn(PERFORMANCE_PRESETS,data.preset) ? PERFORMANCE_PRESETS[data.preset] : data.requestedSamples;
  return Object.fromEntries(Object.entries(series).map(([id,points])=>{
    const threshold=limits[id];
    const values=points.map(point=>point.value).filter(finite);
    const count=values.length;
    const high=values.filter(value=>value>threshold).length;
    const available=id==='cpu'?data.cpu?.available:id==='memory'?data.memory?.available:true;
    const complete=!!available && !data.cancelled && count>=rules.minimumSamples &&
      count===points.length && count===(expected ?? points.length);
    const sustained=complete && high/count>=rules.sustainedFraction;
    return [id,{threshold,count,latest:points.at(-1)?.value ?? null,peak:count?Math.max(...values):null,
      average:mean(values),high,complete,sustained}];
  }));
}

function sustainedTogether(points,first,second,rules) {
  if(!first.sustained || !second.sustained) return false;
  const coincident=points.filter(([a,b])=>a>first.threshold && b>second.threshold);
  return coincident.length/points.length>=rules.sustainedFraction;
}

export function analyzePerformance(data,overrides={}) {
  if(!data || typeof data!=='object' || Array.isArray(data) || !Number.isFinite(Date.parse(data.collectedAt))) throw new Error('The performance collector returned invalid evidence.');
  const rules={...PERFORMANCE_THRESHOLDS,...overrides};
  for(const [key,value] of Object.entries(rules)) if(!finite(value) || value<=0 || !Object.hasOwn(PERFORMANCE_THRESHOLDS,key)) throw new Error('Invalid performance threshold.');
  for(const key of ['cpuPercent','memoryPercent','commitPercent','freePercent','diskBusyPercent']) if(rules[key]>100)throw new Error('Percentage thresholds cannot exceed 100.');
  if(rules.sustainedFraction>1 || !Number.isInteger(rules.minimumSamples) || rules.minimumSamples<3) throw new Error('Invalid sampling threshold.');
  const diagnostics=[];
  const add=(id,name,status,reading,explanation,nextCheck,action=null,measurement=null,unit='')=>diagnostics.push({id,name,status,reading,explanation,nextCheck,action,measurement,unit});
  const trend=performanceTrends(data,rules);
  const {cpu,commit,paging,disk,queue}=trend;
  const processor=data.cpu?.topProcesses?.[0];
  const dominant=cpu.sustained && percent(processor?.percent) && processor.percent>=cpu.average/2;
  add('cpu','Processor',!cpu.complete?'unavailable':cpu.sustained?'investigate':'healthy',
    cpu.count?`${cpu.average.toFixed(1)}% average across ${cpu.count} samples`:'CPU samples unavailable',
    !cpu.complete?'Incomplete CPU sample. The duration of any high load is unknown.':
    cpu.sustained?'CPU stayed above the configured threshold during most of this observation. '+(dominant?'One listed process accounted for at least half of the mean machine load. ':'')+'Workload and symptom timing still matter.':
    'No sustained CPU load in this sample. Intermittent problems can be missed.',
    'Compare the listed processes with Task Manager while reproducing the reported slowdown.','task-manager.open',cpu.complete?cpu.average:null,'%');
  const memory= data.memory?.available ? memoryUsed(data.memory.totalBytes,data.memory.availableBytes):null;
  const legacyMemory=!data.preset && !Array.isArray(data.memory?.samples) && !data.cancelled;
  const incomplete=memory===null || (!legacyMemory && !trend.memory.complete);
  const values=performanceSeries(data);
  const overlap=(first,second)=>sustainedTogether(values[first].map((row,index)=>[row.value,values[second][index]?.value]),
    trend[first],trend[second],rules);
  const highCommit=overlap('memory','commit');
  const pressure=highCommit || overlap('memory','paging');
  const status=incomplete?'unavailable':pressure || legacyMemory && memory>rules.memoryPercent?'investigate':
    trend.memory.sustained || commit.sustained || !legacyMemory && (!commit.complete || !paging.complete)?'attention':'healthy';
  const memoryContext=incomplete?'Incomplete physical memory sample. Sustained pressure cannot be assessed.':
    legacyMemory?'One physical memory reading is available. It cannot establish sustained pressure.':
    pressure?'Sustained high physical memory use coincided with '+(highCommit?'high commit usage.':'recurring paging activity.')+' This supports checking for memory pressure.':
    commit.sustained?'Commit remained near the system limit. Physical use and commit represent different constraints.':
    trend.memory.sustained?'Physical use stayed high. Cache and normal workloads can also explain this.':
    'Physical memory use did not meet the sustained threshold during the sample.';
  add('memory','Memory',status,memory===null?'Memory counters unavailable':`${memory.toFixed(1)}% of physical memory in use at last reading`,
    memoryContext+(!legacyMemory && (!commit.complete || !paging.complete)?' Commit or paging readings were incomplete.':''),
    'Review working-set changes and commit during the symptom. Paging can include ordinary file activity.','task-manager.open',incomplete?null:memory,'%');
  const free=data.storage?.available ? diskFree(data.storage.totalBytes,data.storage.freeBytes):null;
  add('capacity','System drive capacity',free===null?'unavailable':free<rules.freePercent?'attention':'healthy',free===null?'Capacity unavailable':`${free.toFixed(1)}% available on ${data.storage.drive || 'the system drive'}`,free===null?coverageNote(data.storage) || 'The system drive could not be read.':free<rules.freePercent?'Low free space may interfere with Windows updates and other operations. This measures capacity, not disk speed.':'Free space is above the configured threshold. Available capacity does not establish disk performance.','Review eligible temporary files and other storage usage before choosing what to remove.','temp.preview',free,'% free');
  const diskOverlap=overlap('disk','queue');
  add('activity','Disk activity',!disk.complete?'unavailable':diskOverlap?'investigate':disk.sustained || !queue.complete?'attention':'healthy',
    !disk.count?'Activity counters unavailable':`${disk.average.toFixed(1)}% average busy time`,
    !disk.complete?'Disk activity is incomplete. Free space cannot establish drive activity.':
    diskOverlap?'Sustained high busy time and an elevated queue coincided. Device type and workload affect interpretation.':
    !queue.complete?'Disk queue measurements are incomplete. Busy time by itself cannot establish a bottleneck.':
    disk.sustained?'The drive was busy. A simultaneous sustained queue was not established.':
    'No sustained elevated disk activity in the collected samples.',
    'Inspect disk activity and affected processes during the actual symptom.','task-manager.open',disk.complete?disk.average:null,'% busy');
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
    cpu:coverageNote(data.cpu),
    memory:coverageNote({...data.memory,errors:[...(data.memory?.errors || []),...(data.memory?.pagingErrors || [])]}),
    activity:coverageNote({errors:data.storage?.activityErrors}),
    restart:restartLimit,updates:updateLimit,health:healthLimit,temp:tempLimit,startup:startupLimit
  };
  for(const item of diagnostics) if(limitations[item.id]) item.explanation+=' '+limitations[item.id];
  const rank={investigate:0,attention:1,unavailable:2,healthy:3};
  diagnostics.sort((a,b)=>rank[a.status]-rank[b.status]);
  const abnormal=diagnostics.filter(d=>['attention','investigate'].includes(d.status));
  return {...data,thresholds:rules,diagnostics,summary:abnormal.length?`Review ${abnormal.length} area${abnormal.length===1?'':'s'}, starting with ${abnormal[0].name.toLowerCase()}. These readings suggest a next check, not a root cause.`:data.cancelled?'Collection stopped. Review the partial evidence and repeat the sample during the symptom.':'No sustained bottleneck was identified. Missing sources and intermittent workloads can hide problems. This does not certify device health.'};
}
export function comparePerformance(current,previous) {
  if(!previous) return {available:false,readings:[],reason:'Run Check Again to compare two observations.'};
  if(!current.device?.name || current.device.name!==previous.device?.name || current.mode!==previous.mode) return {available:false,readings:[],reason:'Only observations from the same identified device and evidence mode can be compared.'};
  return {available:true,collectedAt:previous.collectedAt,readings:current.diagnostics.filter(d=>d.unit).map(d=>({id:d.id,name:d.name,before:previous.diagnostics?.find(p=>p.id===d.id)?.measurement ?? null,after:d.measurement,unit:d.unit})),reason:'Short samples were taken under potentially different workload, power and background-task conditions. A normal follow-up reading does not establish that an action fixed the problem.'};
}
