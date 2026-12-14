import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedGexSlot,gexScheduleState} from './gex-schedule-status.mjs';
const at=s=>Date.parse(s),now=at('2026-12-02T16:09:00Z');
function data({outcome='updated',sourceAt='2026-12-02T16:06:20Z',finishedAt='2026-12-02T16:08:00Z',slotKey='2026-12-02/rth-1106'}={}){
 return {collection:{version:1,lastScheduled:{mode:'schedule',slot:'rth-1106',slotKey,finishedAt,groups:{'5dte':{outcome,sourceAt}}}},snapshot:{snapshotAt:sourceAt},now};
}
test('Expected plan matches winter/summer RTH and skips off-hours/holidays',()=>{
 assert.equal(expectedGexSlot(now).slotKey,'2026-12-02/rth-1106');
 assert.equal(expectedGexSlot(now).dueAt,at('2026-12-02T16:06:00Z'));
 assert.equal(expectedGexSlot(at('2026-07-06T14:03:00Z')).dueAt,at('2026-07-06T14:01:00Z'));
 assert.equal(expectedGexSlot(at('2026-12-02T01:00:00Z')),null);
 assert.equal(expectedGexSlot(at('2026-12-02T14:29:00Z')),null);
 assert.equal(expectedGexSlot(at('2026-12-25T16:00:00Z')),null);
 assert.equal(expectedGexSlot(at('2026-12-05T16:00:00Z')),null);
});
test('Only a current-slot completed update with matching displayed source can be green and on time',()=>{
 const state=gexScheduleState(data());assert.equal(state.state,'on-time');assert.match(state.text,/đúng kế hoạch/);
 const stale=data({sourceAt:'2026-12-02T14:40:00Z'});assert.equal(gexScheduleState(stale).state,'stale');
 const waitingDisplay=data();waitingDisplay.snapshot=null;assert.equal(gexScheduleState(waitingDisplay).state,'stale');
 const previousSession=data({sourceAt:'2026-12-01T20:00:00Z'});assert.equal(gexScheduleState(previousSession).state,'stale');
 const sourceMissing=data();delete sourceMissing.collection.lastScheduled.groups['5dte'].sourceAt;assert.equal(gexScheduleState(sourceMissing).state,'stale');
});
test('Unchanged is a successful check, never a fresh update; errors and waiting remain explicit',()=>{
 for(const [outcome,expected]of [['unchanged','unchanged'],['error','error'],['waiting','waiting']]){
  const state=gexScheduleState(data({outcome}));assert.equal(state.state,expected);assert.notEqual(state.color,'#58dfb0');
 }
 assert.match(gexScheduleState(data({outcome:'unchanged'})).text,/chưa có bản mới/);
});
test('Missing latest slot allows ten minutes then marks overdue, while late completed updates stay marked late',()=>{
 const missing=data({slotKey:'2026-12-02/rth-1056'});
 assert.equal(gexScheduleState(missing).state,'pending');
 assert.equal(gexScheduleState({...missing,now:at('2026-12-02T16:17:00Z')}).state,'overdue');
 const late=data({slotKey:'2026-12-02/rth-1126',finishedAt:'2026-12-02T16:37:00Z',sourceAt:'2026-12-02T16:36:20Z'});
 assert.equal(gexScheduleState({...late,now:at('2026-12-02T16:38:00Z')}).state,'late');
});
test('A fresh manual call can meet the data requirement without claiming the schedule ran',()=>{
 const args=data({outcome:'error'});
 args.collection.lastManual={mode:'manual',finishedAt:'2026-12-02T16:08:30Z',groups:{'5dte':{outcome:'updated',sourceAt:'2026-12-02T16:07:00Z'}}};
 args.snapshot.snapshotAt='2026-12-02T16:07:00Z';
 assert.equal(gexScheduleState(args).state,'manual');
 delete args.collection.lastScheduled;assert.equal(gexScheduleState(args).state,'manual');
 args.collection.lastManual.groups['5dte'].sourceAt='2026-12-02T14:00:00Z';assert.notEqual(gexScheduleState(args).state,'manual');
 const offHours={now:at('2026-12-02T03:00:00Z'),snapshot:{snapshotAt:'2026-12-01T21:05:00Z'},collection:{version:1,lastManual:{mode:'manual',finishedAt:'2026-12-02T02:59:00Z',groups:{'5dte':{outcome:'unchanged',sourceAt:'2026-12-01T21:05:00Z'}}}}};
 assert.notEqual(gexScheduleState(offHours).state,'manual');
});
test('Missing receipt, failed status download, other group or future timestamps cannot report on-time',()=>{
 assert.equal(gexScheduleState({now}).state,'unknown');
 assert.equal(gexScheduleState({...data(),statusError:true}).state,'unknown');
 assert.equal(gexScheduleState({...data(),group:'dex5dte'}).state,'pending');
 assert.equal(gexScheduleState(data({finishedAt:'2026-12-02T17:00:00Z'})).state,'unknown');
 assert.equal(gexScheduleState(data({sourceAt:'2026-12-02T17:00:00Z'})).state,'stale');
 assert.equal(gexScheduleState({now:at('2026-12-25T16:00:00Z')}).state,'outside');
});

test('Chart source retires the vertical manual marker and exposes schedule text in its GEX label',async()=>{
 const {readFile}=await import('node:fs/promises');
 const chart=await readFile(new URL('./gex-ui.mjs',import.meta.url),'utf8');
 const ui=await readFile(new URL('./gex-tradytics-ui.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(chart,/drawGexApiMarker|gex-api-marker\.mjs/);
 assert.doesNotMatch(ui,/manualMarker|gex-api-marker-status/);
 assert.match(chart,/plan\.short/);assert.match(ui,/id="gex-plan-status"/);
});

test('Missing multiple five-minute slots cannot keep resetting the late-check grace',()=>{
 const now=at('2026-12-02T15:17:00Z');
 const collection={version:1,lastScheduled:{mode:'schedule',slot:'rth-open',slotKey:'2026-12-02/rth-open',finishedAt:'2026-12-02T14:32:00Z',groups:{'5dte':{outcome:'updated',sourceAt:'2026-12-02T14:31:00Z'}}}};
 assert.equal(gexScheduleState({now,collection,snapshot:{snapshotAt:'2026-12-02T14:31:00Z'}}).state,'overdue');
});
