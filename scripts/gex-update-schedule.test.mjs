import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionSlot,isCurrentRthSnapshot} from './gex-update-schedule.mjs';
test('RTH slot selects 09:45 New York across winter, summer and DST transitions',()=>{
  for(const time of ['2026-11-30T14:45:00Z','2026-07-06T13:45:00Z','2026-03-09T13:45:00Z','2026-11-02T14:45:00Z'])assert.equal(collectionSlot(Date.parse(time),'45 13,14 * * 1-5'),'rth');
  for(const time of ['2026-11-30T13:45:00Z','2026-07-06T14:45:00Z','2026-12-25T14:45:00Z','2026-11-28T14:45:00Z'])assert.equal(collectionSlot(Date.parse(time),'45 13,14 * * 1-5'),'skip');
  assert.equal(collectionSlot(Date.parse('2026-11-30T15:10:00Z'),'45 13,14 * * 1-5'),'rth');
});
test('RTH collection cannot relabel yesterday or premarket as current RTH',()=>{
  const now=Date.parse('2026-11-30T14:45:00Z');
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-30T14:40:00Z'},now),true);
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-30T14:20:00Z'},now),false);
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-27T14:40:00Z'},now),false);
});
