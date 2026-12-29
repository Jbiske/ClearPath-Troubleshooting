import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { collectorArguments, parseCollectorResult, runCollector, runModule, collectionError, EVENT_SOURCES, HEALTH_SOURCES } from '../lib/collector-runner.mjs';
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
  const [source,...rest]=result.coverage;
  for (const patch of [
    {protocolVersion:undefined},{protocolVersion:2},{coverage:rest},{coverage:[source,source,...rest]},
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
  assert.equal(collectionError({code:'ENOENT'},{health:true}).code,'powershell-missing');
  assert.equal(collectionError({stderr:'PSSecurityException'},{health:true}).code,'collector-blocked');
  assert.equal(collectionError({stderr:'Unknown error'},{health:true}).code,'collector-failed');
  assert.equal(collectionError({code:'INVALID_COLLECTOR_OUTPUT',message:'bad shape'}).code,'invalid-output');
  assert.equal(collectionError(new SyntaxError('broken JSON')).code,'invalid-output');
  const fallback = collectionError({code:1,stderr:'Unexpected native failure'});
  assert.equal(fallback.code,'collector-failed'); assert.equal(fallback.detail,'Unexpected native failure');
  assert.ok(!fallback.message.includes('PowerShell'));
});

const system = {...result,moduleId:'system',coverage:EVENT_SOURCES.system.map(name=>read('system',name))};
const health = {...system,
  coverage:HEALTH_SOURCES.map(name=>({...read('system',name),kind:'snapshot',count:1})),
  snapshots:HEALTH_SOURCES.map(name=>({moduleId:'system',name,historical:false,collectedAt:window.end,details:[{Name:'Fixture'}]}))
};
const directory=path.join(os.tmpdir(),'EventTrail test','collector');
const systemRequest={mode:'targeted',problemDescription:'Battery $(example) issue',hours:24};
const collectSystem=execute=>collectInvestigation(directory,systemRequest,{
  runner:(...args)=>runModule(...args,{platform:'win32',execute})
});

test('system collection runs only fixed event and health helpers and merges all six sources',async()=>{
  const controller=new AbortController(),calls=[];
  const combined=await runModule(directory,{id:'system',script:'other.ps1'},window,controller.signal,{
    platform:'win32',execute:async(file,args,options)=>{
      calls.push({file,args,options});
      return {stdout:JSON.stringify(file.endsWith('powershell.exe')?health:system)};
    }
  });
  assert.equal(calls.length,2);
  const script=calls.find(call=>call.file.endsWith('powershell.exe'));
  assert.deepEqual(script.args,['-NoProfile','-NonInteractive','-File',path.join(directory,'health.ps1')]);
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
  const session=await collectSystem(async file=>{
    if (file.endsWith('powershell.exe')) throw Object.assign(new Error('blocked'),{stderr:'PSSecurityException'});
    return {stdout:JSON.stringify(native)};
  });
  assert.equal(session.status,'partial');
  assert.equal(session.events.length,1);
  const failed=session.collectionCoverage.filter(c=>c.error?.code==='collector-blocked');
  assert.deepEqual(failed.map(c=>c.name),HEALTH_SOURCES);
  assert.ok(failed.every(c=>c.kind==='snapshot'));
});

test('missing event helper does not discard health snapshots or imply historical coverage',async()=>{
  const session=await collectSystem(async file=>{
    if (file.endsWith('powershell.exe')) return {stdout:JSON.stringify(health)};
    throw Object.assign(new Error('missing'),{code:'ENOENT'});
  });
  assert.equal(session.status,'partial');
  assert.equal(session.collectionState.noDiagnosticEvidence,false);
  assert.equal(session.snapshots.length,4);
  assert.deepEqual(session.collectionCoverage.filter(c=>c.error?.code==='collector-missing').map(c=>c.name),EVENT_SOURCES.system);
});

test('mismatched executable and script versions fail closed for each system source',async()=>{
  const session=await collectSystem(async file=>({stdout:JSON.stringify({...(file.endsWith('powershell.exe')?health:system),protocolVersion:0})}));
  assert.equal(session.status,'failed');
  assert.equal(session.moduleProgress[0].status,'failed');
  assert.equal(session.collectionCoverage.length,6);
  assert.ok(session.collectionCoverage.every(c=>c.error.code==='invalid-output'));
});

test('buffer overflow takes priority over killed flag and helper stderr is bounded', () => {
  assert.equal(collectionError({code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',killed:true}).code,'output-limit');
  assert.equal(collectionError({code:'ETIMEDOUT',killed:true}).code,'module-timeout');
  assert.equal(collectionError({stderr:'x'.repeat(9000)}).detail.length,4000);
  const error = collectionError({stderr:JSON.stringify({error:{code:'permission-denied',message:'No access',detail:'Native reason'}})});
  assert.equal(error.code,'collector-access-denied'); assert.ok(error.detail.includes('Native reason'));
});
