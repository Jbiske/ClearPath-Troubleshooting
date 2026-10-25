import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRequest } from '../lib/modules.mjs';
import { createInvestigation, recordAction } from '../lib/investigation.mjs';
import { analyzeInvestigation } from '../lib/analysis.mjs';
import { collectInvestigation } from '../lib/collect-investigation.mjs';
import { compareInvestigation } from '../lib/comparison.mjs';

const now='2026-10-20T14:00:00.000Z';
const request={mode:'targeted',problemDescription:'Outlook crashes',hours:24,categories:['applications']};
const coverage=()=>[{moduleId:'applications',name:'Application failures',log:'Application',status:'read',count:0,capped:false,filter:{levels:[1,2,3]}}];
const crash=(recordId,changes={})=>({id:1000,provider:'Application Error',log:'Application',moduleId:'applications',sourceName:'Application failures',level:2,recordId,time:'2026-10-20T12:00:00Z',data:{AppName:'Outlook.exe',ModuleName:'sample.dll',ExceptionCode:'c0000005'},message:'Original event',xml:'<Event>original evidence</Event>',...changes});
function completed(events=[],previous,options={}) {
  return analyzeInvestigation({...createInvestigation({...request,...options.request},previous,options.now || now),collectedAt:options.now || now,status:'completed',events,collectionCoverage:coverage(),moduleProgress:[{moduleId:'applications',status:'completed'}],...options.session});
}

test('incident requests normalize exact UTC instants and accept arbitrary past dates',()=>{
  const validated=validateRequest({...request,incidentTime:'2001-01-02T03:04:05Z'},now);
  assert.equal(validated.incidentTime,'2001-01-02T03:04:05.000Z');
  assert.equal(validated.incidentWindowMinutes,30);
  const session=createInvestigation({...request,incidentTime:validated.incidentTime,incidentWindowMinutes:60},undefined,now);
  assert.deepEqual(session.timeWindow,{hours:24,start:'2001-01-02T02:04:05.000Z',end:'2001-01-02T04:04:05.000Z',mode:'incident',incidentWindowMinutes:60});
  assert.equal(session.incidentTime,validated.incidentTime);
});

test('incident validation rejects invalid dates, implicit zones, future times, and unsupported radii',()=>{
  for (const incidentTime of ['2026-02-30T12:00:00Z','2026-10-20T25:00:00Z','2026-10-20T12:00:00','2026-10-20T12:00:00-04:00','2026-10-20T14:00:00.001Z','0000-01-01T00:00:00Z',null,42]) {
    assert.throws(()=>validateRequest({...request,incidentTime},now),undefined,String(incidentTime));
  }
  for (const incidentWindowMinutes of [0,15,120,'30']) assert.throws(()=>validateRequest({...request,incidentTime:'2026-10-20T12:00:00Z',incidentWindowMinutes},now));
  assert.throws(()=>validateRequest({...request,incidentWindowMinutes:30},now));
  assert.throws(()=>createInvestigation({...request,incidentTime:'0001-01-01T00:00:00Z'},undefined,now));
});

test('incident windows stop at collection start and leave existing lookback presets intact',()=>{
  const session=createInvestigation({...request,incidentTime:'2026-10-20T13:50:00Z'},undefined,now);
  assert.equal(session.timeWindow.start,'2026-10-20T13:20:00.000Z');
  assert.equal(session.timeWindow.end,now);
  for (const hours of [1,24,72,168]) {
    const lookback=createInvestigation({...request,hours},undefined,now);
    assert.equal(Date.parse(lookback.timeWindow.end)-Date.parse(lookback.timeWindow.start),hours*3600000);
    assert.equal(lookback.timeWindow.mode,'lookback');
    assert.equal(lookback.incidentTime,undefined);
  }
});

test('collectors receive the incident bounds and reruns can switch to a current lookback',async()=>{
  const received=[];
  const runner=async(_directory,module,window)=>{received.push(window);return {events:[],coverage:coverage(),snapshots:[]};};
  const first=await collectInvestigation('unused',{...request,incidentTime:'2026-10-10T12:00:00Z'},{runner,now:()=>now});
  assert.equal(received[0].start,'2026-10-10T11:30:00.000Z');
  assert.equal(received[0].end,'2026-10-10T12:30:00.000Z');
  const next=await collectInvestigation('unused',request,{runner,previous:first,now:()=>now});
  assert.equal(next.incidentTime,undefined);
  assert.equal(next.runs[0].incidentTime,'2026-10-10T12:00:00.000Z');
  assert.equal(next.comparison.available,true);
  assert.equal(next.comparison.comparability.window,false);
});

