import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { performanceFixture } from '../lib/performance-fixture.mjs';
import { analyzePerformance,comparePerformance,memoryUsed,diskFree } from '../lib/performance-analysis.mjs';
import { validatePerformanceAction,validatePerformanceScan,cleanupPathAllowed,validateCleanupManifest } from '../lib/performance-policy.mjs';
import { createPerformanceService,validatePerformanceHistory } from '../lib/performance-service.mjs';
import { buildPerformanceReport } from '../public/performance-report.js';
import { buildPerformance } from '../scripts/build-collector.mjs';
import { runNative } from '../lib/native-runner.mjs';
const root='C:\\Users\\sample-user\\AppData\\Local\\Temp';
const manifest=()=>({root,files:[{path:root+'\\example.tmp',identity:'000000010000000200000003',size:100,modifiedTicks:'639000000000000000',createdTicks:'639000000000000000'}],eligibleBytes:100,minimumAgeDays:7});
const card=(data,id)=>analyzePerformance(data).diagnostics.find(d=>d.id===id);
test('memory and disk calculations reject missing, impossible and nonnumeric readings',()=>{
  assert.equal(memoryUsed(100,10),90);assert.equal(diskFree(100,8),8);
  for(const value of [null,undefined,NaN,-1,'100',0])assert.equal(memoryUsed(value,10),null);
  assert.equal(memoryUsed(100,101),null);assert.equal(diskFree(100,101),null);
});
test('CPU rules require actual sustained samples and normalize configurable thresholds',()=>{
  const data=performanceFixture();assert.equal(card(data,'cpu').status,'investigate');
  data.cpu.samples=[{percent:99}];assert.equal(card(data,'cpu').status,'unavailable');
  data.cpu.samples=[{percent:99},{percent:10},{percent:10},{percent:10}];assert.equal(card(data,'cpu').status,'healthy');
  assert.throws(()=>analyzePerformance(data,{minimumSamples:1}));assert.throws(()=>analyzePerformance(data,{cpuPercent:'85'}));
});
test('capacity and memory thresholds are strict and independent from disk performance',()=>{
  const data=performanceFixture();assert.equal(card(data,'capacity').status,'attention');assert.equal(card(data,'memory').status,'investigate');assert.equal(card(data,'activity').status,'healthy');
  data.storage.freeBytes=data.storage.totalBytes*0.1;assert.equal(card(data,'capacity').status,'healthy');
  data.storage.activitySamples=[];assert.equal(card(data,'activity').status,'unavailable');
});
test('disk investigation requires supported sustained activity and queue samples',()=>{
  const data=performanceFixture();data.storage.activitySamples=Array.from({length:4},()=>({busyPercent:98,queueLength:4}));
  assert.equal(card(data,'activity').status,'investigate');data.storage.activitySamples.forEach(s=>s.queueLength=null);assert.equal(card(data,'activity').status,'attention');
});
test('long uptime, normal updates and temp volume never imply a bottleneck or invented SMART health',()=>{
  const data=performanceFixture();data.updates.events=[{eventId:19}];data.health.disks=[{HealthStatus:5}];
  assert.equal(card(data,'uptime').status,'healthy');assert.match(card(data,'uptime').explanation,/alone does not/);
  assert.equal(card(data,'updates').status,'healthy');assert.equal(card(data,'temp').status,'healthy');assert.equal(card(data,'health').status,'unavailable');
});
test('permission failures qualify retained readings and never certify missing sources',()=>{
  const data=performanceFixture();
  const denied='Windows denied access with the current permissions. No elevation was requested.';
  data.updates={available:false,error:denied};
  data.startup.errors=['Run key: '+denied];
  data.storage.activitySamples=[];
  data.storage.activityErrors=[denied];
  data.restart.errors=[denied];
  for(const id of ['updates','startup','activity']) {
    assert.equal(card(data,id).status,'unavailable');
    assert.match(card(data,id).explanation,/denied access/);
  }
  assert.doesNotMatch(card(data,'updates').explanation,/No failed/);
  assert.match(card(data,'startup').reading,/1 common startup/);
  assert.equal(card(data,'capacity').status,'attention');
  assert.equal(card(data,'restart').status,'attention');
  assert.match(card(data,'restart').explanation,/denied access/);
});
test('incomplete performance sources preserve warnings and avoid healthy conclusions',()=>{
  const data=performanceFixture();
  data.updates.capped=true;
  data.health.disks.push({HealthStatus:5});
  data.temp.cancelled=true;
  data.startup.capped=true;
  assert.equal(card(data,'updates').status,'attention');
  data.updates.events=[{eventId:19}];
  assert.equal(card(data,'updates').status,'unavailable');
  assert.match(card(data,'updates').reading,/1 successful/);
  assert.match(card(data,'updates').explanation,/limit/);
  assert.equal(card(data,'health').status,'unavailable');
  data.health.disks[0].HealthStatus=2;
  assert.equal(card(data,'health').status,'investigate');
  assert.equal(card(data,'temp').status,'unavailable');
  assert.equal(card(data,'temp').measurement,null);
  assert.equal(card(data,'startup').status,'unavailable');
});
test('pending file renames remain weaker context than servicing reboot indicators',()=>{
  const data=performanceFixture();data.restart.state='possible';assert.match(card(data,'restart').explanation,/do not by themselves prove/);
  data.restart.state='unavailable';assert.equal(card(data,'restart').status,'unavailable');
  data.restart.state='detected';assert.match(card(data,'restart').reading,/pending restart/);
});
test('diagnostic ranking leads with investigation before attention and unknown readings',()=>{
  const data=performanceFixture();data.health.available=false;const report=analyzePerformance(data);
  assert.equal(report.diagnostics[0].status,'investigate');
  const statuses=report.diagnostics.map(d=>d.status);assert.ok(statuses.indexOf('attention')<statuses.indexOf('unavailable'));
  for(const key of ['cpu','memory','storage','health','startup','updates'])data[key]={available:false};
  assert.match(analyzePerformance(data).summary,/does not certify|not a root cause/);assert.throws(()=>analyzePerformance({}));
});
test('comparisons reject different devices and retain qualifications for follow-up readings',()=>{
  const first={...analyzePerformance(performanceFixture()),mode:'live'},second={...analyzePerformance(performanceFixture({followUp:true})),mode:'live'};
  assert.equal(comparePerformance(second,first).available,true);assert.match(comparePerformance(second,first).reason,/does not establish/);
  assert.equal(comparePerformance({...second,device:{name:'OTHER'}},first).available,false);
});
test('action and scan arguments reject arbitrary execution, paths and unknown keys',()=>{
  for(const operation of ['exec','delete','powershell','process.kill','ms-settings:privacy'])assert.throws(()=>validatePerformanceAction({operation,sessionId:'sample'}));
  assert.throws(()=>validatePerformanceAction({operation:'startup.open',sessionId:'sample',command:'cmd.exe'}));
  assert.throws(()=>validatePerformanceAction({operation:'temp.clean',sessionId:'sample',files:['C:\\Windows\\x.tmp']}));
  assert.throws(()=>validatePerformanceScan({hours:10}));assert.deepEqual(validatePerformanceScan({}),{});
});
test('cleanup policy rejects traversal, root-prefix collisions, streams, devices and protected types',()=>{
  assert.ok(cleanupPathAllowed(root,root+'\\old.tmp'));
  for(const value of [root+'\\..\\old.tmp',root+'-other\\old.tmp',root+'\\file.tmp:stream','\\\\?\\C:\\Temp\\old.tmp','C:\\Windows\\old.tmp',root+'\\a\\..\\old.tmp',root+'\\file.exe',root+'\\a.\\old.tmp',root+'\\a \\old.tmp'])assert.equal(cleanupPathAllowed(root,value),false,value);
  assert.equal(validateCleanupManifest(manifest(),root).files.length,1);
  const invalid=manifest();invalid.files[0].modifiedTicks=639000000000000000;assert.throws(()=>validateCleanupManifest(invalid,root));
});
test('confirmation uses only exact, safe cleanup totals and the approved minimum age',()=>{
  for(const eligibleBytes of [undefined,0,101,'100',Infinity]) {
    assert.throws(()=>validateCleanupManifest({...manifest(),eligibleBytes},root),/total/);
  }
  assert.throws(()=>validateCleanupManifest({...manifest(),minimumAgeDays:1},root),/age/);
  const duplicate=manifest();
  duplicate.files.push({...duplicate.files[0],path:duplicate.files[0].path.toUpperCase()});
  duplicate.eligibleBytes=200;
  assert.throws(()=>validateCleanupManifest(duplicate,root),/candidate/);
  const tooLarge=manifest();
  tooLarge.files.push({...tooLarge.files[0],path:root+'\\more.tmp',size:Number.MAX_SAFE_INTEGER});
  tooLarge.eligibleBytes=Number.MAX_SAFE_INTEGER+100;
  assert.throws(()=>validateCleanupManifest(tooLarge,root),/total/);
});
test('cleanup uses an authoritative expiring manifest and native confirmation before execution',async()=>{
  const calls=[];let confirm=false,time=0;
  const service=createPerformanceService({executable:'unused',tempRoot:root,now:()=>time,confirmCleanup:async()=>confirm,openAction:async()=>{},runner:async(_exe,request)=>{calls.push(request);return request.operation==='performance.collect'?performanceFixture():request.operation==='temp.preview'?manifest():{deletedFiles:1,deletedBytes:100,skippedFiles:0};}});
  const session=await service.scan({});const preview=await service.action({operation:'temp.preview',sessionId:session.id});
  assert.equal(preview.result.files[0].identity,undefined);
  let cleaned=await service.action({operation:'temp.clean',sessionId:session.id,previewId:preview.result.previewId});assert.equal(cleaned.result.cancelled,true);assert.equal(calls.filter(c=>c.operation==='temp.clean').length,0);
  confirm=true;cleaned=await service.action({operation:'temp.clean',sessionId:session.id,previewId:preview.result.previewId});assert.equal(cleaned.result.deletedFiles,1);assert.deepEqual(calls.at(-1).candidates,manifest().files);
  cleaned=await service.action({operation:'temp.clean',sessionId:session.id,previewId:preview.result.previewId});assert.equal(cleaned.result.status,'failed');
  const next=await service.action({operation:'temp.preview',sessionId:session.id});time=301000;cleaned=await service.action({operation:'temp.clean',sessionId:session.id,previewId:next.result.previewId});assert.match(cleaned.result.message,/expired/);
});
test('permission failures, cancelled actions and follow-up history remain reviewable',async()=>{
  let history=[];const service=createPerformanceService({executable:'unused',tempRoot:root,confirmCleanup:async()=>false,openAction:async()=>{throw Error('Permission required');},loadHistory:async()=>history,saveHistory:async next=>{history=next;},runner:async()=>performanceFixture()});
  let session=await service.scan({});const response=await service.action({operation:'startup.open',sessionId:session.id});assert.equal(response.result.status,'failed');assert.equal(response.session.actions.length,1);
  session=await service.scan({sessionId:session.id});assert.equal(session.runs.length,1);assert.equal(session.actions.length,1);
  await service.save(session.id);assert.equal(validatePerformanceHistory(history).length,1);assert.equal((await service.open(session.id)).id,session.id);
});
test('cancellation and job serialization do not dispatch a second native operation',async()=>{
  let resolveScan;const service=createPerformanceService({executable:'unused',tempRoot:root,runner:async(_exe,_request,{signal})=>new Promise(resolve=>{resolveScan=resolve;signal.addEventListener('abort',()=>resolve({...performanceFixture(),cancelled:true}));})});
  const scan=service.scan({});await assert.rejects(service.scan({}),/current performance operation/);assert.equal(service.cancel().accepted,true);assert.equal((await scan).cancelled,true);assert.equal(service.busy,false);
});
test('performance reporting preserves actions and comparisons and redacts identity and paths',()=>{
  const data={...analyzePerformance(performanceFixture()),actions:[{operation:'temp.clean',outcome:{status:'failed',message:root+'\\sample.log'}}],runs:[],mode:'live'};
  data.comparison=comparePerformance(data,{...data,collectedAt:'2026-12-12T15:00:00Z'});
  const summary=buildPerformanceReport(data);assert.doesNotMatch(summary,/PERF-SAMPLE|sample-user|AppData/);assert.match(summary,/temp.clean/);assert.match(summary,/Follow-up measurements/);
  assert.match(buildPerformanceReport(data,{full:true}),/PERF-SAMPLE/);
});
test('performance IPC remains narrow and inherits existing main-frame sender validation',async()=>{
  const preload=await readFile(new URL('../desktop/preload.cjs',import.meta.url),'utf8'),main=await readFile(new URL('../desktop/main.mjs',import.meta.url),'utf8');
  assert.match(preload,/performanceAction: request => ipcRenderer.invoke\('clearpath:performance-action',request\)/);
  assert.doesNotMatch(preload,/executeShell|deleteFile|killProcess|openExecutable/);
  assert.match(main,/event.senderFrame !== win.webContents.mainFrame/);assert.match(main,/event.senderFrame.url !== entryUrl/);
});
test('native Windows collector contracts, cleanup safety and CPU calculations',{skip:process.platform!=='win32'},async()=>{
  const executable=await buildPerformance({tests:true});
  const run=()=>promisify(execFile)(executable,[],{windowsHide:true,timeout:30000});let execution;
  try { execution=await run(); } catch(error) { if(error.code!=='UNKNOWN')throw error;await new Promise(resolve=>setTimeout(resolve,300));execution=await run(); }
  const result=JSON.parse(execution.stdout.trim());assert.equal(result.failed,0,JSON.stringify(result));assert.ok(result.passed>=12);
});
test('native cancellation returns a partial observation without running cleanup',{skip:process.platform!=='win32'},async()=>{
  const executable=await buildPerformance();const controller=new AbortController();const operation=runNative(executable,{operation:'performance.collect'},{signal:controller.signal});setTimeout(()=>controller.abort(),300);const result=await operation;assert.equal(result.cancelled,true);
});
test('native operation validation rejects unknown and injected arguments',{skip:process.platform!=='win32'},async()=>{
  const executable=await buildPerformance();
  await assert.rejects(runNative(executable,{operation:'exec',command:'echo unsafe'}),/Unexpected operation argument|Unsupported operation/);
  await assert.rejects(runNative(executable,{operation:'temp.clean'}),/manifest is required/);
  await assert.rejects(runNative(executable,{operation:'performance.collect',path:'C:\\Windows'}),/Unexpected operation argument/);
  for(const preset of [null,60,'continuous','STANDARD']) {
    await assert.rejects(runNative(executable,{operation:'performance.collect',preset}),/supported sampling preset/);
  }
  await assert.rejects(runNative(executable,{operation:'temp.preview',preset:'quick'}),/Unexpected operation argument/);
});
