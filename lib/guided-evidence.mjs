import {deviceHealth,healthSource} from './health.mjs';
import {normalizeEvents,sameComponent} from './normalize.mjs';
import {recoveryFor} from './correlate.mjs';
import {assessment,assessTrends,appTarget} from './guidance.mjs';
import {performanceTrends} from './performance-analysis.mjs';
import {attachObservation} from './profile-observations.mjs';

const text=v=>typeof v==='string'?v.slice(0,120):typeof v==='number' || typeof v==='boolean'?v:null;
const list=v=>Array.isArray(v)?v.slice(0,8).map(text).filter(Boolean):[];
function select(item,fields) {
  return Object.fromEntries(fields.split(' ').map(k=>[k,text(item[k])]).filter(([,v])=>v!==null));
}
const compact=(rows,fields)=>rows.slice(0,24).map(row=>select(row,fields));
const readable=s=>s.status==='read' || (s.status==='partial' && s.count>0);
function fromSources(check,raw,evidence,facts,assessments,capped=false) {
  const coverage=check.sources.map(name=>raw.coverage.find(c=>c.name===name) ||
    {name,status:'unavailable',count:0,error:{code:'provider-unavailable',message:'No coverage was returned for this source.'}});
  const status=!coverage.some(readable)?'unavailable':capped || coverage.some(c=>c.status!=='read'||c.capped)?'partial':'read';
  return {coverage,status,evidence,facts,assessments,capped,interpretation:check.interpretation};
}
export function performanceEvidence(raw,device) {
  const coverage=attachObservation({mode:'live',collectionCoverage:[],device},raw,['cpu','memory','capacity','activity','startup']);
  const trends=performanceTrends(raw);
  const units={cpu:'%',memory:'%',commit:'%',paging:' pages/s',disk:'%',queue:' requests'};
  const facts=Object.entries(trends).map(([key,t])=>key.toUpperCase()+' · '+(t.count?
    t.count+' readings, peak '+t.peak.toFixed(1)+units[key]+', '+t.high+' above threshold'+
    (t.complete?t.sustained?' (sustained)':'':' (incomplete)'):'unavailable'));
  const incomplete=Object.values(trends).some(t=>!t.complete);
  if(raw.cancelled) {
    for(const c of coverage)if(c.status==='unavailable')c.status='cancelled';
    facts.unshift('Sampling was cancelled. Returned intervals are retained as incomplete.');
  }
  return {coverage,status:raw.cancelled?'cancelled':!coverage.some(readable)?'unavailable':incomplete || coverage.some(c=>c.status!=='read')?'partial':'read',
    facts,interpretation:'Compare sustained pressure with the timing of the symptom. Peaks alone may reflect normal work.',
    assessments:assessTrends(trends),evidence:{startedAt:raw.startedAt,collectedAt:raw.collectedAt,sampledMs:raw.sampledMs,trends,
      cpu:compact(raw.cpu?.topProcesses || [],'name pid percent'),
      memory:compact(raw.memory?.topProcesses || [],'name pid workingSetBytes'),
      changes:compact(raw.memory?.processChanges || [],'name pid percent beforeBytes afterBytes deltaBytes')}};
}

