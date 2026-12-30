import assert from 'node:assert/strict';
import test from 'node:test';
import { PROFILES, CASE_STATUSES } from '../lib/profiles.mjs';
import { validateRequest, selectModules } from '../lib/modules.mjs';
import { createInvestigation, recordAction } from '../lib/investigation.mjs';
import { analyzeInvestigation } from '../lib/analysis.mjs';
import { collectInvestigation } from '../lib/collect-investigation.mjs';
import { validateSavedScans } from '../lib/desktop-policy.mjs';
import { performanceFixture } from '../lib/performance-fixture.mjs';
import { demo } from '../lib/demo.mjs';
import { buildReport, buildShareReport } from '../public/report.js';

const request=profileId=>({mode:'targeted',hours:24,problemDescription:'',profileId});
const now=()=> '2026-12-12T16:02:00.000Z';
const event=(provider,id,minute,data={},level=2)=>({recordId:id*100+minute,moduleId:'system',log:'System',
  provider,id,time:new Date(Date.parse(now())-minute*60000).toISOString(),level,data});
const analyze=(profile,events,extra={})=>analyzeInvestigation({
  ...createInvestigation(request(profile),undefined,now()),status:'completed',events,
  collectionCoverage:[{moduleId:'system',name:'System',status:'read',count:events.length}],...extra
});
const service=(id,minute,param1='Sync',param2)=>event('Service Control Manager',id,minute,{param1,param2},id===7036 ? 4 : 2);
const runner=async(dir,module)=>({events:[],snapshots:[],coverage:[{name:module.name,count:0,status:'read'}]});

test('eight allowlisted profiles select deterministic sources, preserving manual and legacy routes',()=>{
  assert.deepEqual(PROFILES.map(profile=>profile.id),['general','slow','crashes','updates','shutdown','network','hardware','services']);
  for (const profile of PROFILES) {
    const selection=selectModules(request(profile.id));
    assert.deepEqual(selection.categories,profile.categories);
    assert.equal(selection.reasons.length,profile.categories.length);
    assert.equal(selection.method,'profile');
    const sample=demo(request(profile.id));
    assert.equal(sample.mode,'demo');
    assert.equal(sample.profileId,profile.id);
    assert.ok(sample.findings.every(f=>f.priority && f.verification && f.limitations.length && f.possibleCauses.length && f.steps.length && f.evidence.length && f.relatedEventKeys));
    assert.doesNotThrow(()=>validateSavedScans([sample]));
  }
  for (const invalid of ['toString','__proto__',{},'/unsafe',null]) assert.throws(()=>validateRequest(request(invalid)),/profile/);
  assert.equal(selectModules({...request('slow'),categories:['networking']}).method,'manual');
  assert.equal(selectModules({mode:'targeted',problemDescription:'Outlook crashes',hours:24}).method,'keywords');
});

test('service failures match state transitions by service, time and explicit running state only',()=>{
  const failure=service(7031,45);
  const partial=analyze('services',[failure,service(7036,42,'Other','running'),service(7036,40,'Sync','stopped'),service(7036,39,'Sync','unknown'),service(7036,1,'Sync','running')]);
  assert.equal(partial.findings.length,1);
  assert.equal(partial.findings[0].status,'no-recovery-observed');
  assert.equal(partial.findings[0].count,1);
  const recovered=analyze('services',[failure,service(7036,42,'sync','Running')],{snapshots:[{name:'Service status',details:[
    {Name:'Sync',State:'Stopped',StartMode:'Manual',Dependencies:['Agent']},{Name:'Agent',State:'Running'}]}]});
  assert.equal(recovered.findings[0].status,'recovery-observed');
  assert.match(recovered.findings[0].context.join(' '),/Stopped.+Dependency Agent.+Running/);
  assert.equal(recovered.caseStatus,'new');
  const relapsed=analyze('services',[failure,service(7036,42,'Sync','running'),service(7034,41)]);
  assert.equal(relapsed.findings.find(f=>f.evidence[0].id===7031).status,'failure-after-success');
  assert.equal(relapsed.findings[0].priority,'error');
});

