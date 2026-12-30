import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { collectorArguments, parseCollectorResult, parseHealthResult, runCollector, runHealth, runStatus, runModule, collectionError, EVENT_SOURCES, HEALTH_SOURCES } from '../lib/collector-runner.mjs';
import { collectInvestigation } from '../lib/collect-investigation.mjs';
import { PROTOCOL_VERSION } from '../lib/collector-contract.mjs';

const module = {id:'applications'};
const window = {start:'2026-10-25T12:00:00Z', end:'2026-10-25T13:00:00.000Z'};
const read = (moduleId,name) => ({moduleId,name,status:'read',count:0,capped:false});
const result = {protocolVersion:PROTOCOL_VERSION,moduleId:'applications',device:{name:'FIXTURE',os:'Windows'},events:[],coverage:EVENT_SOURCES.applications.map(name=>read('applications',name)),snapshots:[]};

test('collector arguments allow only known modules and valid absolute UTC bounds', () => {
  assert.deepEqual(collectorArguments(module,window), ['--module','applications','--start-utc','2026-10-25T12:00:00.000Z','--end-utc','2026-10-25T13:00:00.000Z']);
  for (const id of ['applications.ps1','..\\startup.cmd','system;whoami','unknown']) assert.throws(() => collectorArguments({id},window));
  for (const start of ['0000-01-01T00:00:00Z','2026-02-30T12:00:00Z','2026-10-25T12:00:00','2026-10-25T12:00:00Z;whoami',undefined]) assert.throws(() => collectorArguments(module,{...window,start}));
  assert.throws(() => collectorArguments(module,{start:window.end,end:window.start}));
});

test('native collection invokes only the fixed bundled executable without a shell or symptom text', async () => {
  const controller = new AbortController();
  const directory = path.join(os.tmpdir(),'EventTrail fixture','collector');
  let call;
  const actual = await runCollector(directory,{...module,script:'untrusted.ps1'}, {...window,problemDescription:'$(whoami)'}, controller.signal, {platform:'win32', execute:async (file,args,options) => { call = {file,args,options}; return {stdout:JSON.stringify(result)}; }});
  assert.deepEqual(actual,result);
  assert.equal(call.file,path.join(directory,'EventTrail.Collector.exe'));
  assert.equal(call.options.shell,false); assert.equal(call.options.windowsHide,true);
  assert.equal(call.options.signal,controller.signal);
  assert.equal(call.options.timeout,75000); assert.equal(call.options.maxBuffer,24*1024*1024);
  assert.ok(call.args.every(arg => !arg.includes('whoami') && !arg.includes('.ps1')));
});

test('unsupported platform and invalid module fail before any collector process starts', async () => {
  let calls = 0; const execute = async () => { calls++; return {stdout:'{}'}; };
  const directory = path.join(os.tmpdir(),'collector');
  await assert.rejects(runCollector(directory,module,window,undefined,{platform:'linux',execute}),{code:'PLATFORM'});
  await assert.rejects(runCollector(directory,{id:'bad'},window,undefined,{platform:'win32',execute}));
  await assert.rejects(runCollector('relative-path',module,window,undefined,{platform:'win32',execute}));
  assert.equal(calls,0);
});

test('collector protocol preserves valid empty coverage and rejects corrupt or mismatched output', () => {
  assert.deepEqual(parseCollectorResult('\uFEFF'+JSON.stringify(result),'applications'),result);
  for (const value of ['not json','null',JSON.stringify({...result,moduleId:'networking'}),JSON.stringify({...result,coverage:[]}),JSON.stringify({...result,events:{}}),JSON.stringify({...result,device:null})]) {
    assert.throws(() => parseCollectorResult(value,'applications'),{code:'INVALID_COLLECTOR_OUTPUT'});
  }
  assert.throws(()=>parseCollectorResult(JSON.stringify({...result,protocolVersion:2}),'applications'),{code:'PROTOCOL_MISMATCH'});
  const [source,...rest]=result.coverage;
  for (const patch of [
    {protocolVersion:undefined},{coverage:rest},{coverage:[source,source,...rest]},
    {coverage:[{...source,count:1},...rest]},{coverage:[{...source,status:'unavailable'},...rest]},
    {events:[{moduleId:'system',sourceName:source.name}]}
  ]) assert.throws(() => parseCollectorResult(JSON.stringify({...result,...patch}),'applications'), {code:'INVALID_COLLECTOR_OUTPUT'});
});

