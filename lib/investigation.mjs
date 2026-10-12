import { randomUUID } from 'node:crypto';
import { selectModules, validateRequest } from './modules.mjs';
export function createInvestigation(input, previous, now = new Date().toISOString()) {
  const request = validateRequest(input);
  const selection = selectModules(request);
  const unchanged = previous?.problemDescription === request.problemDescription;
  return {
    schemaVersion:2,id:previous?.id || randomUUID(),mode:'live',scanMode:request.mode,
    problemDescription:request.problemDescription,createdAt:previous?.createdAt || now,updatedAt:now,
    timeWindow:{hours:request.hours,start:new Date(Date.parse(now)-request.hours*3600000).toISOString(),end:now},
    diagnosticCategories:selection.categories,selection,status:'collecting',
    device:{name:'This device',os:'Windows'},collectionCoverage:[],moduleProgress:selection.categories.map(moduleId=>({moduleId,status:'queued'})),
    events:[],snapshots:[],findings:[],correlations:[],summary:{evidence:[],explanations:[],unknowns:[],nextSteps:[]},
    notes:unchanged ? previous.notes || {reviewed:[],tried:{}} : {reviewed:[],tried:{}},
    history:[...(previous?.history || []),{time:now,kind:'started',detail:previous ? 'Investigation rerun with a new collection window.' : 'Investigation started.'}],
    runs:[...(previous?.runs || []),...(previous ? [{collectedAt:previous.collectedAt,status:previous.status,eventCount:previous.events?.length || 0,findingCount:previous.findings?.length || 0,timeWindow:previous.timeWindow}] : [])].slice(-5)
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
