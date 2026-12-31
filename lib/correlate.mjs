import { sameComponent, stableId } from './normalize.mjs';
const recoveryWindows={'network-connection':30*60000,'network-association':30*60000,'update-installation':7*86400000,'app-installation':86400000,'service-failure':30*60000};
export function recoveryFor(failures, events) {
  const latest=failures.at(-1);
  if (latest.outcome!=='failure' || !recoveryWindows[latest.failureType]) return {status:'no-recovery-observed',successes:[],laterFailures:[]};
  const successes=events.filter(e=>e.outcome==='success' && e.failureType===latest.failureType && failures.some(f=>sameComponent(f,e) && Date.parse(e.time)>Date.parse(f.time) && Date.parse(e.time)-Date.parse(f.time)<=(recoveryWindows[f.failureType] || 0)));
  // A later failure with another error code is still a failed attempt for the same component.
  const relatedFailures=events.filter(e=>e.outcome==='failure' && e.failureType===latest.failureType && sameComponent(latest,e) && Date.parse(e.time)>Date.parse(latest.time));
  const latestAttempt=relatedFailures.at(-1) || latest;
  const after=successes.filter(e=>sameComponent(latestAttempt,e) && Date.parse(e.time)>Date.parse(latestAttempt.time));
  const laterFailures=successes.length ? relatedFailures.filter(e=>successes.some(s=>Date.parse(e.time)>Date.parse(s.time))) : [];
  return {status:after.length?'recovery-observed':successes.length?'failure-after-success':'no-recovery-observed',successes,laterFailures};
}

function matchingReport(a,b) {
  const report=a.failureType.endsWith('-report') ? a : b;
  const event=report===a ? b : a;
  const expected=event.failureType==='app-crash' ? 'crash-report' : event.failureType==='app-hang' ? 'hang-report' : '';
  if (report.failureType!==expected || !sameComponent(a,b)) return false;
  // WER may omit fields. A contradictory signature rules out a proposed pair.
  return ['reportId','appVersion','faultingModule','moduleVersion','exceptionCode'].every(field=>{
    const left=event.structured[field], right=report.structured[field];
    return !left || !right || left.toLowerCase()===right.toLowerCase();
  });
}
function timingLead(a,b) {
  if (!a.recognized || !b.recognized) return '';
  const pair=(left,right)=>left.includes(a.failureType) && right.includes(b.failureType) || left.includes(b.failureType) && right.includes(a.failureType);
  const apps=['app-crash','app-hang'];
  if (pair(['device-change'],['device-warning']) && sameComponent(a,b)) return 'A configuration record and warning identify the same device. Check its driver version.';
  if (pair(['unexpected-shutdown','bug-check'],['unexpected-shutdown','bug-check','hardware-warning','storage-warning','device-warning','restart-history'])) return 'Nearby restart, stop or device evidence may describe the same incident. Compare the times with the user’s account.';
  if (pair(['service-failure'],[...apps,'service-change','resource-exhaustion'])) return 'Service and application or system activity occurred close together. Check the affected feature and dependencies.';
  if (pair(apps,['resource-exhaustion','storage-warning'])) return 'Application and resource or storage events occurred close together. Compare the affected processes.';
  if (pair(['update-installation','update-download','update-scan'],['servicing','service-failure','update-restart'])) return 'Nearby servicing, restart or service activity may be relevant. Check package and service identities.';
  if (pair(apps,['update-installation','app-installation']) && a.outcome==='success' && Date.parse(a.time)<Date.parse(b.time)) return 'An installation success preceded an application event. Check the affected version before drawing conclusions.';
  if (pair(['network-driver'],['network-connection','network-disconnection','dns-timeout'])) return 'Nearby network activity warrants checking adapter identity.';
  return '';
}
export function correlateEvents(events,findings) {
  const owner=new Map(findings.flatMap(f=>f.evidence.filter(e=>e.outcome!=='success' && !f.laterFailureEventKeys?.includes(e.eventKey)).map(e=>[e.eventKey,f.id])));
  const correlations=[]; const seen=new Set();
  const windowMs=5*60000;
  for (let i=0;i<events.length;i++) {
    const a=events[i]; if (a.noise || a.outcome==='success' && !['update-installation','app-installation'].includes(a.failureType)) continue;
    for (let j=i+1;j<events.length && Date.parse(events[j].time)-Date.parse(a.time)<=windowMs;j++) {
      const b=events[j]; if (b.noise || b.outcome==='success') continue;
      if (a.groupKey===b.groupKey) continue;
      const appPair=matchingReport(a,b);
      const sameFailure=a.outcome!=='success' && sameComponent(a,b) && a.failureType===b.failureType;
      const sharedActivity=a.activityId && !/^\{?00000000-0000-0000-0000-000000000000\}?$/.test(a.activityId) && a.activityId.toLowerCase()===String(b.activityId||'').toLowerCase();
      const update=a.category==='windows-update'?a:b.category==='windows-update'?b:null;
      const dns=a.failureType==='dns-timeout'?a:b.failureType==='dns-timeout'?b:null;
      const networkLead=update?.outcome==='failure' && dns && ['0x80072ee7','0x80072efd','0x80072ee2','0x8024402c'].includes(update.structured.errorCode) && Math.abs(Date.parse(a.time)-Date.parse(b.time))<=2*60000;
      const lead=networkLead ? 'A DNS timeout occurred near an update connectivity-related error.' : timingLead(a,b);
      if (!appPair && !sameFailure && !sharedActivity && !lead) continue;
      const findingIds=[...new Set([owner.get(a.eventKey),owner.get(b.eventKey)].filter(Boolean))];
      if (!findingIds.length) continue;
      const reason=appPair?'Compatible application and reporting signatures within five minutes. They may describe the same occurrence.':sameFailure?'Same component and event type within five minutes.':sharedActivity?'Shared Windows activity identifier within five minutes.':lead+' The five-minute window indicates timing only, not proof of causation.';
      // A context record need not have its own finding. Retain distinct nearby
      // package, installer and device changes without duplicating the same link.
      const contextId=!owner.has(a.eventKey) ? a.eventKey : !owner.has(b.eventKey) ? b.eventKey : '';
      const key=[...findingIds].sort().join('|')+reason+contextId;
      if (seen.has(key)) continue; seen.add(key);
      correlations.push({id:stableId([a.eventKey,b.eventKey]),findingIds,eventKeys:[a.eventKey,b.eventKey],reason,kind:lead && !sharedActivity?'timing-lead':'component-link',causationEstablished:false});
      if (correlations.length===100) return {correlations,capped:true};
    }
  }
  return {correlations,capped:false};
}
