import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runCollector, runModule, runStatus, runHealth, parseHealthResult, HEALTH_SOURCES } from '../lib/collector-runner.mjs';
import { collectorPaths, COLLECTOR_FILES, PROTOCOL_VERSION } from '../lib/collector-contract.mjs';
import { MODULES, moduleById } from '../lib/modules.mjs';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const packaged = process.argv.includes('--bundled');
const resources = packaged ? path.join(root, 'release-desktop', 'win-unpacked', 'resources') : undefined;
const { directory:collectorDirectory, investigation:executable } = collectorPaths(root, resources);
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const eventSources = {
  applications:['Application warnings and failures','Application crash reporting','Installer outcomes'],
  'windows-update':['Windows Update system outcomes','Windows Update operational failures','Windows Update operational outcomes'],
  networking:['Wireless connection outcomes','DNS lookup timeouts','Network driver warnings'],
  system:['System warnings and failures','Setup warnings and failures','Service history','Restart history','Servicing outcomes','Device installation']
};
const snapshotFields = {
  'Current network adapters':['Name','InterfaceDescription','InterfaceGuid','ifIndex','Status','LinkSpeed','DriverVersion'],
  'Current IP configuration':['InterfaceAlias','InterfaceIndex','IPv4Addresses','IPv4Gateway','DnsServers'],
  'Current network profiles':['Name','InterfaceAlias','InterfaceIndex','NetworkCategory','IPv4Connectivity','IPv6Connectivity']
};
let stage = 'platform';

function ensure(condition, check) {
  if (!condition) throw Object.assign(new Error(check), {validation:check});
}

function parseJson(text, check) {
  try { return JSON.parse(String(text).replace(/^\uFEFF/, '').trim()); }
  catch { throw Object.assign(new Error(check), {validation:check}); }
}

function utc(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/.test(value) && Number.isFinite(Date.parse(value));
}

