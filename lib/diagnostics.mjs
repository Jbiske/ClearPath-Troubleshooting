import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { PROTOCOL_VERSION } from './collector-contract.mjs';
import { runStatus, runModule, collectionError, missingCoverage } from './collector-runner.mjs';
import { runNative } from './native-runner.mjs';
import { MODULES } from './modules.mjs';
import { attachObservation } from './profile-observations.mjs';
import { collectorCode, explanation } from './logging.mjs';

const statuses = new Map(Object.entries({
  'ET-COLLECTOR-MISSING':'Missing','ET-COLLECTOR-BLOCKED':'Blocked','ET-COLLECTOR-ACCESS-DENIED':'Denied',
  'ET-COLLECTOR-TIMEOUT':'Timed out','ET-INVALID-OUTPUT':'Invalid output','ET-PROTOCOL-MISMATCH':'Incompatible',
  'ET-RUNTIME-UNAVAILABLE':'Runtime unavailable','ET-PLATFORM-UNSUPPORTED':'Unsupported',
  'ET-SOURCE-ACCESS-DENIED':'Denied','ET-SOURCE-UNSUPPORTED':'Unsupported','ET-OUTPUT-LIMIT':'Output limit'
}));
function issue(error) {
  const reason = collectorCode(error?.code) !== 'ET-COLLECTOR-FAILED' ? error.code : collectionError(error).code;
  const code = collectorCode(reason);
  return {code,status:statuses.get(code) ?? 'Failed',detail:explanation(code)};
}
function sourceCheck(source) {
  const {name,status,capped,error} = source;
  if (status === 'read' && !capped) return {name,status:'Read',detail:'Source was accessible under the current account.'};
  if (status === 'cancelled') return {name,status:'Cancelled',detail:'Run preflight again to check this source.'};
  const code = collectorCode(error?.code);
  if (statuses.has(code)) return {name,status:status === 'partial'?'Partial':statuses.get(code),code,detail:explanation(code)};
  if (status === 'error' && error?.code === 'collector-failed') return {name,...issue(error)};
  return {name,status:status === 'partial' || capped ? 'Partial' : 'Unavailable',code:'ET-SOURCE-UNAVAILABLE',
    detail:capped?'The source was accessible but the record limit was reached.':
      'Check provider availability and hardware support. No permission cause was confirmed.'};
}
export function logCoverage(coverage,onLog) {
  for (const source of coverage) {
    const check = sourceCheck(source);
    if (!check.code) continue;
    const component = source.moduleId === 'performance' ? 'performance' : source.moduleId === 'system' && source.kind === 'snapshot' ? 'health' : 'collector';
    onLog({component,module:component === 'health'?'health':component === 'performance'?'performance.collect':source.moduleId,
      source:check.name,code:check.code,level:['Partial','Unavailable','Unsupported'].includes(check.status)?'warn':'error',
      outcome:check.status === 'Partial'?'partial':'failed'});
  }
}
const performanceSources = ['cpu','memory','capacity','activity','restart','updates','health','uptime','temp','startup'];
export function performanceCoverage(data) {
  return attachObservation({mode:'live',device:{},collectionCoverage:[]},data,performanceSources);
}
// Use the same source labels as a real observation for an unavailable helper.
// An absent or blocked process must not silently reduce the denominator.
const performanceNames = performanceCoverage({schemaVersion:1,collectedAt:new Date(0).toISOString()}).map(item=>item.name);
async function probeDirectory(directory) {
  await mkdir(directory,{recursive:true});
  const file = path.join(directory,'.eventtrail-check-'+randomUUID());
  const handle = await open(file,'wx',0o600);
  try { await handle.writeFile('EventTrail'); }
  finally { try { await handle.close(); } finally { await unlink(file); } }
}
async function requireFile(file) {
  if (!(await lstat(file)).isFile()) throw Object.assign(new Error(),{code:'ENOENT'});
}
function requireMatching(version,result) {
  if (result?.version !== version || result?.protocolVersion !== PROTOCOL_VERSION) {
    throw Object.assign(new Error(),{code:'protocol-mismatch'});
  }
}

