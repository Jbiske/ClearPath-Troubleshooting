import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { moduleById } from './modules.mjs';
import { COLLECTOR_FILENAME, PROTOCOL_VERSION } from './collector-contract.mjs';

const executeFile = promisify(execFile);
export { COLLECTOR_FILENAME };
export const EVENT_SOURCES = {
  applications:['Application warnings and failures','Application crash reporting','Installer outcomes'],
  'windows-update':['Windows Update system outcomes','Windows Update operational failures','Windows Update operational outcomes'],
  networking:['Wireless connection outcomes','DNS lookup timeouts','Network driver warnings'],
  system:['System warnings and failures','Setup warnings and failures','Service history','Restart history','Servicing outcomes','Device installation']
};
export const NETWORK_SOURCES = ['Current network adapters','Current IP configuration','Current network profiles'];
export const HEALTH_SOURCES = ['Device inventory','Battery health','Storage space','Storage health','Service status'];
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

function parseEnvelope(stdout) {
  let result;
  try { result = JSON.parse(String(stdout).replace(/^\uFEFF/, '').trim()); }
  catch { throw protocolError('The Windows collector returned unreadable diagnostic JSON.'); }
  if (!Number.isInteger(result?.protocolVersion)) throw protocolError('The Windows collector omitted its protocol version.');
  if (result.protocolVersion !== PROTOCOL_VERSION) throw Object.assign(new Error('The Windows collector protocol version does not match this version of EventTrail.'), {code:'PROTOCOL_MISMATCH'});
  return result;
}

function parseResult(stdout, moduleId, eventSources, snapshotSources) {
  const result = parseEnvelope(stdout);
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
  const result = parseResult(stdout, 'system', [], HEALTH_SOURCES);
  for (const source of result.coverage) {
    const snapshot = result.snapshots.find(item => item.name === source.name);
    const valid = source.status === 'read' ? ['collected','not-applicable'].includes(snapshot.state)
      : source.status === 'partial' ? snapshot.state === 'partial' && (source.capped || Boolean(source.error?.code))
      : snapshot.state === source.error.code;
    if (!valid || source.count > (source.name === 'Service status' ? 1024 : 256) ||
        snapshot.details.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
      throw protocolError('Invalid device health source state or details.');
    }
  }
  return result;
}

function launchOptions(collectorDirectory, signal, {platform = process.platform, timeout = 75000, maxBuffer = 24 * 1024 * 1024} = {}) {
  if (platform !== 'win32') throw Object.assign(new Error('Live collection requires Windows.'), {code:'PLATFORM'});
  if (typeof collectorDirectory !== 'string' || !path.isAbsolute(collectorDirectory)) throw new Error('The Windows collector directory must be an absolute application path.');
  signal?.throwIfAborted();
  return {signal, timeout, maxBuffer, windowsHide:true, encoding:'utf8', shell:false};
}

async function invoke(directory, module, args, signal, parse, {execute = executeFile, onLog, ...options} = {}) {
  const settings = launchOptions(directory, signal, options);
  const started = Date.now();
  let stderr, failure, exitCode;
  try {
    const output = await execute(path.join(directory, COLLECTOR_FILENAME), args, settings);
    exitCode = 0;
    stderr = output.stderr;
    signal?.throwIfAborted();
    return parse(output.stdout);
  } catch (error) {
    failure = error;
    stderr ??= error.stderr;
    exitCode ??= Number.isInteger(error.code) ? error.code : undefined;
    throw error;
  } finally {
    const cancelled = signal?.aborted || failure?.name === 'AbortError';
    try {
      const outcome = cancelled ? 'cancelled' : failure ? 'failed' : 'completed';
      // Only the trusted main-process sink receives bounded stderr for
      // classification. The result, arguments and device data never enter logs.
      const pending = onLog?.({
        component:'collector', module, durationMs:Date.now()-started, exitCode, outcome,
        level:cancelled ? 'info' : failure ? 'error' : stderr ? 'warn' : 'info',
        errorCode:failure && !cancelled ? collectionError(failure).code : undefined,
        nativeCode:failure?.win32Code ?? failure?.nativeCode ?? failure?.code,
        stderr:stderr ? String(stderr).slice(0,4096) : undefined
      });
      pending?.catch?.(()=>{});
    } catch {} // Logging must not alter the result of a diagnostic read.
  }
}

