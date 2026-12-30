import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createLogger, sanitizedStderr, validateLogQuery } from '../lib/logging.mjs';
import { createDiagnostics, createSupport, supportLimit, validateCopy } from '../lib/diagnostics.mjs';
import { collectorPaths } from '../lib/collector-contract.mjs';
import { missingCoverage } from '../lib/collector-runner.mjs';
import { performanceFixture } from '../lib/performance-fixture.mjs';

const version = '0.9.0';
const completed = {component:'investigation',operation:'investigate',code:'ET-OPERATION-COMPLETE',outcome:'completed'};
const failure = {component:'collector',level:'error',module:'system',code:'ET-SOURCE-ACCESS-DENIED',outcome:'failed'};
async function temp(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(),'eventtrail-operations-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('JSONL keeps useful native context while discarding arbitrary text and tampered fields on read',async t=>{
  const directory = await temp(t);
  const logger = createLogger({directory,version});
  const operationId = randomUUID(),investigationId = randomUUID();
  const secret = 'Bearer TOKEN secret=alice C:\\Users\\Alice\\Private\\';
  const input = {...failure,operationId,investigationId,nativeCode:5,durationMs:105,exitCode:1,
    source:'Device inventory',stderr:'Access denied '+secret,events:[secret],message:secret,command:secret,stack:secret};
  assert.equal(await logger.record(input),true);
  const [file] = await readdir(directory);
  const disk = await readFile(path.join(directory,file),'utf8');
  assert.doesNotMatch(disk,/TENANT|TOKEN|Alice|Bearer|secret=|events|command|stack/);
  const entry = JSON.parse(disk);
  assert.equal(entry.stderr,'access denied');
  assert.equal(entry.nativeCode,5);
  assert.equal(entry.durationMs,105);
  assert.equal(entry.exitCode,1);
  assert.equal(entry.source,'Device inventory');
  assert.equal(entry.operationId,operationId);
  assert.equal(entry.investigationId,investigationId);
  assert.equal(entry.protocolVersion,1);
  assert.equal(entry.appVersion,version);
  assert.equal(entry.timestamp,new Date(entry.timestamp).toISOString());
  assert.equal(sanitizedStderr(secret),'unclassified stderr (content withheld)');
  await appendFile(path.join(directory,file),'bad json\n'+JSON.stringify({...entry,message:secret,stderr:secret,source:secret,path:secret})+'\n');
  const result = await logger.query();
  assert.equal(result.total,2);
  assert.doesNotMatch(JSON.stringify(result.entries),/TOKEN|Alice|Bearer|secret=/);
  assert.equal(await logger.record({...input,code:secret}),false);
});

test('rotation enforces segment size, total size and seven UTC dates without touching unrelated files',async t=>{
  const directory = await temp(t);
  let time = Date.parse('2026-12-20T10:00:00Z');
  const logger = createLogger({directory,version,now:()=>time,segmentBytes:720,totalBytes:1500});
  await writeFile(path.join(directory,'case.jsonl'),'keep');
  for (let i=0;i<18;i++) assert.equal(await logger.record(completed),true);
  const segments = (await readdir(directory)).filter(item=>item.startsWith('eventtrail-'));
  assert.ok(segments.length >= 2);
  const sizes = await Promise.all(segments.map(item=>stat(path.join(directory,item)).then(info=>info.size)));
  assert.ok(sizes.every(size=>size<=720));
  assert.ok(sizes.reduce((a,b)=>a+b,0)<=1500);
  time += 6*86400000;
  assert.ok((await logger.query()).total > 0);
  time += 86400000;
  assert.equal((await logger.query()).total,0);
  assert.deepEqual(await readdir(directory),['case.jsonl']);
});

test('unwritable logs return a degraded state and leave unrelated files intact',async t=>{
  const directory = path.join(await temp(t),'blocked');
  await writeFile(directory,'untouched');
  const logger = createLogger({directory,version});
  assert.equal(await logger.record(failure),false);
  assert.equal(await logger.probe(),false);
  assert.deepEqual(logger.summary().logging,{writable:false,dropped:1});
  await assert.rejects(logger.query(),/could not be read/);
  await assert.rejects(logger.openDirectory(()=>assert.fail('unexpected path open')),/could not be opened/);
  assert.equal(await readFile(directory,'utf8'),'untouched');
});