test('native launch failures distinguish missing helper, security blocks, permission, and protocol errors', () => {
  assert.equal(collectionError({code:'ENOENT',message:'not found'}).code,'collector-missing');
  assert.equal(collectionError({win32Code:1260,message:'Policy restriction'}).code,'collector-blocked');
  assert.equal(collectionError({win32Code:4551,message:'Localized text'}).code,'collector-blocked');
  assert.equal(collectionError({code:'UNKNOWN',message:'An Application Control policy has blocked this file'}).code,'collector-blocked');
  assert.equal(collectionError({code:'UNKNOWN',message:'spawn UNKNOWN'}).code,'collector-failed');
  assert.equal(collectionError({code:'UNKNOWN',message:'Windows cannot verify the digital signature for this file.'}).code,'collector-blocked');
  assert.equal(collectionError({code:'EACCES',message:'denied'}).code,'collector-access-denied');
  assert.equal(collectionError({win32Code:5,message:'denied'}).code,'collector-access-denied');
  assert.equal(collectionError({stderr:'You must install or update .NET'}).code,'runtime-unavailable');
  assert.equal(collectionError({code:'PROTOCOL_MISMATCH'}).code,'protocol-mismatch');
  assert.equal(collectionError({code:'INVALID_COLLECTOR_OUTPUT',message:'bad shape'}).code,'invalid-output');
  assert.equal(collectionError(new SyntaxError('broken JSON')).code,'invalid-output');
  const fallback = collectionError({code:1,stderr:'Unexpected native failure'});
  assert.equal(fallback.code,'collector-failed'); assert.equal(fallback.detail,'Unexpected native failure');
  assert.ok(!fallback.message.includes('PowerShell'));
});

const system = {...result,moduleId:'system',coverage:EVENT_SOURCES.system.map(name=>read('system',name))};
const health = {...system,
  coverage:HEALTH_SOURCES.map(name=>({...read('system',name),kind:'snapshot',count:1})),
  snapshots:HEALTH_SOURCES.map(name=>({moduleId:'system',name,state:'collected',historical:false,collectedAt:window.end,details:[{Name:'Fixture'}]}))
};
const directory=path.join(os.tmpdir(),'EventTrail test','collector');
const systemRequest={mode:'targeted',problemDescription:'Battery $(example) issue',hours:24};
const collectSystem=execute=>collectInvestigation(directory,systemRequest,{
  runner:(...args)=>runModule(...args,{platform:'win32',execute})
});

test('system collection runs fixed event and health modes in separate native children and merges all sources',async()=>{
  const controller=new AbortController(),calls=[];
  const combined=await runModule(directory,{id:'system',script:'other.ps1'},window,controller.signal,{
    platform:'win32',execute:async(file,args,options)=>{
      calls.push({file,args,options});
      return {stdout:JSON.stringify(args[0]==='--health'?health:system)};
    }
  });
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.file===path.join(directory,'EventTrail.Collector.exe')));
  assert.deepEqual(calls.map(c=>c.args),[collectorArguments({id:'system'},window),['--health']]);
  for (const {options} of calls) {
    assert.equal(options.signal,controller.signal);
    assert.equal(options.shell,false);
    assert.equal(options.windowsHide,true);
    assert.equal(options.timeout,75000);
  }
  assert.deepEqual(combined.coverage.map(source=>source.name),[...EVENT_SOURCES.system,...HEALTH_SOURCES]);
  assert.deepEqual(combined.snapshots,health.snapshots);
});

test('health policy failures preserve event evidence and mark every affected snapshot',async()=>{
  const event={moduleId:'system',sourceName:EVENT_SOURCES.system[0],log:'System',provider:'Test',time:window.start,id:1,level:2,recordId:7};
  const native=structuredClone(system);
  native.events.push(event);
  native.coverage[0].count=1;
  const session=await collectSystem(async (file,args)=>{
    if (args[0]==='--health') throw Object.assign(new Error('blocked'),{win32Code:1260});
    return {stdout:JSON.stringify(native)};
  });
  assert.equal(session.status,'partial');
  assert.equal(session.events.length,1);
  const failed=session.collectionCoverage.filter(c=>c.error?.code==='collector-blocked');
  assert.deepEqual(failed.map(c=>c.name),HEALTH_SOURCES);
  assert.ok(failed.every(c=>c.kind==='snapshot'));
});

test('missing event helper does not discard health snapshots or imply historical coverage',async()=>{
  const session=await collectSystem(async (file,args)=>{
    if (args[0]==='--health') return {stdout:JSON.stringify(health)};
    throw Object.assign(new Error('missing'),{code:'ENOENT'});
  });
  assert.equal(session.status,'partial');
  assert.equal(session.collectionState.noDiagnosticEvidence,false);
  assert.equal(session.snapshots.length,HEALTH_SOURCES.length);
  assert.deepEqual(session.collectionCoverage.filter(c=>c.error?.code==='collector-missing').map(c=>c.name),EVENT_SOURCES.system);
});

