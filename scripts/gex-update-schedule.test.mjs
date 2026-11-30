import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GEX_SESSIONS,collectionSlot,isCurrentRthSnapshot,requiresCurrentRth} from './gex-update-schedule.mjs';
const slot=(id,time)=>collectionSlot(Date.parse(time),GEX_SESSIONS.find(s=>s.id===id).cron);
test('All seven ET sessions select exactly one DST candidate in winter and summer',()=>{
  for(const [id,winter,summer] of [
    ['asia','2026-11-29T23:01:00Z','2026-07-05T22:01:00Z'],
    ['europe','2026-11-30T08:15:00Z','2026-07-06T07:15:00Z'],
    ['pre-open','2026-11-30T13:00:00Z','2026-07-06T12:00:00Z'],
    ['rth-open','2026-11-30T14:30:00Z','2026-07-06T13:30:00Z'],
    ['opening-range','2026-11-30T15:30:00Z','2026-07-06T14:30:00Z'],
    ['charm-kick','2026-11-30T18:00:00Z','2026-07-06T17:00:00Z'],
    ['late-session','2026-11-30T20:00:00Z','2026-07-06T19:00:00Z']
  ]){
    for(const time of [winter,summer]){
      const t=Date.parse(time);assert.equal(slot(id,time),id);
      for(const delta of [-3600000,3600000,-60000,45*60000])assert.equal(slot(id,new Date(t+delta).toISOString()),'skip');
      assert.equal(slot(id,new Date(t+44*60000).toISOString()),id);
    }
  }
});
test('Asia gates the following trading day; other sessions gate the current day',()=>{
  assert.equal(slot('asia','2026-11-29T23:01:00Z'),'asia');
  assert.equal(slot('asia','2026-11-27T23:01:00Z'),'skip');
  assert.equal(slot('asia','2026-11-25T23:01:00Z'),'skip');
  assert.equal(slot('asia','2026-12-24T23:01:00Z'),'skip');
  assert.equal(slot('europe','2026-12-25T08:15:00Z'),'skip');
  assert.equal(slot('charm-kick','2026-11-28T18:00:00Z'),'skip');
  assert.equal(collectionSlot(Date.parse('2026-11-30T12:00:00Z'),'unknown cron'),'skip');
  assert.equal(collectionSlot(Date.now(),'manual'),'manual');
});
test('US DST transitions work independently of Europe/Vietnam clocks',()=>{
  assert.equal(slot('rth-open','2026-03-09T13:30:00Z'),'rth-open');
  assert.equal(slot('rth-open','2026-11-02T14:30:00Z'),'rth-open');
  assert.equal(slot('europe','2026-03-09T07:15:00Z'),'europe');
});
test('Intraday slots never relabel yesterday, premarket or future data as current RTH',()=>{
  const now=Date.parse('2026-11-30T14:45:00Z');
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-30T14:40:00Z'},now),true);
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-30T14:20:00Z'},now),false);
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-27T14:40:00Z'},now),false);
  assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-11-30T15:00:00Z'},now),false);
  for(const session of GEX_SESSIONS)assert.equal(requiresCurrentRth(session.id),session.minute>=570&&session.minute<960);
});
test('Published cron list matches the runtime guard with no leftover daily/RTH job',async()=>{
  const workflow=await readFile(new URL('../.github/workflows/tradytics-gex.yml',import.meta.url),'utf8');
  const crons=[...workflow.matchAll(/cron: '([^']+)'/g)].map(m=>m[1]);
  assert.deepEqual(crons,GEX_SESSIONS.map(s=>s.cron));assert.equal(crons.length,7);
});
