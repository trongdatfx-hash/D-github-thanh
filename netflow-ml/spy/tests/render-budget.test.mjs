import test from 'node:test';import assert from 'node:assert/strict';
import {LatestWorker,createMemo,createRedrawGate} from '../render-budget.mjs';
import {visibleCandleRows} from '../oi-bold-candles.mjs';
test('one active and one latest job, partial results do not release the active slot',()=>{
 const worker={sent:[],postMessage(x){this.sent.push(x);},terminate(){this.stopped=true;}},q=new LatestWorker(worker);
 q.postMessage({id:1});for(let id=2;id<=1000;id++)q.postMessage({id});assert.equal(worker.sent.length,1);assert.equal(q.pending[0].id,1000);
 worker.onmessage({data:{partial:'h1'}});assert(q.busy);assert.equal(worker.sent.length,1);
 worker.onmessage({data:{id:1}});assert.equal(worker.sent.length,2);assert.equal(worker.sent[1].id,1000);
 q.terminate();assert.equal(q.pending,null);assert(worker.stopped);
});
test('memo invalidates revised inputs and evicts old named entries',()=>{
 let n=0;const m=createMemo(1);assert.equal(m('x',[1],()=>++n),1);assert.equal(m('x',[1],()=>++n),1);
 assert.equal(m('x',[2],()=>++n),2);m('y',[],()=>++n);assert.equal(m('x',[2],()=>++n),4);
});
test('visible candle search preserves inclusive boundaries',()=>{
 const a=Array.from({length:100000},(_,time)=>({time}));assert.equal(visibleCandleRows(a,{from:100,to:200}).length,101);
 assert.equal(visibleCandleRows(a,{from:-20,to:-1}).length,0);assert.equal(visibleCandleRows(a,null),a);
});
test('paint gate coalesces events and close cancels pending paint',()=>{
 let time=0,pending=null,paint=0;const g=createRedrawGate(()=>paint++,{now:()=>time,schedule:fn=>(pending=fn,1),cancel:()=>pending=null});
 g.request();g.request();g.request();assert.equal(paint,1);time=250;pending();assert.equal(paint,2);time=260;g.request();g.close();assert.equal(pending,null);
});
