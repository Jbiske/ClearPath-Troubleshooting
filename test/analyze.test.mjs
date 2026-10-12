import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvestigation } from '../lib/investigation.mjs';
import { analyzeInvestigation } from '../lib/analysis.mjs';
import { normalizeEvent } from '../lib/normalize.mjs';
import { migrateLegacyReport } from '../lib/analyze.mjs';
import { demo } from '../lib/demo.mjs';
const base='2026-10-11T12:00:00Z';
let nextRecord=1;
const event=(changes={})=>({id:1000,provider:'Application Error',log:'Application',moduleId:'applications',level:2,data:{AppName:'Outlook.exe',ModuleName:'example.dll',ExceptionCode:'c0000005'},message:'Original event',xml:'<Event>original</Event>',recordId:nextRecord++,time:base,...changes});
function analysis(events,changes={}) {
  const session=createInvestigation({mode:'targeted',problemDescription:'Outlook crashes; Windows updates fail and Wi-Fi disconnects',hours:24},undefined,'2026-10-11T13:00:00Z');
  return analyzeInvestigation({...session,status:'completed',events,collectionCoverage:[{name:'Application',moduleId:'applications',status:'read',count:events.length}],...changes});
}
const update=(id,time,data={})=>event({id,time,provider:'Microsoft-Windows-WindowsUpdateClient',moduleId:'windows-update',log:'System',level:id===19?4:2,data:{updateGuid:'GUID-A',updateTitle:'KB123',updateRevisionNumber:'1',...(id===20?{errorCode:'0x80072ee7'}:{}),...data}});
const wireless=(id,time,data={})=>event({id,time,provider:'Microsoft-Windows-WLAN-AutoConfig',moduleId:'networking',log:'Microsoft-Windows-WLAN-AutoConfig/Operational',level:id===8001?4:2,data:{InterfaceGuid:'adapter-a',SSID:'Office',...data}});
test('recurring crashes group despite varying process IDs, versions, offsets, and messages',()=>{
  const result=analysis([event({message:'process 111',data:{AppName:'Outlook.exe',ModuleName:'example.dll',ExceptionCode:'c0000005',ProcessId:'111',AppVersion:'1'}}),event({time:'2026-10-11T12:03:00Z',message:'process 222 different text',data:{AppName:'outlook.EXE',ModuleName:'EXAMPLE.dll',ExceptionCode:'0xc0000005',ProcessId:'222',AppVersion:'2'}})]);
  assert.equal(result.findings.length,1);assert.equal(result.findings[0].count,2);assert.equal(result.findings[0].lastSeen,'2026-10-11T12:03:00Z');assert.equal(result.findings[0].evidence[1].message,'process 222 different text');
});
test('different apps, faulting modules, and exception codes stay separate',()=>{
  const result=analysis([event(),event({data:{AppName:'Excel.exe',ModuleName:'example.dll',ExceptionCode:'c0000005'}}),event({data:{AppName:'Outlook.exe',ModuleName:'other.dll',ExceptionCode:'c0000005'}}),event({data:{AppName:'Outlook.exe',ModuleName:'example.dll',ExceptionCode:'c000001d'}})]);
  assert.equal(result.findings.length,4);
});

test('numeric-only crash exception fields remain hexadecimal and duplicate queries retain all source names',()=>{
  const raw=event({data:{AppName:'Outlook.exe',ExceptionCode:'80000003'},sourceName:'Primary'});
  const result=analysis([raw,{...raw,sourceName:'Secondary'}]);
  assert.equal(result.findings[0].structured.exceptionCode,'0x80000003');
  assert.deepEqual(result.events[0].collectionSources.map(s=>s.sourceName),['Primary','Secondary']);
});

test('a different later update error cannot leave an earlier failure labeled recovered',()=>{
  const result=analysis([update(20,base),update(19,'2026-10-11T12:05:00Z'),update(20,'2026-10-11T12:10:00Z',{errorCode:'0x80070005'})]);
  const earlier=result.findings.find(f=>f.structured.errorCode==='0x80072ee7');
  assert.equal(earlier.status,'failure-after-success');assert.equal(earlier.laterFailureEventKeys.length,1);
  assert.equal(earlier.evidence.length,3);
});

