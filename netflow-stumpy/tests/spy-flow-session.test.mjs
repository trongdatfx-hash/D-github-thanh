import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchFlow, flowSessionQuery, nextFlowSourceState} from '../gex-0dte-compare-pair.mjs';

const day = '2026-12-22';
const now = Date.parse(day + 'T15:00:00Z');
const olderDay = '2026-12-21';
const order = (expiry, id, minute = '45') => ({
  symbol:'SPY', expiry, dte:0, id, time:expiry + 'T14:' + minute + ':00Z',
  side:'bought', type:'call', strike:730, delta:.4, size:2
});

test('live requests filter SPY expiry without historical parameters in winter or summer', () => {
  assert.deepEqual(flowSessionQuery(now), {day, live:true, params:{expiry:day}});
  assert.deepEqual(flowSessionQuery(Date.parse('2026-07-15T14:00:00Z')).params, {expiry:'2026-07-15'});
  assert.deepEqual(flowSessionQuery(Date.parse(day + 'T14:10:00Z')), {
    day:olderDay, live:false, params:{date:olderDay, expiry:olderDay}
  });
  assert.equal(flowSessionQuery(Date.parse(day + 'T21:00:00Z')).params.date, day);
});

test('stale response stops before the old cursor can consume a second API call', async () => {
  let calls = 0;
  const get = async (_path, params) => {
    calls++;
    assert.equal(params.expiry, day);
    assert.equal(params.from, undefined);
    assert.equal(params.date, undefined);
    return {data:[order(olderDay, 15)], next_cursor:olderDay + ':14'};
  };
  await assert.rejects(fetchFlow('', null, 3, null, null, {now,get}), {code:'SPY_FLOW_WAIT'});
  assert.equal(calls, 1);
});

test('valid pages retain both windows and first 200 with no new trades preserves the valid series', async () => {
  let calls = 0;
  const get = async (_path, params) => {
    calls++;
    assert.equal(params.expiry, day);
    if (calls===1) return {data:[order(day, 20)], next_cursor:day + ':20'};
    if (calls===2) {
      assert.equal(params.cursor, day + ':20');
      return {data:[order(day, 18, '40')]};
    }
    assert.equal(params.since, 20);
    return {data:[]};
  };
  const first = await fetchFlow('', null, 3, null, null, {now,get});
  assert.equal(first.series.rows[0].net, 160);
  assert.equal(Object.keys(first.minutes).length, 2);
  assert.equal(first.partial, false);
  const next = await fetchFlow('', first, 1, null, null, {now,get});
  assert.deepEqual(next.series, first.series);
  assert.equal(next.newTrades, false);
});

test('an unscoped cache cannot carry a stale cursor into the query', async () => {
  const previous = {progress:{day, older:olderDay + ':9', newest:9}, minutes:{}};
  const get = async (_path, params) => {
    assert.equal(params.cursor, undefined);
    assert.equal(params.since, undefined);
    return {data:[order(day, 20)]};
  };
  const fresh = await fetchFlow('', previous, 1, null, null, {now,get});
  assert.equal(fresh.series.rows[0].net, 80);
});

test('a wrong-session cursor is rejected even when the response contains a matching order', async () => {
  let calls = 0;
  const get = async () => {
    calls++;
    return {data:[order(day,20)], next_cursor:olderDay + ':9'};
  };
  await assert.rejects(fetchFlow('', null, 3, null, null, {now,get}), {code:'SPY_FLOW_WAIT'});
  assert.equal(calls,1);
});

test('marks the actual Free response as delayed before any rows or cursors are used', async () => {
  const sourceEvents=[];
  let calls=0;
  const get=async () => {
    calls++;
    return {data:[], next_cursor:null, meta:{date:olderDay, delayed:true, count:0,
      note:'Free plan returns the previous completed session for options flow (delayed)'}};
  };
  await assert.rejects(fetchFlow('', null, 3, null, null,
    {now,get,onSource:(source, request)=>sourceEvents.push({source,request})}),
  {code:'SPY_FLOW_FREE_DELAYED'});
  assert.equal(calls,1);
  assert.deepEqual(sourceEvents, [{
    source:{date:olderDay,delayed:true,freePreviousSession:true},request:{day,live:true}
  }]);
});

test('a delayed reply for the requested archive session keeps provenance and uses one call', async () => {
  let calls=0;
  const get=async (_path, params) => {
    calls++;
    assert.equal(params.date,olderDay);
    assert.equal(params.expiry,olderDay);
    return {data:[order(olderDay,20)], next_cursor:olderDay+':19',
      meta:{date:olderDay,delayed:true,note:'Free plan returns the previous completed session'}};
  };
  const loaded=await fetchFlow('',null,3,null,null,{get,now:Date.parse(day+'T14:00:00Z')});
  assert.equal(calls,1);
  assert.equal(loaded.series.snapshotAt,'2026-12-21T14:45:00.000Z');
  assert.equal(loaded.source.date,olderDay);
  assert.equal(loaded.source.delayed,true);
  assert.equal(loaded.partial,true);
});

test('does not mistake generic delay for the Free previous-session restriction', async () => {
  const sourceEvents=[];
  const get=async ()=>({data:[order(day,20)],meta:{date:day,delayed:true,note:'Delayed quotes'}});
  const loaded=await fetchFlow('',null,1,null,null,{now,get,onSource:source=>sourceEvents.push(source)});
  assert.equal(loaded.series.rows.length,1);
  assert.equal(sourceEvents[0].freePreviousSession,false);
});

test('the Free stop persists across sessions and only a confirmed live reply resumes it', () => {
  const free={date:olderDay,delayed:true,freePreviousSession:true};
  const paused=nextFlowSourceState(null,free,{day,live:true});
  assert.equal(paused.pauseFree,true);
  const archived={date:olderDay,delayed:false,freePreviousSession:false};
  assert.equal(nextFlowSourceState(paused,archived,{day:olderDay,live:false}).pauseFree,true);
  const live={date:day,delayed:false,freePreviousSession:false};
  assert.equal(nextFlowSourceState(paused,live,{day,live:true}).pauseFree,false);
});
