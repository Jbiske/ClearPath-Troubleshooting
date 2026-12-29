import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { moduleById } from './modules.mjs';
import { COLLECTOR_FILENAME, HEALTH_FILENAME, PROTOCOL_VERSION } from './collector-contract.mjs';

const executeFile = promisify(execFile);
export { COLLECTOR_FILENAME };
export const EVENT_SOURCES = {
  applications:['Application warnings and failures','Application crash reporting','Installer outcomes'],
  'windows-update':['Windows Update system outcomes','Windows Update operational failures','Windows Update operational outcomes'],
  networking:['Wireless connection outcomes','DNS lookup timeouts','Network driver warnings'],
  system:['System warnings and failures','Setup warnings and failures']
};
export const NETWORK_SOURCES = ['Current network adapters','Current IP configuration','Current network profiles'];
export const HEALTH_SOURCES = ['Device inventory','Battery health','Storage space','Storage health'];
const snapshotsFor = moduleId => moduleId === 'system' ? HEALTH_SOURCES : moduleId === 'networking' ? NETWORK_SOURCES : [];

export function missingCoverage(moduleId, fields, {events = true, snapshots = true} = {}) {
  const entry = name => ({moduleId, name, count:0, capped:false, ...fields});
  return [
    ...(events ? EVENT_SOURCES[moduleId].map(entry) : []),
    ...(snapshots ? snapshotsFor(moduleId).map(name => ({...entry(name), kind:'snapshot'})) : [])
  ];
}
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

function parseResult(stdout, moduleId, eventSources, snapshotSources) {
  let result;
  try { result = JSON.parse(String(stdout).replace(/^\uFEFF/, '').trim()); }
  catch { throw protocolError('The Windows collector returned unreadable diagnostic JSON.'); }
  if (result?.protocolVersion !== PROTOCOL_VERSION) throw protocolError('The Windows collector protocol version does not match this version of EventTrail.');
  if (!moduleById(moduleId) || result.moduleId !== moduleId || !Array.isArray(result.events) || !Array.isArray(result.coverage) ||
      !Array.isArray(result.snapshots) || typeof result.device?.name !== 'string' || typeof result.device.os !== 'string') {
    throw protocolError('The Windows collector returned an incomplete or mismatched diagnostic result.');
  }
  // A missing source must never look like a successful read with no matching evidence.
  const counts = new Map(eventSources.map(name => [name, 0]));
  for (const event of result.events) {
    if (event?.moduleId !== moduleId || !counts.has(event.sourceName)) throw protocolError('Unexpected event source.');
    counts.set(event.sourceName, counts.get(event.sourceName) + 1);
  }
  for (const snapshot of result.snapshots) {
    if (snapshot?.moduleId !== moduleId || !snapshotSources.includes(snapshot.name) || counts.has(snapshot.name) ||
        snapshot.historical !== false || !Number.isFinite(Date.parse(snapshot.collectedAt)) || !Array.isArray(snapshot.details)) {
      throw protocolError('Invalid or duplicate snapshot.');
    }
    counts.set(snapshot.name, snapshot.details.length);
  }
  if (result.snapshots.length !== snapshotSources.length) throw protocolError('Missing snapshot source.');
  for (const source of result.coverage) {
    if (source?.moduleId !== moduleId || !counts.has(source.name) || counts.get(source.name) !== source.count ||
        (source.kind === 'snapshot') !== snapshotSources.includes(source.name) || typeof source.capped !== 'boolean' ||
        !['read','partial','unavailable'].includes(source.status) ||
        (source.status === 'unavailable' && (source.count !== 0 || !source.error?.code))) {
      throw protocolError('Invalid source coverage or record count.');
    }
    counts.delete(source.name);
  }
  if (counts.size) throw protocolError('Missing source coverage.');
  return result;
}

export function parseCollectorResult(stdout, moduleId) {
  return parseResult(stdout, moduleId, EVENT_SOURCES[moduleId], moduleId === 'networking' ? NETWORK_SOURCES : []);
}

export function parseHealthResult(stdout) {
  return parseResult(stdout, 'system', [], HEALTH_SOURCES);
}

function launchOptions(collectorDirectory, signal, {platform = process.platform, timeout = 75000, maxBuffer = 24 * 1024 * 1024} = {}) {
  if (platform !== 'win32') throw Object.assign(new Error('Live collection requires Windows.'), {code:'PLATFORM'});
  if (typeof collectorDirectory !== 'string' || !path.isAbsolute(collectorDirectory)) throw new Error('The Windows collector directory must be an absolute application path.');
  signal?.throwIfAborted();
  return {signal, timeout, maxBuffer, windowsHide:true, encoding:'utf8', shell:false};
}

