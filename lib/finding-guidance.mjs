import { healthSource } from './health.mjs';
import { profileById } from './profiles.mjs';

// Profiles prioritize a subset of the evidence. Supporting modules still retain
// all their events, including successes and less relevant background records.
const focus={
  slow:['resource-exhaustion','storage-warning','app-hang','device-warning'],
  crashes:['app-crash','app-hang','crash-report','hang-report','resource-exhaustion'],
  updates:['update-installation','update-download','update-scan','servicing'],
  shutdown:['unexpected-shutdown','bug-check','hardware-warning','storage-warning','device-warning'],
  network:['network-connection','network-association','network-disconnection','dns-timeout','network-driver'],
  hardware:['hardware-warning','storage-warning','device-warning'],
  services:['service-failure']
};
export function profileRelevance(event,id) {
  if (!event.recognized || !focus[id]) return;
  const matches=focus[id].includes(event.failureType);
  return matches ? {rank:1,label:'Profile match',reason:'This event type is a focus of '+profileById(id).name+'. Confirm the timing with the user.'}
    : {rank:2,label:'Supporting evidence',reason:'This source provides additional context. No direct link to the reported symptom has been established.'};
}

const guidance={
  applications:['Application or add-in behavior, a pending change or resource pressure.','Repeat the affected workflow after saving work. Compare new reports for the same application, module and exception code.'],
  'app-installation':['An installer prerequisite, version conflict or incomplete earlier installation.','Check the installed version and open the affected application. Compare the latest outcome for the same product.'],
  'windows-update':['An unmet prerequisite, pending servicing work, available space or connectivity.','Confirm the same update and revision in Update history and verify the reported feature with the user.'],
  networking:['A temporary link interruption, name resolution delay or adapter state change.','Repeat the affected user task on the same adapter and network. Compare its timestamp with any fresh connection or DNS events.'],
  'service-failure':['An unavailable dependency, startup delay or process exit.','Confirm the intended service and dependency states with IT. Exercise the affected feature and check for a new failure.'],
  'unexpected-shutdown':['A stop error, forced restart or interrupted power.','Confirm restart times with the user and watch for recurrence during normal use. Never force a power loss to reproduce it.'],
  'resource-exhaustion':['Workload demand, increasing application allocations or a low commit limit.','Repeat the normal workload safely and compare commit, paging and fresh resource events over the same interval.'],
  'hardware-warning':['A transient hardware condition or a recurring component issue.','Compare component identifiers with fresh events and the results of approved vendor diagnostics.'],
  'storage-warning':['A transient I/O delay, controller reset or media problem.','Confirm backup status and compare vendor diagnostics with subsequent events for the same device.'],
  'device-warning':['A device initialization delay, disconnection or driver issue.','Confirm the device now operates as intended. Match new events to its device instance.'],
  'permission-warning':['An expected Windows component access attempt.','Verify whether the reported task fails at the event time before investigating this warning further.'],
  fallback:['No specific cause can be inferred from the available fields.','Verify the reported task with the user and compare fresh evidence for this provider and event ID.']
};
guidance.servicing=guidance['windows-update'];
guidance['bug-check']=guidance['unexpected-shutdown'];

const key=value=>String(value || '').trim().toLowerCase().replace(/^[{]|[}]$/g,'');
function serviceContext(finding,session) {
  const {items,partial}=healthSource(session,'Service status');
  const name=key(finding.structured.serviceName);
  if (!name) return [];
  const matches=items.filter(item=>[key(item.Name),key(item.DisplayName)].includes(name));
  if (matches.length!==1) return ['The service could not be matched uniquely to the current snapshot.'];
  const service=matches[0];
  const context=['Current service state · '+(service.State || 'unavailable')+' · startup '+(service.StartMode || 'unavailable')];
  if (Array.isArray(service.Dependencies)) {
    for (const dependency of service.Dependencies.slice(0,5)) {
      const state=items.find(item=>key(item.Name)===key(dependency))?.State;
      context.push('Dependency '+dependency+' · '+(state || 'state unavailable'));
    }
    if (service.Dependencies.length>5) context.push('Additional dependencies are in the service snapshot.');
  }
  if (partial || service.DependenciesComplete===false) context.push('Service coverage is incomplete.');
  return context;
}

