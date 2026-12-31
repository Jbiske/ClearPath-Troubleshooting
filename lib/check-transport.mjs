import {execFile} from 'node:child_process';
import path from 'node:path';
import {PROTOCOL_VERSION,COLLECTOR_FILENAME} from './collector-contract.mjs';
import {collectionError} from './collector-runner.mjs';
import {isNetworkCheck} from './network-checks.mjs';

const failure = (code,message) => Object.assign(new Error(message),{code});
export const invalidCheck = () => failure('invalid-output','The collector returned invalid check evidence.');

function execute(file,args,options,request) {
  return new Promise((resolve,reject)=>{
    const child=execFile(file,args,options,(error,stdout,stderr)=>{
      if(error) reject(Object.assign(error,{stderr}));
      else resolve({stdout,stderr});
    });
    // An early rejection can close the input pipe before its own error arrives.
    child.stdin?.once('error',()=>{});
    child.stdin?.end(request);
  });
}

// Main-process-only transport. No untrusted executable, command line or timeout.
export async function runCheckProcess(directory,id,input,signal,interpret,{onLog,platform=process.platform,exec=execute}={}) {
  if (!isNetworkCheck(id) && id!=='app.registration') throw new Error('Unsupported diagnostic operation.');
  if (platform!=='win32') throw failure('windows-required','The native diagnostic helper requires Windows.');
  if (typeof directory!=='string' || !path.isAbsolute(directory)) throw new Error('Expected an absolute collector directory.');
  signal?.throwIfAborted();
  const request=JSON.stringify({...input,protocolVersion:PROTOCOL_VERSION,checkId:id});
  const started=Date.now();
  let issue,exitCode,nativeCode,source;
  try {
    const command=id==='app.registration'?'--app-registration':'--network-check';
    const {stdout}=await exec(path.join(directory,COLLECTOR_FILENAME),[command],
      {windowsHide:true,shell:false,signal,timeout:10000,maxBuffer:32768,encoding:'utf8'},request);
    exitCode=0;
    signal?.throwIfAborted();
    if (typeof stdout!=='string' || Buffer.byteLength(stdout)>32768) throw invalidCheck();
    let result;
    try { result=JSON.parse(stdout.replace(/^\uFEFF/,'').trim()); }
    catch { throw invalidCheck(); }
    if (!Number.isInteger(result?.protocolVersion)) throw invalidCheck();
    if (result.protocolVersion!==PROTOCOL_VERSION) throw failure('protocol-mismatch','The diagnostic helper uses an incompatible protocol.');
    if (result.checkId!==id || !Number.isSafeInteger(result.elapsedMs) || result.elapsedMs<0 || result.elapsedMs>10000) throw invalidCheck();
    const output=interpret(result,input);
    if (Buffer.byteLength(JSON.stringify(output))>16384) throw invalidCheck();
    source=output;
    nativeCode=output.evidence.nativeCode ?? output.evidence.views?.find(v=>v.nativeCode!==undefined)?.nativeCode;
    return output;
  } catch(error) {
    if (signal?.aborted || error.name==='AbortError') {
      issue=new DOMException('Diagnostic check cancelled.','AbortError');
    } else if (exitCode===0) {
      issue=error.code==='protocol-mismatch'?error:invalidCheck();
    } else {
      exitCode=Number.isInteger(error.code)?error.code:undefined;
      nativeCode=error.win32Code ?? error.nativeCode ?? error.code;
      const info=collectionError(error);
      issue=failure(info.code,info.code==='output-limit'?'Check output exceeded the 32 KiB transport limit.':info.message);
    }
    throw issue;
  } finally {
    const cancelled=issue?.name==='AbortError';
    try {
      // No raw stdin, host, addresses, command text, stderr or registry metadata.
      const outcome=cancelled?'cancelled':issue || source?.status==='unavailable'?'failed':
        source?.status==='partial'?'partial':'completed';
      const write=onLog?.({component:'collector',module:id,
        level:outcome==='failed'?'error':outcome==='partial'?'warn':'info',
        outcome,durationMs:Date.now()-started,exitCode,
        errorCode:cancelled?undefined:issue?.code ?? source?.error?.code,nativeCode});
      write?.catch?.(()=>{});
    } catch {} // Operational storage failure never discards the check.
  }
}
