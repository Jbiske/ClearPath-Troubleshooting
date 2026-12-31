// Explicit, local Windows smoke. No target resolution, network probes or persisted case.
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {collectorPaths} from '../lib/collector-contract.mjs';
import {runStatus} from '../lib/collector-runner.mjs';
import {runGuidedCheck} from '../lib/guided-check.mjs';
import {validateSavedScans} from '../lib/desktop-policy.mjs';
import {createInvestigation} from '../lib/investigation.mjs';
import {checkById} from '../lib/guidance.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const {version}=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const collectors=collectorPaths(root,path.join(root,'release-desktop','win-unpacked','resources'));
const status=await runStatus(collectors.directory);
assert.equal(status.elevated,false,'Use a standard token for this check.');
assert.equal(status.version,version);
const current=createInvestigation({mode:'general',hours:24,profileId:'general',problemDescription:''});
current.device.name=status.deviceName;
current.collectedAt=current.createdAt;
current.status='completed';
// Exercise the lookup and zero-match path without targeting a real incident or opening a file.
current.findings=[{id:'app',title:'Synthetic application',category:'applications',failureType:'app-crash',
  structured:{appName:'EventTrailNonexistentFixture091.exe'},evidence:[],steps:[],relevance:{rank:1},successEventKeys:[]}];
for (const id of ['performance.sample','network.config','app.reports','app.registration','update.history',
  'system.services','system.storage','system.stability']) {
  const definition=checkById(id);
  assert.equal(definition.activeNetwork,false);
  assert.equal(definition.changesSystem,false);
  const input=id==='performance.sample'?{preset:'quick'}:{};
  const request={version:1,sessionId:current.id,checkId:id,input,...(id.startsWith('app.')?{findingId:'app'}:{})};
  const {result}=await runGuidedCheck(current,request,{collectors,version});
  console.log(JSON.stringify({check:id,status:result.status,duration:result.durationMs,sources:result.coverage.length,
    capped:result.capped,limited:result.coverage.filter(c=>c.status!=='read').map(c=>c.error?.code || c.status),
    bytes:Buffer.byteLength(JSON.stringify(result))}));
  assert.ok(['read','partial','unavailable'].includes(result.status));
  assert.ok(result.coverage.length);
  validateSavedScans([current]);
}
