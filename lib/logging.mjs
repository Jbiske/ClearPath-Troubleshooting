import { appendFile, lstat, mkdir, open, readdir, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { PROTOCOL_VERSION } from './collector-contract.mjs';
import { EVENT_SOURCES, HEALTH_SOURCES, NETWORK_SOURCES } from './collector-runner.mjs';

// Events are projected onto this vocabulary both before writing and when reading
// local files. Stacks, arbitrary text, IPC payloads and raw stderr never cross it.
const messages = {
  'ET-STARTUP': 'EventTrail started.',
  'ET-STARTUP-FAILED': 'EventTrail could not start. Check the installed files and user profile.',
  'ET-SHUTDOWN': 'EventTrail is closing.',
  'ET-MAIN-ERROR': 'The main process encountered an unexpected error.',
  'ET-RENDERER-ERROR': 'The interface reported an uncaught error.',
  'ET-RENDERER-REJECTION': 'The interface reported an unhandled asynchronous error.',
  'ET-RENDERER-EXIT': 'The interface process exited unexpectedly.',
  'ET-PRELOAD-FAILED': 'The secure desktop bridge could not load.',
  'ET-IPC-VALIDATION-FAILED': 'EventTrail rejected an invalid caller or request.',
  'ET-HISTORY-READ-FAILED': 'Saved checks could not be opened. Preserve the existing files.',
  'ET-HISTORY-WRITE-FAILED': 'Saved checks could not be written. Check profile permissions and free space.',
  'ET-STORAGE-FAILED': 'The application storage probe failed. Check profile permissions and free space.',
  'ET-EXPORT-FAILED': 'The export could not be saved. Check the destination.',
  'ET-ACTION-FAILED': 'A reviewed action could not finish. Check its outcome before retrying.',
  'ET-COLLECTOR-MISSING': 'A required collector file is missing. Reinstall the complete package.',
  'ET-COLLECTOR-BLOCKED': 'Windows reported a security restriction. Ask IT to review the block.',
  'ET-COLLECTOR-ACCESS-DENIED': 'Windows denied access to the collector. Check file permissions.',
  'ET-COLLECTOR-TIMEOUT': 'The collector exceeded its time limit. Retry with a shorter window.',
  'ET-COLLECTOR-FAILED': 'The helper failed without a confirmed cause. Review the exit and native codes.',
  'ET-COLLECTOR-STDERR': 'The collector reported a diagnostic on its error stream.',
  'ET-RUNTIME-UNAVAILABLE': 'The required runtime could not load. Verify the installed dependencies.',
  'ET-PLATFORM-UNSUPPORTED': 'The bundled helpers require Windows x64.',
  'ET-PROTOCOL-MISMATCH': 'The collector version or protocol is incompatible. Restore matching files.',
  'ET-INVALID-OUTPUT': 'The collector returned invalid output. Verify the installed files.',
  'ET-OUTPUT-LIMIT': 'Collector output exceeded its limit. Try a shorter window.',
  'ET-SOURCE-ACCESS-DENIED': 'Windows denied access to a source under the current account.',
  'ET-SOURCE-UNSUPPORTED': 'Windows reported that this provider or measurement is unsupported.',
  'ET-SOURCE-UNAVAILABLE': 'A source returned incomplete or unavailable evidence.',
  'ET-OPERATION-STARTED': 'Operation started.',
  'ET-OPERATION-COMPLETE': 'Operation completed.',
  'ET-OPERATION-CANCELLED': 'Operation cancelled. Review any retained results.',
  'ET-OPERATION-PARTIAL': 'Some sources were incomplete. Review the source coverage.',
  'ET-OPERATION-FAILED': 'The requested operation failed.'
};
const componentNames = ['main','renderer','ipc','collector','health','performance','storage','history','export','remediation','diagnostics','investigation'];
const operations = [
  'startup','shutdown','session','theme','plan','demo','investigate','cancel','load-scans',
  'open-investigation','save-investigation','clear-history','note','export','reference',
  'performance-scan','performance-action','performance-cancel','performance-history','performance-save',
  'performance-open','diagnostics','preflight','cancel-preflight','logs','log-directory','support-preview',
  'support-export','renderer-error','copy-text'
];
const modules = [
  'status','health','applications','windows-update','networking','system','self-test','performance.collect',
  'startup.open','updates.open','task-manager.open','temp.preview','temp.clean','restart.guide'
];
const nativeCodes = ['ENOENT','EACCES','EPERM','EIO','ENOSPC','EROFS','EEXIST','UNKNOWN','EINVAL','ETIMEDOUT',
  'ERR_CHILD_PROCESS_STDIO_MAXBUFFER','INVALID_COLLECTOR_OUTPUT','ABORT_ERR','permission-denied','access-denied'];
const sourceNames = new Set([...Object.values(EVENT_SOURCES).flat(),...HEALTH_SOURCES,...NETWORK_SOURCES,
  'Current processor','Current memory','Current system drive capacity','Current disk activity','Current restart indicators',
  'Current windows update','Current storage health','Current system uptime','Current temporary files','Current startup programs']);
const stderrPatterns = [
  ['access denied', /permission-denied|access.denied|unauthorizedaccess|0x80070005/i],
  ['policy restriction', /application control policy has blocked|blocked by group policy|invalid image hash/i],
  ['runtime unavailable', /install or update \.net|hostfxr|0x80131700/i],
  ['protocol mismatch', /unsupported.*protocol|protocol.*mismatch/i],
  ['timeout', /timed? ?out/i],
  ['missing file', /file not found|filenotfoundexception|could not find file/i]
];
export function sanitizedStderr(value) {
  if (!value || typeof value !== 'string') return;
  const bounded = value.slice(0, 4096);
  return stderrPatterns.find(([,pattern]) => pattern.test(bounded))?.[0] ?? 'unclassified stderr (content withheld)';
}
const collectorCodes = new Map(Object.entries({
  'collector-missing':'ET-COLLECTOR-MISSING','collector-blocked':'ET-COLLECTOR-BLOCKED',
  'collector-access-denied':'ET-COLLECTOR-ACCESS-DENIED','module-timeout':'ET-COLLECTOR-TIMEOUT',
  'runtime-missing':'ET-RUNTIME-UNAVAILABLE','runtime-unavailable':'ET-RUNTIME-UNAVAILABLE',
  'windows-required':'ET-PLATFORM-UNSUPPORTED','invalid-output':'ET-INVALID-OUTPUT',
  'output-limit':'ET-OUTPUT-LIMIT','protocol-mismatch':'ET-PROTOCOL-MISMATCH',
  'permission-denied':'ET-SOURCE-ACCESS-DENIED','access-denied':'ET-SOURCE-ACCESS-DENIED',
  'snapshot-unsupported':'ET-SOURCE-UNSUPPORTED','provider-unsupported':'ET-SOURCE-UNSUPPORTED'
}));
export const collectorCode = value => collectorCodes.get(value) ?? 'ET-COLLECTOR-FAILED';
export const explanation = code => Object.hasOwn(messages,code) ? messages[code] : messages['ET-OPERATION-FAILED'];
const uuid = value => typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value);
const numeric = value => Number.isInteger(value) && value >= -2147483648 && value <= 4294967295;
const versionNumber = value => typeof value === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value);
function project(input) {
  const {timestamp,level,component,code,operationId,appVersion,protocolVersion} = input;
  if (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)) || new Date(timestamp).toISOString() !== timestamp ||
      !['info','warn','error'].includes(level) || !componentNames.includes(component) || !uuid(operationId) ||
      typeof code !== 'string' || !Object.hasOwn(messages,code) || !versionNumber(appVersion) || !numeric(protocolVersion)) return;
  const entry = {timestamp,level,component,code,message:explanation(code),operationId,appVersion,protocolVersion};
  if (operations.includes(input.operation)) entry.operation = input.operation;
  if (modules.includes(input.module)) entry.module = input.module;
  if (sourceNames.has(input.source)) entry.source = input.source;
  if (uuid(input.investigationId)) entry.investigationId = input.investigationId;
  if (numeric(input.durationMs) && input.durationMs >= 0) entry.durationMs = input.durationMs;
  if (numeric(input.exitCode)) entry.exitCode = input.exitCode;
  if (numeric(input.nativeCode) || nativeCodes.includes(input.nativeCode)) entry.nativeCode = input.nativeCode;
  if (input.stderr === 'unclassified stderr (content withheld)' || stderrPatterns.some(([label]) => label === input.stderr)) entry.stderr = input.stderr;
  if (['started','completed','partial','failed','cancelled'].includes(input.outcome)) entry.outcome = input.outcome;
  return entry;
}

