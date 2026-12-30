import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const options = { windowsHide:true, shell:false, timeout:30000 };
const legacySources = ['Device inventory','Battery health','Storage space','Storage health'];

// For developers only. All CIM, registry and disk calls in the frozen 0.8.1
// provider are stubbed. The native candidate runs its in-memory fixtures only.
export async function legacyFixture(...args) {
  const host = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const file = fileURLToPath(new URL('./health-collector-fixture.ps1', import.meta.url));
  const {stdout} = await run(host,['-NoProfile','-NonInteractive','-File',file,...args],options);
  const result = JSON.parse(stdout.trim());
  assert.equal(result.protocolVersion,1);
  assert.deepEqual(result.coverage.map(source=>source.name),legacySources);
  return result;
}

export async function checkHealthParity(executable) {
  const {stdout} = await run(executable,['--self-test'],options);
  const {success, healthFixtures} = JSON.parse(stdout.trim());
  assert.equal(success,true);
  let fields = 0;
  for (const scenario of ['normal','denied']) {
    const old = await legacyFixture(...(scenario==='denied' ? ['-DenyBattery','-DenyBios'] : []));
    const current = healthFixtures[scenario];
    assert.equal(current.protocolVersion,old.protocolVersion);
    assert.equal(current.moduleId,old.moduleId);
    assert.deepEqual(current.events,[]);
    assert.deepEqual(current.coverage.map(item=>item.name),[...legacySources,'Service status']);
    for (const source of old.coverage) {
      const index = current.coverage.findIndex(item=>item.name===source.name);
      const coverage = current.coverage[index], snapshot = current.snapshots[index];
      const baseline = old.snapshots.find(item=>item.name===source.name);
      assert.equal(snapshot.name,source.name);
      assert.equal(snapshot.historical,false);
      for (const key of ['kind','limit','capped','count']) assert.equal(coverage[key],source[key]);
      if (source.name==='Battery health' && scenario==='normal') {
        // The old provider emitted a null cycle count as a complete reading.
        assert.equal(coverage.status,'partial');
        assert.equal(coverage.error.code,'snapshot-unsupported');
      } else {
        assert.equal(coverage.status,source.status);
        assert.equal(coverage.error?.code,source.error?.code);
      }
      assert.equal(snapshot.details.length,baseline.details.length);
      for (const [row,values] of baseline.details.entries()) {
        for (const [field,expected] of Object.entries(values)) {
          const value = snapshot.details[row][field];
          if (field==='GraphicsError' || field==='CounterError') assert.ok(value.endsWith(expected));
          else assert.deepEqual(value,expected,source.name+'.'+field);
          fields++;
        }
      }
    }
  }
  return {scenarios:2,legacySources:legacySources.length,fields};
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url) && process.argv[2]) {
  console.log(JSON.stringify(await checkHealthParity(path.resolve(process.argv[2]))));
}
