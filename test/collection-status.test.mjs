import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvestigation } from '../lib/investigation.mjs';
import { analyzeInvestigation } from '../lib/analysis.mjs';
import { buildReport, buildShareReport } from '../public/report.js';

const now='2026-10-25T16:00:00.000Z';
const request={mode:'general',problemDescription:'',hours:24};
const sourceError=(code='collector-missing',name='Windows applications')=>({
  name,moduleId:'applications',status:'error',count:0,
  error:{code,message:'The diagnostic source could not be collected.',detail:'PRIVATE-STDERR at C:\\Users\\PrivatePerson\\AppData\\Local\\helper.exe'}
});
function investigation({status='failed',events=[],coverage=[sourceError()],snapshots=[]}={}) {
  const session=createInvestigation(request,undefined,now);
  return analyzeInvestigation({...session,status,collectedAt:now,events,collectionCoverage:coverage,snapshots});
}
const crash={id:1000,provider:'Application Error',log:'Application',moduleId:'applications',recordId:1,time:'2026-10-25T15:59:00.000Z',level:2,message:'A crash was recorded.',data:{AppName:'Outlook.exe',ModuleName:'example.dll',ExceptionCode:'c0000005'}};

test('failed collection without evidence prioritizes collection repair and labels both report formats',()=>{
  const session=investigation();
  assert.equal(session.collectionState.noDiagnosticEvidence,true);
  assert.equal(session.collectionState.failedSources[0].error.code,'collector-missing');
  assert.match(session.summary.nextSteps[0].text,/Review the reported collection errors/);
  assert.doesNotMatch(session.summary.nextSteps[0].text,/closer time window/);
  assert.ok(session.summary.unknowns.some(text=>text.includes('no diagnostic evidence')));
  for (const text of [buildReport(session),buildShareReport(session)]) {
    assert.match(text,/Collection failed \/ no diagnostic evidence/);
    assert.match(text,/Review the reported collection errors/);
    assert.doesNotMatch(text,/No matching relevant failures were identified/);
  }
});

test('completed empty collection keeps the normal no-matching-events explanation',()=>{
  const session=investigation({status:'completed',coverage:[{name:'Application events',status:'read',count:0}]});
  assert.equal(session.collectionState.noDiagnosticEvidence,true);
  assert.deepEqual(session.collectionState.failedSources,[]);
  assert.match(session.summary.nextSteps[0].text,/closer time window/);
  const share=buildShareReport(session);
  assert.match(share,/No matching relevant failures were identified/);
  assert.doesNotMatch(share,/Collection failed|Collection errors/);
  assert.doesNotMatch(buildReport(session),/Collection failed/);
});

test('partial collection retains useful findings and their manual next check',()=>{
  const session=investigation({status:'partial',events:[crash],coverage:[{name:'Application events',status:'read',count:1},sourceError('permission-denied','Wireless events')]});
  assert.equal(session.collectionState.noDiagnosticEvidence,false);
  assert.equal(session.findings.length,1);
  assert.equal(session.summary.nextSteps[0].text,session.findings[0].steps[0]);
  const share=buildShareReport(session);
  assert.match(share,/Collection incomplete \/ diagnostic evidence retained/);
  assert.match(share,/Outlook.exe crashed/);
  assert.match(share,/Wireless events \[permission-denied\]/);
  assert.doesNotMatch(share,/no diagnostic evidence/);
});

test('retained configuration counts as evidence when another source fails',()=>{
  const session=investigation({status:'partial',snapshots:[{name:'Network adapters',details:[{name:'Wi-Fi'}]}]});
  assert.equal(session.collectionState.noDiagnosticEvidence,false);
  assert.match(buildShareReport(session),/Collection incomplete \/ diagnostic evidence retained/);
});