const searchFields = ['search','level','component','code','from','to','operationId','investigationId'];
export function validateLogQuery(filters) {
  const invalid = () => { throw Object.assign(new Error('Choose valid log filters and a UTC date range.'),{code:'INVALID_INPUT'}); };
  if (!filters || typeof filters !== 'object' || ![Object.prototype,null].includes(Object.getPrototypeOf(filters)) ||
      Object.keys(filters).length > searchFields.length+1) invalid();
  for (const [key,value] of Object.entries(filters)) {
    if (key === 'offset') {
      if (!Number.isInteger(value) || value < 0 || value > 250000) invalid();
      continue;
    }
    if (!searchFields.includes(key) || typeof value !== 'string' || value.length > 120) invalid();
    if (!value) continue;
    if (key === 'level' && !['info','warn','error'].includes(value)) invalid();
    if (key === 'component' && !componentNames.includes(value)) invalid();
    if (['from','to'].includes(key) && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0,10) !== value)) invalid();
  }
  if (filters.from && filters.to && filters.from > filters.to) invalid();
  return filters;
}
function matches(entry,filter) {
  const date = entry.timestamp.slice(0,10);
  if ((filter.from && date < filter.from) || (filter.to && date > filter.to)) return false;
  for (const key of ['level','component']) if (filter[key] && entry[key] !== filter[key]) return false;
  for (const key of ['code','operationId','investigationId']) {
    if (filter[key] && !entry[key]?.toLowerCase().includes(filter[key].toLowerCase())) return false;
  }
  return !filter.search || Object.values(entry).join(' ').toLowerCase().includes(filter.search.toLowerCase());
}

