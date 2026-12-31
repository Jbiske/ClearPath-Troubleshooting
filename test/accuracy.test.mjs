import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { analyzeInvestigation } from '../lib/analysis.mjs';
import { createInvestigation, recordAction } from '../lib/investigation.mjs';
import { allowedReference, validateSavedScans } from '../lib/desktop-policy.mjs';
import { normalizeEvent } from '../lib/normalize.mjs';
import { explainCode } from '../lib/diagnostic-codes.mjs';
import { readHistory } from '../lib/private-storage.mjs';

const now='2026-12-12T12:00:00.000Z';
const operational='Microsoft-Windows-WindowsUpdateClient/Operational';
let recordId=0;
function event(log,provider,id,minute,data={},level=2) {
  return {provider,id,log,level,time:new Date(Date.parse(now)-3600000+minute*60000).toISOString(),
    recordId:++recordId,data,message:'Données de diagnostic',xml:'<Event>Fixture</Event>',
    moduleId:log==='Application'?'applications':provider.endsWith('WindowsUpdateClient')?'windows-update':'system'};
}
const crash=(minute,changes={})=>event('Application','Application Error',1000,minute,{
  AppName:'Sample.exe',AppVersion:'1.0',ModuleName:'example.dll',ModuleVersion:'4.0',ExceptionCode:'c0000005',...changes});
const hang=(minute,changes={})=>event('Application','Application Hang',1002,minute,{
  ExeFileName:'C:\\Test\\Sample.exe',AppVersion:'1.0',HangType:'Cross-process',...changes});
const report=(minute,type,fields={})=>event('Application','Windows Error Reporting',1001,minute,{
  EventName:type,P1:'Sample.exe',P2:'1.0',...fields},4);
const update=(id,minute,fields={},log='System')=>event(log,'Microsoft-Windows-WindowsUpdateClient',id,minute,{
  updateGuid:'{00FF00FF-0011-0022-0033-004400550066}',updateRevisionNumber:'3',updateTitle:'Example cumulative update',
  ...([20,25,31].includes(id)?{errorCode:'0x80072ee7'}:{}),...fields},id===19||id===21?4:2);
function analyze(profileId,events,extra={},previous) {
  const session=createInvestigation({mode:'targeted',profileId,hours:24,problemDescription:''},previous,now);
  return analyzeInvestigation({...session,events,mode:'demo',collectedAt:now,status:'completed',device:{name:'FIXTURE'},
    collectionCoverage:[{name:'Fixture',moduleId:'applications',status:'read',count:events.length}],...extra});
}
const finding=(session,type)=>session.findings.find(item=>item.failureType===type);

test('recognized providers require the supported channel and ID while unmatched records remain inspectable',()=>{
  const fixtures=[crash(1),hang(2),report(3,'APPCRASH'),update(20,4),update(25,5,{},operational),
    event('System','EventLog',6008,6),event('System','Microsoft-Windows-DNS-Client',1014,7),
    event('System','Service Control Manager',7031,8),event('System','disk',153,9),
    event('System','Microsoft-Windows-WHEA-Logger',18,10),event('System','Microsoft-Windows-Kernel-Power',41,11),
    event('System','Microsoft-Windows-WER-SystemErrorReporting',1001,12),event('Setup','Microsoft-Windows-Servicing',3,13),
    event('Microsoft-Windows-WLAN-AutoConfig/Operational','Microsoft-Windows-WLAN-AutoConfig',8002,14),
    event('Microsoft-Windows-Kernel-PnP/Configuration','Microsoft-Windows-Kernel-PnP',411,15),
    event('Application','MsiInstaller',11708,16),event('System','Microsoft-Windows-DistributedCOM',10016,17)];
  for (const item of fixtures) {
    assert.equal(normalizeEvent(item).recognized,true,item.provider);
    assert.equal(normalizeEvent({...item,provider:'Unrelated'}).recognized,false,item.provider);
  }
  const result=analyze('general',fixtures.map(item=>({...item,log:'Unrelated'})));
  assert.equal(result.events.length,fixtures.length);
  assert.ok(result.events.every(item=>!item.recognized && item.xml==='<Event>Fixture</Event>'));
  assert.ok(result.findings.every(item=>item.priority==='info' && !item.codeExplanation));
  assert.equal(result.correlations.length,0);
  assert.equal(result.summary.evidence.length,0);
});