test('reruns preserve complete independent prior evidence, coverage, notes, and history',()=>{
  const previous=completed([crash(1)],undefined,{session:{snapshots:[{name:'Adapter',details:{interface:'Wi-Fi'}}]}});
  const finding=previous.findings[0];
  recordAction(previous,{type:'review',findingId:finding.id},now);
  recordAction(previous,{type:'step',findingId:finding.id,step:0,checked:true},now);
  const next=createInvestigation(request,previous,'2026-10-20T15:00:00Z');
  const prior=next.runs[0];
  assert.equal(prior.detailAvailable,true);
  assert.deepEqual(prior.events,previous.events);
  assert.deepEqual(prior.findings,previous.findings);
  assert.deepEqual(prior.collectionCoverage,previous.collectionCoverage);
  assert.deepEqual(prior.snapshots,previous.snapshots);
  assert.deepEqual(prior.notes,previous.notes);
  assert.deepEqual(prior.history,previous.history);
  assert.equal(prior.events[0].xml,'<Event>original evidence</Event>');
  next.notes.reviewed.length=0;
  next.runs[0].events[0].message='Changed snapshot';
  assert.deepEqual(previous.notes.reviewed,[finding.id]);
  assert.deepEqual(prior.notes.reviewed,[finding.id]);
  assert.equal(previous.events[0].message,'Original event');
});

test('retained runs stay bounded, chronological, and nonrecursive across repeated reruns',()=>{
  let session=completed([crash(1)]);
  for (let index=1;index<=8;index++) session=completed([crash(index+1)],session,{now:new Date(Date.parse(now)+index*3600000).toISOString()});
  assert.equal(session.runs.length,3);
  assert.deepEqual(session.runs.map(run=>run.events[0].recordId),[6,7,8]);
  for (const run of session.runs) {
    assert.equal(Object.hasOwn(run,'runs'),false);
    assert.equal(Object.hasOwn(run,'comparison'),false);
    assert.ok(run.events.length && run.findings.length && run.history.length);
  }
  assert.doesNotThrow(()=>JSON.stringify(session));
});

test('legacy compact runs survive reruns and never masquerade as detailed comparisons',()=>{
  const old={...completed([crash(1)]),runs:[{collectedAt:'2026-10-19T12:00:00Z',eventCount:50,findingCount:2,status:'completed'}]};
  const session=completed([crash(2)],old);
  assert.equal(session.runs[0].eventCount,50);
  assert.equal(session.runs[0].detailAvailable,false);
  assert.equal(session.runs[1].detailAvailable,true);
  const onlyCompact=compareInvestigation({...session,runs:[session.runs[0]]});
  assert.equal(onlyCompact.available,false);
  assert.match(onlyCompact.limitations.join(' '),/counts only/);
});

test('comparison matches stable finding identities and distinguishes overlapping historical events',()=>{
  const removed=crash(3,{data:{AppName:'Excel.exe',ModuleName:'old.dll',ExceptionCode:'c0000005'}});
  const previous=completed([crash(1),removed]);
  const extraOccurrence=crash(2,{time:'2026-10-20T14:10:00Z',data:{AppName:'OUTLOOK.EXE',ModuleName:'sample.dll',ExceptionCode:'c0000005',ProcessId:'999',AppVersion:'2'}});
  const added=crash(4,{data:{AppName:'Chrome.exe',ModuleName:'new.dll',ExceptionCode:'c0000005'}});
  const current=completed([crash(1),extraOccurrence,added],previous,{now:'2026-10-20T15:00:00Z'});
  assert.equal(current.comparison.available,true);
  assert.equal(current.comparison.recurring.length,1);
  assert.equal(current.comparison.new.length,1);
  assert.equal(current.comparison.notObserved.length,1);
  const recurring=current.comparison.recurring[0];
  assert.equal(recurring.id,previous.findings.find(f=>f.component==='Outlook.exe').id);
  assert.equal(recurring.previousCount,1);
  assert.equal(recurring.count,2);
  assert.equal(recurring.newEventCount,1);
  assert.equal(recurring.overlappingEventCount,1);
  assert.equal(current.comparison.comparability.coverage,true);
  assert.equal(current.comparison.comparability.window,true);
  assert.ok(current.comparison.comparability.overlapMilliseconds>0);
  assert.match(current.comparison.limitations.join(' '),/Not observed does not mean fixed/);
});

test('absence remains qualified when sources are missing, capped, or queries change',()=>{
  const previous=completed([crash(1)]);
  const variants=[[],[{...coverage()[0],status:'unavailable'}],[{...coverage()[0],capped:true}],[{...coverage()[0],filter:{levels:[2]}}]];
  for (const collectionCoverage of variants) {
    const current=completed([],previous,{session:{collectionCoverage}});
    assert.equal(current.comparison.notObserved.length,1);
    assert.equal(current.comparison.comparability.coverage,false);
    assert.equal(current.comparison.notObserved[0].coverageComparable,false);
    assert.ok(current.comparison.notObserved[0].reasons.length);
    assert.equal(Object.hasOwn(current.comparison.notObserved[0],'fixed'),false);
  }
});

