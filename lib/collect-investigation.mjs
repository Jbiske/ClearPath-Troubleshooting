import { createInvestigation } from './investigation.mjs';
import { moduleById } from './modules.mjs';
import { runModule, collectionError, missingCoverage } from './collector-runner.mjs';
import { analyzeInvestigation } from './analysis.mjs';
import { attachObservation, selectedReadings } from './profile-observations.mjs';
const performanceCodes=new Set(['collector-missing','collector-blocked','collector-access-denied','runtime-unavailable',
  'module-timeout','protocol-mismatch','output-limit','invalid-output']);
export async function collectInvestigation(collectorDirectory,request,{signal,onProgress=()=>{},runner=runModule,performanceRunner,onLog,previous,now=()=>new Date().toISOString()}={}) {
  let session=createInvestigation(request,previous,now());
  const readings=selectedReadings(session);
  if (readings.length) session.moduleProgress.push({moduleId:'performance',status:'queued'});
  const report=(moduleId,status,extra={})=>{
    const progress=session.moduleProgress.find(m=>m.moduleId===moduleId);
    Object.assign(progress,{status,...extra});
    session.history.push({time:now(),kind:'collection',moduleId,detail:`${moduleById(moduleId)?.name || 'Current performance'}: ${status}${extra.error ? ` — ${extra.error.message}`:''}.`});
    onProgress({sessionId:session.id,moduleId,status,...extra,moduleProgress:session.moduleProgress.map(m=>({...m})),time:now()});
  };
  for (const moduleId of session.diagnosticCategories) {
    if (signal?.aborted) break;
    report(moduleId,'running');
    try {
      const result=await runner(collectorDirectory,moduleById(moduleId),session.timeWindow,signal,...(onLog ? [{onLog}] : []));
      if (signal?.aborted) {report(moduleId,'cancelled');break;}
      if (!result || !Array.isArray(result.events) || !Array.isArray(result.coverage) || !result.coverage.length || !Array.isArray(result.snapshots)) throw new SyntaxError('Invalid collector result.');
      session.events.push(...result.events.map(e=>({...e,moduleId})));
      session.collectionCoverage.push(...result.coverage.map(c=>({...c,moduleId})));
      session.snapshots.push(...result.snapshots);
      if (result.device) session.device=result.device;
      const incomplete=result.coverage.some(c=>c.status!=='read' || c.capped);
      const failed=result.coverage.every(c=>c.status==='error');
      report(moduleId,failed?'failed':incomplete?'partial':'completed',{eventCount:result.events.length,sourceCount:result.coverage.length});
    } catch(error) {
      if (signal?.aborted || error.name==='AbortError') { report(moduleId,'cancelled');break; }
      const info=collectionError(error);
      session.collectionCoverage.push(...missingCoverage(moduleId,{status:'error',error:info}));
      report(moduleId,'failed',{error:info});
    }
  }
  if (readings.length && !signal?.aborted && !session.moduleProgress.some(module=>module.status==='cancelled')) {
    report('performance','running');
    try {
      if (!performanceRunner) throw Object.assign(new Error('Performance helper missing.'),{code:'ENOENT'});
      const raw=await performanceRunner({signal,onProgress:stage=>onProgress({sessionId:session.id,moduleId:'performance',status:'running',stage,moduleProgress:structuredClone(session.moduleProgress),time:now()})});
      if (signal?.aborted || raw?.cancelled) report('performance','cancelled');
      else {
        const sources=attachObservation(session,raw,readings);
        const status=sources.every(s=>s.status==='unavailable')?'failed':sources.some(s=>s.status!=='read')?'partial':'completed';
        report('performance',status,{sourceCount:sources.length});
      }
    } catch (error) {
      if (signal?.aborted || error.name==='AbortError') report('performance','cancelled');
      else {
        const info=performanceCodes.has(error.code) ? {code:error.code,message:error.message} : collectionError(error);
        session.collectionCoverage.push({moduleId:'performance',name:'Current performance',kind:'snapshot',count:0,status:'error',error:info});
        report('performance','failed',{error:info});
      }
    }
  }
  const cancelled=signal?.aborted || session.moduleProgress.some(m=>m.status==='cancelled');
  for (const module of session.moduleProgress.filter(m=>['queued','cancelled'].includes(m.status))) {
    module.status=cancelled?'cancelled':'skipped';
    if (module.moduleId==='performance') {
      session.collectionCoverage.push({moduleId:'performance',name:'Current performance',kind:'snapshot',count:0,status:module.status,reason:'Current measurements were not returned.'});
      continue;
    }
    session.collectionCoverage.push(...missingCoverage(module.moduleId,{status:module.status,reason:'Module evidence was not returned.'}));
  }
  const readable=session.events.length || session.collectionCoverage.some(c=>c.status==='read' || (c.status==='partial' && c.count>0));
  session.status=cancelled?'cancelled':!readable?'failed':session.collectionCoverage.some(c=>c.status!=='read'||c.capped)?'partial':'completed';
  session.collectedAt=now();session.updatedAt=session.collectedAt;
  session.history.push({time:session.collectedAt,kind:'finished',detail:`Investigation ${session.status}; completed module evidence retained.`});
  session.history=session.history.slice(-200);
  session=analyzeInvestigation(session);
  onProgress({sessionId:session.id,status:session.status,moduleProgress:session.moduleProgress,time:now(),done:true});
  return session;
}
