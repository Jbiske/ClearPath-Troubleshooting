import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { collectorArguments, parseCollectorResult, runCollector, collectionError } from '../lib/collector-runner.mjs';

const module = {id:'applications'};
const window = {start:'2026-10-25T12:00:00Z', end:'2026-10-25T13:00:00.000Z'};
const result = {moduleId:'applications', device:{name:'FIXTURE',os:'Windows'}, events:[], coverage:[{name:'Application events',status:'read',count:0}], snapshots:[]};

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
});

test('native launch failures distinguish missing helper, security blocks, permission, and protocol errors', () => {
  assert.equal(collectionError({code:'ENOENT',message:'not found'}).code,'collector-missing');
  assert.equal(collectionError({win32Code:1260,message:'Policy restriction'}).code,'collector-blocked');
  assert.equal(collectionError({code:'UNKNOWN',message:'Windows cannot verify the digital signature for this file.'}).code,'collector-blocked');
  assert.equal(collectionError({code:'EACCES',message:'denied'}).code,'collector-access-denied');
  assert.equal(collectionError({code:'INVALID_COLLECTOR_OUTPUT',message:'bad shape'}).code,'invalid-output');
  assert.equal(collectionError(new SyntaxError('broken JSON')).code,'invalid-output');
  const fallback = collectionError({code:1,stderr:'Unexpected native failure'});
  assert.equal(fallback.code,'collector-failed'); assert.equal(fallback.detail,'Unexpected native failure');
  assert.ok(!fallback.message.includes('PowerShell'));
});

test('buffer overflow takes priority over killed flag and helper stderr is bounded', () => {
  assert.equal(collectionError({code:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',killed:true}).code,'output-limit');
  assert.equal(collectionError({code:'ETIMEDOUT',killed:true}).code,'module-timeout');
  assert.equal(collectionError({stderr:'x'.repeat(9000)}).detail.length,4000);
  const error = collectionError({stderr:JSON.stringify({error:{code:'permission-denied',message:'No access',detail:'Native reason'}})});
  assert.equal(error.code,'collector-access-denied'); assert.ok(error.detail.includes('Native reason'));
});