test('per-run timestamp filters affect window comparison while provider, event ID, and level filters affect coverage',()=>{
  const scoped=(start,end,changes={})=>[{...coverage()[0],filter:{providers:['Application Error'],ids:[1000],levels:[1,2,3],StartTime:start,EndTime:end,...changes}}];
  const previous=completed([crash(1)],undefined,{session:{collectionCoverage:scoped('2026-10-19T14:00:00Z',now)}});
  const later=completed([crash(1)],previous,{now:'2026-10-20T15:00:00Z',session:{collectionCoverage:scoped('2026-10-19T15:00:00Z','2026-10-20T15:00:00Z')}});
  assert.equal(later.comparison.comparability.coverage,true);
  assert.equal(later.comparison.comparability.window,true);
  assert.equal(later.comparison.comparability.sameWindow,false);
  const shorter=completed([],previous,{request:{hours:1},session:{collectionCoverage:scoped('2026-10-20T13:00:00Z',now)}});
  assert.equal(shorter.comparison.comparability.coverage,true);
  assert.equal(shorter.comparison.comparability.window,false);
  for (const changes of [{providers:['Application Hang']},{ids:[1002]},{levels:[2]}]) {
    const differentScope=completed([],previous,{session:{collectionCoverage:scoped('2026-10-19T14:00:00Z',now,changes)}});
    assert.equal(differentScope.comparison.comparability.coverage,false);
    assert.equal(differentScope.comparison.comparability.window,true);
  }
});

test('changes focus on failures and unknowns while preserving context and noise in complete evidence',()=>{
  const context=crash(10,{id:1001,provider:'Windows Error Reporting',level:4,data:{EventName:'APPCRASH',P1:'Outlook.exe',P4:'sample.dll',P7:'c0000005'}});
  const noise=crash(11,{id:10016,provider:'Microsoft-Windows-DistributedCOM',log:'System',moduleId:'system',level:3,data:{}});
  const unknown=crash(12,{provider:'Unfamiliar Provider'});
  const previous=completed([crash(1),context,noise,unknown]);
  const current=completed([crash(1),context,noise,unknown],previous);
  assert.equal(current.findings.length,4);
  assert.equal(current.events.length,4);
  assert.equal(current.comparison.recurring.length,2);
  assert.deepEqual(new Set(current.comparison.recurring.map(f=>f.status)),new Set(['no-recovery-observed','unknown']));
  assert.deepEqual(current.comparison.excludedFindings,{current:2,previous:2});
  assert.equal(current.comparison.new.length,0);
  assert.equal(current.comparison.notObserved.length,0);
  assert.equal(current.runs[0].findings.length,4);
  const withoutContext=completed([crash(1),unknown],previous);
  assert.equal(withoutContext.comparison.notObserved.length,0);
  assert.equal(withoutContext.comparison.recurring.length,2);
  assert.deepEqual(withoutContext.comparison.excludedFindings,{current:0,previous:2});
});

test('different durations and interrupted or invalid collection evidence prevent direct comparisons',()=>{
  const previous=completed([crash(1)]);
  const shorter=completed([],previous,{request:{hours:1}});
  assert.equal(shorter.comparison.comparability.window,false);
  assert.match(shorter.comparison.comparability.reasons.join(' '),/different durations/);
  const interrupted=completed([],previous,{session:{status:'cancelled',moduleProgress:[{moduleId:'applications',status:'cancelled'}]}});
  assert.equal(interrupted.comparison.comparability.coverage,false);
  const invalid=completed([crash(5,{time:'bad timestamp'})],previous);
  assert.equal(invalid.comparison.comparability.coverage,false);
  assert.match(invalid.comparison.comparability.reasons.join(' '),/Invalid events/);
});

test('empty successful collections are comparable, while sample and device evidence are kept separate',()=>{
  const previous=completed([]);
  const current=completed([],previous);
  assert.equal(current.comparison.available,true);
  assert.equal(current.comparison.comparability.coverage,true);
  assert.deepEqual(current.comparison.new,[]);
  const mixed=completed([],previous,{session:{mode:'demo'}});
  assert.equal(mixed.comparison.available,false);
  const otherDevice=completed([],previous,{session:{device:{name:'OTHER-PC',os:'Windows'}}});
  previous.device.name='FIRST-PC';
  assert.equal(compareInvestigation({...otherDevice,runs:[previous]}).available,false);
});
