import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GEX_SCHEDULE_MARKER,GEX_SCHEDULE_CRONS,scheduledCollection,isCurrentRthSnapshot,requiresCurrentRth,sessionsFor} from './gex-update-schedule.mjs';
const pick=(time,previous)=>scheduledCollection(Date.parse(time),previous);
test('Opening hour every fifteen minutes; later slots hourly',()=>{
 const slots=sessionsFor(Date.parse('2026-12-02T15:00:00Z'));
 assert.equal(slots.length,10);assert.equal(slots[0].minute,570);assert.equal(slots[4].minute,630);assert.equal(slots.at(-1).minute,900);
 for(let i=1;i<=4;i++)assert.equal(slots[i].minute-slots[i-1].minute,15);
 for(let i=5;i<slots.length;i++)assert.equal(slots[i].minute-slots[i-1].minute,i===5?30:60);
 assert.equal(pick('2026-12-02T15:17:00Z').slot,'rth-1015');assert.equal(pick('2026-12-02T15:32:00Z').slot,'opening-range');assert.equal(pick('2026-12-02T16:02:00Z').slot,'rth-1100');
});
test('Winter/summer and DST Mondays retain 09:30 ET (21:30/20:30 VN)',()=>{
 for(const open of ['2026-12-02T14:30:00Z','2026-07-06T13:30:00Z','2026-03-09T13:30:00Z','2026-11-02T14:30:00Z']){
  const t=Date.parse(open);assert.equal(scheduledCollection(t-1).slot,'skip');assert.equal(scheduledCollection(t).slot,'rth-open');assert.equal(scheduledCollection(t+15*60000).slot,'rth-0945');
 }
});
test('Off-hours, weekends, holidays and early close never consume scheduled API',()=>{
 for(const t of ['2026-12-02T08:07:00Z','2026-12-02T14:29:00Z','2026-12-02T21:00:00Z','2026-12-02T23:07:00Z','2026-12-05T15:00:00Z','2026-12-25T15:00:00Z','2026-12-24T18:00:00Z','2026-11-27T18:00:00Z'])assert.equal(pick(t).slot,'skip');
 assert.equal(sessionsFor(Date.parse('2026-12-24T15:00:00Z')).at(-1).minute,720);
});
test('Deduplication: winter/summer full sessions use 10 slots / 20 planned requests',()=>{
 for(const start of ['2026-12-02T00:02:00Z','2026-07-06T00:02:00Z']){
  let previous={},keys=[];
  for(let t=Date.parse(start);t<Date.parse(start)+86400000;t+=5*60000){const s=scheduledCollection(t,previous);if(s.slot!=='skip'){keys.push(s.slotKey);previous={lastScheduled:s};assert.equal(scheduledCollection(t,previous).slot,'skip');}}
  assert.equal(keys.length,10);assert.equal(new Set(keys).size,10);assert.equal(keys.length*2,20);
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
