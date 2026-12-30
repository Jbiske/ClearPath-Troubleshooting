import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { markerLine, validateJson } from '../scripts/check-source.mjs';
import { COLLECTOR_FILES, collectorPaths } from '../lib/collector-contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = async name => JSON.parse(await readFile(path.join(root, name), 'utf8'));

test('source gate rejects Git and diff3 conflict lines, including indented markers', () => {
  for (const char of '<=>|') {
    assert.equal(markerLine('line one\r\n  ' + char.repeat(7) + ' branch'), 2);
  }
  assert.equal(markerLine('const a = x === y;'), 0);
});

test('source gate rejects malformed JSON and duplicate script names, including escaped keys', () => {
  assert.throws(() => validateJson('{"key":}'));
  assert.throws(() => validateJson('{"scripts":{"build":"old","build":"new"}}'), /Duplicate/);
  assert.throws(() => validateJson('{"a":1,"\\u0061":2}'), /Duplicate/);
  validateJson('{"a":[{"a":"x:y"},{"a":1}]}');
});

test('package, lock, paths and resource allowlist agree for both collectors', async () => {
  const pkg = await json('package.json'), lock = await json('package-lock.json');
  assert.equal(pkg.version, lock.version);
  assert.equal(pkg.version, lock.packages[''].version);
  assert.deepEqual(pkg.devDependencies, lock.packages[''].devDependencies);
  assert.equal(pkg.build.win.requestedExecutionLevel, 'asInvoker');
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.equal(pkg.build.nsis.allowElevation, false);
  assert.equal(pkg.build.nsis.packElevateHelper, false);
  assert.equal(pkg.build.portable.requestExecutionLevel, 'user');
  const resources = path.join(root, 'test resources');
  const bundled = collectorPaths('unused', resources);
  const dev = collectorPaths(root);
  assert.notEqual(bundled.investigation, bundled.performance);
  assert.deepEqual(pkg.build.extraResources, [{
    from:path.relative(root, dev.directory).split(path.sep).join('/'),
    to:path.relative(resources, bundled.directory), filter:[...COLLECTOR_FILES]
  }]);
  assert.ok(COLLECTOR_FILES.every(name => !/test/i.test(name)));
  assert.equal(COLLECTOR_FILES.some(file=>file.endsWith('.ps1')),false);
  for (const key of ['investigation','performance']) {
    assert.equal(path.dirname(bundled[key]), bundled.directory);
    assert.equal(path.basename(bundled[key]), path.basename(dev[key]));
  }
});
