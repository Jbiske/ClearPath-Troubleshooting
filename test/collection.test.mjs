import test from 'node:test';
import assert from 'node:assert/strict';
import { collectInvestigation } from '../lib/collect-investigation.mjs';
import { selectModules, validateRequest } from '../lib/modules.mjs';
import { createInvestigation, recordAction } from '../lib/investigation.mjs';
import { demo } from '../lib/demo.mjs';
const request={mode:'targeted',problemDescription:'Outlook crashes and Wi-Fi disconnects',hours:24};
const result=(moduleId,events=[])=>({moduleId,device:{name:'TEST',os:'Windows'},events,coverage:[{name:moduleId,status:'read',count:events.length}],snapshots:[]});
test('deterministic module planning supports keywords, fallback, overrides, and general scans',()=>{
  assert.deepEqual(selectModules(request).categories,['applications','networking']);
  assert.deepEqual(selectModules({...request,problemDescription:'KB123 update failed'}).categories,['windows-update']);
  assert.equal(selectModules({...request,problemDescription:'something is wrong'}).method,'fallback');
  assert.deepEqual(selectModules({...request,categories:['networking']}).categories,['networking']);
  assert.equal(selectModules({...request,mode:'general',problemDescription:''}).categories.length,4);
  assert.throws(()=>validateRequest({...request,problemDescription:''}));assert.throws(()=>validateRequest({...request,categories:['arbitrary.ps1']}));
});
test('one failed module does not discard completed evidence or stop later modules',async()=>{
  const progress=[];
  const session=await collectInvestigation('unused',{...request,categories:['applications','windows-update','networking']},{onProgress:p=>progress.push(p),runner:async(_dir,module)=>{if(module.id==='windows-update')throw Object.assign(new Error('timed out'),{killed:true});return result(module.id);}});
  assert.equal(session.status,'partial');assert.equal(session.moduleProgress[2].status,'completed');assert.equal(session.collectionCoverage[1].error.code,'module-timeout');assert.equal(progress.at(-1).done,true);
});
test('module-specific progress comes from collection, not a simulated percentage',async()=>{
  const progress=[];const session=await collectInvestigation('unused',request,{onProgress:p=>progress.push(p),runner:async(_dir,module)=>result(module.id)});
  assert.deepEqual(progress.filter(p=>p.moduleId).map(p=>`${p.moduleId}:${p.status}`),['applications:running','applications:completed','networking:running','networking:completed']);assert.equal(session.status,'completed');assert.ok(progress.every(p=>!('percentage' in p)));
});
test('cancellation stops scheduling modules and retains prior module evidence',async()=>{
  const controller=new AbortController();let calls=0;
  const session=await collectInvestigation('unused',{...request,categories:['applications','windows-update','networking']},{signal:controller.signal,runner:async(_dir,module)=>{calls++;if(calls===2){controller.abort();throw Object.assign(new Error('cancel'),{name:'AbortError'});}return result(module.id,[{id:1000,provider:'Application Error',log:'Application',level:2,recordId:1,time:'2026-10-11T12:00:00Z',data:{AppName:'Outlook.exe'},message:'crash'}]);}});
  assert.equal(calls,2);assert.equal(session.status,'cancelled');assert.equal(session.events.length,1);assert.equal(session.moduleProgress[2].status,'cancelled');assert.ok(session.summary.unknowns.some(u=>u.includes('cancelled')));
});
test('already cancelled collection runs no commands',async()=>{
  const controller=new AbortController();controller.abort();const session=await collectInvestigation('unused',request,{signal:controller.signal,runner:()=>{throw new Error('must not run');}});assert.equal(session.status,'cancelled');assert.equal(session.events.length,0);
});
test('unavailable sources mark a module partial even when the command succeeds',async()=>{
  const session=await collectInvestigation('unused',{...request,categories:['networking']},{runner:async()=>({...result('networking'),coverage:[{name:'Wireless',status:'unavailable',error:{message:'Permission denied'}}]})});assert.equal(session.status,'failed');assert.equal(session.moduleProgress[0].status,'partial');assert.ok(session.summary.unknowns.some(u=>u.includes('Permission denied')));
});
test('all-partial sources retain a partial result when some evidence was collected',async()=>{
  const event={id:1000,provider:'Application Error',log:'Application',level:2,recordId:1,time:'2026-10-11T12:00:00Z',data:{AppName:'Outlook.exe'},message:'crash'};
  const session=await collectInvestigation('unused',{...request,categories:['applications']},{runner:async()=>({...result('applications',[event]),coverage:[{name:'Application warnings',status:'partial',count:1,error:{code:'source-timeout',message:'Source time budget reached.'}}]})});
  assert.equal(session.status,'partial'); assert.equal(session.events.length,1); assert.equal(session.collectionState.noDiagnosticEvidence,false);
  assert.equal(session.findings[0].component,'Outlook.exe'); assert.ok(session.summary.unknowns.some(item=>item.includes('Source time budget')));
});
test('malformed collector output is represented as an informative module error',async()=>{
  const session=await collectInvestigation('unused',{...request,categories:['applications']},{runner:async()=>{throw new SyntaxError('invalid JSON');}});assert.equal(session.status,'failed');assert.equal(session.collectionCoverage[0].error.code,'invalid-output');
});
test('sessions retain description, absolute time window, selected categories, prior runs, and manual notes',()=>{
  const previous=demo(request);const f=previous.findings[0];recordAction(previous,{type:'review',findingId:f.id});recordAction(previous,{type:'step',findingId:f.id,step:0,checked:true});
  const next=createInvestigation(request,previous,'2026-10-11T14:00:00Z');assert.equal(next.id,previous.id);assert.equal(next.problemDescription,request.problemDescription);assert.equal(next.timeWindow.start,'2026-10-10T14:00:00.000Z');assert.equal(next.runs.length,1);assert.ok(next.history.some(h=>h.kind==='review'));assert.ok(next.notes.reviewed.includes(f.id));assert.throws(()=>recordAction(previous,{type:'step',findingId:f.id,step:999,checked:true}));
});

test('sample reruns retain sample evidence and compare without becoming device collections',()=>{
  const previous=demo(request);
  const next=demo({...request,sessionId:previous.id},previous);
  assert.equal(next.mode,'demo');
  assert.equal(next.id,previous.id);
  assert.equal(next.runs.length,1);
  assert.equal(next.runs[0].mode,'demo');
  assert.deepEqual(next.runs[0].events,previous.events);
  assert.equal(next.comparison.available,true);
});

test('historical sample incident collection respects both absolute bounds',()=>{
  const incidentTime=new Date(Date.now()-3*3600000).toISOString();
  const sample=demo({...request,incidentTime,incidentWindowMinutes:30});
  assert.equal(sample.mode,'demo');
  assert.equal(sample.events.length,0);
});