test('provider-aware hardware signals and restart history stay distinct from confirmed failures',()=>{
  const result=analyze('shutdown',[
    event('Microsoft-Windows-Kernel-Power',41,10,{BugcheckCode:'159'},1),
    event('Microsoft-Windows-WHEA-Logger',17,9,{},3),
    event('Microsoft-Windows-WER-SystemErrorReporting',1001,8,{param1:'0x0000009f (...)'}),
    event('EventLog',6005,7,{},4),event('stornvme',129,4,{},3),event('unrecognized',41,3,{},1)]);
  const power=result.findings.find(f=>f.failureType==='unexpected-shutdown');
  assert.match(power.meaning,/not proof/);
  assert.equal(power.structured.bugCheckCode,'0x0000009f');
  assert.ok(power.relatedEventKeys.includes(result.events.find(e=>e.id===1001).eventKey));
  assert.ok(result.correlations.every(item=>!item.causationEstablished));
  assert.equal(result.findings.find(f=>f.failureType==='unclassified').priority,'info');
  assert.equal(result.findings.find(f=>f.failureType==='hardware-warning').status,'observation');
  assert.equal(result.findings.find(f=>f.failureType==='storage-warning').priority,'warning');
  assert.ok(!result.findings.some(f=>f.failureType==='restart-history'));
  assert.ok(result.events.some(e=>e.failureType==='restart-history'));
});

test('recurrence and profile relevance drive priority, with explicit limitations on unmatched evidence',()=>{
  const result=analyze('services',[service(7031,8),service(7031,4),event('Microsoft-Windows-Resource-Exhaustion-Detector',2004,6),
    event('Application Error',1000,5,{AppName:'agent.exe'}),event('Microsoft-Windows-DistributedCOM',10016,2,{},2)]);
  assert.equal(result.findings[0].failureType,'service-failure');
  assert.equal(result.findings[0].priority,'error');
  assert.equal(result.findings[0].count,2);
  assert.ok(result.findings[0].relatedEventKeys.length);
  assert.equal(result.findings.at(-1).noise,true);
  assert.ok(!result.summary.evidence.some(item=>item.text.includes('DCOM')));
  assert.match(result.findings[0].context[0],/could not be matched/);
});

test('device configuration records supply context only and require the same device for timing links',()=>{
  const change=(id,minute,name,level)=>({
    ...event('Microsoft-Windows-Kernel-PnP',id,minute,{DeviceInstanceId:name,DriverName:'Example',DriverVersion:'10.1'},level),
    log:'Microsoft-Windows-Kernel-PnP/Configuration'
  });
  const result=analyze('hardware',[change(400,4,'disk-a',4),change(410,3,'disk-b',4),change(411,2,'disk-a',2)]);
  assert.equal(result.events.length,3);
  assert.equal(result.findings.length,1);
  assert.equal(result.findings[0].failureType,'device-warning');
  assert.equal(result.findings[0].structured.driverVersion,'10.1');
  assert.deepEqual(result.findings[0].relatedEventKeys,[result.events[0].eventKey]);
  assert.ok(result.summary.evidence.some(item=>item.text.includes('2 device configuration')));
});

test('network observations describe configuration only, with later evidence linked to the same adapter',()=>{
  const result=demo(request('network'));
  const wifi=result.findings.find(f=>f.failureType==='network-connection');
  assert.match(wifi.context.join(' '),/Wi-Fi.*Up.+gateway.+DNS.+Reachability was not tested/);
  assert.equal(wifi.status,'recovery-observed');
  assert.equal(result.caseStatus,'new');
});