test('crash signatures compare versions and compatible WER metadata without doubling the incident count',()=>{
  const events=[event('Application','MsiInstaller',11707,1,{ProductName:'Example Suite'},4),
    crash(2,{IntegratorReportId:'{example-id}'}),
    report(3,'APPCRASH',{ReportId:'EXAMPLE-ID',P4:'example.dll',P5:'4.0',P7:'c0000005'}),
    crash(20,{AppVersion:'2.0',ModuleVersion:'4.1'})];
  const result=analyze('crashes',events);
  const item=finding(result,'app-crash');
  assert.equal(item.count,2);
  assert.equal(item.codeExplanation.symbol,'STATUS_ACCESS_VIOLATION');
  assert.match(item.meaning,/names alone do not prove/);
  assert.match(item.context.join(' '),/App version.*1\.0 × 1, 2\.0 × 1/);
  assert.match(item.context.join(' '),/Module version.*4\.0 × 1, 4\.1 × 1/);
  assert.match(item.context.join(' '),/successful installation.*Example Suite/);
  assert.match(item.context.join(' '),/Windows Error Reporting.*APPCRASH/);
  assert.equal(finding(result,'crash-report').status,'context');
  assert.equal(item.relatedEventKeys.length,2);
  assert.doesNotThrow(()=>validateSavedScans([result]));
  const paths=normalizeEvent(crash(2,{AppName:null,AppPath:'C:\\local\\Sample.exe',ModuleName:'',ModulePath:'C:\\dll\\example.dll'}));
  assert.equal(paths.structured.appName,'Sample.exe');
  assert.equal(paths.structured.faultingModule,'example.dll');
  const bex=normalizeEvent(report(3,'BEX64',{P7:'00000001',P8:'c0000374'}));
  assert.equal(bex.structured.exceptionCode,'0xc0000374');
});

test('contradictory report signatures stay available without inferred crash links',()=>{
  for (const mismatch of [{P1:'Other.exe'},{P2:'3.1'},{P4:'another.dll'},{P5:'3.1'},{P7:'c0000374'},{ReportId:'other-id'}]) {
    const result=analyze('crashes',[crash(1,{IntegratorReportId:'first-id'}),report(2,'APPCRASH',mismatch)]);
    assert.equal(result.correlations.length,0);
    assert.equal(result.events.length,2);
  }
  const other=analyze('crashes',[crash(1),report(2,'UnknownSignature',{P7:'c0000005'})]);
  assert.equal(other.events.length,2);
  assert.equal(other.events[1].recognized,false);
  assert.equal(other.correlations.length,0);
});

test('hang patterns separate hang types and retain related reports as context',()=>{
  const result=analyze('crashes',[hang(1),hang(2),report(3,'AppHangB1',{P4:'not-a-module',P7:'c0000005'}),
    hang(18,{HangType:'Other'}),report(20,'AppHangXProcB1'),report(22,'APPCRASH')]);
  const patterns=result.findings.filter(item=>item.failureType==='app-hang');
  assert.deepEqual(patterns.map(item=>item.count),[2,1]);
  assert.equal(patterns[0].structured.appName,'Sample.exe');
  assert.equal(patterns[0].structured.hangType,'Cross-process');
  assert.deepEqual(patterns[0].relatedEventKeys,[result.events[2].eventKey]);
  assert.equal(finding(result,'hang-report').priority,'info');
  assert.equal(result.events[2].structured.faultingModule,'');
  assert.equal(result.events[2].structured.exceptionCode,'');
  assert.equal(finding(result,'crash-report').relatedEventKeys.length,0);
});

test('versions after a technician action retain the earlier run and require matching device identity',()=>{
  const earlier=analyze('crashes',[crash(1)]);
  recordAction(earlier,{type:'action',text:'Checked application version with the user.'});
  const next=analyze('crashes',[crash(20,{AppVersion:'2.0'})],{},earlier);
  assert.match(finding(next,'app-crash').context.join(' '),/earlier run 1\.0 .*this run 2\.0/);
  assert.equal(next.comparison.recurring[0].newEventCount,1);
  assert.equal(next.runs[0].findings[0].structured.appVersion,'1.0');
  assert.deepEqual(next.caseNotes,earlier.caseNotes);
  assert.equal(next.caseStatus,'new');
  const other=analyze('crashes',[crash(20,{AppVersion:'2.0'})],{device:{name:'OTHER'}},earlier);
  assert.doesNotMatch(finding(other,'app-crash').context.join(' '),/earlier run/);
});

