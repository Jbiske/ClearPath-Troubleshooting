import {randomUUID} from 'node:crypto';
import {CHECK_VERSION,checkById,STRENGTHS,SYMPTOMS,assessTrends} from './guidance.mjs';
import {validateNetworkInput} from './network-checks.mjs';

export const historyLimit=40;
const invalid=()=>{throw new Error('Invalid guided diagnostic history. Existing data has been preserved.');};
const object=v=>v && typeof v==='object' && !Array.isArray(v);
const date=v=>typeof v==='string' && Number.isFinite(Date.parse(v));
const strings=v=>Array.isArray(v) && v.every(t=>typeof t==='string' && t.length<=2048);
const outcome=v=>['read','partial','unavailable','cancelled','error'].includes(v);
const assessment=a=>object(a) && Object.hasOwn(STRENGTHS,a.strength) && strings([a.lead,a.uncertainty,a.verification]) &&
  strings(a.supporting) && strings(a.contrary);
export function checkInput(check,input) {
  if(!object(input))throw new Error('Expected check options.');
  if(check.activeNetwork)return validateNetworkInput(check.id,input);
  if(check.id==='performance.sample' && Object.keys(input).length===1 && Object.hasOwn(input,'preset') &&
      ['quick','standard','extended'].includes(input.preset))return {preset:input.preset};
  if(check.id!=='performance.sample' && Object.keys(input).length===0)return {};
  throw new Error('Unsupported diagnostic options.');
}
export function validateChecks(rows=[]) {
  if(!Array.isArray(rows) || rows.length>historyLimit)invalid();
  const ids=new Set();
  for(const row of rows) {
    const check=checkById(row?.checkId);
    if(!check || row.version!==CHECK_VERSION || !strings([row.id,row.operationId]) || !row.id || ids.has(row.id) ||
      (row.findingId!==undefined && !strings([row.findingId,row.findingTitle])) ||
      !date(row.caseCollectedAt) || !date(row.startedAt) || !date(row.completedAt) ||
      !Number.isFinite(row.durationMs) || row.durationMs<0 || !outcome(row.status) ||
      !strings(row.eventKeys) || !strings(row.facts) || !strings(row.limitations) ||
      !strings([row.interpretation]) || !object(row.evidence) ||
      !Array.isArray(row.assessments) || !row.assessments.length || !row.assessments.every(assessment) ||
      !Array.isArray(row.coverage) || !row.coverage.length || !row.coverage.every(s=>s && strings([s.name]) &&
        outcome(s.status) && Number.isInteger(s.count) && s.count>=0 && typeof s.capped==='boolean' &&
        (!s.error || strings([s.error.code,s.error.message]))) ||
      Buffer.byteLength(JSON.stringify(row))>65536)invalid();
    ids.add(row.id);
    checkInput(check,row.input);
    if(row.symptoms!==undefined && (row.checkId!=='performance.sample' || !row.evidence.trends ||
        !Array.isArray(row.symptoms) || row.symptoms.length>10 || !row.symptoms.every(x=>x && date(x.at) &&
        Object.hasOwn(SYMPTOMS,x.value) && Array.isArray(x.assessments) && x.assessments.every(assessment))))invalid();
  }
}
export function annotateCheck(session,action,now) {
  const row=session.guidedChecks?.find(r=>r.id===action.checkRunId);
  if(!row || row.checkId!=='performance.sample' || !row.evidence.trends || !Object.hasOwn(SYMPTOMS,action.symptom) ||
    typeof action.symptom!=='string' || (row.symptoms?.length || 0)>=10)throw new Error('Choose an available sample and a valid symptom response. Each sample allows ten entries.');
  const item={at:now,value:action.symptom,assessments:assessTrends(row.evidence.trends,action.symptom)};
  const symptoms=[...(row.symptoms || []),item];
  validateChecks([{...row,symptoms}]);
  row.symptoms=symptoms;
  session.updatedAt=now;
  return session;
}
export function appendCheck(session,record) {
  const row={id:randomUUID(),version:CHECK_VERSION,caseCollectedAt:session.collectedAt,...record};
  const next=[...(session.guidedChecks || []),row];
  validateChecks(next);
  session.guidedChecks=next;
  session.updatedAt=row.completedAt;
  return {session,result:row};
}
