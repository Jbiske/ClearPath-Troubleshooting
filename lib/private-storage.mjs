import {lstat,open,rename,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

// Parent and leaf checks reduce accidental link traversal. These checks cannot
// create an isolation boundary against a process with the same user token.
const refuse=()=>{throw Object.assign(new Error('The selected storage location changed or is linked.'),{code:'UNSAFE_PATH'});};
const stat=file=>lstat(file,{bigint:true});
function same(a,b) {
  if(a?.dev!==b?.dev || a?.ino!==b?.ino)refuse();
}
async function directory(file) {
  const info=await stat(path.dirname(file));
  if(!info.isDirectory() || info.isSymbolicLink())refuse();
  return info;
}
async function regular(file,optional=false) {
  let info;
  try {info=await stat(file);}
  catch(error){if(optional && error.code==='ENOENT')return;throw error;}
  if(!info.isFile() || info.isSymbolicLink() || info.nlink!==1n)refuse();
  return info;
}
export async function readHistory(file,limit=24*1024*1024) {
  const parent=await directory(file);
  const expected=await regular(file);
  if(expected.size>BigInt(limit))throw Object.assign(new Error('History exceeds the size limit.'),{code:'EFBIG'});
  const handle=await open(file,'r');
  try {
    same(expected,await handle.stat({bigint:true}));
    same(parent,await directory(file));
    same(expected,await regular(file));
    const buffer=Buffer.alloc(Number(expected.size)+1);
    let bytes=0;
    while(bytes<buffer.length) {
      const {bytesRead}=await handle.read(buffer,bytes,buffer.length-bytes,null);
      if(!bytesRead)break;
      bytes+=bytesRead;
    }
    if(bytes!==buffer.length-1)refuse();
    same(expected,await regular(file));
    return buffer.toString('utf8',0,bytes);
  } finally {await handle.close();}
}
export async function replaceText(file,value) {
  const parent=await directory(file);
  const prior=await regular(file,true);
  const temporary=path.join(path.dirname(file),'.eventtrail-'+randomUUID()+'.tmp');
  const handle=await open(temporary,'wx',0o600);
  let created;
  try {
    try {
      created=await handle.stat({bigint:true});
      same(created,await regular(temporary));
      same(parent,await directory(file));
      await handle.writeFile(value,'utf8');
      await handle.sync();
    } finally {await handle.close();}
    same(parent,await directory(file));
    same(prior,await regular(file,true));
    same(created,await regular(temporary));
    await rename(temporary,file);
  } catch(error) {
    try {
      same(parent,await directory(file));
      same(created,await regular(temporary));
      await unlink(temporary);
    } catch {} // Never unlink a changed entry.
    throw error;
  }
}
