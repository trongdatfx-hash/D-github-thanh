import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GEX_HEARTBEAT,scheduledCollection,isCurrentRthSnapshot,requiresCurrentRth,GEX_SESSIONS} from './gex-update-schedule.mjs';
const pick=(time,previous)=>scheduledCollection(Date.parse(time),previous);
test('Delayed heartbeat catches the latest due ET session and never fetches a future slot',()=>{
 assert.deepEqual(pick('2026-12-01T15:22:00Z'),{slot:'rth-open',slotKey:'2026-12-01/rth-open'});
 assert.equal(pick('2026-12-01T15:37:00Z').slot,'opening-range');
 assert.equal(pick('2026-12-01T14:29:00Z').slot,'pre-open');
 assert.equal(pick('2026-12-01T21:52:00Z').slot,'late-session');
 assert.equal(pick('2026-12-01T08:07:00Z').slot,'asia');
});
test('Persisted scheduled keys suppress duplicate and alternate DST calls',()=>{
 const previous={lastScheduled:pick('2026-12-01T14:37:00Z')};
 assert.equal(pick('2026-12-01T15:22:00Z',previous).slot,'skip');
 assert.equal(pick('2026-12-01T15:37:00Z',previous).slot,'opening-range');
 assert.equal(pick('2026-12-02T14:37:00Z',previous).slot,'rth-open');
});
test('Asia uses the next trading day and closures/weekends never consume API',()=>{
 assert.equal(pick('2026-11-29T23:07:00Z').slotKey,'2026-11-30/asia');
 assert.equal(pick('2026-11-30T06:07:00Z').slotKey,'2026-11-30/asia');
 for(const time of ['2026-11-27T23:07:00Z','2026-11-28T15:07:00Z','2026-12-24T23:07:00Z','2026-12-25T15:07:00Z'])
  assert.equal(pick(time).slot,'skip');
});
test('Winter/summer and US DST changes keep ET session boundaries',()=>{
 for(const time of ['2026-12-01T14:37:00Z','2026-07-06T13:37:00Z','2026-03-09T13:37:00Z','2026-11-02T14:37:00Z'])
  assert.equal(pick(time).slot,'rth-open');
});
test('A full winter and summer trading session consumes exactly seven unique slots',()=>{
 for(const start of ['2026-11-29T23:07:00Z','2026-07-05T22:07:00Z']){
  let previous={},keys=[];
  for(let t=Date.parse(start);t<Date.parse(start)+86400000;t+=15*60000){
   const selected=scheduledCollection(t,previous);
   if(selected.slot!=='skip'){keys.push(selected.slotKey);previous={lastScheduled:selected};}
  }
  assert.equal(keys.length,7);assert.equal(new Set(keys).size,7);
  assert.deepEqual(keys.map(k=>k.split('/')[1]),GEX_SESSIONS.map(s=>s.id));
 }
});
test('Intraday snapshots still require current RTH data',()=>{
 const now=Date.parse('2026-12-01T15:00:00Z');
 assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-12-01T14:55:00Z'},now),true);
 for(const snapshotAt of ['2026-11-30T15:00:00Z','2026-12-01T14:20:00Z','2026-12-01T15:10:00Z'])
  assert.equal(isCurrentRthSnapshot({snapshotAt},now),false);
 assert.equal(requiresCurrentRth('rth-open'),true);
});
test('Workflow uses one heartbeat and checks out current main even on reruns',async()=>{
 const workflow=await readFile(new URL('../.github/workflows/tradytics-gex.yml',import.meta.url),'utf8');
 assert.deepEqual([...workflow.matchAll(/cron: '([^']+)'/g)].map(m=>m[1]),[GEX_HEARTBEAT]);
 assert.match(workflow,/ref: main/);
 assert.match(workflow,/scheduled-check/);
});

