import test from 'node:test';
import assert from 'node:assert/strict';
import {OkxPriceFeed,mergePriceBars,priceFresh} from './okx-price-live.mjs';
import {load} from './data.mjs';
const step=900000,now=Math.floor(Date.now()/step)*step+10000,t=now-now%step;
const raw=(time,c=101)=>[String(time),'100','103','99',String(c),'100','1','101','0'];
const contract={instId:'BTC-USDT-SWAP',instType:'SWAP',state:'live',settleCcy:'USDT',ctValCcy:'BTC',ctVal:'.01',ctMult:'1'};
test('price arrives independently when every statistics request fails',async()=>{
 const calls=[],frames=[];let failure=null;
 const feed=new OkxPriceFeed({now:()=>now,get:async path=>{calls.push(path);if(!path.includes('/market/candles'))throw Error('Statistics unavailable');return [raw(t)];},onData:(bars,at)=>frames.push({bars,at}),onError:e=>failure=e});
 feed.start('15m');await new Promise(r=>setImmediate(r));feed.stop();
 assert.equal(failure,null);assert.equal(frames.length,1);assert.equal(frames[0].bars[0].c,101);assert.equal(priceFresh(frames[0].bars,'15m',now,now),true);assert.equal(calls.length,1);assert.match(calls[0],/limit=300/);
 assert.equal(priceFresh(frames[0].bars,'15m',now,now+15001),false);
});
test('switching interval discards previous in-flight candles',async()=>{
 const pending=[],frames=[];const feed=new OkxPriceFeed({now:()=>now,get:()=>new Promise(r=>pending.push(r)),onData:(_bars,_at,interval)=>frames.push(interval)});
 feed.start('15m');feed.start('1h');pending[0]([raw(t)]);pending[1]([raw(now-now%3600000)]);await new Promise(r=>setImmediate(r));feed.stop();assert.deepEqual(frames,['1h']);
});
test('latest native price replaces matching bars without changing flow history',()=>{
 const merged=mergePriceBars([{t:1,c:100,net:50},{t:2,c:101,net:-20}],[{t:2,c:102},{t:3,c:103}]);
 assert.deepEqual(merged.map(x=>x.c),[100,102,103]);assert.equal(merged[1].net,-20);assert.equal(merged[2].net,undefined);
});
test('cold history uses one shared bundle and no paginated REST requests',async()=>{
 const candles=Array.from({length:1440},(_,i)=>raw(t-i*step)),flow=candles.map(r=>[r[0],'60','41']),calls=[];
 const get=async path=>{calls.push(path);if(path.includes('/time'))return [{ts:String(now)}];if(path.includes('/instruments'))return [contract];if(path.includes('/market/candles'))return candles.slice(0,100);throw Error('Unexpected paginated request: '+path);};
 const data=await load('15m',30,{get,getSnapshot:async()=>({source:'OKX',instId:contract.instId,period:'15m',collectedAt:now,candles,flow,oi:[]}),storage:null});
 assert.ok(data.BTCUSDT.length>1400);assert.equal(calls.length,3);assert.ok(!calls.some(x=>x.includes('history-candles')||x.includes('rubik')));assert.equal(data.BTCUSDT.at(-1).net,-19);
});
test('saved history can paint before any network request resolves',async()=>{
 const preview=[],saved={source:'OKX',interval:'15m',days:30,serverTime:now,BTCUSDT:[{t,c:101,flowSource:'OKX_CONTRACT_TAKER_USDT'}]};
 let release;const pending=new Promise(r=>release=r);
 const task=load('15m',30,{previous:saved,storage:null,onPreview:d=>preview.push(d),get:async()=>{await pending;throw Error('offline');}});
 assert.equal(preview.length,1);assert.equal(preview[0].historical,true);release();await assert.rejects(task,/offline/);
});


