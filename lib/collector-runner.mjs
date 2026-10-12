import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
const exec=promisify(execFile);
export async function runPowerShell(scriptDirectory,module,timeWindow,signal) {
  if (process.platform!=='win32') { const error=new Error('Live collection requires Windows.');error.code='PLATFORM';throw error; }
  const {stdout}=await exec(path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),[
    '-NoProfile','-NonInteractive','-File',path.join(scriptDirectory,module.script),'-StartUtc',timeWindow.start,'-EndUtc',timeWindow.end
  ],{signal,timeout:75000,maxBuffer:24*1024*1024,windowsHide:true,encoding:'utf8'});
  const result=JSON.parse(stdout.replace(/^\uFEFF/,'').trim());
  if (result.moduleId!==module.id || !Array.isArray(result.events) || !Array.isArray(result.coverage) || !Array.isArray(result.snapshots)) throw new Error('Collector returned an invalid result.');
  return result;
}
export function collectionError(error) {
  if (error.code==='PLATFORM') return {code:'windows-required',message:'Live collection requires Windows.',detail:error.message};
  if (error.code==='ENOENT') return {code:'powershell-missing',message:'Windows PowerShell could not be found.',detail:error.message};
  if (error.killed || error.code==='ETIMEDOUT') return {code:'module-timeout',message:'This module exceeded its 75-second limit.',detail:'Evidence from this module was not returned. Other modules may still complete.'};
  if (error.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {code:'output-limit',message:'Collector output exceeded the 24 MB module limit.',detail:'Use a shorter time window. This module’s evidence was discarded.'};
  if (error instanceof SyntaxError) return {code:'invalid-output',message:'The PowerShell output was not valid diagnostic JSON.',detail:'Check the collector and any organization-imposed PowerShell policy.'};
  return {code:'collector-failed',message:'The module could not finish. PowerShell policy or a collector error may be involved.',detail:String(error.stderr || error.message || 'No error details returned.').slice(0,4000)};
}
