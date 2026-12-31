import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {collectorCode,createLogger} from '../lib/logging.mjs';
import {CHECKS} from '../lib/guidance.mjs';

const version='0.9.1';
const event={component:'collector',operation:'guided-check',module:'network.tcp',
  code:'ET-OPERATION-COMPLETE',outcome:'completed'};
const now=()=>Date.parse('2026-12-23T16:30:00.000Z');
const segment='eventtrail-2026-12-23-000001.jsonl';
async function fixture(t,settings={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'eventtrail-log-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const directory=path.join(root,'logs');
  const logger=createLogger({directory,version,now,...settings});
  return {root,directory,logger,file:path.join(directory,segment)};
}

test('guided operation IDs and check names survive projection while targets and private evidence stay out',async t=>{
  const {logger}=await fixture(t);
  const investigationId=randomUUID();
  const ids=CHECKS.map(()=>randomUUID());
  await Promise.all(CHECKS.map(({id,sources},i)=>logger.record({...event,
    module:id,source:sources[0],operationId:ids[i],investigationId,host:'secret.example',appName:'private.exe',
    evidence:{port:445},stderr:'user-supplied private material'})));
  for (const [i,check] of CHECKS.entries()) {
    const {entries,total}=await logger.query({operationId:ids[i]});
    assert.equal(total,1);
    assert.equal(entries[0].module,check.id);
    assert.equal(entries[0].operation,'guided-check');
    assert.equal(entries[0].source,check.sources[0]);
    assert.equal(entries[0].investigationId,investigationId);
    assert.doesNotMatch(JSON.stringify(entries),/secret|private|evidence|port":/);
  }
  await logger.record({...event,operation:'performance-symptom',module:'performance.sample',symptom:'yes'});
  await logger.record({...event,module:'arbitrary',operation:'arbitrary',source:'arbitrary'});
  const result=await logger.query();
  assert.equal(result.entries[1].operation,'performance-symptom');
  assert.equal(result.entries[1].symptom,undefined);
  assert.equal(result.entries[0].module,undefined);
  assert.equal(result.entries[0].operation,undefined);
  assert.equal(result.entries[0].source,undefined);
  assert.equal(collectorCode('source-timeout'),'ET-SOURCE-UNAVAILABLE');
  assert.equal(collectorCode('permission-denied'),'ET-SOURCE-ACCESS-DENIED');
});

test('refuses hard links in live and expired segments, leaving other file content untouched',async t=>{
  const {logger,root,directory,file}=await fixture(t);
  await fs.mkdir(directory);
  const original=path.join(root,'untouched');
  await fs.writeFile(original,'private');
  for (const link of [file,path.join(directory,'eventtrail-2020-01-01-000001.jsonl')]) {
    await fs.link(original,link);
    assert.equal(await logger.record(event),false);
    assert.equal(await logger.probe(),false);
    await assert.rejects(logger.query(),/could not be read/);
    assert.equal(await fs.readFile(original,'utf8'),'private');
    assert.equal((await fs.lstat(link)).nlink,2);
    await fs.unlink(link);
  }
  assert.equal(await logger.record(event),true);
});

test('log directory junctions or symlinks cannot redirect writes or directory opening',async t=>{
  const {root,directory,logger}=await fixture(t);
  const other=path.join(root,'other');
  await fs.mkdir(other);
  await fs.symlink(other,directory,process.platform==='win32'?'junction':'dir');
  assert.equal(await logger.record(event),false);
  await assert.rejects(logger.openDirectory(()=>assert.fail('must never open')),/could not be opened/);
  assert.deepEqual(await fs.readdir(other),[]);
});

test('a removed segment cannot be implicitly recreated between enumeration and append',async t=>{
  const {logger,file}=await fixture(t);
  const open=fs.open;
  let removed=false;
  t.mock.method(fs,'open',async (name,flags,...args)=>{
    if (name===file && typeof flags==='number' && (flags & constants.O_APPEND)) {
      assert.equal(flags & constants.O_CREAT,0);
      await fs.unlink(file);
      removed=true;
    }
    return open(name,flags,...args);
  });
  assert.equal(await logger.record(event),true);
  assert.equal(await logger.record(event),false);
  assert.equal(removed,true);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  assert.equal(await logger.record(event),true);
});

test('an equal-size replacement just before open is rejected by file identity',async t=>{
  const {logger,file,root}=await fixture(t);
  assert.equal(await logger.record(event),true);
  const length=(await fs.stat(file)).size;
  const original=path.join(root,'original');
  const substitute='x'.repeat(length-1)+'\n';
  const open=fs.open;
  let replaced=false;
  t.mock.method(fs,'open',async (name,...args)=>{
    if (name===file && !replaced) {
      await fs.rename(file,original);
      await fs.writeFile(file,substitute);
      replaced=true;
    }
    return open(name,...args);
  });
  assert.equal(await logger.record(event),false);
  assert.equal(replaced,true);
  assert.equal(await fs.readFile(file,'utf8'),substitute);
  assert.equal((await fs.stat(original)).size,length);
});

test('a hard link created immediately after open prevents a segment read',async t=>{
  const {logger,file,root}=await fixture(t);
  assert.equal(await logger.record(event),true);
  const open=fs.open;
  const link=path.join(root,'linked');
  t.mock.method(fs,'open',async (name,...args)=>{
    const handle=await open(name,...args);
    if (name===file) await fs.link(file,link);
    return handle;
  });
  await assert.rejects(logger.query(),/could not be read/);
  assert.equal((await fs.stat(link)).nlink,2);
});

test('exclusive create preserves a foreign file that appears during startup',async t=>{
  const {logger,file}=await fixture(t);
  const open=fs.open;
  t.mock.method(fs,'open',async (name,flags,...args)=>{
    if (name===file) {
      assert.equal(flags,'wx');
      await fs.writeFile(file,'private');
    }
    return open(name,flags,...args);
  });
  assert.equal(await logger.record(event),false);
  assert.equal(await fs.readFile(file,'utf8'),'private');
});

test('corrupt or missing segments do not consume later valid records',async t=>{
  const {logger,file,directory}=await fixture(t);
  assert.equal(await logger.record(event),true);
  await fs.appendFile(file,'bad json\n'+'x'.repeat(2500)+'\n{"broken":');
  const damaged=await fs.readFile(file);
  assert.equal(await logger.record({...event,code:'ET-OPERATION-CANCELLED',outcome:'cancelled'}),true);
  assert.deepEqual(await fs.readFile(file),damaged);
  assert.equal((await fs.readdir(directory)).length,2);
  const result=await logger.query();
  assert.equal(result.total,2);
  assert.equal(result.entries[0].outcome,'cancelled');
  await fs.unlink(file);
  assert.equal((await logger.query()).total,1);
});

test('queue drops excess work, rotates within budget and flushes accepted writes including shutdown',async t=>{
  const {logger,directory}=await fixture(t,{segmentBytes:4096,totalBytes:8192});
  const writes=Array.from({length:260},()=>logger.record(event));
  const drained=logger.flush();
  await drained;
  const results=await Promise.all(writes);
  assert.equal(results.filter(Boolean).length,256);
  assert.deepEqual(logger.summary().logging,{writable:true,dropped:4});
  const closing=logger.record({component:'main',operation:'shutdown',code:'ET-SHUTDOWN'});
  await logger.flush();
  assert.equal(await closing,true);
  assert.equal((await logger.query()).entries[0].code,'ET-SHUTDOWN');
  const sizes=await Promise.all((await fs.readdir(directory)).map(name=>fs.stat(path.join(directory,name)).then(s=>s.size)));
  assert.ok(sizes.length>=2 && sizes.every(n=>n<=4096));
  assert.ok(sizes.reduce((a,b)=>a+b,0)<=8192);
});

test('simulated full disk degrades storage without touching the host disk capacity, and the next write can recover',async t=>{
  const {logger}=await fixture(t);
  t.mock.method(fs,'open',async()=>{throw Object.assign(new Error('disk full'),{code:'ENOSPC'});},{times:1});
  assert.equal(await logger.record(event),false);
  assert.deepEqual(logger.summary().logging,{writable:false,dropped:1});
  assert.equal(await logger.record(event),true);
  assert.deepEqual(logger.summary().logging,{writable:true,dropped:1});
});