function object(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function limitedText(value, limit) { return typeof value === 'string' && value.length <= limit; }

function validateResult(result, module, timeWindow) {
  const prefix = `${module.id}:`;
  ensure(result.protocolVersion === PROTOCOL_VERSION, prefix+'protocol-version');
  ensure(result.moduleId === module.id && object(result.device) && typeof result.device.name === 'string' && typeof result.device.os === 'string', prefix+'module-device-schema');
  ensure(Array.isArray(result.events) && Array.isArray(result.coverage) && Array.isArray(result.snapshots), prefix+'collection-arrays');
  const coverage = new Map();
  for (const source of result.coverage) {
    ensure(source.moduleId === module.id && typeof source.name === 'string' && !coverage.has(source.name), prefix+'unique-source-module');
    ensure(['read','partial','unavailable'].includes(source.status) && Number.isInteger(source.count) && source.count >= 0 && typeof source.capped === 'boolean', prefix+'coverage-status-count');
    const snapshot = source.kind === 'snapshot';
    ensure(source.limit === (snapshot ? 256 : 200) && source.count <= source.limit, prefix+'source-limit');
    if (!snapshot && source.capped && source.count < source.limit) ensure(source.status === 'partial' && object(source.error), prefix+'capped-missing-records');
    if (!snapshot && source.count === source.limit) ensure(source.capped, prefix+'event-limit-marked-capped');
    if (source.status === 'unavailable') ensure(source.count === 0 && object(source.error), prefix+'unavailable-error');
    if (source.error) ensure(typeof source.error.code === 'string' && typeof source.error.message === 'string' && (source.error.nativeCode === undefined || typeof source.error.nativeCode === 'string'), prefix+'native-error-schema');
    if (snapshot) ensure(module.id === 'networking' && Object.hasOwn(snapshotFields, source.name), prefix+'snapshot-source');
    else ensure(eventSources[module.id].includes(source.name) && typeof source.log === 'string' && object(source.filter) && ['providers','ids','levels'].every(key => Array.isArray(source.filter[key])), prefix+'event-source-scope');
    coverage.set(source.name,source);
  }
  const expected = [...eventSources[module.id],...(module.id === 'networking' ? Object.keys(snapshotFields) : [])];
  ensure(coverage.size === expected.length && expected.every(name => coverage.has(name)), prefix+'complete-source-coverage');
  const counts = new Map();
  for (const event of result.events) {
    const source = coverage.get(event.sourceName);
    ensure(event.moduleId === module.id && source && source.kind !== 'snapshot' && event.log === source.log, prefix+'event-source-module');
    ensure(Number.isInteger(event.id) && Number.isInteger(event.level) && Number.isSafeInteger(event.recordId) && event.recordId >= 0 && typeof event.provider === 'string', prefix+'event-identity-schema');
    ensure(utc(event.time) && Date.parse(event.time) >= Date.parse(timeWindow.start) && Date.parse(event.time) <= Date.parse(timeWindow.end), prefix+'absolute-utc-window');
    ensure(limitedText(event.message,32768) && limitedText(event.xml,65536) && object(event.data) && Object.values(event.data).every(value => limitedText(value,16384)), prefix+'raw-field-limits');
    ensure(typeof event.activityId === 'string' && Array.isArray(event.properties) && event.properties.every(value => limitedText(value,16384)) && Array.isArray(event.truncatedFields) && event.truncatedFields.every(value => typeof value === 'string') && Array.isArray(event.readErrors) && event.readErrors.every(value => typeof value === 'string'), prefix+'event-detail-schema');
    if (event.renderError !== undefined) ensure(limitedText(event.renderError,16384), prefix+'render-error-limit');
    const {providers,ids,levels} = source.filter;
    ensure(!ids.length || ids.includes(event.id), prefix+'event-id-filter');
    ensure(!levels.length || levels.includes(event.level), prefix+'event-level-filter');
    ensure(!providers.length || providers.some(pattern => pattern.endsWith('*') ? event.provider.toLowerCase().startsWith(pattern.slice(0,-1).toLowerCase()) : event.provider.toLowerCase() === pattern.toLowerCase()), prefix+'event-provider-filter');
    counts.set(event.sourceName,(counts.get(event.sourceName) || 0)+1);
  }
  for (const name of eventSources[module.id]) ensure((counts.get(name) || 0) === coverage.get(name).count, prefix+'retained-source-count');

  const snapshots = new Set();
  for (const snapshot of result.snapshots) {
    ensure(snapshot.moduleId === module.id && module.id === 'networking' && Object.hasOwn(snapshotFields,snapshot.name) && !snapshots.has(snapshot.name), prefix+'snapshot-module-name');
    ensure(utc(snapshot.collectedAt) && snapshot.historical === false && Array.isArray(snapshot.details), prefix+'snapshot-utc-schema');
    ensure(snapshot.details.length === coverage.get(snapshot.name).count && snapshot.details.length <= 256, prefix+'snapshot-count');
    for (const record of snapshot.details) {
      ensure(object(record) && snapshotFields[snapshot.name].every(key => Object.hasOwn(record,key)), prefix+'snapshot-record-fields');
      if (snapshotFields[snapshot.name].some(key => record[key] === null)) ensure(Array.isArray(record.Limitations) && record.Limitations.length > 0, prefix+'missing-field-limitations');
    }
    snapshots.add(snapshot.name);
  }
  ensure(snapshots.size === (module.id === 'networking' ? 3 : 0), prefix+'snapshot-source-count');
  const sources = [...coverage.values()];
  return {module:module.id,events:result.events.length,eventSources:eventSources[module.id].length,snapshots:snapshots.size,read:sources.filter(source => source.status === 'read').length,partial:sources.filter(source => source.status === 'partial').length,unavailable:sources.filter(source => source.status === 'unavailable').length,capped:sources.filter(source => source.capped).length};
}

function validateSystem(data, module, timeWindow) {
  const events = data.coverage.filter(source => source.kind !== 'snapshot');
  const counts = validateResult({...data, coverage:events, snapshots:[]}, module, timeWindow);
  const health = data.coverage.filter(source => source.kind === 'snapshot');
  ensure(health.length === HEALTH_SOURCES.length && HEALTH_SOURCES.every(name => health.some(s => s.name === name)), 'health-source-coverage');
  for (const source of health) {
    const snapshot = data.snapshots.find(item => item.name === source.name);
    const limit = source.name === 'Service status' ? 1024 : 256;
    ensure(snapshot && utc(snapshot.collectedAt) && snapshot.historical === false &&
      source.count === snapshot.details.length && source.limit === limit && source.count <= limit, 'health-snapshot-shape');
    ensure(['read','partial','unavailable'].includes(source.status), 'health-coverage-status');
    if (source.status === 'read') ensure(['collected','not-applicable'].includes(snapshot.state),'health-read-state');
    else ensure(source.capped || (typeof source.error?.code === 'string' && typeof source.error.message === 'string'),'health-error-type');
    counts[source.status]++;
    if (source.capped) counts.capped++;
    const fields = {
      'Device inventory':['Manufacturer','Model','Processor','MemoryBytes','OSVersion','OSEdition','OSBuild','BiosVersion','VideoControllers','LastBootTime'],
      'Battery health':['Id','State','Name'],
      'Storage space':['Drive','FileSystem','SizeBytes','FreeBytes'],
      'Storage health':['Id','Name','SizeBytes','HealthStatus','OperationalStatus','Wear','Temperature','PowerOnHours','ReadErrorsUncorrected','WriteErrorsUncorrected','CounterError'],
      'Service status':['Name','DisplayName','State','StartMode','Dependencies','DependenciesComplete']
    };
    for (const item of snapshot.details) {
      ensure(object(item) && fields[source.name].every(key=>Object.hasOwn(item,key)),'health-record-fields');
      if (source.name === 'Service status') ensure(Array.isArray(item.Dependencies) && typeof item.DependenciesComplete === 'boolean','health-service-dependencies');
      if (source.name === 'Battery health') ensure(item.State === 'not-present' ? snapshot.state === 'not-applicable' :
        item.State === 'present' && ['DesignedCapacity','FullChargedCapacity','CycleCount'].every(key=>Object.hasOwn(item,key)), 'health-battery-presence');
    }
  }
  ensure(data.snapshots.length===HEALTH_SOURCES.length,'health-complete-source-coverage');
  return {...counts, snapshots:data.snapshots.length, healthSources:health.length};
}

async function powershellJson(command, environment = {}) {
  const encoded = Buffer.from(command,'utf16le').toString('base64');
  const {stdout} = await execute(powershell,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',encoded],{windowsHide:true,shell:false,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,env:{...process.env,...environment}});
  return parseJson(stdout,'powershell-json');
}

const policyQuery = `$ErrorActionPreference='Stop'; $principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent()); [ordered]@{policies=@(Get-ExecutionPolicy -List | ForEach-Object { [ordered]@{scope=[string]$_.Scope;policy=[string]$_.ExecutionPolicy} });elevated=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)} | ConvertTo-Json -Compress -Depth 4`;
function policyState(value) {
  ensure(Array.isArray(value) && value.length === 5 && value.every(item => typeof item.scope === 'string' && typeof item.policy === 'string'),'execution-policy-list-schema');
  return JSON.stringify(value.slice().sort((a,b) => a.scope.localeCompare(b.scope)));
}

async function restrictedChecks(timeWindow) {
  const command = `
$ErrorActionPreference='Stop'
$before=@(Get-ExecutionPolicy -List | ForEach-Object { [ordered]@{scope=[string]$_.Scope;policy=[string]$_.ExecutionPolicy} })
$effective=[string](Get-ExecutionPolicy)
if ($effective -ne 'Restricted') { throw 'The child effective execution policy must be Restricted.' }
$principal=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'The child must use a non-elevated token.' }
$raw=& $env:EVENTTRAIL_CHECK_COLLECTOR '--self-test'
if ($LASTEXITCODE -ne 0) { throw 'Native collector self-test failed.' }
$self=$raw | ConvertFrom-Json
if (-not $self.success -or $self.protocolVersion -ne ${PROTOCOL_VERSION}) { throw 'Native collector did not report compatible self-test success.' }
$raw=& $env:EVENTTRAIL_CHECK_COLLECTOR '--health'
if ($LASTEXITCODE -ne 0) { throw 'Native health collection failed under Restricted policy.' }
$health=$raw | ConvertFrom-Json
if ($health.protocolVersion -ne ${PROTOCOL_VERSION} -or $health.moduleId -ne 'system' -or @($health.snapshots).Count -ne ${HEALTH_SOURCES.length} -or @($health.coverage).Count -ne ${HEALTH_SOURCES.length}) { throw 'Invalid native health response.' }
$raw=& $env:EVENTTRAIL_CHECK_COLLECTOR '--module' 'applications' '--start-utc' $env:EVENTTRAIL_CHECK_START '--end-utc' $env:EVENTTRAIL_CHECK_END
if ($LASTEXITCODE -ne 0) { throw 'Native applications collection failed under Restricted policy.' }
$live=$raw | ConvertFrom-Json
if ($live.protocolVersion -ne ${PROTOCOL_VERSION} -or $live.moduleId -ne 'applications' -or @($live.coverage).Count -ne 3 -or @($live.snapshots).Count -ne 0) { throw 'Restricted live collection returned an unexpected module schema.' }
$start=[DateTimeOffset]::Parse($env:EVENTTRAIL_CHECK_START)
$end=[DateTimeOffset]::Parse($env:EVENTTRAIL_CHECK_END)
foreach ($event in @($live.events)) {
  if ($event.moduleId -ne 'applications' -or $event.time -notmatch '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,7})?Z$') { throw 'Restricted live collection returned invalid event metadata.' }
  $time=[DateTimeOffset]::Parse($event.time)
  if ($time -lt $start -or $time -gt $end) { throw 'Restricted live collection returned an event outside the fixed UTC window.' }
}
foreach ($source in @($live.coverage)) {
  if ($source.moduleId -ne 'applications' -or $source.limit -ne 200 -or $source.count -gt 200 -or $source.count -lt 0 -or $source.status -notin @('read','partial','unavailable')) { throw 'Restricted live collection returned invalid source coverage.' }
  if (@($live.events | Where-Object sourceName -eq $source.name).Count -ne $source.count) { throw 'Restricted live collection source counts did not match retained events.' }
}
$counts=[ordered]@{module='applications';events=@($live.events).Count;eventSources=@($live.coverage).Count;snapshots=0;read=@($live.coverage | Where-Object status -eq 'read').Count;partial=@($live.coverage | Where-Object status -eq 'partial').Count;unavailable=@($live.coverage | Where-Object status -eq 'unavailable').Count;capped=@($live.coverage | Where-Object capped -eq $true).Count}
$after=@(Get-ExecutionPolicy -List | ForEach-Object { [ordered]@{scope=[string]$_.Scope;policy=[string]$_.ExecutionPolicy} })
[ordered]@{effective=$effective;before=$before;after=$after;success=$self.success;tests=$self.tests;nonElevatedToken=$true;live=$counts;healthSources=@($health.snapshots).Count} | ConvertTo-Json -Compress -Depth 6
`;
  const encoded = Buffer.from(command,'utf16le').toString('base64');
  const {stdout} = await execute(powershell,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Restricted','-EncodedCommand',encoded],{windowsHide:true,shell:false,encoding:'utf8',timeout:155000,maxBuffer:1024*1024,env:{...process.env,EVENTTRAIL_CHECK_COLLECTOR:executable,EVENTTRAIL_CHECK_START:timeWindow.start,EVENTTRAIL_CHECK_END:timeWindow.end}});
  const result = parseJson(stdout,'restricted-checks-json');
  ensure(result.effective === 'Restricted' && result.nonElevatedToken === true && result.success === true && Number.isInteger(result.tests) && result.tests > 0,'restricted-policy-native-checks');
  ensure(policyState(result.before) === policyState(result.after),'restricted-child-policy-unchanged');
  ensure(result.live?.module === 'applications' && Number.isInteger(result.live.events) && result.live.events >= 0 && result.live.eventSources === 3,'restricted-live-collection-counts');
  ensure(result.healthSources===HEALTH_SOURCES.length,'restricted-native-health');
  console.log(JSON.stringify({check:'restricted-live-module',...result.live,healthSources:result.healthSources}));
  return result;
}

async function cancellationCheck(timeWindow, health = false) {
  const controller = new AbortController();
  let child;
  let exit;
  const observeExecute = (file,args,options) => {
    const pending = execute(file,args,options);
    child = pending.child;
    exit = new Promise(resolve => child.once('close',(code,signal) => resolve({code,signal})));
    return pending;
  };
  const collecting = health ? runHealth(collectorDirectory,controller.signal,{execute:observeExecute})
    : runCollector(collectorDirectory,moduleById('networking'),timeWindow,controller.signal,{execute:observeExecute});
  setImmediate(() => controller.abort());
  let cancelled = false;
  let failure;
  try { await collecting; }
  catch (error) {
    cancelled = error.name === 'AbortError' || error.code === 'ABORT_ERR';
    if (!cancelled) failure = error;
  }
  ensure(child && Number.isInteger(child.pid) && exit,'native-cancellation-spawned-helper');
  let timer;
  try {
    await Promise.race([exit,new Promise((_,reject) => { timer = setTimeout(() => reject(Object.assign(new Error('cancelled-helper-exit-timeout'),{validation:'cancelled-helper-exit-timeout'})),10000); })]);
  } catch (error) {
    // Cleanup targets only the exact helper process launched for this check.
    child.kill('SIGKILL');
    throw error;
  } finally { clearTimeout(timer); }
  ensure(child.exitCode !== null || child.signalCode !== null,'native-cancellation-helper-exited');
  if (failure) throw failure;
  ensure(cancelled,'native-cancellation-interrupts-helper');
  return {cancelled:true,childExited:true};
}

async function main() {
  ensure(process.platform === 'win32','windows-required');
  stage = 'published-collector';
  for (const file of COLLECTOR_FILES) await access(path.join(collectorDirectory, file));
  stage = 'execution-policy-before';
  const before = await powershellJson(policyQuery);
  ensure(before.elevated === false,'standard-permissions-required');
  const policyBefore = policyState(before.policies);
  // Restricted-child and direct collections share these exact absolute bounds.
  const anchor = new Date().toISOString();
  const timeWindow = {start:new Date(Date.parse(anchor)-24*3600000).toISOString(),end:anchor};
  let policyAfter;
  let moduleCounts = [];
  let restrictedTests = 0;
  let bundledTests = 0;
  let restrictedEvents = 0;
  let cancellation, healthCancellation;
  try {
    stage = 'restricted-native-checks';
    const restricted = await restrictedChecks(timeWindow);
    restrictedTests = restricted.tests;
    restrictedEvents = restricted.live.events;
    stage = 'bundled-runtime-self-test';
    const missingRoot = path.join(os.tmpdir(),`eventtrail-no-dotnet-${randomUUID()}`);
    const {stdout} = await execute(executable,['--self-test'],{windowsHide:true,shell:false,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,env:{...process.env,DOTNET_ROOT:missingRoot,DOTNET_ROOT_X64:missingRoot,'DOTNET_ROOT(x86)':missingRoot,DOTNET_MULTILEVEL_LOOKUP:'0'}});
    const bundled = parseJson(stdout,'bundled-runtime-json');
    ensure(bundled.protocolVersion === PROTOCOL_VERSION && bundled.success === true && Number.isInteger(bundled.tests) && bundled.tests > 0,'bundled-runtime-native-self-test');
    bundledTests = bundled.tests;
    const fixtures = bundled.healthFixtures;
    const normal = parseHealthResult(JSON.stringify(fixtures.normal));
    const denied = parseHealthResult(JSON.stringify(fixtures.denied));
    ensure(normal.coverage.length === HEALTH_SOURCES.length && denied.coverage.find(item=>item.name==='Battery health')?.error?.code === 'permission-denied','native-health-fixtures');
    stage = 'native-status';
    const status = await runStatus(collectorDirectory);
    const metadata = JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
    ensure(status.version === metadata.version && status.elevated === false,'native-status-version-privileges');

    for (const module of MODULES) {
      stage = `live-${module.id}`;
      const data = await runModule(collectorDirectory,module,timeWindow);
      const counts = module.id === 'system' ? validateSystem(data,module,timeWindow) : validateResult(data,module,timeWindow);
      moduleCounts.push(counts);
      console.log(JSON.stringify({check:'live-module',...counts}));
    }
    stage = 'native-cancellation';
    cancellation = await cancellationCheck(timeWindow);
    stage = 'health-cancellation';
    healthCancellation = await cancellationCheck(timeWindow,true);
  } finally {
    const priorStage = stage;
    stage = 'execution-policy-after';
    const after = await powershellJson(policyQuery);
    ensure(after.elevated === false,'standard-permissions-unchanged');
    policyAfter = policyState(after.policies);
    ensure(policyBefore === policyAfter,'execution-policy-list-unchanged');
    stage = priorStage;
  }
  console.log(JSON.stringify({success:true,modules:moduleCounts.length,windowHours:24,events:moduleCounts.reduce((total,module) => total+module.events,0),restrictedSelfTests:restrictedTests,restrictedLiveEvents:restrictedEvents,bundledRuntimeSelfTests:bundledTests,cancellation:cancellation.cancelled,cancelledChildExited:cancellation.childExited,healthCancellation:healthCancellation.cancelled && healthCancellation.childExited,standardPermissions:true,nonElevatedToken:before.elevated === false,executionPoliciesUnchanged:policyBefore === policyAfter}));
}

main().catch(error => {
  // Child stdout/stderr can contain private log data. Only print the check name.
  console.error(JSON.stringify({success:false,stage,check:error.validation || String(error.code || error.name || 'check-failed')}));
  process.exitCode = 1;
});
