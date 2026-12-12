import { createInvestigation } from './investigation.mjs';
import { moduleById } from './modules.mjs';
import { runCollector, collectionError } from './collector-runner.mjs';
import { analyzeInvestigation } from './analysis.mjs';
export async function collectInvestigation(collectorDirectory,request,{signal,onProgress=()=>{},runner=runCollector,previous,now=()=>new Date().toISOString()}={}) {
  let session=createInvestigation(request,previous,now());
  const report=(moduleId,status,extra={})=>{
    const progress=session.moduleProgress.find(m=>m.moduleId===moduleId);
    Object.assign(progress,{status,...extra});
    session.history.push({time:now(),kind:'collection',moduleId,detail:`${moduleById(moduleId).name}: ${status}${extra.error ? ` — ${extra.error.message}`:''}.`});
    onProgress({sessionId:session.id,moduleId,status,...extra,moduleProgress:session.moduleProgress.map(m=>({...m})),time:now()});
  };
  for (const moduleId of session.diagnosticCategories) {
    if (signal?.aborted) break;
    report(moduleId,'running');
    try {
      const result=await runner(collectorDirectory,moduleById(moduleId),session.timeWindow,signal);
      if (signal?.aborted) {report(moduleId,'cancelled');break;}
      if (!result || !Array.isArray(result.events) || !Array.isArray(result.coverage) || !Array.isArray(result.snapshots)) throw new Error('Invalid collector result.');
      session.events.push(...result.events.map(e=>({...e,moduleId})));
      session.collectionCoverage.push(...result.coverage.map(c=>({...c,moduleId})));
      session.snapshots.push(...result.snapshots);
      if (result.device) session.device=result.device;
      const incomplete=result.coverage.some(c=>c.status!=='read' || c.capped);
      report(moduleId,incomplete?'partial':'completed',{eventCount:result.events.length,sourceCount:result.coverage.length});
    } catch(error) {
      if (signal?.aborted || error.name==='AbortError') { report(moduleId,'cancelled');break; }
      const info=collectionError(error);
      session.collectionCoverage.push({moduleId,name:moduleById(moduleId).name,status:'error',count:0,capped:false,error:info});
      report(moduleId,'failed',{error:info});
    }
  }
  for (const module of session.moduleProgress.filter(m=>['queued','cancelled'].includes(m.status))) {
    module.status=signal?.aborted?'cancelled':'skipped';
    session.collectionCoverage.push({moduleId:module.moduleId,name:moduleById(module.moduleId).name,status:module.status,count:0,capped:false,reason:'Module evidence was not returned.'});
  }
  const readable=session.events.length || session.collectionCoverage.some(c=>c.status==='read' || (c.status==='partial' && c.count>0));
  session.status=signal?.aborted?'cancelled':!readable?'failed':session.collectionCoverage.some(c=>c.status!=='read'||c.capped)?'partial':'completed';
  session.collectedAt=now();session.updatedAt=session.collectedAt;
  session.history.push({time:session.collectedAt,kind:'finished',detail:`Investigation ${session.status}; completed module evidence retained.`});
  session.history=session.history.slice(-200);
  session=analyzeInvestigation(session);
  onProgress({sessionId:session.id,status:session.status,moduleProgress:session.moduleProgress,time:now(),done:true});
  return session;
}
