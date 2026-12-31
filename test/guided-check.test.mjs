import test from 'node:test';
import assert from 'node:assert/strict';
import {demo} from '../lib/demo.mjs';
import {createInvestigation,recordAction} from '../lib/investigation.mjs';
import {validateSavedScans} from '../lib/desktop-policy.mjs';
import {CHECKS,initialAssessment,assessTrends} from '../lib/guidance.mjs';
import {runGuidedCheck} from '../lib/guided-check.mjs';
import {performanceFixture} from '../lib/performance-fixture.mjs';
import {performanceTrends} from '../lib/performance-analysis.mjs';
import {buildReport,buildShareReport} from '../public/report.js';
import {EVENT_SOURCES} from '../lib/collector-runner.mjs';

const general={mode:'general',profileId:'general',problemDescription:'',hours:24};
const fixture=()=>({...demo(general),mode:'live'});
const req=(s,checkId,input={},finding)=>({sessionId:s.id,version:1,checkId,input,...(finding?{findingId:finding.id}:{})});
const deps=s=>({collectors:{directory:'unused'},status:async()=>({deviceName:s.device.name}),
  native:async(_exe,{preset})=>performanceFixture({preset}),
  events:async(_dir,m,bounds)=>{
    assert.equal(Date.parse(bounds.end)-Date.parse(bounds.start),86400000);
    return {events:s.events.filter(e=>e.moduleId===m.id),coverage:EVENT_SOURCES[m.id].map(name=>({name,status:'read',count:1})),snapshots:[]};
  },health:async()=>({coverage:s.collectionCoverage,snapshots:s.snapshots})});
