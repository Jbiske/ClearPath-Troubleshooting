import { sameComponent, stableId } from './normalize.mjs';
const recoveryWindows={'network-connection':30*60000,'network-association':30*60000,'update-installation':7*86400000,'app-installation':86400000};
export function recoveryFor(failures, events) {
  const latest=failures.at(-1);
  const successes=events.filter(e=>e.outcome==='success' && e.failureType===latest.failureType && failures.some(f=>sameComponent(f,e) && Date.parse(e.time)>Date.parse(f.time) && Date.parse(e.time)-Date.parse(f.time)<=(recoveryWindows[f.failureType] || 0)));
  // A later failure with another error code is still a failed attempt for the same component.
  const relatedFailures=events.filter(e=>e.outcome==='failure' && e.failureType===latest.failureType && sameComponent(latest,e) && Date.parse(e.time)>Date.parse(latest.time));
  const latestAttempt=relatedFailures.at(-1) || latest;
  const after=successes.filter(e=>sameComponent(latestAttempt,e) && Date.parse(e.time)>Date.parse(latestAttempt.time));
  const laterFailures=successes.length ? relatedFailures.filter(e=>successes.some(s=>Date.parse(e.time)>Date.parse(s.time))) : [];
  return {status:after.length?'recovery-observed':successes.length?'failure-after-success':'no-recovery-observed',successes,laterFailures};
}
export function correlateEvents(events,findings) {
  const owner=new Map(findings.flatMap(f=>f.evidence.filter(e=>e.outcome!=='success' && !f.laterFailureEventKeys?.includes(e.eventKey)).map(e=>[e.eventKey,f.id])));
  const correlations=[]; const seen=new Set();
  const windowMs=5*60000;
  for (let i=0;i<events.length;i++) {
    const a=events[i]; if (a.noise || a.outcome==='success') continue;
    for (let j=i+1;j<events.length && Date.parse(events[j].time)-Date.parse(a.time)<=windowMs;j++) {
      const b=events[j]; if (b.noise || b.outcome==='success') continue;
      if (a.groupKey===b.groupKey) continue;
      const appPair=['app-crash','crash-report'].includes(a.failureType) && ['app-crash','crash-report'].includes(b.failureType) && a.failureType!==b.failureType && sameComponent(a,b);
      const sameFailure=sameComponent(a,b) && a.failureType===b.failureType;
      const sharedActivity=a.activityId && !/^\{?00000000-0000-0000-0000-000000000000\}?$/.test(a.activityId) && a.activityId.toLowerCase()===String(b.activityId||'').toLowerCase();
      const update=a.category==='windows-update'?a:b.category==='windows-update'?b:null;
      const dns=a.failureType==='dns-timeout'?a:b.failureType==='dns-timeout'?b:null;
      const networkLead=update && dns && ['0x80072ee7','0x80072efd','0x80072ee2'].includes(update.structured.errorCode) && Math.abs(Date.parse(a.time)-Date.parse(b.time))<=2*60000;
      if (!appPair && !sameFailure && !sharedActivity && !networkLead) continue;
      const findingIds=[...new Set([owner.get(a.eventKey),owner.get(b.eventKey)].filter(Boolean))];
      if (!findingIds.length) continue;
      const reason=appPair?'Matching application crash and reporting event within five minutes; they may describe the same occurrence.':sameFailure?'Same component and failure type within five minutes.':sharedActivity?'Shared Windows activity identifier within five minutes.':'DNS timeout near an update connectivity-related error; timing is a lead, not proof of causation.';
      const key=[...findingIds].sort().join('|')+reason;
      if (seen.has(key)) continue; seen.add(key);
      correlations.push({id:stableId([a.eventKey,b.eventKey]),findingIds,eventKeys:[a.eventKey,b.eventKey],reason,kind:networkLead?'timing-lead':'component-link',causationEstablished:false});
      if (correlations.length===100) return {correlations,capped:true};
    }
  }
  return {correlations,capped:false};
}