export async function runCollector(collectorDirectory, module, timeWindow, signal, {execute = executeFile, ...options} = {}) {
  const settings = launchOptions(collectorDirectory, signal, options);
  const args = collectorArguments(module, timeWindow);
  const {stdout} = await execute(path.join(collectorDirectory, COLLECTOR_FILENAME), args, settings);
  return parseCollectorResult(stdout, module.id);
}

async function runHealth(collectorDirectory, signal, {execute = executeFile, ...options} = {}) {
  const settings = launchOptions(collectorDirectory, signal, options);
  const host = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const {stdout} = await execute(host, ['-NoProfile','-NonInteractive','-File',path.join(collectorDirectory, HEALTH_FILENAME)], settings);
  return parseHealthResult(stdout);
}

// The system module combines independent event and current-device readings.
// A blocked script cannot invalidate native events, or vice versa.
export async function runModule(collectorDirectory, module, timeWindow, signal, options) {
  if (module.id !== 'system') return runCollector(collectorDirectory, module, timeWindow, signal, options);
  collectorArguments(module, timeWindow);
  const [native, health] = await Promise.allSettled([
    runCollector(collectorDirectory, module, timeWindow, signal, options),
    runHealth(collectorDirectory, signal, options)
  ]);
  signal?.throwIfAborted();
  return {
    protocolVersion:PROTOCOL_VERSION, moduleId:'system', device:native.value?.device ?? health.value?.device,
    events:native.value?.events ?? [], snapshots:health.value?.snapshots ?? [],
    coverage:[
      ...(native.value?.coverage ?? missingCoverage('system', {status:'error', error:collectionError(native.reason)}, {snapshots:false})),
      ...(health.value?.coverage ?? missingCoverage('system', {status:'error', error:collectionError(health.reason, {health:true})}, {events:false}))
    ]
  };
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

export function collectionError(error, {health = false} = {}) {
  if (error.code === 'PLATFORM') return {code:'windows-required', message:'Live collection requires Windows.', detail:error.message};
  if (health && error.code === 'ENOENT') return {code:'powershell-missing', message:'Windows PowerShell could not be found for device snapshots.', detail:error.message};
  if (error.code === 'ENOENT') return {code:'collector-missing', message:'The bundled Windows collector is missing. Reinstall EventTrail and try again.', detail:error.message};
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {code:'output-limit', message:'Collector output exceeded the 24 MB module limit.', detail:'Use a shorter time window. Evidence from this unfinished module was not returned.'};
  if (error.killed || error.code === 'ETIMEDOUT') return {code:'module-timeout', message:'This collector exceeded its 75-second limit.', detail:'No evidence was returned from this collector. Other sources may still complete.'};
  if (error instanceof SyntaxError || error.code === 'INVALID_COLLECTOR_OUTPUT') return {code:'invalid-output', message:'The Windows collector returned an invalid diagnostic result.', detail:error.message};
  const detail = String(error.stderr || error.message || 'No native error details returned.').slice(0,4000);
  const native = nativeFailure(error);
  if (health && /PSSecurityException|running scripts is disabled|not digitally signed/i.test(detail)) return {code:'collector-blocked', message:'PowerShell policy blocked device health collection. The current policy was left unchanged.', detail};
  if (health && /-File parameter does not exist/i.test(detail)) return {code:'collector-missing', message:'The bundled device health script is missing. Reinstall EventTrail and try again.', detail};
  const blocked = [225,226,577,1260,4551].includes(Number(error.win32Code ?? error.nativeCode ?? error.code)) || /application control policy has blocked|blocked by (?:group policy|an administrator|your administrator|application control)|invalid image hash|windows cannot verify the digital signature|contains a virus or potentially unwanted software/i.test(detail);
  if (blocked) return {code:'collector-blocked', message:'Windows security policy blocked the diagnostic collector. An authorized administrator may need to approve EventTrail.', detail};
  if (['EACCES','EPERM'].includes(error.code) || [5,1314].includes(Number(error.win32Code ?? error.nativeCode))) return {code:'collector-access-denied', message:'Windows denied access to the diagnostic collector. Check the application’s permissions and security policy.', detail};
  if (native?.code === 'permission-denied') return {code:'collector-access-denied', message:'The collector could not access a required Windows source.', detail};
  return {code:'collector-failed', message:'The Windows diagnostic collector could not finish. Open Technical details for the reported error.', detail, ...(native?.code ? {nativeCode:native.code} : {})};
}
