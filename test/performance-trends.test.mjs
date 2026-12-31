import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePerformance, performanceSeries, performanceTrends, validPerformanceSample } from '../lib/performance-analysis.mjs';
import { performanceFixture } from '../lib/performance-fixture.mjs';
import { validatePerformanceScan, validatePerformanceSymptom } from '../lib/performance-policy.mjs';
import { createPerformanceService, validatePerformanceHistory } from '../lib/performance-service.mjs';
import { attachObservation } from '../lib/profile-observations.mjs';
import { buildPerformanceReport } from '../public/performance-report.js';
import { trendLabel, samplePeriod } from '../public/performance-trends.js';
import { resources } from '../public/workbench.js';

const quick=()=>performanceFixture({preset:'quick'});
const card=(sample,id)=>analyzePerformance(sample).diagnostics.find(d=>d.id===id);

test('a scan accepts exactly the three presets and no arbitrary duration, command or interval',()=>{
  for(const [preset,count] of [['quick',5],['standard',30],['extended',60]]) {
    const request={preset};
    assert.equal(validatePerformanceScan(request),request);
    const data=performanceFixture(request);
    assert.equal(data.requestedSamples,count);
    assert.equal(data.sampledMs,count*1000);
    assert.equal(validPerformanceSample(data,preset),true);
    assert.ok(Object.values(performanceTrends(data)).every(t=>t.complete && t.count===count));
    assert.equal(new Set(data.memory.samples.map(row=>row.at)).size,count);
    assert.match(samplePeriod(data),new RegExp(count+'\\.0 s'));
  }
  for(const preset of [null,undefined,0,5,false,{},['quick'],'','__proto__','constructor','QUICK','extended ']) {
    assert.throws(()=>validatePerformanceScan({preset}),/arguments/);
  }
  for(const key of ['command','duration','interval','arguments','pid','profile','continuous']) {
    assert.throws(()=>validatePerformanceScan({preset:'quick',[key]:1}),/arguments/);
  }
});

test('aligned native responses reject mismatched presets, unsafe values and forged process deltas',()=>{
  assert.equal(validPerformanceSample(quick(),'standard'),false);
  for(const alter of [
    data=>data.cpu.samples.pop(),
    data=>data.memory.samples[2].at='not a date',
    data=>data.memory.samples[1].at=data.memory.samples[0].at,
    data=>data.storage.activitySamples[1].queueLength=-1,
    data=>data.cpu.samples[2].percent=101,
    data=>data.memory.samples[1].committedBytes='100',
    data=>data.memory.processChanges[0].deltaBytes=12,
    data=>data.memory.processChanges=Array(6).fill(data.memory.processChanges[0])
  ]) {
    const data=quick();
    alter(data);
    assert.equal(validPerformanceSample(data,'quick'),false);
  }
});

test('a CPU peak differs from sustained normalized CPU demand with a leading process',()=>{
  const data=quick();
  data.cpu.samples.forEach((row,i)=>row.percent=i===0?99:15);
  assert.deepEqual(performanceTrends(data).cpu,{threshold:85,count:5,latest:15,peak:99,average:31.8,high:1,sustained:false,complete:true});
  assert.equal(card(data,'cpu').status,'healthy');
  assert.equal(trendLabel('cpu',performanceTrends(data).cpu),'Brief elevation');
  data.cpu.samples.forEach((row,i)=>row.percent=i===4?85:90);
  const high=performanceTrends(data).cpu;
  assert.equal(high.high,4);
  assert.equal(high.sustained,true);
  assert.match(card(data,'cpu').explanation,/One listed process/);
  data.cpu.topProcesses[0].percent=8;
  assert.doesNotMatch(card(data,'cpu').explanation,/One listed process/);
});

test('memory pressure requires context and invalid commit or absent paging stays unknown',()=>{
  const data=quick();
  assert.equal(card(data,'memory').status,'investigate');
  const original=performanceSeries(data);
  assert.equal(original.memory[0].value,93.75);
  assert.equal(original.commit[0].value,95);
  for(const row of data.memory.samples) {
    row.committedBytes=row.commitLimitBytes/2;
    row.pagesPerSecond=0;
  }
  assert.equal(card(data,'memory').status,'attention');
  data.memory.samples[0].committedBytes=1+data.memory.samples[0].commitLimitBytes;
  data.memory.samples.at(-1).pagesPerSecond=null;
  const t=performanceTrends(data);
  assert.equal(t.commit.complete,false);
  assert.equal(t.paging.latest,null);
  assert.equal(t.paging.count,4);
  assert.match(card(data,'memory').explanation,/incomplete/);
  const ordinary=performanceFixture({followUp:true,preset:'quick'});
  ordinary.memory.samples.forEach(s=>s.pagesPerSecond=150);
  assert.equal(card(ordinary,'memory').status,'healthy');
});