function networkContext(finding,session) {
  const id=key(finding.structured.interfaceGuid);
  const adapters=healthSource(session,'Current network adapters').items;
  const ip=healthSource(session,'Current IP configuration').items;
  const adapter=id && adapters.find(item=>key(item.InterfaceGuid)===id);
  const config=ip.filter(item=>id ? key(item.InterfaceGuid)===id : true);
  const context=[];
  if (adapter) context.push('Current adapter '+adapter.Name+' · '+(adapter.Status || 'state unavailable'));
  if (config.length) context.push('Current configuration · '+config.filter(item=>item.IPv4Gateway?.length).length+' of '+config.length+' interfaces list an IPv4 gateway, '+config.filter(item=>item.DnsServers?.length).length+' list DNS servers. Reachability was not tested.');
  return context;
}

const excerpt=value=>String(value ?? '').replace(/[\r\n\t]+/g,' ').slice(0,100);
function updateContext(session,diagnostics) {
  const context=[];
  const {items,partial}=healthSource(session,'Service status');
  const services=items.filter(item=>['wuauserv','bits','usosvc','trustedinstaller'].includes(key(item.Name))).slice(0,4);
  if (services.length) {
    context.push('Current update services · '+services.map(s=>excerpt(s.Name)+' '+excerpt(s.State || 'unavailable')+' ('+excerpt(s.StartMode || 'startup unavailable')+')').join(', ')+'. On-demand services can be stopped while idle.');
  }
  if (partial || !services.length) context.push('Update service state coverage is incomplete or unavailable.');
  if (!diagnostics.some(item=>item.id==='capacity' && item.status!=='unavailable')) {
    const volumes=healthSource(session,'Storage space').items.filter(item=>Number.isFinite(item.FreeBytes) && item.FreeBytes>=0 && item.SizeBytes>0 && item.FreeBytes<=item.SizeBytes);
    if (volumes.length) context.push('Current free space · '+volumes.slice(0,4).map(v=>excerpt(v.Drive)+' '+(v.FreeBytes/1073741824).toFixed(1)+' GiB').join(', ')+'. Confirm the installation volume.');
    else context.push('Current free space is unavailable.');
  }
  if (!diagnostics.some(item=>item.id==='restart')) context.push('Pending restart indicators were not collected.');
  return context;
}

function versionContext(finding,session) {
  const context=[];
  for (const [field,label] of [['appVersion','App version'],['moduleVersion','Module version']]) {
    const versions=new Map();
    for (const event of finding.evidence) {
      const version=event.structured[field];
      if (version) versions.set(version,1+(versions.get(version) || 0));
    }
    if (versions.size) {
      const counts=[...versions].slice(-5).map(([version,count])=>excerpt(version)+' × '+count);
      context.push(label+' in failure records · '+counts.join(', ')+(versions.size>5?' · additional versions in evidence':''));
    }
  }
  const previous=session.runs?.at(-1), device=session.device?.name;
  if (previous?.mode===session.mode && device && !['This device','Unknown'].includes(device) && device===previous.device?.name &&
      Array.isArray(previous.findings) && !finding.identityIncomplete) {
    const prior=previous.findings.find(item=>item?.id===finding.id)?.structured?.appVersion;
    const latest=finding.structured.appVersion;
    if (prior && latest && prior!==latest) {
      context.push('Latest recorded app versions · earlier run '+excerpt(prior)+' · this run '+excerpt(latest)+'. These records alone cannot date an installation.');
    }
  }
  return context;
}

