import { spawn } from 'node:child_process';
export function runNative(executable,request,{signal,onProgress=()=>{},timeout=60000}={}) {
  if(process.platform!=='win32') return Promise.reject(new Error('Native performance collection requires Windows.'));
  if(signal?.aborted) return Promise.reject(new DOMException('Collection cancelled.','AbortError'));
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,[],{windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});
    let buffer='',size=0,result,problem,finished=false,killTimer;
    const abort=()=>{if(child.stdin.writable) child.stdin.write('cancel\n');killTimer ??=setTimeout(()=>child.kill(),2500);};
    const timer=setTimeout(()=>{problem=new Error('Native operation timed out. An interrupted cleanup may have completed some deletions; review its outcome before retrying.');abort();},timeout);
    signal?.addEventListener('abort',abort,{once:true});
    const finish=(error)=>{if(finished)return;finished=true;clearTimeout(timer);clearTimeout(killTimer);signal?.removeEventListener('abort',abort);child.stdin.end();error?reject(error):resolve(result);};
    child.stdout.setEncoding('utf8'); child.stderr.resume();
    child.stdin.on('error',()=>{});
    child.on('spawn',()=>child.stdin.write(JSON.stringify(request)+'\n'));
    child.stdout.on('data',chunk=>{
      size+=Buffer.byteLength(chunk); if(size>8*1024*1024){problem=new Error('Native output exceeded its limit.');abort();return;}
      buffer+=chunk;
      let end;
      while((end=buffer.indexOf('\n'))>=0) {
        const line=buffer.slice(0,end).replace(/^\uFEFF/,'').trim();buffer=buffer.slice(end+1);if(!line)continue;
        try { const message=JSON.parse(line); if(message.type==='progress' && typeof message.stage==='string') onProgress(message.stage.slice(0,300));else if(message.type==='result') result=message.data;else if(message.type==='error') problem=new Error(String(message.message).slice(0,500));else throw new Error('Unexpected native message.'); }
        catch(error){problem=error;abort();}
      }
    });
    child.once('error',error=>finish(new Error(`Native collector could not start: ${error.code || error.message}. Build the collector and check application policy.`)));
    child.once('close',code=>finish(problem || (result===undefined?new Error(signal?.aborted?'Operation interrupted. Any completed action cannot be undone.':`Native collector exited without a valid result (${code}).`):undefined)));
  });
}
