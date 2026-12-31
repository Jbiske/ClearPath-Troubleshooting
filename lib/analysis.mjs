import { normalizeEvents, stableId } from './normalize.mjs';
import { recoveryFor, correlateEvents } from './correlate.mjs';
import { explainEvent } from './explanations.mjs';
import { moduleById } from './modules.mjs';
import { compareInvestigation } from './comparison.mjs';
import { enrichFinding, profileRelevance } from './finding-guidance.mjs';
import { hasReadings } from './profile-observations.mjs';
import { profileById } from './profiles.mjs';
import { deviceHealth } from './health.mjs';
const appAliases={outlook:'outlook',teams:'teams',excel:'excel',word:'winword',chrome:'chrome',firefox:'firefox',edge:'msedge'};
function usableSnapshot(snapshot,coverage) {
  if (!snapshot || typeof snapshot!=='object') return false;
  const source=coverage.find(item=>item.name===snapshot?.name && (!item.moduleId || !snapshot.moduleId || item.moduleId===snapshot.moduleId));
  if (source && ['unavailable','error','failed','cancelled','skipped'].includes(source.status)) return false;
  const hasValue=value=>{
    if (Array.isArray(value)) return value.some(hasValue);
    if (value && typeof value==='object') return Object.entries(value).some(([key,item])=>!/^(source|limitations|readerrors|errors|error|reason|collectedat|historical)$/i.test(key) && hasValue(item));
    return typeof value==='string' ? Boolean(value.trim()) : typeof value==='number' ? Number.isFinite(value) : typeof value==='boolean';
  };
  return hasValue(snapshot?.details);
}
function relevance(event, session) {
  if (event.noise) return {rank:4,label:'Background noise',reason:'Known noisy event; no link to the reported symptom is established.'};
  const description=session.problemDescription.toLowerCase();
  const identifiers=[event.component,event.structured.appName,event.structured.updateTitle,event.structured.queryName].filter(Boolean).map(s=>s.toLowerCase());
  const named=identifiers.some(id=>description.includes(id) || (id.endsWith('.exe') && description.includes(id.slice(0,-4)))) || Object.entries(appAliases).some(([word,exe])=>new RegExp(`\\b${word}\\b`).test(description) && event.structured.appName.toLowerCase()===`${exe}.exe`);
  if (named) return {rank:0,label:'Named component matches',reason:'A component named in the problem description matches structured evidence. This is relevance, not proof of cause.'};
  const profile=profileRelevance(event,session.profileId);
  if (profile) return profile;
  if (session.scanMode==='general') return {rank:event.recognized?1:3,label:event.recognized?'General scan evidence':'Unclassified context',reason:'Collected by the general device scan; match it to an actual symptom.'};
  if (event.recognized && session.diagnosticCategories.includes(event.category)) return {rank:1,label:'Selected category',reason:'The event belongs to a diagnostic category selected for this investigation; a symptom match still needs checking.'};
  return {rank:3,label:'Unclassified context',reason:'No specific component or known symptom match has been established.'};
}
export function analyzeInvestigation(session) {
  const normalized=normalizeEvents(session.events);
  const events=normalized.events;
  const failedSources=session.collectionCoverage.filter(source=>source.status && source.status!=='read').map(source=>({
    name:source.name || source.moduleId || 'Diagnostic source',moduleId:source.moduleId,status:source.status,
    ...(source.error ? {error:{code:source.error.code,message:source.error.message}} : {reason:source.reason})
  }));
  const collectionState={noDiagnosticEvidence:!events.length && !hasReadings(session) && !(session.snapshots || []).some(snapshot=>usableSnapshot(snapshot,session.collectionCoverage)),failedSources};
  const collectionFailedWithoutEvidence=collectionState.noDiagnosticEvidence && session.status!=='cancelled' && (session.status==='failed' || failedSources.length>0);
  const groups=new Map();
  for (const e of events) {
    if (e.outcome==='success' || (!e.recognized && e.outcome==='context')) continue;
    if (e.outcome==='context' && ['restart-history','update-restart','service-change','service-failure','servicing','device-change'].includes(e.failureType)) continue;
    if (!groups.has(e.groupKey)) groups.set(e.groupKey,[]);
    groups.get(e.groupKey).push(e);
  }
  const grouped=[...groups.entries()].map(([key,failures])=>{
    const e=failures.at(-1), recovery=recoveryFor(failures,events), rel=relevance(e,session);
    const description=explainEvent(e);
    return {...description,id:`finding-${stableId(key)}`,category:e.category,failureType:e.failureType,component:e.component,structured:e.structured,
      certainty:e.recognized?(e.outcome==='failure'?'Failure recorded':e.outcome==='observation'?'Warning or error recorded':'Context recorded'):'Interpretation unknown',
      status:e.outcome==='failure'?recovery.status:e.outcome,relevance:rel,severity:e.noise || e.outcome==='context'?'background':rel.rank<=1?'attention':'review',
      count:failures.length,firstSeen:failures[0].time,lastSeen:e.time,
      evidence:[...failures,...recovery.successes,...recovery.laterFailures].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time)),successEventKeys:recovery.successes.map(s=>s.eventKey),laterFailureEventKeys:recovery.laterFailures.map(s=>s.eventKey),identityIncomplete:failures.some(f=>f.identityIncomplete),noise:e.noise};
  }).sort((a,b)=>a.relevance.rank-b.relevance.rank || Number(a.status==='recovery-observed')-Number(b.status==='recovery-observed') || b.count-a.count || Date.parse(b.lastSeen)-Date.parse(a.lastSeen));
  const {correlations,capped}=correlateEvents(events,grouped);
  const priorityOrder={error:0,warning:1,info:2};
  const eventIndex=new Map(events.map(event=>[event.eventKey,event]));
  const findings=grouped.map(finding=>enrichFinding(finding,session,correlations,eventIndex))
    .sort((a,b)=>priorityOrder[a.priority]-priorityOrder[b.priority]);
  const unknowns=['Events describe past activity. No recovery collected does not prove the issue is currently active; a later success does not certify device health.'];
  for (const coverage of session.collectionCoverage) {
    if (coverage.status!=='read') unknowns.push(`${coverage.name}: ${coverage.error?.message || coverage.reason || coverage.status}.`);
    if (coverage.capped && coverage.moduleId!=='performance') unknowns.push(coverage.kind === 'snapshot'
      ? `${coverage.name}: reached its ${coverage.limit || 256}-record snapshot limit. Additional records may be missing.`
      : `${coverage.name}: reached its ${coverage.limit || 200}-event collection limit. Older events in the window may be missing.`);
  }
  if (session.selection.method==='fallback') unknowns.push('No category keywords matched. The core modules were selected for exploration, not because a likely cause was identified.');
  const profile=profileById(session.profileId);
  if (profile) {
    const omitted=profile.categories.filter(id=>!session.diagnosticCategories.includes(id));
    if (omitted.length) unknowns.push('Manual selection omitted profile sources from '+omitted.map(id=>moduleById(id).name).join(', ')+'.');
    if (profile.readings.length && !session.diagnosticCategories.includes('system')) unknowns.push('Current performance readings were omitted because System was deselected.');
  }
  if (session.status==='cancelled') unknowns.push('Collection was cancelled. Evidence from completed modules is retained; the current module may have been discarded.');
  if (normalized.invalidCount) unknowns.push(`${normalized.invalidCount} event(s) had invalid IDs or timestamps and were excluded from analysis.`);
  if (events.some(e=>e.truncatedFields?.length)) unknowns.push('Some raw evidence exceeded field limits. Truncated fields are labeled on each event.');
  if (findings.some(f=>f.identityIncomplete)) unknowns.push('Some events lack a component identity. They cannot establish recovery or safely group different app/update failures.');
  if (events.some(e=>!e.recognized)) unknowns.push('Some provider, channel and event ID combinations have no specific interpretation. The original records remain available for inspection.');
  if (capped) unknowns.push('The 100-correlation limit was reached; additional links were not generated.');
  if (collectionFailedWithoutEvidence) unknowns.push('Collection returned no diagnostic evidence. Source collection problems must be resolved before this investigation can assess the reported symptom.');
  else if (!events.length) unknowns.push('No matching events were collected. The selected logs may not contain the problem, even when collection succeeded.');
  const focus=findings.filter(f=>f.relevance.rank<=1 && !f.noise && !['context','unknown'].includes(f.status)).slice(0,5);
  const evidence=focus.map(f=>({findingId:f.id,text:f.status==='observation' ? `${f.title} · ${f.count} record(s), latest ${f.lastSeen}. Check the device identity and impact.`
    : `${f.title}: ${f.count} failure event(s), latest ${f.lastSeen}. ${f.status==='recovery-observed'?'A matching later success was collected.':f.status==='failure-after-success'?'A failure followed an earlier success.':'No matching later success was collected.'}`}));
  const explanations=focus.filter(f=>f.status!=='recovery-observed').map(f=>({findingId:f.id,text:f.meaning})).slice(0,3);
  const nextSteps=[...focus.filter(f=>f.status!=='recovery-observed').slice(0,3).map(f=>({findingId:f.id,text:f.steps[0]}))];
  if (hasReadings(session)) {
    unknowns.push('Current measurements describe a short observation at collection time. They cannot establish past conditions or persistent load.');
    const flagged=session.performance.diagnostics.filter(item=>['investigate','attention'].includes(item.status));
    const readings=flagged.slice(0,3).map(item=>({text:'Current '+item.name.toLowerCase()+' · '+item.reading+'. '+item.explanation}));
    if (session.profileId==='slow') evidence.unshift(...readings);
    else evidence.push(...readings);
    if (flagged.length) {
      const check={text:flagged[0].nextCheck};
      if (session.profileId==='slow') nextSteps.unshift(check);
      else nextSteps.push(check);
    }
  }
  if (profile && ['general','slow','crashes','updates'].includes(profile.id)) {
    const restarts=events.filter(e=>['update-restart','servicing'].includes(e.failureType) && e.structured.rebootState);
    if (restarts.length) evidence.push({text:'Update or servicing restart requests · '+restarts.length+' recorded, latest '+restarts.at(-1).time+'. Check current restart indicators separately.'});
    const changes=events.filter(event=>event.outcome==='success' && ['update-installation','app-installation'].includes(event.failureType));
    if (changes.length) evidence.push({text:changes.length+' successful software or Windows installation record(s). The latest was recorded at '+changes.at(-1).time+'. Check product identity and version before linking it to the issue.'});
  }
  if (profile?.id==='shutdown') {
    const history=events.filter(event=>event.failureType==='restart-history');
    if (history.length) evidence.push({text:history.length+' startup, shutdown request or event log service record(s). Several records can belong to one restart.'});
  }
  if (profile && ['hardware','general','shutdown'].includes(profile.id)) {
    const configurations=events.filter(event=>event.failureType==='device-change');
    if (configurations.length) evidence.push({text:configurations.length+' device configuration record(s) were collected. Compare instance IDs and driver versions with the reported timing.'});
    const health=deviceHealth(session);
    const flagged=[...health.disks.items,...health.batteries.items,...health.volumes.items].filter(item=>['attention','review'].includes(item.status));
    if (flagged.length) {
      evidence.push({text:flagged.length+' current storage or battery reading(s) merit review. See Device Health for the values and their limitations.'});
      nextSteps.push({text:'Compare flagged readings with device specifications and vendor diagnostics.'});
    }
  }
  if (collectionFailedWithoutEvidence) nextSteps.unshift({text:'Review the reported collection errors in Collection details, address the collection problem, then run the check again. No diagnostic evidence was collected.'});
  else if (!nextSteps.length) nextSteps.push({text:'Confirm whether the user still experiences the problem. Choose a closer time window or another diagnostic category if this evidence does not match.'});
  if (session.collectionCoverage.some(c=>c.status!=='read' || c.capped)) nextSteps.push({text:'Review collection coverage before ruling out a cause; missing or capped sources can hide relevant events.'});
  for (const reason of [...new Set(correlations.filter(c=>c.kind==='timing-lead').map(c=>c.reason))].slice(0,3)) explanations.push({text:reason});
  const analyzed={...session,events,eventCount:events.length,duplicateEventCount:normalized.duplicateCount,invalidEventCount:normalized.invalidCount,findings,correlations,collectionState,summary:{evidence,explanations,unknowns,nextSteps},moduleNames:session.diagnosticCategories.map(id=>moduleById(id)?.name || id)};
  return {...analyzed,comparison:compareInvestigation(analyzed)};
}
