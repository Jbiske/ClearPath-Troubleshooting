import { compareDeviceSnapshots } from './health.mjs';
import { comparePerformance } from './performance-analysis.mjs';
// Comparisons describe evidence observed in two collections, never whether a fault is fixed.
const canonical=value=>Array.isArray(value) ? value.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))) : value && typeof value==='object' ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])) : value;
// Absolute time bounds are assessed by windowCheck, independently of source/query coverage.
const timeFilterKeys=new Set(['start','end','starttime','endtime','startutc','endutc','from','to','fromstart','fromend']);
const queryScope=filter=>Object.fromEntries(Object.entries(filter || {}).filter(([key])=>!timeFilterKeys.has(key.toLowerCase())));
const sourceKey=source=>JSON.stringify(canonical({moduleId:source.moduleId || '',name:source.name || '',log:source.log || '',kind:source.kind || 'events',filter:queryScope(source.filter)}));
const complete=source=>source.status==='read' && !source.capped;
const comparisonFinding=finding=>!finding.noise && finding.severity!=='background' && finding.status!=='context';
function coverageCheck(current,previous,category) {
  const reasons=[];
  const selected=run=>(run.diagnosticCategories || []).filter(id=>!category || id===category).slice().sort();
  if (JSON.stringify(selected(current))!==JSON.stringify(selected(previous))) reasons.push('The selected diagnostic categories differ.');
  const sources=run=>(run.collectionCoverage || []).filter(source=>(!category || source.moduleId===category) && source.kind!=='snapshot');
  const currentSources=sources(current), previousSources=sources(previous);
  if (!currentSources.length || !previousSources.length) reasons.push('Event source coverage is missing for one of these runs.');
  const currentByKey=new Map(currentSources.map(source=>[sourceKey(source),source]));
  const previousByKey=new Map(previousSources.map(source=>[sourceKey(source),source]));
  for (const key of new Set([...currentByKey.keys(),...previousByKey.keys()])) {
    const a=currentByKey.get(key), b=previousByKey.get(key), label=(a || b).name || 'Event source';
    if (!a || !b) reasons.push(`${label}: the source or query scope differs between runs.`);
    else if (!complete(a) || !complete(b)) reasons.push(`${label}: evidence was missing, unreadable, or capped in at least one run.`);
  }
  for (const run of [current,previous]) {
    if (['failed','cancelled','collecting'].includes(run.status)) reasons.push('At least one collection did not finish.');
    if ((run.moduleProgress || []).some(module=>(!category || module.moduleId===category) && module.status!=='completed')) reasons.push('At least one diagnostic module did not complete in both runs.');
    if (run.invalidEventCount>0) reasons.push('Invalid events were excluded from at least one run.');
  }
  return {comparable:!reasons.length,reasons:[...new Set(reasons)]};
}
function windowCheck(current,previous) {
  const a=current.timeWindow || {}, b=previous.timeWindow || {};
  const aStart=Date.parse(a.start),aEnd=Date.parse(a.end),bStart=Date.parse(b.start),bEnd=Date.parse(b.end);
  const valid=[aStart,aEnd,bStart,bEnd].every(Number.isFinite) && aEnd>aStart && bEnd>bStart;
  const sameMode=(a.mode || (current.incidentTime?'incident':'lookback'))===(b.mode || (previous.incidentTime?'incident':'lookback'));
  const sameDuration=valid && Math.abs((aEnd-aStart)-(bEnd-bStart))<=1000;
  const comparable=valid && sameMode && sameDuration;
  const reasons=[];
  if (!valid) reasons.push('A run has no valid absolute collection window.');
  else {
    if (!sameMode) reasons.push('One run targets an incident while the other uses a rolling lookback.');
    if (!sameDuration) reasons.push('The collection windows have different durations; event counts are not directly comparable.');
  }
  const overlapMilliseconds=valid ? Math.max(0,Math.min(aEnd,bEnd)-Math.max(aStart,bStart)) : 0;
  return {comparable,reasons,sameWindow:valid && aStart===bStart && aEnd===bEnd,overlapMilliseconds,current:a,previous:b};
}
function findingSummary(finding) {
  return {id:finding.id,title:finding.title,component:finding.component,category:finding.category,status:finding.status,count:finding.count,firstSeen:finding.firstSeen,lastSeen:finding.lastSeen};
}
export function compareInvestigation(session) {
  const previous=session.runs?.at(-1);
  const currentFindings=(session.findings || []).filter(comparisonFinding),previousFindings=(previous?.findings || []).filter(comparisonFinding);
  const excludedFindings={current:(session.findings || []).length-currentFindings.length,previous:(previous?.findings || []).length-previousFindings.length};
  const limitations=['New and recurring describe findings in these two collections, not when a fault first began. Not observed does not mean fixed; logs, collection limits, and window changes can hide events.'];
  const deviceChanges=compareDeviceSnapshots(session,previous);
  const empty={available:false,deviceChanges,baselineCollectedAt:previous?.collectedAt || null,new:[],recurring:[],notObserved:[],excludedFindings,comparability:{coverage:false,window:false,reasons:[]},limitations};
  if (!previous) return {...empty,limitations:['Run this investigation again to compare collected evidence.']};
  if (previous.detailAvailable===false || !Array.isArray(previous.events) || !Array.isArray(previous.findings)) return {...empty,limitations:[...limitations,'This prior run retains counts only. Detailed evidence is required to compare findings.']};
  if (previous.mode && session.mode && previous.mode!==session.mode) return {...empty,limitations:[...limitations,'Sample evidence and device evidence cannot be compared.']};
  const deviceA=session.device?.name,deviceB=previous.device?.name;
  if (deviceA && deviceB && !['This device','Unknown'].includes(deviceA) && !['This device','Unknown'].includes(deviceB) && deviceA!==deviceB) return {...empty,limitations:[...limitations,'The runs identify different devices and cannot establish changes on this PC.']};
  const coverage=coverageCheck(session,previous),window=windowCheck(session,previous);
  const performance=session.performance && previous.performance && deviceA===deviceB && deviceA && !['This device','Unknown'].includes(deviceA)
    ? comparePerformance(session.performance,previous.performance) : null;
  const currentById=new Map(currentFindings.map(f=>[f.id,f]));
  const previousById=new Map(previousFindings.map(f=>[f.id,f]));
  const currentEvents=new Set((session.events || []).map(event=>event.eventKey).filter(Boolean));
  const previousEvents=new Set(previous.events.map(event=>event.eventKey).filter(Boolean));
  const newFindings=[],recurring=[],notObserved=[];
  for (const [id,finding] of currentById) {
    const prior=previousById.get(id), categoryCoverage=coverageCheck(session,previous,finding.category);
    const keys=[...new Set((finding.evidence || []).filter(event=>['failure','unknown','observation'].includes(event.outcome)).map(event=>event.eventKey).filter(Boolean))];
    const entry={...findingSummary(finding),coverageComparable:categoryCoverage.comparable,reasons:[...categoryCoverage.reasons,...window.reasons],newEventCount:keys.filter(key=>!previousEvents.has(key)).length,overlappingEventCount:keys.filter(key=>previousEvents.has(key)).length};
    if (prior) recurring.push({...entry,previousCount:prior.count,previousLastSeen:prior.lastSeen});
    else newFindings.push(entry);
  }
  for (const [id,finding] of previousById) {
    if (currentById.has(id)) continue;
    const categoryCoverage=coverageCheck(session,previous,finding.category);
    notObserved.push({...findingSummary(finding),coverageComparable:categoryCoverage.comparable,reasons:[...categoryCoverage.reasons,...window.reasons],previousCount:finding.count,previousLastSeen:finding.lastSeen,retainedEventCount:(finding.evidence || []).filter(event=>event.eventKey && currentEvents.has(event.eventKey)).length});
  }
  if (window.overlapMilliseconds>0) limitations.push('The collection windows overlap. Recurring findings may include the same historical events; shared event keys are counted separately.');
  if (!coverage.comparable || !window.comparable) limitations.push('Coverage or collection windows differ. Compare the evidence and scope before interpreting absent findings or count changes.');
  if (excludedFindings.current || excludedFindings.previous) limitations.push('Context and background findings are excluded from these change lists. Both runs retain them in the original evidence and full finding lists.');
  return {available:true,deviceChanges,...(performance ? {performance} : {}),baselineCollectedAt:previous.collectedAt || previous.updatedAt || null,new:newFindings,recurring,notObserved,excludedFindings,comparability:{coverage:coverage.comparable,window:window.comparable,reasons:[...coverage.reasons,...window.reasons],sameWindow:window.sameWindow,overlapMilliseconds:window.overlapMilliseconds,currentWindow:window.current,previousWindow:window.previous},limitations};
}