test('mismatched protocol versions fail closed for each system source',async()=>{
  const session=await collectSystem(async (file,args)=>({stdout:JSON.stringify({...(args[0]==='--health'?health:system),protocolVersion:0})}));
  assert.equal(session.status,'failed');
  assert.equal(session.moduleProgress[0].status,'failed');
  assert.equal(session.collectionCoverage.length,EVENT_SOURCES.system.length+HEALTH_SOURCES.length);
  assert.ok(session.collectionCoverage.every(c=>c.error.code==='protocol-mismatch'));
});

test('buffer overflow takes priority over killed flag and helper stderr is bounded', () => {
  assert.equal(collectionError({code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',killed:true}).code,'output-limit');
  assert.equal(collectionError({code:'ETIMEDOUT',killed:true}).code,'module-timeout');
  assert.equal(collectionError({stderr:'x'.repeat(9000)}).detail.length,4000);
  const error = collectionError({stderr:JSON.stringify({error:{code:'permission-denied',message:'No access',detail:'Native reason'}})});
  assert.equal(error.code,'collector-access-denied'); assert.ok(error.detail.includes('Native reason'));
});

test('status validates non-sensitive metadata and bounds the preflight invocation',async()=>{
  const data={protocolVersion:1,version:'0.9.0',elevated:false,edition:'Professional',build:'26100.123',deviceName:'Fixture'};
  const log=[];
  const status=await runStatus(directory,undefined,{platform:'win32',onLog:event=>log.push(event),execute:async(file,args,options)=>{
    assert.equal(file,path.join(directory,'EventTrail.Collector.exe'));
    assert.deepEqual(args,['--status']);
    assert.equal(options.shell,false);
    assert.equal(options.timeout,10000);
    assert.equal(options.maxBuffer,65536);
    return {stdout:JSON.stringify({...data,extra:'must not cross'}),stderr:'warning'};
  }});
  assert.deepEqual(status,data);
  assert.equal(log[0].module,'status');
  assert.equal(log[0].level,'warn');
  assert.equal(log[0].stderr,'warning');
  assert.ok(!JSON.stringify(log).includes('Fixture'));
  for (const [patch,code] of [[{protocolVersion:2},'PROTOCOL_MISMATCH'],[{elevated:'false'},'INVALID_COLLECTOR_OUTPUT'],[{deviceName:''},'INVALID_COLLECTOR_OUTPUT']]) {
    await assert.rejects(runStatus(directory,undefined,{platform:'win32',execute:async()=>({stdout:JSON.stringify({...data,...patch})})}),{code});
  }
});

test('health parser rejects missing or contradictory evidence, and preserves typed denial',()=>{
  const unavailable=structuredClone(health);
  Object.assign(unavailable.coverage[1],{status:'unavailable',count:0,error:{code:'permission-denied'}});
  Object.assign(unavailable.snapshots[1],{state:'permission-denied',details:[]});
  assert.deepEqual(parseHealthResult(JSON.stringify(unavailable)),unavailable);
  unavailable.snapshots[1].state='not-applicable';
  assert.throws(()=>parseHealthResult(JSON.stringify(unavailable)),{code:'INVALID_COLLECTOR_OUTPUT'});
  const incomplete=structuredClone(health);
  incomplete.snapshots.pop();
  assert.throws(()=>parseHealthResult(JSON.stringify(incomplete)),{code:'INVALID_COLLECTOR_OUTPUT'});
});

test('native failures log a bounded error stream and cancellation stops both system children',async()=>{
  const logs=[];
  const execute=async()=>{throw Object.assign(new Error('blocked'),{win32Code:1260,stderr:'x'.repeat(9000)});};
  await assert.rejects(runHealth(directory,undefined,{platform:'win32',execute,onLog:event=>logs.push(event)}));
  assert.equal(logs[0].errorCode,'collector-blocked');
  assert.equal(logs[0].module,'health');
  assert.equal(logs[0].stderr.length,4096);
  assert.equal(logs[0].nativeCode,1260);
  const ctl=new AbortController();
  let stopped=0;
  const pending=runModule(directory,{id:'system'},window,ctl.signal,{platform:'win32',
    onLog:()=>{ throw new Error('logging unavailable'); },
    execute:(file,args,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{stopped++;reject(signal.reason);},{once:true}))
  });
  ctl.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(stopped,2);
});