const execute=async(s,id,input={},f,d={})=>(await runGuidedCheck(s,req(s,id,input,f),{...deps(s),...d})).result;
test('versioned catalogue defines bounded read-only operations and rejects forged inputs before invoking collectors',async()=>{
  assert.equal(CHECKS.length,new Set(CHECKS.map(c=>c.id)).size);
  for(const c of CHECKS) {
    for(const k of ['name','description','input','duration','sources','profiles','permissions','limits','interpretation','schema','limitations'])assert.ok(c[k].length,k);
    assert.equal(c.changesSystem,false);assert.equal(c.version,1);
  }
  const s=fixture();
  const request=req(s,'system.storage');
  let calls=0;
  for(const patch of [{checkId:'shell.run'},{input:{path:'a'}},{version:2},{sessionId:3},{findingId:'missing'},
    {checkId:'app.reports'},{checkId:'network.tcp',input:{host:'fixture.invalid',port:'443'}},{extra:1},
    {checkId:'performance.sample',input:{preset:'continuous'}}]) {
    await assert.rejects(runGuidedCheck(s,{...request,...patch},{...deps(s),status:()=>calls++}),{code:'INVALID_INPUT'});
  }
  await assert.rejects(runGuidedCheck({...s,mode:'demo'},request,deps(s)),/live/);
  assert.equal(calls,0);
});
test('memory and CPU sustained pressure gains support when reproduced, contrary evidence and earlier answers survive reruns',async()=>{
  const s=fixture(),f=s.findings[0];
  const row=await execute(s,'performance.sample',{preset:'standard'},f);
  assert.equal(row.evidence.trends.cpu.count,30);
  assert.equal(row.evidence.trends.memory.sustained,true);
  assert.equal(row.assessments[0].strength,'moderate');
  assert.ok(row.eventKeys.length);
  const note=value=>recordAction(s,{type:'check-symptom',checkRunId:row.id,symptom:value});
  note('no');note('yes');
  const result=row.symptoms.at(-1).assessments;
  assert.equal(result.find(a=>a.lead.startsWith('Memory')).strength,'strong');
  assert.equal(result.find(a=>a.lead.startsWith('CPU')).strength,'moderate');
  assert.equal(result.find(a=>a.lead.startsWith('Storage')).strength,'contrary');
  assert.equal(row.symptoms[0].value,'no');
  assert.equal(s.caseStatus,'new');
  assert.throws(()=>note('resolved'));
  recordAction(s,{type:'action',text:'Closed the fixture workload.'});
  const second=await execute(s,'performance.sample',{preset:'quick'},f,{native:async()=>performanceFixture({preset:'quick',followUp:true})});
  assert.equal(second.evidence.trends.cpu.sustained,false);
  assert.equal(s.guidedChecks.length,2);
  assert.equal(row.evidence.trends.cpu.sustained,true);
  const rerun=createInvestigation({...general,sessionId:s.id},s);
  assert.deepEqual(rerun.guidedChecks,s.guidedChecks);
  assert.equal(rerun.runs[0].guidedChecks,undefined);
  assert.equal(rerun.caseNotes[0].type,'action');
  assert.ok(buildReport(s).includes('example-app'));
  assert.doesNotMatch(buildShareReport(s),/example-app|beforeBytes|deltaBytes/);
  validateSavedScans([JSON.parse(JSON.stringify(s))]);
  delete s.guidedChecks;
  validateSavedScans([s]);
});
test('incomplete or unavailable performance samples cannot become a normal reading',()=>{
  const raw=performanceFixture({preset:'quick'});
  raw.memory.samples.length=1;raw.cpu.available=false;
  const rows=assessTrends(performanceTrends(raw),'yes');
  for(const r of rows.filter(r=>!r.lead.startsWith('Storage')))assert.equal(r.strength,'insufficient');
});
test('low capacity is distinct from missing disk wear, unsupported batteries and denied sources',async()=>{
  const s=fixture();
  const volume=s.snapshots.find(x=>x.name==='Storage space');
  volume.details=[{Drive:'T:',SizeBytes:100000,FreeBytes:2000}];
  const denied=s.collectionCoverage.find(x=>x.name==='Storage health');
  Object.assign(denied,{status:'unavailable',count:0,error:{code:'permission-denied',message:'Access denied.'}});
  s.snapshots.find(x=>x.name==='Battery health').details=[{State:'not-present'}];
  const row=await execute(s,'system.storage');
  assert.equal(row.status,'partial');
  assert.equal(row.evidence.volumes[0].freePercent,2);
  assert.equal(row.evidence.batteries[0].State,'not-present');
  assert.equal(row.evidence.disks.length,0);
  assert.equal(row.assessments[0].strength,'moderate');
  assert.ok(row.coverage.some(x=>x.error?.code==='permission-denied'));
});
test('dedicated stopped service fixture preserves named dependencies without inferring root cause',async()=>{
  const s=fixture(),f=s.findings.find(x=>x.failureType==='service-failure');
  f.structured.serviceName='ExampleSync';
  s.snapshots.find(x=>x.name==='Service status').details[0].State='Stopped';
  const row=await execute(s,'system.services',{},f);
  assert.equal(row.assessments[0].strength,'limited');
  assert.equal(row.evidence.services[0].dependencies[0].name,'ExampleTransport');
  assert.equal(row.evidence.services[0].Name,'ExampleSync');
  assert.equal(initialAssessment(f).strength,'contrary');
});
test('application matches are metadata only and registration receives only the selected executable',async()=>{
  const s=fixture(),f=s.findings.find(x=>x.failureType==='app-crash');
  const row=await execute(s,'app.reports',{},f,{events:async()=>({events:s.events,coverage:[{name:EVENT_SOURCES.applications[0],status:'read',count:s.events.length}]})});
  assert.ok(row.evidence.records.length>0);
  assert.ok(row.evidence.records.every(e=>!e.message && !e.data && !e.xml));
  const reg=await execute(s,'app.registration',{},f,{registration:async(_dir,target)=>{
    assert.equal(target,'Outlook.exe');
    return {status:'read',evidence:{outcome:'no-match',entries:[]},facts:[],interpretation:'No registration matched.'};
  }});
  assert.equal(reg.assessments[0].strength,'insufficient');
});
test('a later success requires the same identity and revision and no subsequent failure',async()=>{
  const s=fixture(),f=s.findings.find(x=>x.failureType==='update-installation');
  const [fail,ok]=f.evidence;
  const run=events=>execute(s,'update.history',{},f,{events:async()=>({events,coverage:[{name:EVENT_SOURCES['windows-update'][0],status:'read',count:events.length}]})});
  assert.equal((await run([ok])).assessments[0].strength,'contrary');
  assert.equal((await run([{...ok,data:{...ok.data,updateRevisionNumber:'2'}}])).assessments[0].strength,'insufficient');
  const again={...fail,time:new Date(Date.parse(ok.time)+2000).toISOString(),recordId:9001};
  assert.equal((await run([ok,again])).assessments[0].strength,'moderate');
  f.evidence[0].structured.updateRevision='';
  assert.equal((await run([ok])).assessments[0].strength,'insufficient');
});
test('explicit destination confirmation is mandatory and redacted summary omits destination details',async()=>{
  const s=fixture(),input={host:'private-test.invalid',port:64327};
  let called=0;
  const network=async()=>{called++;return {status:'read',facts:['Refused private-test.invalid'],interpretation:'TCP connection refused.',
    evidence:{...input,stage:'tcp',outcome:'tcp-refused'}};};
  assert.equal(await execute(s,'network.tcp',input,null,{network}),null);
  assert.equal(called,0);
  const row=await execute(s,'network.tcp',input,null,{network,confirm:async(c,target)=>c.id==='network.tcp' && target.host===input.host && target.port===input.port});
  assert.equal(called,1);assert.equal(row.assessments[0].strength,'moderate');
  assert.match(buildReport(s),/private-test.invalid/);
  assert.doesNotMatch(buildShareReport(s),/private-test.invalid|64327/);
  assert.match(buildShareReport(s),/Check one TCP connection/);
});
test('local adapter and stability checks preserve partial context and do not invoke network probes',async()=>{
  const s=fixture();
  const config=await execute(s,'network.config',{},null,{events:async()=>({coverage:s.collectionCoverage,snapshots:s.snapshots})});
  assert.ok(config.evidence.adapters.length);
  const row=await execute(s,'system.stability',{},null,{events:async()=>({coverage:[{name:EVENT_SOURCES.system[0],count:100,status:'read',capped:true}],events:s.events})});
  assert.equal(row.status,'partial');
  assert.ok(row.evidence.records.some(x=>x.failureType==='unexpected-shutdown'));
});
test('collector absence, incompatible version, device mismatch, cancellation and caps remain explicit',async()=>{
  const s=fixture();
  for(const code of ['ENOENT','EACCES','ETIMEDOUT']) {
    const row=await execute(s,'system.storage',{},null,{status:async()=>{throw Object.assign(new Error('private-path'),{code});}});
    assert.equal(row.status,'error');assert.doesNotMatch(JSON.stringify(row),/private-path/);
    assert.equal(row.coverage[0].error.code,({ENOENT:'collector-missing',EACCES:'collector-access-denied',ETIMEDOUT:'module-timeout'})[code]);
  }
  assert.equal((await execute(s,'system.storage',{},null,{version:'incompatible'})).coverage[0].error.code,'protocol-mismatch');
  assert.equal((await execute(s,'system.storage',{},null,{status:async()=>({deviceName:'other'})})).coverage[0].error.code,'different-device');
  const row=await execute(s,'system.storage',{},null,{signal:AbortSignal.abort()});
  assert.equal(row.status,'cancelled');
  assert.equal(row.assessments[0].strength,'insufficient');
  s.guidedChecks=Array.from({length:40},(_,i)=>({...row,id:String(i)}));
  validateSavedScans([s]);
  await assert.rejects(execute(s,'system.storage'),/40 checks/);
  s.guidedChecks[0].version=99;
  assert.throws(()=>validateSavedScans([s]),/guided/);
});

test('partially completed cancellation retains measured intervals without claiming sustained elevation',async()=>{
  const s=fixture();
  const raw=performanceFixture({preset:'standard'});
  for(const samples of [raw.memory.samples,raw.cpu.samples,raw.storage.activitySamples])samples.splice(2);
  raw.cancelled=true;
  const row=await execute(s,'performance.sample',{preset:'standard'},null,{native:async()=>raw});
  assert.equal(row.status,'cancelled');
  assert.equal(row.evidence.trends.memory.count,2);
  assert.ok(row.assessments.every(a=>a.strength==='insufficient'));
  assert.ok(row.facts.some(v=>v.includes('incomplete')));
});
