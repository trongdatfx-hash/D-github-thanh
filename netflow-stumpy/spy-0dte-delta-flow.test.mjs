import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeDeltaFlow,deltaFlowSeries} from './spy-0dte-delta-flow.mjs';
const day='2026-12-18';
const order=(id,over={})=>({id,symbol:'SPY',dte:0,expiry:day,time:'2026-12-18T15:00:00Z',strike:600,delta:.6,size:10,type:'call',side:'bought',...over});
test('signed delta by strike and deduplication',()=>{
 const first=mergeDeltaFlow(null,{data:[order(1),order(2,{type:'put',delta:-.4,side:'sold'})]},day);
 assert.equal(first.bins['600'].call,600);assert.equal(first.bins['600'].put,400);
 const next=mergeDeltaFlow(first,{data:[order(2),order(3,{side:'mid'}),order(4,{type:'put',delta:-.4})]},day);
 assert.equal(next.bins['600'].net,600);assert.equal(next.cursor,4);
 assert.equal(deltaFlowSeries(next).unit,'shares');
});
test('exclude other expiries and outside RTH, reset on new session',()=>{
 const f=mergeDeltaFlow(null,{data:[order(1,{expiry:'2026-12-21'}),order(2,{time:'2026-12-18T13:00:00Z'})]},day);
 assert.deepEqual(f.bins,{});
 const next=mergeDeltaFlow(f,{data:[]},'2026-12-21');assert.equal(next.cursor,0);
});
test('reject missing lists and flag full pages',()=>{
 assert.throws(()=>mergeDeltaFlow(null,{data:{}},day));
 assert.equal(mergeDeltaFlow(null,{data:Array.from({length:1000},(_,i)=>order(i+1))},day).partial,true);
});