// Discovery invokes only metadata and a deterministic arithmetic self-test.
// The separate user-requested preflight reads providers and discards their data.
export function createDiagnostics({collectors,version,installation,storageDirectory,logger,onLog,
  platform = process.platform,arch = process.arch,release = os.release(),now = Date.now,
  statusRunner = runStatus,moduleRunner = runModule,nativeRunner = runNative}) {
  const compatible = platform === 'win32' && arch === 'x64' && Number(release.split('.')[0]) >= 10;
  const platformLabel = compatible ? 'Windows x64 · compatible' : 'Requires Windows 10 or later · x64';
  let lastPreflight = {storage:'Not checked',providers:[]}, metadata, pending;
  async function checkCollector(performance,signal) {
    const name = performance ? 'Performance' : 'Investigation & health';
    const runtime = performance ? '.NET Framework 4.8' : 'Bundled .NET 10';
    const file = performance ? collectors.performance : collectors.investigation;
    let result;
    try {
      if (!compatible) throw Object.assign(new Error(),{code:'PLATFORM'});
      await requireFile(file);
      signal?.throwIfAborted();
      if (performance) {
        await requireFile(file+'.config');
        const selfTest = await nativeRunner(file,{operation:'self-test'},{signal,onLog,timeout:10000});
        if (selfTest?.success !== true) throw Object.assign(new Error(),{code:'invalid-output'});
        // runNative rejects every output line with a mismatched protocol.
        result = {version:selfTest.version,protocolVersion:PROTOCOL_VERSION};
      } else result = await statusRunner(collectors.directory,signal,{onLog});
      requireMatching(version,result);
      const {protocolVersion} = result;
      return {item:{name,version,protocolVersion,status:'Ready',runtime,detail:runtime+' loaded and responded.'},result};
    } catch (error) {
      signal?.throwIfAborted();
      const failure = issue(error);
      if (failure.code === 'ET-PROTOCOL-MISMATCH' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(result?.version)) {
        failure.detail = `Received v${result.version}. Expected v${version} and protocol ${PROTOCOL_VERSION}. Restore matching files.`;
      }
      onLog({level:'error',component:performance?'performance':'collector',module:performance?'self-test':'status',
        outcome:'failed',nativeCode:error.nativeCode ?? error.code,code:failure.code});
      return {item:{name,runtime,...failure}};
    }
  }
  async function discover(signal) {
    const [investigation,performance] = await Promise.all([checkCollector(false,signal),checkCollector(true,signal)]);
    const status = investigation.result;
    metadata = {version,installation,platform:platformLabel,privilege:typeof status?.elevated !== 'boolean' ? 'Unknown' : status.elevated?'Elevated':'Standard',
      deviceName:status?.deviceName ?? '',edition:status?.edition ?? '',build:status?.build ?? '',
      collectors:[investigation.item,performance.item]};
  }
  function snapshot() { return {...metadata,...lastPreflight,...logger.summary()}; }
  async function getStatus(signal) {
    pending ??= discover(signal).finally(()=>{ pending = undefined; });
    await pending;
    await logger.flush();
    return snapshot();
  }
  async function preflight(signal) {
    const started = now();
    await getStatus(signal);
    signal.throwIfAborted();
    let storage = 'Writable';
    try { await probeDirectory(storageDirectory); }
    catch (error) {
      storage = 'Write failed';
      onLog({component:'storage',code:'ET-STORAGE-FAILED',level:'error',outcome:'failed',nativeCode:error.code});
    }
    const logReady = await logger.probe();
    const bounds = {start:new Date(started-60000).toISOString(),end:new Date(started).toISOString()};
    const checks = [];
    for (const module of MODULES) {
      signal.throwIfAborted();
      let coverage;
      try {
        if (metadata.collectors[0].status !== 'Ready') {
          const {detail,code} = metadata.collectors[0];
          checks.push(...missingCoverage(module.id,{}).map(({name})=>({name,status:'Skipped',detail,code})));
          continue;
        }
        ({coverage} = await moduleRunner(collectors.directory,module,bounds,signal,{onLog,timeout:20000}));
      } catch (error) {
        signal.throwIfAborted();
        const failure = issue(error);
        checks.push(...missingCoverage(module.id,{}).map(({name})=>({name,...failure})));
        continue;
      }
      checks.push(...coverage.map(sourceCheck));
      logCoverage(coverage,onLog);
    }
    signal.throwIfAborted();
    if (metadata.collectors[1].status === 'Ready') {
      try {
        const data = await nativeRunner(collectors.performance,{operation:'performance.collect'},{signal,onLog,timeout:30000});
        signal.throwIfAborted();
        const coverage = performanceCoverage(data);
        checks.push(...coverage.map(sourceCheck));
        logCoverage(coverage,onLog);
      } catch (error) {
        signal.throwIfAborted();
        const failure = issue(error);
        checks.push(...performanceNames.map(name=>({name,...failure})));
      }
    } else {
      const {detail,code} = metadata.collectors[1];
      checks.push(...performanceNames.map(name=>({name,status:'Skipped',detail,code})));
    }
    const complete = checks.every(check=>check.status === 'Read') && storage === 'Writable' && logReady;
    lastPreflight = {storage,providers:checks,checkedAt:new Date(now()).toISOString(),logReady};
    onLog({component:'diagnostics',code:complete?'ET-OPERATION-COMPLETE':'ET-OPERATION-PARTIAL',level:complete?'info':'warn',
      durationMs:now()-started,outcome:complete?'completed':'partial'});
    await logger.flush();
    return snapshot();
  }
  return {getStatus,preflight,snapshot};
}