test('corrupt or unavailable fixture history fails validation and preserves its original bytes',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'eventtrail-history-fixture-'));
  const file=join(directory,'fixture.json');
  t.after(async()=>{
    await unlink(file).catch(error=>{if(error.code!=='ENOENT') throw error;});
    await rmdir(directory);
  });
  await assert.rejects(readHistory(file),{code:'ENOENT'});
  for (const invalid of ['[{"mode":','[{"mode":"live"}]']) {
    await writeFile(file,invalid);
    const source=await readHistory(file);
    assert.throws(()=>validateSavedScans(JSON.parse(source)),/JSON|not valid/i);
    await assert.rejects(readHistory(file,2),{code:'EFBIG'});
    assert.equal(await readFile(file,'utf8'),invalid);
  }
});

test('revision and ID mismatches cannot clear an update failure even with identical titles',()=>{
  const failure=update(20,1);
  const success=update(19,2,{updateGuid:'00ff00ff-0011-0022-0033-004400550066',updateRevisionNumber:'003'});
  assert.equal(analyze('updates',[failure,success]).findings[0].status,'recovery-observed');
  for (const patch of [{updateGuid:''},{updateGuid:'{00000000-0000-0000-0000-000000000000}'},
    {updateRevisionNumber:null},{updateRevisionNumber:'4'},{updateGuid:'other'}]) {
    for (const events of [[failure,update(19,2,patch)],[update(20,1,patch),success]]) {
      assert.equal(analyze('updates',events).findings[0].status,'no-recovery-observed');
    }
  }
  const limited=analyze('updates',[update(20,1,{updateGuid:''}),update(19,2,{updateGuid:''})]).findings[0];
  assert.equal(limited.status,'recovery-observed');
  assert.match(limited.limitations.join(' '),/Verify identity/);
  const relapse=analyze('updates',[failure,update(20,2),update(19,3),update(20,4,{errorCode:'0x8024402c'})]);
  const original=relapse.findings.find(item=>item.structured.errorCode==='0x80072ee7');
  assert.equal(original.count,2);
  assert.equal(original.status,'failure-after-success');
});

test('scan, download, install, servicing and restart records retain distinct interpretations',()=>{
  const scan=update(25,1,{updateTitle:'',updateGuid:'',updateRevisionNumber:''},operational);
  const result=analyze('updates',[scan,update(31,2,{},operational),update(20,3,{errorCode:-2147024891}),
    event('Setup','Microsoft-Windows-Servicing',3,4,{identifier:'ExamplePackage',errorCode:'0x800f081f'}),
    update(21,5),update(19,6)],{snapshots:[{name:'Service status',details:[{Name:'BITS',State:'Stopped',StartMode:'Manual'}]},
      {name:'Storage space',details:[{Drive:'C:',FreeBytes:2*1073741824,SizeBytes:100*1073741824}]}]});
  assert.equal(finding(result,'update-scan').status,'no-recovery-observed');
  assert.equal(finding(result,'update-download').status,'no-recovery-observed');
  const install=finding(result,'update-installation');
  assert.equal(install.status,'recovery-observed');
  assert.equal(install.codeExplanation.symbol,'E_ACCESSDENIED');
  assert.equal(finding(result,'servicing').codeExplanation.symbol,'CBS_E_SOURCE_MISSING');
  assert.match(install.context.join(' '),/BITS Stopped \(Manual\)/);
  assert.match(install.context.join(' '),/C: 2\.0 GiB/);
  assert.match(install.context.join(' '),/Nearby servicing.*ExamplePackage/);
  assert.match(install.context.join(' '),/requested a restart at the event time/);
  assert.ok(!finding(result,'update-restart'));
  assert.equal(result.caseStatus,'new');
});

