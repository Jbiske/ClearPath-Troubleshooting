import test from 'node:test';
import assert from 'node:assert/strict';
import { capacityPercent, deviceHealth, compareDeviceSnapshots } from '../lib/health.mjs';
import { demo } from '../lib/demo.mjs';
import { healthMarkup } from '../public/health.js';
import { buildReport, buildShareReport } from '../public/report.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectModules } from '../lib/modules.mjs';
import { parseHealthResult, HEALTH_SOURCES } from '../lib/collector-runner.mjs';

const input={mode:'general',problemDescription:'',hours:24};
const snapshot=(session,name)=>session.snapshots.find(s=>s.name === name);

test('hardware symptoms select the system health collector',()=>{
  for (const problemDescription of ['Battery drains quickly','SSD issue','Low disk space','BIOS version','RAM issue']) {
    assert.ok(selectModules({mode:'targeted',problemDescription,hours:24}).categories.includes('system'),problemDescription);
  }
});

test('battery health uses capacity, preserves missing readings, and accepts new batteries above design capacity',()=>{
  assert.equal(capacityPercent({DesignedCapacity:60000,FullChargedCapacity:39000}),65);
  assert.equal(capacityPercent({DesignedCapacity:60000,FullChargedCapacity:61200}),102);
  for (const value of [null,undefined,0,-1,NaN,'60000',0xffffffff]) {
    assert.equal(capacityPercent({DesignedCapacity:value,FullChargedCapacity:39000}),null);
    assert.equal(capacityPercent({DesignedCapacity:60000,FullChargedCapacity:value}),null);
  }
});

test('health distinguishes absent batteries, unavailable sources, genuine zero counters and unknown temperature',()=>{
  const session=demo(input);
  const disks=snapshot(session,'Storage health').details;
  Object.assign(disks[0],{Wear:0,Temperature:0,ReadErrorsUncorrected:0});
  let h=deviceHealth(session);
  assert.equal(h.disks.items[0].Wear,0);
  assert.equal(h.disks.items[0].Temperature,null);
  assert.equal(h.disks.items[0].ReadErrorsUncorrected,0);
  assert.equal(h.batteries.items[0].status,'review');
  snapshot(session,'Battery health').details=[{Id:'none',State:'not-present'}];
  assert.match(healthMarkup(session),/Windows reports no battery/);
  session.snapshots=session.snapshots.filter(s=>s.name !== 'Battery health');
  assert.equal(deviceHealth(session).batteries.available,false);
  assert.doesNotMatch(healthMarkup(session),/Windows reports no battery/);
  assert.match(healthMarkup(session),/Capacity not reported/);
});

test('storage warning thresholds and incomplete volume readings never produce healthy defaults',()=>{
  const session=demo(input);
  Object.assign(snapshot(session,'Storage health').details[0],{HealthStatus:'Unknown',Wear:null});
  assert.equal(deviceHealth(session).disks.items[0].status,'unknown');
  snapshot(session,'Storage health').details[0].Wear=100;
  assert.equal(deviceHealth(session).disks.items[0].status,'attention');
  const volume=snapshot(session,'Storage space').details[0];
  Object.assign(volume,{SizeBytes:100,FreeBytes:0});
  assert.equal(deviceHealth(session).volumes.items[0].freePercent,0);
  assert.equal(deviceHealth(session).volumes.items[0].status,'attention');
  volume.FreeBytes=null;
  assert.equal(deviceHealth(session).volumes.items[0].freePercent,null);
  volume.FreeBytes=101;
  assert.equal(deviceHealth(session).volumes.items[0].freePercent,null);
});

test('sample reruns demonstrate BIOS, Windows, network driver, DNS and storage differences with retained prior data',()=>{
  const previous=demo(input), current=demo(input,previous);
  const differences=current.comparison.deviceChanges;
  assert.equal(differences.available,true);
  for (const expected of ['BIOS version','Windows build','Driver version','DNS servers','free space']) {
    assert.ok(differences.changes.some(c=>c.label.includes(expected)),expected);
  }
  assert.equal(snapshot(current.runs[0],'Device inventory').details[0].BiosVersion,'1.11.0');
  assert.equal(snapshot(previous,'Device inventory').details[0].BiosVersion,'1.11.0');
  assert.equal(differences.changes.find(c=>c.label.includes('free space')).kind,'measurement');
});

test('snapshot comparison ignores item ordering, array ordering, transient counters and small measurements',()=>{
  const previous=demo(input), current=structuredClone(previous);
  snapshot(current,'Current IP configuration').details[0].DnsServers=['192.0.2.53','192.0.2.1'];
  snapshot(previous,'Current IP configuration').details[0].DnsServers=['192.0.2.1','192.0.2.53'];
  snapshot(current,'Storage health').details[0].Temperature=50;
  snapshot(current,'Battery health').details[0].FullChargedCapacity-=200;
  snapshot(current,'Storage space').details[0].FreeBytes-=500000000;
  assert.deepEqual(compareDeviceSnapshots(current,previous).changes,[]);
});

test('unreadable snapshots become availability differences instead of hardware removal',()=>{
  const previous=demo(input), current=structuredClone(previous);
  current.snapshots=current.snapshots.filter(s=>s.name !== 'Storage health');
  const comparison=compareDeviceSnapshots(current,previous);
  assert.deepEqual(comparison.changes.filter(c=>c.area === 'Storage health'),[{area:'Storage health',label:'Collection availability',before:'Collected',after:'Not available',kind:'availability'}]);
  assert.match(comparison.limitations.join(' '),/Missing readings do not establish a hardware change/);
});