test('empty activity GUIDs do not create links between unrelated events',()=>{
  const activityId='{00000000-0000-0000-0000-000000000000}';
  const result=analysis([event({activityId}),event({activityId,data:{AppName:'Chrome.exe'}})]);
  assert.equal(result.correlations.length,0);
});

test('service timeout fields identify the service rather than the timeout duration',()=>{
  const result=analysis([event({id:7011,provider:'Service Control Manager',moduleId:'system',log:'System',data:{param1:'30000',param2:'Example Service'}})]);
  assert.equal(result.findings[0].component,'Example Service');
});

test('unclassified warnings retain an unknown outcome instead of asserting a failure',()=>{
  const result=analysis([event({provider:'Unfamiliar Provider',level:3})]);
  assert.equal(result.findings[0].status,'unknown');assert.equal(result.events[0].outcome,'unknown');
  assert.equal(result.summary.evidence.length,0);
});

test('installer restart-success codes and unreadable outcome statuses are not failures',()=>{
  for(const status of ['0','1641','3010','0x00000bc2'])assert.equal(normalizeEvent(event({id:1033,provider:'MsiInstaller',data:{ProductName:'Example',Status:status}})).outcome,'success');
  const unknown=analysis([event({id:1033,provider:'MsiInstaller',data:{ProductName:'Example',Status:'unreadable'}})]).findings[0];
  assert.equal(unknown.status,'context');assert.ok(unknown.meaning.includes('does not establish'));
});
test('localized messages normalize from named fields and retain raw XML',()=>{
  const result=analysis([event({message:'Une application a échoué',xml:'<Event><Data>original</Data></Event>'})]);
  assert.equal(result.findings[0].structured.appName,'Outlook.exe');assert.equal(result.findings[0].evidence[0].xml,'<Event><Data>original</Data></Event>');
});
test('unknown components are not merged as the same app crash',()=>{
  const result=analysis([event({data:{},message:'localized A'}),event({data:{},message:'localized B'})]);assert.equal(result.findings.length,2);assert.ok(result.summary.unknowns.some(u=>u.includes('component identity')));
});
test('provider identity matters; an unrelated event 1000 has no crash diagnosis',()=>{
  const f=analysis([event({provider:'Unfamiliar Provider'})]).findings[0];assert.equal(f.failureType,'unclassified');assert.equal(f.certainty,'Interpretation unknown');
});
test('many noisy DCOM events do not outrank one matching app failure',()=>{
  const noise=Array.from({length:80},(_,i)=>event({provider:'Microsoft-Windows-DistributedCOM',id:10016,moduleId:'system',log:'System',data:{param1:String(i)},message:`volatile warning ${i}`}));
  const result=analysis([...noise,event()]);assert.equal(result.findings[0].failureType,'app-crash');assert.equal(result.findings[1].noise,true);assert.equal(result.findings[1].count,80);assert.equal(result.summary.evidence.length,1);
});
test('matching update success marks historical failure as recovery observed',()=>{
  const result=analysis([update(20,base),update(19,'2026-10-11T12:15:00Z')]);assert.equal(result.findings[0].status,'recovery-observed');assert.equal(result.findings[0].count,1);assert.equal(result.findings[0].successEventKeys.length,1);
});
test('another update, revision, missing identity, or earlier success cannot resolve the failure',()=>{
  for(const success of [update(19,'2026-10-11T12:15:00Z',{updateGuid:'GUID-B',updateTitle:'KB456'}),update(19,'2026-10-11T12:15:00Z',{updateRevisionNumber:'2'}),update(19,'2026-10-11T11:15:00Z'),update(19,'2026-10-11T12:15:00Z',{updateGuid:'',updateTitle:''})]) assert.equal(analysis([update(20,base),success]).findings[0].status,'no-recovery-observed');
});
test('a new failure after a matching success is represented explicitly',()=>{
  const result=analysis([update(20,base),update(19,'2026-10-11T12:05:00Z'),update(20,'2026-10-11T12:10:00Z')]);assert.equal(result.findings[0].status,'failure-after-success');assert.equal(result.findings[0].count,2);
});
test('wireless recovery requires the same adapter, network, phase, and bounded time',()=>{
  assert.equal(analysis([wireless(8002,base),wireless(8001,'2026-10-11T12:03:00Z')]).findings[0].status,'recovery-observed');
  for(const success of [wireless(8001,'2026-10-11T12:03:00Z',{InterfaceGuid:'adapter-b'}),wireless(8001,'2026-10-11T12:03:00Z',{SSID:'Other'}),wireless(11001,'2026-10-11T12:03:00Z'),wireless(8001,'2026-10-11T12:40:00Z')]) assert.equal(analysis([wireless(8002,base),success]).findings[0].status,'no-recovery-observed');
});
test('normal wireless disconnection is context, not a failure or a recovery',()=>{
  assert.equal(normalizeEvent(wireless(8003,base)).outcome,'context');
});
test('installer success must match the failed product',()=>{
  const install=(id,name,time)=>event({provider:'MsiInstaller',id,data:{ProductName:name},time});
  assert.equal(analysis([install(11708,'Example App',base),install(11707,'Example App','2026-10-11T12:10:00Z')]).findings[0].status,'recovery-observed');
  assert.equal(analysis([install(11708,'Example App',base),install(11707,'Other App','2026-10-11T12:10:00Z')]).findings[0].status,'no-recovery-observed');
});
test('nearby matching crash and WER are correlated, unrelated apps and distant reports are not',()=>{
  const wer=(app,time)=>event({id:1001,provider:'Windows Error Reporting',level:4,data:{EventName:'APPCRASH',P1:app,P4:'example.dll',P7:'c0000005'},time});
  const result=analysis([event(),wer('Outlook.exe','2026-10-11T12:02:00Z'),wer('Excel.exe','2026-10-11T12:02:00Z'),wer('Outlook.exe','2026-10-11T12:30:00Z')]);
  assert.equal(result.correlations.length,1);assert.equal(result.correlations[0].causationEstablished,false);assert.ok(result.correlations[0].reason.includes('same occurrence'));
});
test('DNS/update timing links require a connection-related update error and close timestamps',()=>{
  const dns=event({provider:'Microsoft-Windows-DNS-Client',id:1014,moduleId:'networking',log:'System',data:{QueryName:'example.test'},time:'2026-10-11T12:01:00Z'});
  assert.equal(analysis([update(20,base),dns]).correlations[0].kind,'timing-lead');
  assert.equal(analysis([update(20,base,{errorCode:'0x80070005'}),dns]).correlations.length,0);
  assert.equal(analysis([update(20,base),{...dns,time:'2026-10-11T12:10:00Z'}]).correlations.length,0);
});
test('partial sources, caps, and raw truncation are visible unknowns',()=>{
  const result=analysis([event({truncatedFields:['xml']})],{status:'partial',collectionCoverage:[{name:'Application',status:'read',capped:true,limit:200},{name:'Wireless',status:'unavailable',error:{message:'Permission denied'}}]});
  assert.ok(result.summary.unknowns.some(u=>u.includes('200-event')));assert.ok(result.summary.unknowns.some(u=>u.includes('Permission denied')));assert.ok(result.summary.unknowns.some(u=>u.includes('Truncated')));
});
test('duplicate records across collectors are counted once and invalid times stay out of correlation',()=>{
  const e=event();const result=analysis([e,{...e,moduleId:'system'},event({time:'not-a-date'})]);assert.equal(result.eventCount,1);assert.equal(result.duplicateEventCount,1);assert.equal(result.invalidEventCount,1);
});
test('unexpected shutdown remains evidence, not a hardware conclusion',()=>{
  const f=analysis([event({provider:'Microsoft-Windows-Kernel-Power',id:41,moduleId:'system',log:'System'})]).findings[0];assert.match(f.meaning,/not proof/);
});
test('empty evidence and legacy scans have explicit limitations',()=>{
  assert.ok(analysis([]).summary.unknowns.some(u=>u.includes('No matching events')));
  const old={mode:'live',hours:24,collectedAt:base,device:{name:'TEST',os:'Windows'},findings:[{evidence:[event()]}],sources:[]};
  const imported=migrateLegacyReport(old);assert.equal(imported.legacy,true);assert.equal(imported.status,'partial');assert.ok(imported.summary.unknowns.some(u=>u.includes('Legacy scan')));
});
test('sample sessions are explicit and respect selected categories and time range',()=>{
  const sample=demo({mode:'targeted',problemDescription:'Outlook crashes',hours:1,categories:['applications']});assert.equal(sample.mode,'demo');assert.ok(sample.events.every(e=>e.moduleId==='applications'));assert.equal(sample.findings.find(f=>f.failureType==='app-crash').count,3);
});