test('offline code explanations are bounded by failure type and Microsoft references',()=>{
  const supported=[
    ['app-crash','exceptionCode',['c0000005','c0000374']],
    ['update-installation','errorCode',['80240016','80240017','80240022','80242014','8024402c','80070005','800f081f','80072ee2','80072ee7','80072efd','80070070']],
    ['bug-check','bugCheckCode',['0000009f','00000124','0000001a','000000d1']]
  ];
  for (const [failureType,field,codes] of supported) {
    for (const code of codes) {
      const structured={[field]:'0x'+code};
      const explanation=explainCode({failureType,structured});
      assert.equal(explanation.code,structured[field]);
      assert.ok(explanation.symbol && explanation.meaning && allowedReference(explanation.reference));
      assert.equal(explainCode({failureType:'unclassified',structured}),undefined);
    }
  }
  for (const errorCode of ['0xdeadbeef','0xc0000005','0x0000009f','6442909701','0x180070005','constructor']) {
    const item=analyze('updates',[update(20,1,{errorCode})]).findings[0];
    assert.equal(item.codeExplanation,undefined);
    assert.equal(item.evidence[0].data.errorCode,errorCode);
  }
});

test('shutdown observations preserve different stop codes and unknown or absent codes',()=>{
  const power=code=>event('System','Microsoft-Windows-Kernel-Power',41,1,{BugcheckCode:code},1);
  const result=analyze('shutdown',[power(159),power(292),power(0),power(123456),
    event('System','Microsoft-Windows-WER-SystemErrorReporting',1001,2,{param1:'0x0000009f (...)'})]);
  const shutdowns=result.findings.filter(item=>item.failureType==='unexpected-shutdown');
  assert.equal(shutdowns.length,4);
  assert.ok(shutdowns.every(item=>item.meaning.includes('not proof')));
  assert.equal(shutdowns.filter(item=>!item.codeExplanation).length,2);
  assert.equal(finding(result,'bug-check').codeExplanation.symbol,'DRIVER_POWER_STATE_FAILURE');
  assert.ok(shutdowns.some(item=>item.codeExplanation?.symbol==='WHEA_UNCORRECTABLE_ERROR'));
  assert.ok(result.correlations.every(link=>!link.causationEstablished));
});

test('WHEA and storage signals distinguish explicit severity, provider template and unavailable health',()=>{
  const hardware=(id,data)=>event('System','Microsoft-Windows-WHEA-Logger',id,1,data,3);
  const result=analyze('hardware',[hardware(17,{PrimaryDeviceName:'PCI fixture'}),hardware(18,{ApicId:0}),hardware(999,{}),
    hardware(998,{ErrorSeverity:'WheaErrSevCorrected'}),hardware(997,{ErrorSeverity:1}),hardware(17,{ErrorSeverity:1}),
    event('System','disk',153,2,{DiskNumber:0}),event('System','disk',157,3),
    event('System','stornvme',129,4),event('System','Ntfs',55,5),event('System','disk',129,6)]);
  assert.deepEqual(result.events.slice(0,6).map(item=>item.structured.hardwareSignal),['corrected','fatal',undefined,'corrected','fatal',undefined]);
  assert.equal(result.events[1].structured.deviceName,'Processor APIC 0');
  assert.deepEqual(result.events.slice(6).map(item=>item.structured.storageSignal),['io-retry','unexpected-removal','controller-reset','filesystem',undefined]);
  assert.ok(result.findings.every(item=>item.status==='observation'));
  assert.ok(result.findings.filter(item=>item.failureType==='storage-warning').every(item=>item.context.join(' ').includes('unavailable')));
  assert.ok(result.findings.some(item=>item.title==='Hardware error record'));
});

test('localized service transitions prefer explicit state codes and retain unknown language variants',()=>{
  const service=(id,minute,data)=>event('System','Service Control Manager',id,minute,{param1:'FixtureSvc',...data},id===7036?4:2);
  const failure=service(7031,1);
  const status=data=>analyze('services',[failure,service(7036,2,data)]).findings[0].status;
  assert.equal(status({CurrentState:4,param2:'En cours d’exécution'}),'recovery-observed');
  assert.equal(status({ServiceState:'0x00000004'}),'recovery-observed');
  for (const data of [{param2:'En cours d’exécution'},{param2:4},{param2:'not running'},{CurrentState:1,param2:'running'},{CurrentState:4,param1:'Other'}]) {
    assert.equal(status(data),'no-recovery-observed');
  }
  const action=service(7032,3,{param1:'duration',param2:'action',param3:'FixtureSvc'});
  assert.equal(normalizeEvent(action).structured.serviceName,'FixtureSvc');
  const state=analyze('services',[failure],{snapshots:[{name:'Service status',details:[{Name:'FixtureSvc',State:'Running'}]}]});
  assert.equal(state.findings[0].status,'no-recovery-observed');
  assert.match(state.findings[0].context[0],/Running/);
});