test('sampling is explicit, bounded by the existing helper, scoped and excluded when System is deselected',async()=>{
  const signal=new AbortController().signal;
  const stages=[];
  let calls=0;
  const options={now,runner,signal,onProgress:value=>stages.push(value),performanceRunner:async options=>{
    assert.equal(options.signal,signal);
    options.onProgress('Sampling');
    calls++;
    return performanceFixture();
  }};
  for (const id of ['general','hardware','shutdown','services','network']) await collectInvestigation('',request(id),options);
  const manual=await collectInvestigation('',{...request('slow'),categories:['applications']},options);
  assert.equal(calls,0);
  assert.match(manual.summary.unknowns.join(' '),/System was deselected/);
  const slow=await collectInvestigation('',request('slow'),options);
  assert.equal(calls,1);
  assert.equal(slow.performance.cpu.samples.length,4);
  assert.ok(stages.some(item=>item.stage==='Sampling'));
  assert.equal(slow.collectionState.noDiagnosticEvidence,false);
  assert.match(slow.summary.evidence[0].text,/Processor|processor/);
  assert.ok(!slow.performance.temp && !slow.performance.device.username && !slow.performance.updates);
  assert.ok(slow.performance.diagnostics.every(item=>!item.action));
  assert.equal(slow.status,'completed');
  const updates=await collectInvestigation('',request('updates'),options);
  assert.deepEqual(updates.performance.diagnostics.map(d=>d.id).sort(),['capacity','restart']);
  assert.ok(!updates.performance.cpu && !updates.performance.storage.activitySamples);
  assert.match(updates.summary.evidence.map(item=>item.text).join(' '),/pending restart/);
  const crashes=await collectInvestigation('',request('crashes'),options);
  assert.equal(crashes.performance.startup,undefined);
  assert.ok(crashes.performance.cpu.topProcesses.length);
  assert.equal(calls,3);
});

test('one high sample cannot establish persistent CPU load and blocked sources remain explicit',async()=>{
  const raw=performanceFixture();
  raw.cpu.samples=raw.cpu.samples.slice(0,1);
  raw.startup={available:false,error:'Windows denied access to this key.'};
  const session=await collectInvestigation('',request('slow'),{runner,now,performanceRunner:async()=>raw});
  assert.equal(session.performance.diagnostics.find(item=>item.id==='cpu').status,'unavailable');
  assert.ok(!session.summary.evidence.some(item=>item.text.includes('CPU stayed')));
  assert.ok(session.collectionCoverage.some(item=>item.error?.code==='permission-denied'));
  assert.equal(session.status,'partial');
  assert.match(buildShareReport(session),/permission-denied/);
});

test('malformed performance sources do not erase independent measurements or permit unusable saved data',async()=>{
  const raw=performanceFixture();
  raw.cpu.samples=[null];
  raw.storage.activitySamples={};
  const session=await collectInvestigation('',request('slow'),{runner,now,performanceRunner:async()=>raw});
  assert.equal(session.status,'partial');
  assert.equal(session.collectionCoverage.filter(item=>item.error?.code==='invalid-output').length,2);
  assert.equal(session.performance.diagnostics.find(item=>item.id==='capacity').status,'attention');
  assert.equal(session.performance.diagnostics.find(item=>item.id==='memory').status,'investigate');
  assert.doesNotThrow(()=>validateSavedScans([session]));
  session.performance.cpu={available:true};
  assert.throws(()=>validateSavedScans([session]),/performance observation/);
});