export function snapshotEvidence(check,raw,session,finding) {
  const source={collectionCoverage:raw.coverage,snapshots:raw.snapshots};
  const rows=name=>healthSource(source,name).items;
  const read=(...names)=>names.every(name=>raw.coverage.some(s=>s.name===name && s.status==='read' && !s.capped));
  if(check.id==='network.config') {
    const a=rows(check.sources[0]),ip=rows(check.sources[1]),p=rows(check.sources[2]);
    const adapters=compact(a,'Name Status LinkSpeed DriverVersion');
    const interfaces=ip.slice(0,24).map(i=>({...select(i,'InterfaceAlias InterfaceIndex'),addresses:list(i.IPv4Addresses),gateways:list(i.IPv4Gateway),dns:list(i.DnsServers)}));
    const profiles=compact(p,'InterfaceAlias NetworkCategory IPv4Connectivity IPv6Connectivity');
    const up=a.filter(i=>/^up$/i.test(i.Status)).length;
    const gateways=[...new Set(interfaces.flatMap(i=>i.gateways))];
    const facts=[a.length+' adapter records, '+up+' reporting Up.',gateways.length?'Listed IPv4 gateways · '+gateways.slice(0,12).join(', '):'No IPv4 gateway in the retained rows.',
      ...adapters.slice(0,6).map(a=>(a.Name || 'Adapter')+' · '+(a.Status || 'unknown')+' · '+(a.LinkSpeed || 'link speed unavailable')),
      ...interfaces.slice(0,6).map(i=>(i.InterfaceAlias || 'Interface')+' · IPv4 '+(i.addresses.join(', ')||'unknown')+' · DNS '+(i.dns.join(', ')||'unknown'))];
    const down=a.length>0 && a.every(i=>/^(down|disconnected|disabled)$/i.test(i.Status)) && read(check.sources[0]);
    return fromSources(check,raw,{adapters,interfaces,profiles},facts,[assessment('A local adapter or link problem may interrupt connectivity.',
      down?'moderate':'insufficient',down?[facts[0]]:[],up?[facts[0]]:[],
      'The intended interface, VPN and route may differ. A reported link alone cannot confirm connectivity.',
      'Compare the intended interface and gateway. Test only an approved destination.')],
      [a,ip,p].some(v=>v.length>24) || ip.some(i=>[i.IPv4Addresses,i.IPv4Gateway,i.DnsServers].some(v=>v?.length>8)));
  }
  if(check.id==='system.services') {
    const all=rows('Service status');
    const names=finding?.structured?.serviceName?[finding.structured.serviceName]:
      session.profileId==='network'?['Dnscache']:session.profileId==='updates' || finding?.category==='windows-update'?
      ['wuauserv','BITS','CryptSvc']:[];
    const candidates=all.filter(s=>names.length?names.some(n=>[s.Name,s.DisplayName].some(f=>f && f.toLowerCase()===n.toLowerCase())):
      /^auto/i.test(s.StartMode) && /^stopped$/i.test(s.State));
    const services=candidates.slice(0,8).map(s=>({...select(s,'Name State StartMode DependenciesComplete'),
      dependencies:(s.Dependencies || []).slice(0,12).map(n=>({name:text(n),state:text(all.find(d=>d.Name?.toLowerCase()===n.toLowerCase())?.State)}))}));
    const facts=services.map(s=>`${s.Name} · ${s.State || 'unknown'} · ${s.StartMode || 'start mode unknown'} · ${s.dependencies.filter(d=>d.state==='Stopped').length} stopped dependencies listed`);
    if(!facts.length)facts.push(names.length?'No matching service in the returned rows.':'No stopped automatic services in the returned rows.');
    const stopped=services.some(s=>s.State==='Stopped' || s.dependencies.some(d=>d.state==='Stopped'));
    return fromSources(check,raw,{services,targets:names.map(text)},facts,[assessment('Current service availability may affect the reported feature.',
      stopped?'limited':services.length && services.every(s=>s.State==='Running') && names.length===1?'contrary':'insufficient',
      facts.filter(f=>/· Stopped|· [1-9]\d* stopped/.test(f)),facts.filter(f=>/· Running/.test(f)),
      'Service state can change on demand. Missing dependencies and start triggers are unknown.',
      'Reproduce the issue and compare the named service and its dependencies with the event time.')],
      candidates.length>8 || candidates.some(s=>s.Dependencies?.length>12));
  }
  const health=deviceHealth(source);
  const {volumes:v,disks:d,batteries:b}=health;
  const volumes=compact(v.items,'Drive SizeBytes FreeBytes freePercent status');
  const disks=compact(d.items,'Name HealthStatus Wear Temperature status');
  const batteries=compact(b.items,'Name State retained status');
  const space=volumes.filter(x=>x.freePercent!=null);
  const low=space.filter(x=>x.freePercent<10);
  const normal=space.filter(x=>x.freePercent>=10);
  const describe=x=>x.Drive+' · '+x.freePercent+'% free';
  const facts=[...volumes.map(x=>x.freePercent==null?(x.Drive || 'Volume')+' · free space unknown':describe(x)),
    ...disks.map(x=>(x.Name || 'Disk')+' · '+(x.HealthStatus || 'health unknown')+' · wear '+(x.Wear==null?'unknown':x.Wear+'%')),
    ...batteries.map(x=>x.State==='not-present'?'Windows did not report a battery.':(x.Name || 'Battery')+' · retained capacity '+(x.retained==null?'unknown':x.retained+'%'))];
  const capped=[v,d,b].some(s=>s.items.length>24);
  return fromSources(check,raw,{volumes,disks,batteries},facts,[assessment('Limited free space may constrain the affected task.',
    low.length?'moderate':normal.length && read('Storage space') && space.length===v.items.length?'contrary':'insufficient',
    low.map(describe),normal.map(describe),'The required space and target volume are task-specific. Missing counters remain unknown.',
    'Verify the target volume and required free bytes. Review disk health separately.')],capped);
}

