import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import asar from '@electron/asar';
import { getPath7za } from 'app-builder-lib/out/toolsets/7zip.js';
import electron from 'electron';
import { COLLECTOR_FILES, PROTOCOL_VERSION, collectorPaths } from '../lib/collector-contract.mjs';
import { runNative } from '../lib/native-runner.mjs';
import { parseHealthResult } from '../lib/collector-runner.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const output = path.join(root, pkg.build.directories.output);
const app = path.join(output, 'win-unpacked');
const resources = path.join(app, 'resources');
const archive = path.join(resources, 'app.asar');
const paths = collectorPaths(root, resources);
const built = collectorPaths(root);
const run = promisify(execFile);

async function digest(file) {
  assert.ok((await stat(file)).size > 0, 'Empty file ' + file);
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

assert.ok(!(await readdir(resources)).includes('elevate.exe'), 'Unexpected elevation helper');
for (const file of [path.join(app, 'EventTrail.exe'), paths.investigation, paths.performance]) {
  assert.match((await readFile(file)).toString('latin1'), /<requestedExecutionLevel\s+level="asInvoker"\s+uiAccess="false"/, path.basename(file));
}
// A stable directory digest includes Electron, the app, both helpers and the resource layout.
const files = (await readdir(app, {recursive:true})).sort();
const manifest = [];
for (const file of files) {
  const full = path.join(app, file);
  if ((await stat(full)).isFile()) manifest.push(await digest(full) + '  ' + file.split(path.sep).join('/') + '\n');
}
console.log('Unpacked files', manifest.length, createHash('sha256').update(manifest.join('')).digest('hex'));
const metadata = JSON.parse(asar.extractFile(archive, 'package.json'));
assert.equal(metadata.version, pkg.version);
assert.equal(metadata.main, pkg.main);
let checked = 0;
for (const folder of ['desktop','lib','public']) {
  for (const entry of await readdir(path.join(root, folder), {recursive:true, withFileTypes:true})) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    assert.ok(asar.extractFile(archive, path.relative(root, file)).equals(await readFile(file)), 'Source mismatch ' + file);
    checked++;
  }
}
assert.deepEqual((await readdir(paths.directory)).sort(), [...COLLECTOR_FILES].sort());
for (const file of COLLECTOR_FILES) {
  const hash = await digest(path.join(paths.directory, file));
  assert.equal(hash, await digest(path.join(built.directory, file)), 'Stale collector file ' + file);
  console.log(file, hash);
}
assert.match(await readFile(paths.performance + '.config', 'utf8'), /\.NETFramework,Version=v4\.8/);

const temporary = await mkdtemp(path.join(tmpdir(), 'eventtrail-bundle-'));
try {
  const options = {cwd:temporary, timeout:60000, windowsHide:true, shell:false};
  // Read both embedded 7z payloads with the same tool used by electron-builder.
  // This catches stale installers even if win-unpacked was rebuilt separately.
  const sevenZip = await getPath7za();
  const archiveHash = await digest(archive);
  console.log('app.asar', archiveHash);
  for (const flavor of ['Setup', 'Portable']) {
    const file = 'EventTrail-' + pkg.version + '-' + flavor + '.exe';
    const target = path.join(output, file);
    const destination = path.join(temporary, flavor);
    await run(sevenZip, ['x', '-y', '-o' + destination, target,
      'resources/app.asar', 'resources/collector/*', 'resources/elevate.exe'], options);
    const extracted = path.join(destination, 'resources');
    assert.ok(!(await readdir(extracted)).some(name=>name.toLowerCase()==='elevate.exe'), 'Unexpected elevation helper in '+flavor);
    assert.equal(await digest(path.join(extracted, 'app.asar')), archiveHash);
    const directory = collectorPaths(root, extracted).directory;
    assert.deepEqual((await readdir(directory)).sort(), [...COLLECTOR_FILES].sort());
    for (const name of COLLECTOR_FILES) {
      assert.equal(await digest(path.join(directory, name)), await digest(path.join(paths.directory, name)));
    }
    console.log(file, await digest(target));
  }
  const absent = path.join(temporary, 'no-dotnet');
  const env = {...process.env, DOTNET_ROOT:absent, DOTNET_ROOT_X64:absent, DOTNET_MULTILEVEL_LOOKUP:'0'};
  const cli = async arg => (await run(paths.investigation, [arg], {...options, env})).stdout.trim();
  assert.equal(await cli('--version'), pkg.version);
  const check = JSON.parse(await cli('--self-test'));
  assert.equal(check.protocolVersion, PROTOCOL_VERSION);
  assert.ok(check.success && check.tests >= 15 && check.checks.length === check.tests);
  const performance = await runNative(paths.performance, {operation:'self-test'});
  assert.deepEqual(performance, {success:true, version:pkg.version});
  const status = JSON.parse(await cli('--status'));
  assert.equal(status.version, pkg.version);
  assert.equal(status.protocolVersion, PROTOCOL_VERSION);
  assert.equal(typeof status.elevated,'boolean');
  const {coverage} = parseHealthResult(JSON.stringify(check.healthFixtures.denied));
  assert.equal(parseHealthResult(JSON.stringify(check.healthFixtures.normal)).coverage.length, coverage.length);
  assert.equal(coverage.find(source => source.name === 'Battery health').error.code, 'permission-denied');

  const environment = {...process.env};
  delete environment.ELECTRON_RUN_AS_NODE;
  await run(electron, [path.join(root, 'scripts', 'startup-smoke.cjs'), temporary, archive], {...options, env:environment});
  assert.equal(await readFile(path.join(temporary, 'startup-ok'), 'utf8'), pkg.version);
  console.log(JSON.stringify({version:pkg.version, protocolVersion:PROTOCOL_VERSION, sources:checked,
    investigationChecks:check.tests, performanceSelfTest:true, healthSources:coverage.length, asarStartup:true}));
} finally {
  const dir = path.resolve(temporary);
  if (path.dirname(dir) === path.resolve(tmpdir()) && path.basename(dir).startsWith('eventtrail-bundle-')) {
    await rm(dir, {recursive:true, force:true, maxRetries:5, retryDelay:200});
  }
}
