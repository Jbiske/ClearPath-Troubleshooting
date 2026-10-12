import test from 'node:test';
import assert from 'node:assert/strict';
import { demo } from '../lib/demo.mjs';
import { buildReport } from '../public/report.js';
test('export preserves raw failure and success evidence, coverage, unknowns, and investigation activity',()=>{
  const session=demo();session.events[0].message='Original detail with ``` embedded';
  session.collectionCoverage.push({name:'Unavailable source',status:'unavailable',error:{message:'Permission denied',detail:'Native error'}});
  const text=buildReport(session);
  for(const value of [session.id,...session.events.map(e=>e.eventKey),...session.events.map(e=>e.message),'Permission denied','Native error','Unknowns and limitations','Investigation activity','not proof of causation','SAMPLE DATA'])assert.ok(text.includes(value),value);
  assert.ok(text.includes('````'));
});