function relatedContext(finding,related) {
  const context=[];
  for (const event of related) {
    const data=event.structured;
    if (['app-crash','app-hang'].includes(finding.failureType) && ['crash-report','hang-report'].includes(event.failureType)) {
      context.push('Nearby Windows Error Reporting · '+[data.reportType,data.appName,data.appVersion,data.faultingModule,data.exceptionCode,event.time].filter(Boolean).map(excerpt).join(' · ')+'. Compare report identifiers in the evidence.');
    } else if (['app-crash','app-hang'].includes(finding.failureType) && event.outcome==='success' && ['app-installation','update-installation'].includes(event.failureType)) {
      context.push('Nearby successful installation · '+excerpt(event.component || 'product unavailable')+' · '+event.time+'. Verify the affected product and version.');
    } else if (finding.category==='windows-update' && data.rebootState && ['update-restart','servicing'].includes(event.failureType)) {
      context.push(data.rebootState+' · '+event.time+'. Verify current restart indicators separately.');
    } else if (finding.category==='windows-update' && event.failureType==='servicing') {
      context.push('Nearby servicing record · '+excerpt(data.packageName || 'package unavailable')+' · '+event.time+'. Check package identity.');
    } else if (finding.failureType==='device-warning' && event.failureType==='device-change') {
      context.push('Device configuration record · '+[data.driverName,data.driverVersion,event.time].filter(Boolean).map(excerpt).join(' · '));
    }
    if (context.length===5) break;
  }
  return context;
}

function currentContext(finding,session) {
  if (finding.failureType==='service-failure') return serviceContext(finding,session);
  if (finding.category==='networking') return networkContext(finding,session);
  if (finding.failureType==='storage-warning') {
    const storage=healthSource(session,'Storage health');
    const context=storage.items.filter(item=>item.HealthStatus).slice(0,3).map(item=>'Current device snapshot · '+(item.Name || 'Drive')+' · '+item.HealthStatus+'. Match the device identifier before relating it to this event.');
    if (storage.partial || !context.length) context.push('Current storage health is incomplete or unavailable.');
    return context;
  }
  const update=['update-installation','update-download','update-scan','servicing'].includes(finding.failureType);
  const ids=update ? ['restart','capacity']
    : ['app-crash','app-hang','resource-exhaustion'].includes(finding.failureType) ? ['cpu','memory','activity'] : [];
  const diagnostics=(session.performance?.diagnostics || []).filter(item=>ids.includes(item.id));
  const context=diagnostics.map(item=>'Current '+item.name.toLowerCase()+' · '+item.reading);
  if (update) context.push(...updateContext(session,diagnostics));
  return context;
}

export function enrichFinding(finding,session,correlations,eventIndex=new Map()) {
  const attention=finding.status==='no-recovery-observed' || finding.status==='failure-after-success';
  const priority=finding.noise || ['context','unknown','recovery-observed'].includes(finding.status) ? 'info'
    : attention && finding.relevance.rank<=1 && (finding.count>=2 || finding.status==='failure-after-success') ? 'error' : 'warning';
  const [hypothesis,verification]=guidance[finding.failureType] || (finding.failureType!=='unclassified' && guidance[finding.category]) || guidance.fallback;
  const context=currentContext(finding,session);
  const limitations=['The records establish past observations. A cause and the present impact still need verification.'];
  if (context.length) limitations.push('Current readings describe collection time only. They cannot reconstruct conditions at the event time.');
  if (finding.identityIncomplete) limitations.push('A missing component identifier prevents reliable matching across attempts.');
  if (finding.status==='observation' && !finding.component) limitations.push('Grouped records share a provider and event ID. Their device identities may differ.');
  if (session.collectionCoverage.some(source=>source.status!=='read' || source.capped)) limitations.push('Some sources are incomplete. Review coverage before interpreting missing events.');
  if (finding.status==='recovery-observed') limitations.push('A later success does not verify that the reported issue is resolved.');
  if (finding.failureType==='service-failure') limitations.push('Only a supported running state in a later record counts as a transition. Localized text may remain uninterpreted.');
  if (finding.failureType==='update-installation' && (!finding.structured.updateGuid || !finding.structured.updateRevision)) limitations.push('An update ID or revision is absent. Verify identity in Update history before relying on an apparent recovery.');
  if (['app-crash','app-hang'].includes(finding.failureType)) context.push(...versionContext(finding,session));
  const primary=new Set(finding.evidence.map(e=>e.eventKey));
  const related=correlations.filter(link=>link.findingIds.includes(finding.id)).flatMap(link=>link.eventKeys).filter(id=>!primary.has(id));
  const relatedEventKeys=[...new Set(related)];
  context.push(...relatedContext(finding,relatedEventKeys.map(id=>eventIndex.get(id)).filter(Boolean)));
  return {...finding,priority,verification,possibleCauses:[hypothesis],limitations,context,relatedEventKeys};
}