export function validateCopy(text) {
  if (typeof text !== 'string' || !text || Buffer.byteLength(text,'utf8') > 1024*1024 || text.includes('\0')) {
    throw new Error('Choose text up to 1 MiB to copy.');
  }
  return text;
}

export const supportLimit = 256*1024;
export function createSupport({logger,snapshot,now = Date.now}) {
  let preview;
  return {
    async prepare() {
      const status = snapshot();
      if (!status.version) throw new Error('Refresh application status first.');
      // Projection intentionally excludes identity, device, case/operation IDs,
      // free text, timestamps of user activity outside the operational log and paths.
      const payload = {
        schemaVersion:1,generatedAt:new Date(now()).toISOString(),appVersion:status.version,
        installation:status.installation,platform:status.platform,privilege:status.privilege,
        logging:status.logging,storage:status.storage,checkedAt:status.checkedAt,logReady:status.logReady,
        collectors:status.collectors.map(({name,status,version,protocolVersion,code})=>({name,status,version,protocolVersion,code})),
        providers:status.providers.map(({name,status,code})=>({name,status,code})),
        logs:[]
      };
      try {
        const {entries} = await logger.query();
        payload.logs = entries.map(({operationId,investigationId,...item})=>item);
      } catch { payload.logsUnavailable = true; }
      let text = JSON.stringify(payload,null,2);
      while (Buffer.byteLength(text) > supportLimit && payload.logs.length) {
        payload.logs.pop();
        text = JSON.stringify(payload,null,2);
      }
      if (Buffer.byteLength(text) > supportLimit) throw new Error('Support preview exceeds 256 KiB.');
      preview = {id:randomUUID(),text,expires:now()+300000};
      return {id:preview.id,text};
    },
    consume(id) {
      if (!preview || id !== preview.id || now() >= preview.expires) throw Object.assign(new Error('Review a fresh support preview before exporting.'),{code:'INVALID_INPUT'});
      const {text} = preview;
      preview = undefined;
      return text;
    }
  };
}
