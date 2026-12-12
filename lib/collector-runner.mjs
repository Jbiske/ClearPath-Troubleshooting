import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { moduleById } from './modules.mjs';

const executeFile = promisify(execFile);
export const COLLECTOR_FILENAME = 'EventTrail.Collector.exe';
const protocolError = message => Object.assign(new Error(message), {code:'INVALID_COLLECTOR_OUTPUT'});

export function collectorArguments(module, timeWindow) {
  if (!moduleById(module?.id)) throw new Error('Choose a supported diagnostic module.');
  const utc = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw new Error('Choose valid absolute UTC collection bounds.');
    const valueDate = new Date(value);
    if (!Number.isFinite(valueDate.getTime()) || value.startsWith('0000-') || valueDate.toISOString().slice(0,19) !== value.slice(0,19)) throw new Error('Choose valid absolute UTC collection bounds.');
    return valueDate.toISOString();
  };
  const start = utc(timeWindow?.start), end = utc(timeWindow?.end);
  if (Date.parse(start) >= Date.parse(end)) throw new Error('The collection window must end after it starts.');
  return ['--module', module.id, '--start-utc', start, '--end-utc', end];
}

export function parseCollectorResult(stdout, moduleId) {
  let result;
  try { result = JSON.parse(String(stdout).replace(/^\uFEFF/, '').trim()); }
  catch { throw protocolError('The Windows collector returned unreadable diagnostic JSON.'); }
  if (!result || result.moduleId !== moduleId || !Array.isArray(result.events) || !Array.isArray(result.coverage) || !result.coverage.length || !Array.isArray(result.snapshots) || !result.device || typeof result.device.name !== 'string' || typeof result.device.os !== 'string') throw protocolError('The Windows collector returned an incomplete or mismatched diagnostic result.');
  return result;
}

export async function runCollector(collectorDirectory, module, timeWindow, signal, {execute = executeFile, platform = process.platform, timeout = 75000, maxBuffer = 24 * 1024 * 1024} = {}) {
  if (platform !== 'win32') throw Object.assign(new Error('Live collection requires Windows.'), {code:'PLATFORM'});
  if (typeof collectorDirectory !== 'string' || !path.isAbsolute(collectorDirectory)) throw new Error('The Windows collector directory must be an absolute application path.');
  const args = collectorArguments(module, timeWindow);
  const {stdout} = await execute(path.join(collectorDirectory, COLLECTOR_FILENAME), args, {signal, timeout, maxBuffer, windowsHide:true, encoding:'utf8', shell:false});
  return parseCollectorResult(stdout, module.id);
}

function nativeFailure(error) {
  const stderr = String(error.stderr || '').trim();
  if (!stderr || stderr.length > 16384) return;
  try {
    const value = JSON.parse(stderr);
    const detail = value.error || value;
    if (detail && typeof detail.code === 'string' && typeof detail.message === 'string') return detail;
  } catch {}
}

export function collectionError(error) {
  if (error.code === 'PLATFORM') return {code:'windows-required', message:'Live collection requires Windows.', detail:error.message};
  if (error.code === 'ENOENT') return {code:'collector-missing', message:'The bundled Windows collector is missing. Reinstall EventTrail and try again.', detail:error.message};
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {code:'output-limit', message:'Collector output exceeded the 24 MB module limit.', detail:'Use a shorter time window. Evidence from this unfinished module was not returned.'};
  if (error.killed || error.code === 'ETIMEDOUT') return {code:'module-timeout', message:'This module exceeded its 75-second limit.', detail:'Evidence from this module was not returned. Other modules may still complete.'};
  if (error instanceof SyntaxError || error.code === 'INVALID_COLLECTOR_OUTPUT') return {code:'invalid-output', message:'The Windows collector returned an invalid diagnostic result.', detail:error.message};
  const detail = String(error.stderr || error.message || 'No native error details returned.').slice(0,4000);
  const native = nativeFailure(error);
  const blocked = [225,577,1260].includes(Number(error.win32Code || error.nativeCode || error.code)) || /blocked by (?:group policy|an administrator|your administrator|application control)|invalid image hash|windows cannot verify the digital signature|contains a virus or potentially unwanted software/i.test(detail);
  if (blocked) return {code:'collector-blocked', message:'Windows security policy blocked the diagnostic collector. An authorized administrator may need to approve EventTrail.', detail};
  if (['EACCES','EPERM'].includes(error.code)) return {code:'collector-access-denied', message:'Windows denied access to the diagnostic collector. Check the application’s permissions and security policy.', detail};
  if (native?.code === 'permission-denied') return {code:'collector-access-denied', message:'The collector could not access a required Windows source.', detail};
  return {code:'collector-failed', message:'The Windows diagnostic collector could not finish. Open Technical details for the reported error.', detail, ...(native?.code ? {nativeCode:native.code} : {})};
}
