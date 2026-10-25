import { randomUUID } from 'node:crypto';
import { selectModules, validateRequest } from './modules.mjs';
function snapshotRun(session) {
  const {runs,comparison,...snapshot}=session;
  return structuredClone({...snapshot,detailAvailable:Array.isArray(session.events) && Array.isArray(session.findings),eventCount:session.events?.length ?? session.eventCount ?? 0,findingCount:session.findings?.length ?? session.findingCount ?? 0});
}
export function createInvestigation(input, previous, now = new Date().toISOString()) {
  const request = validateRequest(input,now);
  const selection = selectModules(request,now);
  const unchanged = previous?.problemDescription === request.problemDescription;
  const end=Date.parse(now), radius=(request.incidentWindowMinutes || 0)*60000;
  if (!Number.isFinite(end)) throw new Error('Invalid collection time.');
  const start=request.incidentTime ? Date.parse(request.incidentTime)-radius : end-request.hours*3600000;
  if (start<Date.parse('0001-01-01T00:00:00Z')) throw new Error('The collection window must be within the supported calendar.');
  const timeWindow={hours:request.hours,start:new Date(start).toISOString(),end:request.incidentTime ? new Date(Math.min(end,Date.parse(request.incidentTime)+radius)).toISOString() : now,mode:request.incidentTime?'incident':'lookback',...(request.incidentTime?{incidentWindowMinutes:request.incidentWindowMinutes}:{})};
  return {
    schemaVersion:2,id:previous?.id || randomUUID(),mode:'live',scanMode:request.mode,
    problemDescription:request.problemDescription,createdAt:previous?.createdAt || now,updatedAt:now,
    timeWindow,...(request.incidentTime?{incidentTime:request.incidentTime}:{}),
    diagnosticCategories:selection.categories,selection,status:'collecting',
    device:{name:'This device',os:'Windows'},collectionCoverage:[],moduleProgress:selection.categories.map(moduleId=>({moduleId,status:'queued'})),
    events:[],snapshots:[],findings:[],correlations:[],summary:{evidence:[],explanations:[],unknowns:[],nextSteps:[]},
    notes:unchanged ? structuredClone(previous.notes || {reviewed:[],tried:{}}) : {reviewed:[],tried:{}},
    history:[...structuredClone(previous?.history || []),{time:now,kind:'started',detail:previous ? 'Investigation rerun with a new collection window. Previous detailed evidence retained in prior runs.' : 'Investigation started.'}].slice(-200),
    runs:[...(previous?.runs || []),...(previous ? [previous] : [])].slice(-3).map(snapshotRun)
  };
}
export function recordAction(session, action, now = new Date().toISOString()) {
  if (!action || !session.findings.some(f=>f.id===action.findingId)) throw new Error('Choose a finding in this investigation.');
  const finding = session.findings.find(f=>f.id===action.findingId);
  if (action.type === 'review') {
    if (!session.notes.reviewed.includes(finding.id)) session.notes.reviewed.push(finding.id);
  } else if (action.type === 'step' && Number.isInteger(action.step) && action.step >= 0 && action.step < finding.steps.length && typeof action.checked === 'boolean') {
    const steps = new Set(session.notes.tried[finding.id] || []);
    action.checked ? steps.add(action.step) : steps.delete(action.step);
    session.notes.tried[finding.id] = [...steps];
  } else throw new Error('Unsupported investigation note.');
  session.history.push({time:now,kind:action.type,detail:action.type==='review' ? `Reviewed: ${finding.title}` : `${action.checked?'Tried':'Unchecked'} step ${action.step+1}: ${finding.title}`,findingId:finding.id});
  session.history = session.history.slice(-200);
  session.updatedAt=now;
  return session;
}
