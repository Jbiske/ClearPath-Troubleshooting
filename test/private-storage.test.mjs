import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,link,mkdir,symlink,readFile,readdir,rmdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readHistory,replaceText} from '../lib/private-storage.mjs';

test('history and explicit export replace only a regular single-link file',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'eventtrail-file-'));
  const file=path.join(dir,'evidence.json'),alias=path.join(dir,'link.txt');
  t.after(async()=>{
    await unlink(alias).catch(()=>{});
    await unlink(file).catch(()=>{});
    await rmdir(dir);
  });
  await replaceText(file,'original');
  await replaceText(file,'verified');
  assert.equal(await readHistory(file),'verified');
  assert.deepEqual(await readdir(dir),['evidence.json']);
  await link(file,alias);
  await assert.rejects(readHistory(alias),{code:'UNSAFE_PATH'});
  await assert.rejects(replaceText(file,'changed'),{code:'UNSAFE_PATH'});
  assert.equal(await readFile(alias,'utf8'),'verified');
});

test('refuse a junction or symlink as the direct history folder',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'eventtrail-folder-'));
  const target=path.join(dir,'private'),junction=path.join(dir,'redirect');
  await mkdir(target);
  t.after(async()=>{
    await unlink(junction).catch(()=>{});
    await rmdir(target);
    await rmdir(dir);
  });
  await symlink(target,junction,process.platform==='win32'?'junction':'dir');
  const file=path.join(junction,'evidence.json');
  await assert.rejects(readHistory(file),{code:'UNSAFE_PATH'});
  await assert.rejects(replaceText(file,'never written'),{code:'UNSAFE_PATH'});
  assert.deepEqual(await readdir(target),[]);
});
