// Explicit Windows integration smoke. Never part of application startup or discovery.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {COLLECTOR_FILENAME} from '../lib/collector-contract.mjs';
import {runNetwork} from '../lib/network-runner.mjs';
import {runRegistration} from '../lib/registration-runner.mjs';

assert.equal(process.platform,'win32','The integration check requires Windows.');
assert.equal(process.argv.length,3,'Supply one absolute or relative collector directory.');
const directory=path.resolve(process.argv[2]);
const endpoint={host:'127.0.0.1',port:0};
let connections=0, bytes=0;
const server=createServer(client=>{
  connections++;
  client.setTimeout(3000,()=>client.destroy());
  client.on('data',data=>{bytes+=data.length;});
});
server.listen(endpoint);
await once(server,'listening');
try {
  endpoint.port=server.address().port;
  const result=await runNetwork(directory,'network.tcp',endpoint);
  assert.equal(result.evidence.outcome,'tcp-connected');
  assert.equal(result.evidence.address,endpoint.host);
  assert.equal(result.evidence.port,endpoint.port);
  assert.equal(result.status,'read');
  assert.equal(result.evidence.addresses.length,0);
  const executable=path.join(directory,COLLECTOR_FILENAME);
  const tcp=JSON.stringify({protocolVersion:1,checkId:'network.tcp',...endpoint});
  for (const input of [tcp.replace('{','{"unknown":0,'),tcp.replace('{','{"port":0,'),tcp+' '.repeat(1025),
    tcp.replace('127.0.0.1','127.0.0.1/32'),tcp.replace('127.0.0.1','http://127.0.0.1')]) {
    const child=spawnSync(executable,['--network-check'],{input,encoding:'utf8',timeout:10000,windowsHide:true,shell:false});
    assert.equal(child.status,2);
    assert.equal(JSON.parse(child.stderr).code,'invalid-arguments');
    assert.equal(child.stdout,'');
  }
} finally {
  await new Promise(resolve=>server.close(resolve));
}
assert.equal(connections,1);
assert.equal(bytes,0);

const registration=await runRegistration(directory,'EventTrail_MissingFixture_38bfd810.exe');
assert.equal(registration.evidence.entries.length,0);
assert.equal(registration.evidence.views.length,2);
assert.ok(registration.evidence.views.every(view=>view.scanned<=512));
assert.equal(registration.evidence.outcome==='no-match',registration.status==='read');
console.log(JSON.stringify({connections,bytes,invalidInputsRejected:5,registration:registration.status}));