test('viewer validates query keys, date bounds, pagination and correlation filters and restores summary after restart',async t=>{
  const directory = await temp(t);
  const now = ()=>Date.parse('2026-12-21T00:00:00Z');
  const logger = createLogger({directory,version,now});
  const investigationId = randomUUID(),operationId = randomUUID();
  for (const input of [null,[],new Map(),new Date(),{path:'C:\\'},{code:'a'.repeat(121)},{level:'debug'},{offset:-1},{offset:2.5},
    {from:'2026-02-30'},{to:'11/12/2026'},{from:'2026-12-25',to:'2026-12-01'}]) assert.throws(()=>validateLogQuery(input));
  await logger.record({...completed,investigationId,operationId});
  await logger.record(failure);
  const filter = {from:'2026-12-21',to:'2026-12-21',component:'investigation',level:'info',
    investigationId,operationId,search:'Completed',code:'et-operation'};
  assert.equal((await logger.query(filter)).total,1);
  for (const change of [{level:'warn'},{code:'xxxx'},{operationId:'bad'},{investigationId:'none'},
    {component:'history'},{search:'absent'},{from:'2026-12-22',to:''},{from:'',to:'2026-12-20'}]) {
    assert.equal((await logger.query({...filter,...change})).total,0);
  }
  assert.equal((await logger.query({offset:1})).entries.length,1);
  const restarted = createLogger({directory,version,now});
  await restarted.record({component:'main',code:'ET-STARTUP'});
  assert.equal(restarted.summary().lastSuccess.investigationId,investigationId);
  assert.equal(restarted.summary().recentFailures[0].code,failure.code);
});

async function fixture(t,overrides={}) {
  const storageDirectory = await temp(t), collectors = collectorPaths(storageDirectory);
  const logger = createLogger({directory:path.join(storageDirectory,'logs'),version});
  await logger.record({component:'main',code:'ET-STARTUP'});
  await mkdir(collectors.directory,{recursive:true});
  for (const file of [collectors.investigation,collectors.performance,collectors.performance+'.config']) await writeFile(file,'fixture');
  const calls = [];
  const options = {
    collectors,storageDirectory,logger,version,installation:'Packaged',platform:'win32',arch:'x64',release:'10.0.26100',
    onLog:event=>logger.record({...event,operation:'preflight'}),
    statusRunner:async()=>{calls.push('status');return {protocolVersion:1,version,elevated:false,deviceName:'SecretPC',edition:'Windows',build:'26100'};},
    nativeRunner:async(file,request)=>{
      assert.equal(file,collectors.performance);
      calls.push(request.operation);
      if (request.operation === 'self-test') return {version,success:true};
      assert.deepEqual(request,{operation:'performance.collect'});
      return performanceFixture();
    },
    moduleRunner:async(dir,module,bounds,signal,options)=>{
      assert.equal(dir,collectors.directory);
      assert.equal(Date.parse(bounds.end)-Date.parse(bounds.start),60000);
      assert.equal(options.timeout,20000);
      assert.equal(signal.aborted,false);
      calls.push(module.id);
      return {coverage:missingCoverage(module.id,{status:'read'}),events:[{message:'private evidence'}]};
    },...overrides
  };
  return {options,logger,calls,diagnostics:createDiagnostics(options)};
}

test('startup uses only metadata and self-test. Preflight verifies local writes and per-source access without persisting evidence',async t=>{
  const {diagnostics,calls,options,logger} = await fixture(t);
  const status = await diagnostics.getStatus();
  assert.deepEqual(calls.sort(),['self-test','status']);
  assert.equal(status.privilege,'Standard');
  assert.equal(status.providers.length,0);
  assert.equal(status.storage,'Not checked');
  assert.ok(status.collectors.every(item=>item.status==='Ready' && item.protocolVersion===1));
  const result = await diagnostics.preflight(new AbortController().signal);
  assert.deepEqual(calls.slice(-5),['applications','windows-update','networking','system','performance.collect']);
  assert.equal(result.storage,'Writable');
  assert.equal(result.logReady,true);
  assert.ok(result.providers.length>=30);
  assert.ok(result.providers.every(item=>item.status==='Read'));
  assert.equal(result.lastSuccess.operation,'preflight');
  assert.doesNotMatch(JSON.stringify(result),/private evidence|sample-user|example-app|Sample SSD/);
  assert.doesNotMatch(JSON.stringify(await logger.query()),/SecretPC|private evidence|sample-user|example-app|Sample SSD/);
  assert.deepEqual((await readdir(options.storageDirectory)).sort(),['artifacts','logs']);
});

test('preflight distinguishes missing, denied, security, unsupported runtime, malformed protocol and opaque launch errors',async t=>{
  const {options} = await fixture(t);
  for (const [error,status] of [[{code:'ENOENT'},'Missing'],[{code:'EPERM'},'Denied'],[{win32Code:1260},'Blocked'],
    [{code:'ETIMEDOUT'},'Timed out'],[{code:'UNKNOWN'},'Failed'],[{stderr:'Failed to load hostfxr'},'Runtime unavailable'],
    [{code:'INVALID_COLLECTOR_OUTPUT'},'Invalid output'],[{code:'PROTOCOL_MISMATCH'},'Incompatible']]) {
    const diagnostics = createDiagnostics({...options,statusRunner:async()=>{throw error;}});
    const result = await diagnostics.getStatus();
    assert.equal(result.collectors[0].status,status);
    assert.equal(result.collectors[1].status,'Ready');
    assert.equal(result.privilege,'Unknown');
    if (status==='Failed') assert.doesNotMatch(result.collectors[0].detail,/policy|block/i);
  }
  const mismatch = createDiagnostics({...options,statusRunner:async()=>({version:'0.8.1',protocolVersion:1})});
  assert.equal((await mismatch.getStatus()).collectors[0].status,'Incompatible');
  await unlink(options.collectors.performance+'.config');
  assert.equal((await createDiagnostics(options).getStatus()).collectors[1].status,'Missing');
  await unlink(options.collectors.investigation);
  assert.equal((await createDiagnostics(options).getStatus()).collectors[0].status,'Missing');
  const unsupported = await createDiagnostics({...options,platform:'linux'}).getStatus();
  assert.ok(unsupported.collectors.every(item=>item.status==='Unsupported'));
});