test('failed or cancelled sampling preserves earlier modules without inventing performance readings',async()=>{
  const evidence=async(dir,module)=>({...await runner(dir,module),events:module.id==='system'?[service(7034,2)]:[]});
  for (const [error,code] of [[{code:'EACCES'},'collector-access-denied'],[{code:'collector-blocked',message:'Blocked by policy.'},'collector-blocked'],[null,'invalid-output']]) {
    const session=await collectInvestigation('',request('slow'),{now,runner:evidence,performanceRunner:async()=>{if(error)throw error;return {};}});
    assert.equal(session.status,'partial');
    assert.equal(session.collectionCoverage.at(-1).error.code,code);
    assert.equal(session.events.length,1);
    assert.ok(!session.performance);
  }
  const controller=new AbortController();
  const cancelled=await collectInvestigation('',request('slow'),{now,runner:evidence,signal:controller.signal,performanceRunner:async()=>{controller.abort();return performanceFixture();}});
  assert.equal(cancelled.status,'cancelled');
  assert.equal(cancelled.events.length,1);
  assert.equal(cancelled.collectionCoverage.at(-1).status,'cancelled');
  assert.ok(!cancelled.performance);
});

test('case status changes require explicit technician verification and survive independent reruns',()=>{
  const sample=demo(request('services'));
  assert.deepEqual(CASE_STATUSES.map(item=>item.id),['new','investigating','verification','resolved']);
  assert.equal(sample.caseStatus,'new');
  for (const entry of [{type:'case-status',status:'resolved',text:' '},{type:'case-status',status:'auto-resolved'},{type:'note',text:'x'.repeat(2001)},{type:'action',text:''},{type:'verification',status:'resolved',text:'test'}]) {
    assert.throws(()=>recordAction(sample,entry));
  }
  assert.equal(sample.caseNotes.length,0);
  recordAction(sample,{type:'case-status',status:'investigating'});
  recordAction(sample,{type:'action',text:'Reviewed the affected workload.'});
  recordAction(sample,{type:'outcome',text:'Unable to reproduce.'});
  recordAction(sample,{type:'case-status',status:'verification'});
  const next=demo(request('services'),sample);
  assert.equal(next.caseStatus,'verification');
  assert.equal(next.caseNotes.length,4);
  assert.doesNotThrow(()=>validateSavedScans([next]));
  recordAction(next,{type:'case-status',status:'resolved',text:'User completed a sync and checked the result.'});
  assert.equal(next.caseStatus,'resolved');
  assert.equal(next.runs[0].caseStatus,'verification');
  assert.equal(sample.caseNotes.length,4);
  assert.equal(JSON.parse(validateSavedScans([next]))[0].caseStatus,'resolved');
  assert.throws(()=>validateSavedScans([{...next,caseNotes:[]}]),/verification/);
  delete sample.caseNotes;
  delete sample.caseStatus;
  delete sample.profileId;
  assert.doesNotThrow(()=>validateSavedScans([sample]));
});

test('both exports preserve case outcomes and evidence scope, with raw data confined to the full report',()=>{
  const sample=demo(request('slow'));
  const session=demo(request('slow'),sample);
  recordAction(session,{type:'note',text:'Checked SAMPLE-DEVICE and 192.0.2.1.'});
  recordAction(session,{type:'action',text:'Reviewed startup entries.'});
  recordAction(session,{type:'verification',text:'Normal application startup confirmed.'});
  recordAction(session,{type:'note',text:'access_token=sample-private-value\nAuthorization: Bearer abcxyz'});
  const full=buildReport(session);
  const share=buildShareReport(session);
  for (const text of [full,share]) {
    assert.match(text,/Reviewed startup entries/);
    assert.match(text,/Normal application startup confirmed/);
    assert.match(text,/Slow computer/);
    assert.match(text,/Suggested verification/);
  }
  assert.match(full,/Current performance observations/);
  assert.match(full,/SAMPLE-DEVICE/);
  assert.match(full,/topProcesses/);
  assert.match(full,/sample-private-value/);
  assert.match(share,/Coverage/);
  assert.match(share,/Compared with/);
  assert.match(share,/Earlier and current measurements/);
  assert.doesNotMatch(share,/SAMPLE-DEVICE|192\.0\.2\.1|topProcesses|sample-private-value|abcxyz/);
  assert.doesNotMatch(buildShareReport(session,{includeCaseNotes:false}),/Reviewed startup entries/);
});
