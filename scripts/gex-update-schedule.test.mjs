import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GEX_SCHEDULE_MARKER,GEX_SCHEDULE_CRONS,scheduledCollection,isCurrentRthSnapshot,requiresCurrentRth,sessionsFor} from './gex-update-schedule.mjs';
const pick=(time,previous)=>scheduledCollection(Date.parse(time),previous);
test('RTH schedule starts after one minute, then stages 5/10/20-minute intervals and stops',()=>{
 const slots=sessionsFor(Date.parse('2026-12-02T15:00:00Z'));
 assert.equal(slots.length,21);assert.equal(slots[0].minute,571);assert.equal(slots[11].minute,626);assert.equal(slots[12].minute,636);assert.equal(slots[17].minute,686);assert.equal(slots.at(-1).minute,746);
 for(let i=1;i<12;i++)assert.equal(slots[i].minute-slots[i-1].minute,5);
 for(let i=12;i<18;i++)assert.equal(slots[i].minute-slots[i-1].minute,10);
 for(let i=18;i<slots.length;i++)assert.equal(slots[i].minute-slots[i-1].minute,20);
 assert.equal(pick('2026-12-02T14:31:00Z').slot,'rth-open-plus-1');assert.equal(pick('2026-12-02T15:16:00Z').slot,'rth-1016');assert.equal(pick('2026-12-02T16:06:00Z').slot,'rth-1106');
});
test('Winter/summer and DST Mondays retain 09:30 ET (21:30/20:30 VN)',()=>{
 for(const open of ['2026-12-02T14:30:00Z','2026-07-06T13:30:00Z','2026-03-09T13:30:00Z','2026-11-02T14:30:00Z']){
  const t=Date.parse(open);assert.equal(scheduledCollection(t).slot,'skip');assert.equal(scheduledCollection(t+60000).slot,'rth-open-plus-1');assert.equal(scheduledCollection(t+6*60000).slot,'rth-0936');
 }
});
test('Off-hours, weekends, holidays and early close never consume scheduled API',()=>{
 for(const t of ['2026-12-02T08:07:00Z','2026-12-02T14:29:00Z','2026-12-02T21:00:00Z','2026-12-02T23:07:00Z','2026-12-05T15:00:00Z','2026-12-25T15:00:00Z','2026-12-24T18:00:00Z','2026-11-27T18:00:00Z'])assert.equal(pick(t).slot,'skip');
 assert.equal(sessionsFor(Date.parse('2026-12-24T15:00:00Z')).at(-1).minute,746);
});
test('Deduplication: winter/summer full sessions use 21 slots / 42 planned requests',()=>{
 for(const start of ['2026-12-02T00:02:00Z','2026-07-06T00:02:00Z']){
  let previous={},keys=[];
  for(let t=Date.parse(start);t<Date.parse(start)+86400000;t+=5*60000){const s=scheduledCollection(t,previous);if(s.slot!=='skip'){keys.push(s.slotKey);previous={lastScheduled:s};assert.equal(scheduledCollection(t,previous).slot,'skip');}}
  assert.equal(keys.length,21);assert.equal(new Set(keys).size,21);assert.equal(keys.length*2,42);
 }
});
test('Snapshots must belong to current RTH and precede early close',()=>{
 const now=Date.parse('2026-12-02T15:00:00Z');assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-12-02T14:55:00Z'},now),true);
 for(const snapshotAt of ['2026-12-01T15:00:00Z','2026-12-02T14:20:00Z','2026-12-02T15:10:00Z'])assert.equal(isCurrentRthSnapshot({snapshotAt},now),false);
 assert.equal(requiresCurrentRth('rth-0935'),true);assert.equal(isCurrentRthSnapshot({snapshotAt:'2026-12-24T18:01:00Z'},Date.parse('2026-12-24T18:02:00Z')),false);
});
test('Workflow heartbeat schedules push runs too and uses current main',async()=>{
 const w=await readFile(new URL('../.github/workflows/tradytics-gex.yml',import.meta.url),'utf8');
 assert.deepEqual([...w.matchAll(/cron: '([^']+)'/g)].map(m=>m[1]),GEX_SCHEDULE_CRONS);assert.equal((w.match(/timezone: 'America\/New_York'/g)??[]).length,GEX_SCHEDULE_CRONS.length);assert.match(w,/ref: main/);assert.match(w,/github.event_name == 'push'/);assert.match(w,/active-market-check/);
});
