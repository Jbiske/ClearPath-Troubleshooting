import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../lib/analyze.mjs';
import { demo } from '../lib/demo.mjs';
const event = (changes = {}) => ({ id:1000, provider:'Application Error', log:'Application', level:2, message:'Faulting application name: First.exe, version: 1.0', time:'2026-10-11T12:00:00Z', recordId:1, ...changes });
test('repeated events group, separate crashing apps remain separate', () => {
  const result = analyze({events:[event(),event({recordId:2,time:'2026-10-11T13:00:00Z'}),event({message:'Faulting application name: Second.exe, version: 1.0'})],sources:[]});
  assert.equal(result.findings.length,2); assert.equal(result.findings[0].count,2); assert.equal(result.findings[0].lastSeen,'2026-10-11T13:00:00Z'); assert.match(result.findings[1].title,/Second.exe/);
});
test('provider identity matters; unrelated event 1000 is not labeled an app crash', () => {
  const result = analyze({events:[event({provider:'Unfamiliar Provider'})]});
  assert.equal(result.findings[0].kind,'generic'); assert.equal(result.findings[0].confidence,'Needs investigation');
});
test('unexpected shutdown is not diagnosed as hardware failure', () => {
  const f = analyze({events:[event({provider:'Microsoft-Windows-Kernel-Power',id:41,level:1})]}).findings[0];
  assert.equal(f.kind,'power'); assert.match(f.meaning,/not proof/);
});
test('empty and partial scans retain coverage without inventing findings', () => {
  const result = analyze({events:[],sources:[{name:'System',status:'unavailable',reason:'Permission required'}]});
  assert.equal(result.findings.length,0); assert.equal(result.eventCount,0); assert.equal(result.sources[0].status,'unavailable');
});
test('low-priority DCOM events sort after actionable failures', () => {
  const result = analyze({events:[event({id:10016,provider:'Microsoft-Windows-DistributedCOM'}),event()]});
  assert.equal(result.findings[0].kind,'crash'); assert.equal(result.findings[1].severity,'background');
});
test('demo is explicitly marked and respects time window', () => {
  const d = demo(1); assert.equal(d.mode,'demo'); assert.equal(d.hours,1); assert.equal(d.findings.length,3); assert.equal(d.eventCount,5);
});