export function eventEvidence(check,raw,finding) {
  const {events,invalidCount}=normalizeEvents(raw.events);
  let matches,lead,verification,contrary=[],supporting=[],strength='insufficient';
  if(check.id==='app.reports') {
    const target=appTarget(finding).toLowerCase();
    matches=events.filter(e=>['app-crash','app-hang','crash-report','hang-report'].includes(e.failureType) && appTarget(e).toLowerCase()===target);
    const failures=matches.filter(e=>['app-crash','app-hang'].includes(e.failureType));
    const versions=new Set(failures.map(e=>e.structured.appVersion).filter(Boolean));
    const distinct=new Set(failures.map(e=>e.time)).size;
    lead='The selected executable may be failing repeatedly.';
    if(distinct) supporting.push(distinct+' distinct crash or hang timestamps for '+text(target)+'. '+versions.size+' distinct recorded application versions.');
    strength=distinct>=2?'moderate':distinct?'limited':'insufficient';
    verification='Compare report IDs, module and application versions, then repeat the affected task.';
  } else if(check.id==='update.history') {
    const anchor=finding?.evidence.findLast(e=>e.failureType==='update-installation' && e.outcome==='failure');
    const attempts=events.filter(e=>['update-installation','update-restart','update-scan','update-download'].includes(e.failureType));
    const exact=anchor && /^\d+$/.test(anchor.structured.updateRevision) && anchor.componentKey;
    matches=exact?attempts.filter(e=>sameComponent(anchor,e)):attempts;
    lead='Installation of the affected update revision may still be failing.';
    if(exact) {
      const later=matches.filter(e=>e.failureType==='update-installation' && Date.parse(e.time)>Date.parse(anchor.time));
      const failed=later.filter(e=>e.outcome==='failure');
      if(failed.length) supporting.push(failed.length+' later failure records matching the same update and revision.');
      const recovered=recoveryFor([anchor],later).status==='recovery-observed';
      if(recovered)contrary.push('A matching installation succeeded after the last observed failure.');
      strength=recovered?'contrary':failed.length?'moderate':'insufficient';
    }
    verification=exact?'Confirm update history and restart requirements, then repeat the affected task.':'Select a failure with a known update identity and revision. No recovery inferred from unlinked attempts.';
  } else {
    matches=events.filter(e=>e.recognized && ['unexpected-shutdown','restart-history','bug-check','hardware-warning','storage-warning','device-warning','device-change','service-failure','resource-exhaustion'].includes(e.failureType));
    const failures=matches.filter(e=>!['success','context'].includes(e.outcome));
    lead='A system disruption may have coincided with the reported incident.';
    if(failures.length)supporting.push(failures.length+' relevant Windows observations. Compare timestamps with the symptom.');
    strength=failures.length?'limited':'insufficient';
    verification='Check device identity, severity and stop codes. A restart or warning alone cannot identify a failed component.';
  }
  const records=matches.slice(-24).map(e=>({...select(e,'time eventKey provider log id failureType outcome'),
    ...select(e.structured,'appName appVersion faultingModule moduleVersion exceptionCode hangType reportId reportType updateGuid updateTitle updateRevision errorCode hardwareSignal storageSignal driverName serviceName bugCheckCode')}));
  const facts=[matches.length+' matching records in the last 24 hours. '+invalidCount+' invalid records excluded.',
    ...records.slice(-4).map(r=>r.time+' · '+r.provider+' '+r.id+' · '+r.failureType+' · '+r.outcome)];
  if(check.id==='update.history' && verification.startsWith('Select a failure'))facts.unshift('Recent update context only. No revision-specific comparison was possible.');
  return fromSources(check,raw,{records,invalidCount},facts,[assessment(lead,strength,supporting,contrary,
    'The retained window can overlap the original evidence. Gaps and record caps limit comparisons.',verification)],matches.length>24 || invalidCount>0);
}