test('empty or unavailable configuration placeholders do not hide a failed collection',()=>{
  const snapshots=[
    {name:'Current network adapters',details:[]},
    {name:'Current IP configuration',details:[{}]},
    {name:'Current network profiles',details:[{Name:null,InterfaceIndex:null,Source:'WMI',Limitations:['Unavailable'],ReadErrors:[{message:'No property values'}]}]}
  ];
  const coverage=snapshots.map(snapshot=>({...sourceError('snapshot-timeout',snapshot.name),moduleId:'networking',kind:'snapshot',status:'unavailable'}));
  const session=investigation({snapshots,coverage});
  assert.equal(session.collectionState.noDiagnosticEvidence,true);
  assert.match(session.summary.nextSteps[0].text,/Review the reported collection errors/);
  for (const text of [buildReport(session),buildShareReport(session)]) assert.match(text,/Collection failed \/ no diagnostic evidence/);
  assert.match(buildShareReport(session),/configuration query exceeded its time limit/);
  // The classification still works for older reports without collectionState.
  delete session.collectionState;
  assert.match(buildShareReport(session),/Collection failed \/ no diagnostic evidence/);
  snapshots[0].details=[{Name:'Stale adapter value'}];
  assert.match(buildShareReport(session),/Collection failed \/ no diagnostic evidence/);
});

test('partial snapshots with only error metadata are not usable but retained false and zero values are',()=>{
  const coverage=[{...sourceError('snapshot-incomplete','Adapter state'),kind:'snapshot',status:'partial'}];
  const unavailable=investigation({coverage,snapshots:[{name:'Adapter state',details:[{Source:'WMI',Limitations:['No fields returned'],ReadErrors:[{code:'permission-denied'}]}]}]});
  assert.equal(unavailable.collectionState.noDiagnosticEvidence,true);
  assert.match(buildShareReport(unavailable),/configuration fields were unavailable or incomplete/);
  const retained=investigation({status:'partial',coverage,snapshots:[{name:'Adapter state',details:[{Enabled:false,InterfaceIndex:0,ReadErrors:[{code:'permission-denied'}]}]}]});
  assert.equal(retained.collectionState.noDiagnosticEvidence,false);
  assert.match(buildShareReport(retained),/diagnostic evidence retained/);
});

test('concise collection errors preserve named codes and distinguish launch, policy and source permissions',()=>{
  const codes=['collector-missing','collector-blocked','collector-access-denied','permission-denied','source-unavailable','snapshot-unavailable','source-timeout','source-partial','module-timeout','invalid-output'];
  const session=investigation({coverage:codes.map((code,index)=>sourceError(code,`Source ${index+1}`))});
  const share=buildShareReport(session);
  for (const [index,code] of codes.entries()) assert.ok(share.includes(`Source ${index+1} [${code}]`),code);
  assert.match(share,/helper could not be found/);
  assert.match(share,/security or application control policy blocked/);
  assert.match(share,/denied access required by/);
  assert.match(share,/Permission denied while reading/);
  assert.doesNotMatch(share,/PRIVATE-STDERR|PrivatePerson|AppData|helper\.exe/);
  assert.match(buildReport(session),/PRIVATE-STDERR/);
});

test('source exception text is omitted from concise errors even when summary redaction is disabled',()=>{
  const error=sourceError('unknown-collector-error','Application events');
  error.error.message='PRIVATE-EXCEPTION with a C:\\Users\\PrivatePerson\\secret.txt path';
  const session=investigation({coverage:[error]});
  const share=buildShareReport(session,{redactUsernames:false,redactPaths:false,redactIPs:false,redactNetworks:false});
  assert.match(share,/Application events \[unknown-collector-error\]/);
  assert.match(share,/no specific cause is established/);
  assert.doesNotMatch(share,/PRIVATE-EXCEPTION|PRIVATE-STDERR|PrivatePerson|secret\.txt/);
  assert.doesNotMatch(share,/policy blocked|Permission denied/);
  assert.match(buildReport(session),/PRIVATE-EXCEPTION/);
});

test('older failed reports get the collection-first next check without new analysis metadata',()=>{
  const session=investigation();
  delete session.collectionState;
  session.summary.nextSteps=[{text:'Choose a closer time window.'}];
  assert.match(buildShareReport(session),/Collection failed \/ no diagnostic evidence/);
  assert.doesNotMatch(buildShareReport(session),/Choose a closer time window/);
  assert.doesNotMatch(buildReport(session),/Choose a closer time window/);
  session.sources=session.collectionCoverage;
  delete session.collectionCoverage;
  assert.match(buildShareReport(session),/Windows applications \[collector-missing\]/);
});

test('failure without a recorded source error does not invent a helper or permission diagnosis',()=>{
  const session=investigation({coverage:[]});
  const share=buildShareReport(session);
  assert.match(share,/Collection failed \/ no diagnostic evidence/);
  assert.doesNotMatch(share,/Collection errors|collector-missing|policy blocked|Permission denied/);
});
