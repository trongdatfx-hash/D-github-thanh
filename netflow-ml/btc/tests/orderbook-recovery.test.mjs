import test from 'node:test';import assert from 'node:assert/strict';
import {partialDepthBook,BinanceDepthFeed} from '../orderbook-core.mjs';
import {btcBookGeometry} from '../orderbook-btc-display.mjs';
const now=1700000000000,evt=(u=101)=>({e:'depthUpdate',s:'BTCUSDT',E:now,U:100,u,pu:99,b:[['50000','2'],['49999','3']],a:[['50001','4'],['50002','5']]});
test('partial stream replaces top levels and rejects stale, wrong-symbol and out-of-order packets',()=>{
 const a=partialDepthBook(evt(),'BTCUSDT',now);assert.equal(a.transport,'WS20');assert.equal(a.coverage,20);
 assert.equal(partialDepthBook({...evt(),E:now-16000},'BTCUSDT',now),null);
 assert.equal(partialDepthBook(evt(),'SPYUSDT',now),null);assert.equal(partialDepthBook(evt(),'BTCUSDT',now,102),null);
 assert.equal(partialDepthBook({...evt(),b:[['bad','2']]},'BTCUSDT',now),null);
 const b=partialDepthBook({...evt(102),b:[['49998','1']]},'BTCUSDT',now,101);assert(!b.bids.has(50000));
});
test('auto magnified OB remains visible when chart is panned away from the live book',()=>{
 const b=partialDepthBook(evt(),'BTCUSDT',now),opts={low:55000,high:65000,height:400,priceToY:p=>(65000-p)/25,zoom:'auto'};
 const g=btcBookGeometry(b,opts);assert(g?.magnified);assert(g.rows.length>0);
 assert(g.rows.every(r=>g.yFor(r.price)>=g.top&&g.yFor(r.price)<=g.bottom));
 assert.equal(btcBookGeometry(b,{...opts,zoom:'off'}),null);
});
class FakeSocket{static instances=[];constructor(url){this.url=url;this.closed=false;FakeSocket.instances.push(this);}close(){this.closed=true;}send(){}emit(data){this.onmessage?.({data:JSON.stringify(data)});}}
test('OB is supplied from WS20 while REST snapshot cannot be reached',async()=>{
 FakeSocket.instances=[];const books=[];
 const f=new BinanceDepthFeed({Socket:FakeSocket,fetcher:async()=>{throw Error('REST unavailable');},now:()=>now,onBook:b=>books.push(b)});
 f.start('BTCUSDT');await Promise.resolve();await Promise.resolve();
 const partial=FakeSocket.instances.find(s=>s.url.includes('@depth20@')),full=FakeSocket.instances.find(s=>s.url.includes('@depth@'));
 assert(partial&&full);partial.emit(evt());assert.equal(books.at(-1).transport,'WS20');
 await full.onopen();assert.equal(books.at(-1).transport,'WS20');f.stop();assert(partial.closed);
});
test('full sequenced book takes over and closes fallback socket',async()=>{
 FakeSocket.instances=[];const books=[];
 const f=new BinanceDepthFeed({Socket:FakeSocket,fetcher:async()=>({ok:true,json:async()=>({lastUpdateId:100,bids:[['50000','2']],asks:[['50001','4']]})}),now:()=>now,onBook:b=>books.push(b)});
 f.start('BTCUSDT');const partial=FakeSocket.instances.find(s=>s.url.includes('@depth20@')),full=FakeSocket.instances.find(s=>s.url.includes('@depth@'));
 await full.onopen();full.emit(evt());assert.equal(books.at(-1).transport,'WS');assert(partial.closed);f.stop();
});

test('independent OB scale does not need candles to be loaded',()=>{
 const book=partialDepthBook(evt(),'BTCUSDT',now);
 const g=btcBookGeometry(book,{low:-Infinity,high:Infinity,height:400,priceToY:()=>null,zoom:'auto'});
 assert(g?.magnified);assert(g.rows.length>0);
 assert(g.rows.every(r=>Number.isFinite(g.yFor(r.price))));
});