test('denied sources, unsupported providers and module timeouts preserve independent coverage',async t=>{
  const {options,logger} = await fixture(t);
  const diagnostics = createDiagnostics({...options,moduleRunner:async(...args)=>{
    if (args[1].id==='networking') throw Object.assign(new Error(),{code:'ETIMEDOUT'});
    const result = await options.moduleRunner(...args);
    if (args[1].id==='system') {
      Object.assign(result.coverage[0],{status:'unavailable',error:{code:'permission-denied',message:'Alice has no rights'}});
      Object.assign(result.coverage.at(-1),{status:'unavailable',error:{code:'snapshot-unsupported'}});
    }
    return result;
  }});
  const result = await diagnostics.preflight(new AbortController().signal);
  for (const name of ['Denied','Unsupported','Timed out','Read']) assert.ok(result.providers.some(item=>item.status===name));
  assert.equal(result.lastSuccess,null);
  assert.doesNotMatch(JSON.stringify(result),/Alice/);
  const events = await logger.query({code:'ET-SOURCE-ACCESS-DENIED'});
  assert.equal(events.total,1);
  assert.equal(events.entries[0].source,'System warnings and failures');
});

test('preflight cancellation stops further reads and publishes no fresh completion',async t=>{
  const controller = new AbortController();
  const {options,calls} = await fixture(t);
  const diagnostics = createDiagnostics({...options,moduleRunner:async(...args)=>{
    const result = await options.moduleRunner(...args);
    controller.abort();
    return result;
  }});
  await assert.rejects(diagnostics.preflight(controller.signal),{name:'AbortError'});
  assert.equal(calls.at(-1),'applications');
  assert.equal(diagnostics.snapshot().checkedAt,undefined);
});

test('a missing helper keeps its full source inventory while unrelated checks continue',async t=>{
  const {options,diagnostics} = await fixture(t);
  const ready = await diagnostics.preflight(new AbortController().signal);
  await unlink(options.collectors.performance);
  const result = await diagnostics.preflight(new AbortController().signal);
  assert.equal(result.providers.length,ready.providers.length);
  assert.equal(result.providers.filter(item=>item.status==='Skipped' && item.code==='ET-COLLECTOR-MISSING').length,10);
  assert.ok(result.providers.some(item=>item.status==='Read'));
  await unlink(options.collectors.investigation);
  const missing = await diagnostics.preflight(new AbortController().signal);
  assert.equal(missing.providers.length,ready.providers.length);
  assert.ok(missing.providers.every(item=>item.status==='Skipped'));
});

test('storage and log probes can fail independently of provider reads',async t=>{
  const {options} = await fixture(t);
  const unavailable = path.join(options.storageDirectory,'unavailable');
  await writeFile(unavailable,'keep');
  const diagnostics = createDiagnostics({...options,storageDirectory:unavailable,logger:{...options.logger,probe:async()=>false}});
  const result = await diagnostics.preflight(new AbortController().signal);
  assert.equal(result.storage,'Write failed');
  assert.equal(result.logReady,false);
  assert.ok(result.providers.every(item=>item.status==='Read'));
  assert.equal(result.lastSuccess,null);
  assert.equal(result.recentFailures[0].code,'ET-STORAGE-FAILED');
  assert.equal(await readFile(unavailable,'utf8'),'keep');
});

test('support saves only the exact size-bounded redacted preview with a single expiring authorization',async t=>{
  const {diagnostics,logger} = await fixture(t);
  const invocation = {operationId:randomUUID(),investigationId:randomUUID()};
  await diagnostics.preflight(new AbortController().signal);
  await logger.record({...failure,...invocation,stderr:'private TOKEN'});
  let time = Date.now();
  const support = createSupport({logger,snapshot:diagnostics.snapshot,now:()=>time});
  const preview = await support.prepare();
  assert.ok(Buffer.byteLength(preview.text)<=supportLimit);
  assert.ok(JSON.parse(preview.text).logs.length>0);
  assert.doesNotMatch(preview.text,/SecretPC|operationId|investigationId|private|TOKEN|Sample SSD/);
  assert.throws(()=>support.consume('bad-id'));
  assert.equal(support.consume(preview.id),preview.text);
  assert.throws(()=>support.consume(preview.id));
  const old = await support.prepare();
  time += 300000;
  assert.throws(()=>support.consume(old.id));
});

test('clipboard contract accepts bounded text only',()=>{
  assert.equal(validateCopy('Local findings'),'Local findings');
  for (const value of ['',null,{},'\0','☃'.repeat(350000)]) assert.throws(()=>validateCopy(value));
});
