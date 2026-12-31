import { randomUUID } from 'node:crypto';
import { analyzePerformance, comparePerformance, validPerformanceSample } from './performance-analysis.mjs';
import { validateCleanupManifest, validatePerformanceAction, validatePerformanceScan, validatePerformanceSymptom } from './performance-policy.mjs';
import { runNative } from './native-runner.mjs';
const priorRun=session=>{const {runs,comparison,...value}=session;return structuredClone(value);};
export function validatePerformanceHistory(history) {
  if(!Array.isArray(history) || history.length>10 || Buffer.byteLength(JSON.stringify(history))>8*1024*1024) throw new Error('Saved performance checks exceed the storage limit.');
  for(const item of history) if(!item || item.kind!=='performance' || item.schemaVersion!==1 || !/^[a-zA-Z0-9-]{1,80}$/.test(item.id) || !Number.isFinite(Date.parse(item.collectedAt)) || !Array.isArray(item.diagnostics) || !Array.isArray(item.actions) || !Array.isArray(item.runs) || item.runs.length>3 || !item.device || typeof item.device.name!=='string') throw new Error('Saved performance checks could not be validated. Existing data is preserved.');
  for(const item of history) for(const run of [item,...item.runs]) {
    if(!run || run.symptom!==undefined && !['yes','no','unknown'].includes(run.symptom) ||
        run.preset!==undefined && !validPerformanceSample(run,run.preset) ||
        [run.cpu?.samples,run.memory?.samples,run.storage?.activitySamples].some(rows=>
          rows!==undefined && (!Array.isArray(rows) || rows.length>60))) {
      throw new Error('Saved performance samples failed validation. Existing data is preserved.');
    }
  }
  return history;
}
export function createPerformanceService({executable,tempRoot,onProgress=()=>{},onLog,confirmCleanup,openAction,runner=runNative,loadHistory=async()=>[],saveHistory=async x=>x,now=()=>Date.now()}) {
  const sessions=new Map(),previews=new Map();let controller;
  const remember=session=>{sessions.set(session.id,session);if(sessions.size>20)sessions.delete(sessions.keys().next().value);return session;};
  async function exclusive(work) {
    if(controller) throw new Error('Wait for the current performance operation to finish.');
    controller=new AbortController();try{return await work(controller.signal);}finally{controller=undefined;}
  }
  const native=(request,signal)=>runner(executable,request,{signal,onProgress,onLog});
  const sessionFor=id=>{const value=sessions.get(id);if(!value)throw new Error('Open a performance check first.');return value;};
  const log=(session,operation,outcome)=>{session.actions.push({at:new Date(now()).toISOString(),operation,outcome});session.actions=session.actions.slice(-100);};
  return {
    get busy(){return Boolean(controller);},
    cancel(){if(!controller)return {accepted:false};controller.abort();return {accepted:true};},
    async scan(request) {
      validatePerformanceScan(request);
      return exclusive(async signal=>{
        const previous=request.sessionId?sessionFor(request.sessionId):undefined;
        const evidence=await native({operation:'performance.collect',preset:request.preset ?? 'quick'},signal);
        const analyzed=analyzePerformance(evidence);
        const session={...analyzed,id:previous?.id || randomUUID(),kind:'performance',schemaVersion:1,mode:'live',actions:structuredClone(previous?.actions || []),runs:[...(previous?.runs || []),...(previous?[priorRun(previous)]:[])].slice(-3)};
        session.symptom='unknown';
        session.comparison=comparePerformance(session,previous);
        return remember(session);
      });
    },
    async recordSymptom(request) {
      validatePerformanceSymptom(request);
      return exclusive(async()=>{
        const session=sessionFor(request.sessionId);
        session.symptom=request.symptom;
        session.symptomRecordedAt=new Date(now()).toISOString();
        return session;
      });
    },
    async action(request) {
      validatePerformanceAction(request);
      return exclusive(async signal=>{
        const session=sessionFor(request.sessionId),operation=request.operation;
        if(operation==='temp.preview') {
          const preview=await native({operation},signal);
          if(preview.cancelled || preview.error) return {session,result:{...preview,files:[],previewId:null}};
          validateCleanupManifest(preview,tempRoot);
          for(const [id,item] of previews) if(now()-item.createdAt>5*60000) previews.delete(id);
          const previewId=randomUUID();previews.set(previewId,{sessionId:session.id,createdAt:now(),manifest:structuredClone(preview)});
          if(previews.size>10)previews.delete(previews.keys().next().value);
          return {session,result:{...preview,previewId,files:preview.files.map((file,index)=>({id:index,path:file.path,size:file.size})),expiresInSeconds:300}};
        }
        try {
          let result;
          if(operation==='temp.clean') {
            const preview=previews.get(request.previewId);
            if(!preview || preview.sessionId!==session.id || now()-preview.createdAt>5*60000) throw new Error('This preview expired. Review a fresh cleanup preview.');
            validateCleanupManifest(preview.manifest,tempRoot);
            if(!preview.manifest.files.length) throw new Error('This preview contains no eligible files.');
            const approved=await confirmCleanup({count:preview.manifest.files.length,bytes:preview.manifest.eligibleBytes});
            if(!approved || signal.aborted) {result={cancelled:true,deletedFiles:0,deletedBytes:0,note:'Cleanup cancelled before deletion.'};}
            else {
              if(now()-preview.createdAt>5*60000) throw new Error('This preview expired during confirmation. Review it again.');
              previews.delete(request.previewId);
              result=await native({operation,candidates:preview.manifest.files},signal);
            }
          } else if(operation==='restart.guide') result={status:'guidance',checklist:['Save open work and confirm backups or long-running tasks.','Confirm update or servicing restart indicators with Windows Update.','Coordinate a suitable restart with the user or support policy.','Restart manually when ready, then run Check Again. EventTrail never schedules or performs a restart.']};
          else {await openAction(operation);result={status:'opened',note:'Windows tool opened. EventTrail did not change startup entries, updates, processes or restart settings.'};}
          log(session,operation,result);return {session,result};
        } catch(error) {log(session,operation,{status:'failed',message:error.message});return {session,result:{status:'failed',message:error.message}};}
      });
    },
    async history(){return validatePerformanceHistory(await loadHistory());},
    async open(id){if(typeof id!=='string')throw new Error('Choose a saved performance check.');const session=(await this.history()).find(s=>s.id===id);if(!session)throw new Error('Saved performance check not found.');return remember(structuredClone(session));},
    async save(id){const session=sessionFor(id);const history=await this.history();const next=[structuredClone(session),...history.filter(s=>s.id!==id)].slice(0,10);validatePerformanceHistory(next);await saveHistory(next);return next;}
  };
}