test('disk contention requires coincident queue and busy intervals and preserves counter gaps',()=>{
  const data=quick();
  data.storage.activitySamples.forEach((row,i)=>{
    row.busyPercent=i===0?0:95;
    row.queueLength=i===1?0:3;
  });
  assert.equal(performanceTrends(data).queue.sustained,true);
  assert.equal(card(data,'activity').status,'attention');
  data.storage.activitySamples[1].queueLength=3;
  assert.equal(card(data,'activity').status,'investigate');
  data.storage.activitySamples[3].busyPercent=null;
  const t=performanceTrends(data);
  assert.equal(t.disk.count,4);
  assert.equal(t.disk.complete,false);
  assert.equal(t.disk.sustained,false);
  assert.equal(t.queue.complete,true);
  assert.equal(card(data,'activity').status,'unavailable');
  assert.match(resources(data),/4 \/ 5 samples/);
  assert.doesNotMatch(resources(data),/aria-label="Disk activity/);
});

test('profiles retain partial readings and report Windows access failures per affected source',()=>{
  const raw=quick(), session={device:{name:'DESKTOP'},mode:'live',collectionCoverage:[]};
  raw.memory.samples.forEach(row=>row.pagesPerSecond=null);
  raw.memory.pagingErrors=['Windows denied access with the current permissions.'];
  raw.cpu.processCapped=true;
  raw.storage.activitySamples[0].busyPercent=null;
  const coverage=attachObservation(session,raw,['cpu','memory','capacity','activity']);
  assert.equal(session.performance.preset,'quick');
  assert.equal(session.performance.sampledMs,5000);
  assert.equal(session.performance.device.username,undefined);
  assert.equal(coverage.find(item=>item.name==='Current memory').error.code,'permission-denied');
  assert.equal(coverage.find(item=>item.name==='Current processor').capped,true);
  assert.equal(coverage.find(item=>item.name==='Current disk activity').status,'partial');
  assert.equal(coverage.find(item=>item.name==='Current system drive capacity').status,'read');
});

test('a cancelled extension preserves measured intervals and never confirms sustained utilization',async()=>{
  let entered=0;
  const service=createPerformanceService({runner:async(_exe,request,{signal})=>new Promise(resolve=>{
    entered++;
    assert.equal(request.preset,'extended');
    signal.addEventListener('abort',()=>resolve({...quick(),preset:'extended',requestedSamples:60,cancelled:true}));
  })});
  const pending=service.scan({preset:'extended'});
  await assert.rejects(service.recordSymptom({sessionId:'id',symptom:'no'}),/current performance/);
  await assert.rejects(service.scan({preset:'quick'}),/current performance/);
  assert.equal(service.cancel().accepted,true);
  const result=await pending;
  assert.equal(entered,1);
  assert.equal(validPerformanceSample(result,'extended'),true);
  assert.equal(performanceTrends(result).cpu.count,5);
  assert.equal(performanceTrends(result).cpu.sustained,false);
  assert.match(buildPerformanceReport(result),/Cancelled with partial evidence/);
});

test('symptom responses are enumerated, scoped to the latest sample and retained across follow-up reports',async()=>{
  let saved=[];
  const service=createPerformanceService({
    runner:async(_exe,request)=>performanceFixture({preset:request.preset}),
    saveHistory:async history=>{saved=history;},loadHistory:async()=>saved
  });
  const first=await service.scan({});
  const sessionId=first.id;
  assert.equal(first.preset,'quick');
  assert.equal(first.symptom,'unknown');
  for(const symptom of ['',null,true,{},['yes'],'synthetic text','YES']) {
    assert.throws(()=>validatePerformanceSymptom({sessionId,symptom}));
  }
  assert.throws(()=>validatePerformanceSymptom({sessionId,symptom:'yes',command:'open'}));
  await assert.rejects(service.recordSymptom({sessionId:'unrelated',symptom:'yes'}),/Open a performance/);
  await service.recordSymptom({sessionId,symptom:'yes'});
  const next=await service.scan({sessionId,preset:'standard'});
  assert.equal(next.symptom,'unknown');
  assert.equal(next.runs[0].symptom,'yes');
  await service.recordSymptom({sessionId,symptom:'no'});
  await service.save(sessionId);
  const opened=await service.open(sessionId);
  assert.equal(opened.symptom,'no');
  assert.equal(opened.runs[0].symptom,'yes');
  assert.ok(Number.isFinite(Date.parse(opened.symptomRecordedAt)));
  const report=buildPerformanceReport(opened);
  assert.match(report,/Standard · 30\.0 s/);
  assert.match(report,/Reported symptom during the sample — no/);
  assert.match(report,/Quick · 5\.0 s · Symptom yes/);
  assert.match(report,/workingSetChanges/);
  assert.match(report,/System commit/);
  assert.doesNotMatch(report,/PERF-SAMPLE|sample-user|commandLine/);
  const bad=structuredClone(saved);
  bad[0].runs[0].symptom='not a supported answer';
  assert.throws(()=>validatePerformanceHistory(bad),/preserved/);
  saved[0].memory.samples.length=1000;
  assert.throws(()=>validatePerformanceHistory(saved),/preserved/);
});

test('legacy four-reading sessions remain available with no invented memory trend',async()=>{
  const service=createPerformanceService({runner:async()=>performanceFixture()});
  const data=await service.scan({});
  delete data.symptom;
  assert.doesNotThrow(()=>validatePerformanceHistory([data]));
  assert.equal(performanceTrends(data).memory.count,0);
  assert.equal(performanceTrends(data).cpu.count,4);
  assert.match(buildPerformanceReport(data),/Legacy observation/);
});