test('individual missing readings and added drives are qualified observations',()=>{
  const previous=demo(input), current=structuredClone(previous);
  snapshot(current,'Device inventory').details[0].BiosVersion=null;
  snapshot(current,'Storage health').details.push({Id:'second-disk',Name:'External SSD',HealthStatus:'Healthy'});
  const changes=compareDeviceSnapshots(current,previous).changes;
  assert.equal(changes.find(c=>c.label === 'BIOS version').kind,'availability');
  assert.deepEqual(changes.find(c=>c.label === 'External SSD'),{area:'Storage health',label:'External SSD',before:'Not reported',after:'Reported',kind:'observation'});
});

test('ambiguous identifiers cannot manufacture hardware differences',()=>{
  const previous=demo(input), current=structuredClone(previous);
  snapshot(current,'Storage health').details.push({...snapshot(current,'Storage health').details[0],Name:'Duplicate identity'});
  const comparison=compareDeviceSnapshots(current,previous);
  assert.ok(comparison.limitations.some(value=>value.includes('ambiguous')));
  assert.equal(comparison.changes.filter(c=>c.area === 'Storage health').length,0);
});

test('snapshot comparison rejects mixed modes, different devices, and legacy evidence without snapshots',()=>{
  const previous=demo(input), current=demo(input,previous);
  assert.equal(compareDeviceSnapshots({...current,mode:'live'},previous).available,false);
  assert.equal(compareDeviceSnapshots({...current,device:{name:'OTHER-PC'}},previous).available,false);
  const legacy={...previous,snapshots:[]};
  assert.equal(compareDeviceSnapshots({...current,snapshots:[]},legacy).available,false);
  assert.doesNotThrow(()=>healthMarkup(legacy));
});

test('health markup escapes source strings and exports preserve snapshots without leaking them into sharing summaries',()=>{
  const previous=demo(input), session=demo(input,previous);
  snapshot(session,'Device inventory').details[0].Model='<img src=x onerror=alert(1)>';
  assert.doesNotMatch(healthMarkup(session),/<img src=x/);
  assert.match(healthMarkup(session),/&lt;img/);
  assert.match(buildReport(session),/Hardware and configuration changes/);
  assert.match(buildReport(session),/FullChargedCapacity/);
  assert.doesNotMatch(buildShareReport(session),/FullChargedCapacity|sample-battery|sample-drive/);
});

async function healthFixture(...args) {
  const {stdout}=await promisify(execFile)(path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./health-collector-fixture.ps1',import.meta.url)),...args],{windowsHide:true,shell:false,timeout:15000});
  return parseHealthResult(stdout);
}

test('offline Windows collector joins battery identities, retains partial readings, and includes Windows revision',{skip:process.platform !== 'win32'},async()=>{
  const {snapshots:sources,coverage}=await healthFixture();
  assert.deepEqual(coverage.map(source=>source.name), HEALTH_SOURCES);
  assert.deepEqual(coverage.map(source=>source.status), ['partial','read','read','partial']);
  const health=deviceHealth({snapshots:sources,collectionCoverage:coverage});
  assert.equal(health.disks.partial,true);
  assert.equal(health.disks.items[0].HealthStatus,'Healthy');
  const inventory=sources.find(s=>s.name === 'Device inventory').details[0];
  assert.equal(inventory.OSBuild,'26100.123');
  assert.match(inventory.GraphicsError,/unavailable/);
  const batteries=sources.find(s=>s.name === 'Battery health').details;
  assert.equal(batteries[0].FullChargedCapacity,39000);
  assert.equal(batteries[0].CycleCount,157);
  assert.equal(batteries[0].CapacityUnit,'mWh');
  assert.equal(batteries[1].FullChargedCapacity,90);
  assert.equal(batteries[1].CycleCount,null);
  assert.equal(batteries[1].CapacityUnit,'relative');
  assert.equal(sources.find(s=>s.name === 'Storage space').details[0].FreeBytes,0);
  const disk=sources.find(s=>s.name === 'Storage health').details[0];
  assert.equal(disk.HealthStatus,'Healthy');
  assert.equal(disk.Wear,null);
  assert.match(disk.CounterError,/unavailable/);
});

test('denied battery query is distinguished from an absent battery and other providers continue',{skip:process.platform !== 'win32'},async()=>{
  const {snapshots,coverage}=await healthFixture('-DenyBattery','-DenyBios');
  const battery=coverage.find(source=>source.name==='Battery health');
  assert.equal(battery.status,'unavailable');
  assert.equal(battery.error.code,'permission-denied');
  assert.equal(coverage.find(source=>source.name==='Storage space').status,'read');
  assert.equal(coverage.find(source=>source.name==='Storage health').error.code,'snapshot-incomplete');
  const health=deviceHealth({snapshots,collectionCoverage:coverage});
  assert.equal(health.batteries.available,false);
  assert.equal(coverage.find(source=>source.name==='Device inventory').error.code,'permission-denied');
  assert.equal(health.inventory.items[0].BiosVersion,null);
  assert.equal(health.inventory.items[0].OSBuild,'26100.123');
  assert.equal(health.volumes.items[0].freePercent,0);
});

test('partial snapshot evidence is retained without implying a drive was removed',()=>{
  const previous=demo(input);
  snapshot(previous,'Storage health').details.push({Id:'second-disk',Name:'Second disk'});
  const current=structuredClone(previous);
  snapshot(current,'Storage health').details.pop();
  current.collectionCoverage.find(c=>c.name==='Storage health').status='partial';
  assert.equal(deviceHealth(current).disks.items.length,1);
  const comparison=compareDeviceSnapshots(current,previous);
  assert.equal(comparison.changes.some(c=>c.label==='Second disk'),false);
  assert.ok(comparison.limitations.some(value=>value.includes('incomplete coverage')));
});
