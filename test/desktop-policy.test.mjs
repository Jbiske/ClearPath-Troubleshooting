import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHours } from '../lib/collect.mjs';
import { allowedReference, validateSavedScans, validateExport } from '../lib/desktop-policy.mjs';
import { demo } from '../lib/demo.mjs';
test('scan time windows cannot become shell arguments', () => {
  for (const hours of [1,24,72,168]) assert.equal(validateHours(hours),hours);
  for (const hours of ['24',0,-1,NaN,'24; whoami',{}]) assert.throws(() => validateHours(hours));
});
test('external references are limited to HTTPS Microsoft documentation', () => {
  assert.ok(allowedReference('https://learn.microsoft.com/en-us/windows/'));
  assert.ok(allowedReference('https://support.microsoft.com/en-us/windows/'));
  for (const url of ['file:///C:/Windows/System32/cmd.exe','javascript:alert(1)','https://learn.microsoft.com.evil.example','https://user:password@learn.microsoft.com/','https://learn.microsoft.com:8443/','http://learn.microsoft.com/']) assert.equal(allowedReference(url),false);
});
test('saved reports have bounded, recognizable structure', () => {
  const scans = [demo()];
  assert.deepEqual(JSON.parse(validateSavedScans(scans)),JSON.parse(JSON.stringify(scans)));
  assert.equal(validateSavedScans([]),'[]');
  assert.throws(() => validateSavedScans(Array(11).fill(demo())));
  assert.throws(() => validateSavedScans([{mode:'live'}]));
});
test('exports use bounded text and a safe suggested filename', () => {
  const report = {name:'clearpath-live-2026-10-11.md',text:'Evidence'};
  assert.equal(validateExport(report),report);
  assert.equal(validateExport({name:'eventtrail-live-2026-10-20.md',text:'Sharing summary'}).name,'eventtrail-live-2026-10-20.md');
  assert.throws(() => validateExport({name:'../../startup.cmd',text:'command'}));
  assert.throws(() => validateExport({name:report.name,text:{}}));
});