const fileName = /^eventtrail-(\d{4}-\d{2}-\d{2})-(\d{6})\.jsonl$/;
const day = time => new Date(time).toISOString().slice(0,10);
export function createLogger({directory,version,now = Date.now,segmentBytes = 2*1024*1024,totalBytes = 25*1024*1024}) {
  let queue = Promise.resolve(), pending = 0, dropped = 0, writable = false, queryBusy = false;
  let initialized = false, recentFailures = [], lastSuccess = null;
  function remember(entry) {
    if (entry.level === 'error') recentFailures = [entry,...recentFailures].slice(0,3);
    if (entry.outcome === 'completed' && entry.code === 'ET-OPERATION-COMPLETE' &&
        ['investigation','performance','diagnostics'].includes(entry.component) && !entry.module &&
        ['investigate','performance-scan','preflight'].includes(entry.operation)) lastSuccess = entry;
  }
  async function files() {
    await mkdir(directory,{recursive:true});
    const root = await lstat(directory);
    if (root.isSymbolicLink() || !root.isDirectory()) throw new Error('Invalid log directory.');
    const results = [];
    for (const name of (await readdir(directory)).filter(n => fileName.test(n)).sort()) {
      const file = path.join(directory,name);
      const stats = await lstat(file);
      if (!stats.isFile() || stats.isSymbolicLink() || stats.nlink !== 1) throw new Error('Invalid log file.');
      const [,date,seq] = name.match(fileName);
      if (date < day(now()-6*86400000)) { await unlink(file); continue; }
      results.push({file,date,seq:Number(seq),size:stats.size});
    }
    return results;
  }
  async function append(entry) {
    const line = JSON.stringify(entry)+'\n', bytes = Buffer.byteLength(line);
    if (bytes > segmentBytes || bytes > totalBytes) throw new Error('Log record too large.');
    const list = await files();
    let used = list.reduce((sum,file)=>sum+file.size,0);
    while (used+bytes > totalBytes && list.length) {
      const oldest = list.shift();
      await unlink(oldest.file);
      used -= oldest.size;
    }
    const date = entry.timestamp.slice(0,10), current = list.findLast(item => item.date === date);
    if (current && current.size + bytes <= segmentBytes) return appendFile(current.file,line,'utf8');
    const seq = String((current?.seq ?? 0)+1).padStart(6,'0');
    if (seq.length !== 6) throw new Error('No log segment available.');
    return appendFile(path.join(directory,`eventtrail-${date}-${seq}.jsonl`),line,{flag:'ax',mode:0o600});
  }
  async function scan(visit) {
    let remaining = totalBytes;
    for (const {file,size} of (await files()).reverse()) {
      if (size > segmentBytes || size > remaining) continue;
      remaining -= size;
      const handle = await open(file,'r');
      try {
        const {buffer,bytesRead} = await handle.read(Buffer.alloc(size),0,size,0);
        for (const line of buffer.toString('utf8',0,bytesRead).split('\n').reverse()) {
          if (!line || line.length > 2048) continue;
          let entry;
          try { entry = project(JSON.parse(line)); } catch { continue; }
          if (entry && visit(entry) === false) return;
        }
      } finally { await handle.close(); }
    }
  }
  function record(input) {
    if (pending >= 256) { dropped++; return Promise.resolve(false); }
    let entry;
    try {
      entry = project({level:'info',...input,timestamp:new Date(now()).toISOString(),appVersion:version,
        operationId:input.operationId ?? randomUUID(),protocolVersion:PROTOCOL_VERSION,stderr:sanitizedStderr(input.stderr)});
    } catch {}
    if (!entry) { dropped++; return Promise.resolve(false); }
    pending++;
    queue = queue.then(async () => {
      if (!initialized) {
        initialized = true;
        const errors = [];
        await scan(item => {
          if (!lastSuccess) remember(item);
          if (item.level === 'error' && errors.length < 3) errors.push(item);
          return !lastSuccess || errors.length < 3;
        }).catch(()=>{});
        recentFailures = errors;
      }
      remember(entry);
      try { await append(entry); writable = true; return true; }
      catch { writable = false; dropped++; return false; }
      finally { pending--; }
    });
    return queue;
  }
  async function query(filters = {}) {
    validateLogQuery(filters);
    if (queryBusy) throw new Error('Wait for the previous log search to finish.');
    queryBusy = true;
    try {
      const entries = [];
      let total = 0;
      const task = queue.then(() => scan(entry => {
        if (matches(entry,filters) && total++ >= (filters.offset ?? 0) && entries.length < 100) entries.push(entry);
      }));
      queue = task.catch(()=>{});
      await task;
      return {entries,total,components:componentNames};
    } catch { throw new Error('Operational logs could not be read. Check the local profile and folder permissions.'); }
    finally { queryBusy = false; }
  }
  return {
    record,query,flush:()=>queue,
    summary:()=>({logging:{writable,dropped},lastSuccess,recentFailures}),
    async probe() {
      try {
        await queue;
        await files();
        const probe = path.join(directory,'.log-check-'+randomUUID()+'.jsonl');
        await appendFile(probe,'{}\n',{flag:'ax',mode:0o600});
        await unlink(probe);
        return writable;
      } catch { return false; }
    },
    async openDirectory(openPath) {
      try {
        await queue;
        await files();
        if (await openPath(directory)) throw new Error();
      } catch { throw new Error('The local log folder could not be opened. Check profile permissions.'); }
    }
  };
}