export async function runCollector(collectorDirectory, module, timeWindow, signal, options) {
  const args = collectorArguments(module, timeWindow);
  return invoke(collectorDirectory, module.id, args, signal, stdout => parseCollectorResult(stdout, module.id), options);
}

export function runHealth(collectorDirectory, signal, options) {
  return invoke(collectorDirectory, 'health', ['--health'], signal, parseHealthResult, options);
}

export function runStatus(collectorDirectory, signal, options) {
  return invoke(collectorDirectory, 'status', ['--status'], signal, stdout => {
    const result = parseEnvelope(stdout);
    if (typeof result.elevated !== 'boolean' || !['version','edition','build','deviceName'].every(key =>
      typeof result[key] === 'string' && result[key].length > 0 && result[key].length <= 256) ||
      !/^\d+\.\d+\.\d+$/.test(result.version)) throw protocolError('The Windows collector returned incomplete system metadata.');
    const {protocolVersion,version,elevated,edition,build,deviceName} = result;
    return {protocolVersion,version,elevated,edition,build,deviceName};
  }, {timeout:10000,maxBuffer:65536,...options});
}

// The system module combines independent event and current-device readings.
// Failure of one child cannot invalidate evidence retained by the other.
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
      ...(health.value?.coverage ?? missingCoverage('system', {status:'error', error:collectionError(health.reason)}, {events:false}))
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

export function collectionError(error) {
  if (error.code === 'PLATFORM') return {code:'windows-required', message:'Live collection requires Windows.', detail:error.message};
  if (error.code === 'PROTOCOL_MISMATCH') return {code:'protocol-mismatch',message:'The collector protocol is incompatible. Restore matching application files.',detail:error.message};
  if (error.code === 'ENOENT') return {code:'collector-missing', message:'The bundled Windows collector is missing. Reinstall EventTrail and try again.', detail:error.message};
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return {code:'output-limit', message:'Collector output exceeded the 24 MB module limit.', detail:'Use a shorter time window. Evidence from this unfinished module was not returned.'};
  if (error.killed || error.code === 'ETIMEDOUT') return {code:'module-timeout', message:'This collector exceeded its time limit.', detail:'No evidence was returned from this collector. Other sources may still complete.'};
  if (error instanceof SyntaxError || error.code === 'INVALID_COLLECTOR_OUTPUT') return {code:'invalid-output', message:'The Windows collector returned an invalid diagnostic result.', detail:error.message};
  const detail = String(error.stderr || error.message || 'No native error details returned.').slice(0,4000);
  const native = nativeFailure(error);
  const blocked = [225,226,577,1260,4551].includes(Number(error.win32Code ?? error.nativeCode ?? error.code)) || /application control policy has blocked|blocked by (?:group policy|an administrator|your administrator|application control)|invalid image hash|windows cannot verify the digital signature|contains a virus or potentially unwanted software/i.test(detail);
  if (blocked) return {code:'collector-blocked', message:'Windows security policy blocked the diagnostic collector. An authorized administrator may need to approve EventTrail.', detail};
  if (['EACCES','EPERM'].includes(error.code) || [5,1314].includes(Number(error.win32Code ?? error.nativeCode))) return {code:'collector-access-denied', message:'Windows denied access to the diagnostic collector. Check the application’s permissions and security policy.', detail};
  if (/install or update \.net|failed to load (?:hostfxr|coreclr)|0x80131700/i.test(detail)) return {code:'runtime-unavailable',message:'The required .NET runtime could not start.',detail};
  if (native?.code === 'permission-denied') return {code:'collector-access-denied', message:'The collector could not access a required Windows source.', detail};
  return {code:'collector-failed', message:'The Windows diagnostic collector could not finish. Open Technical details for the reported error.', detail, ...(native?.code ? {nativeCode:native.code} : {})};
}
