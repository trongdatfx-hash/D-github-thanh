import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOkxCandles,attachOkxFlow,validateOkxSwap,load,okxRequest,oiHistoryRows,readOkxHistory,readStatisticsRows} from './data.mjs';
import {OkxBook,crc32,OkxDepthFeed} from './okx-depth.mjs';
import {CurrentOiLoader} from './oi-current.mjs';
const step=900000,now=Math.floor(Date.now()/step)*step+120000;
const contract={instId:'BTC-USDT-SWAP',instType:'SWAP',state:'live',settleCcy:'USDT',ctValCcy:'BTC',ctVal:'0.01',ctMult:'1'};
const raw=(t,q=30)=>[String(t),'100','102','99','101','100','1',String(q),'1'];
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),map};};
test('REST book stays available while WebSocket is connecting',async()=>{
 const books=[],states=[];class PendingSocket {close(){}}
 const feed=new OkxDepthFeed({WebSocketImpl:PendingSocket,now:()=>now,onState:s=>states.push(s),onBook:b=>books.push(b),get:async path=>path.includes('/instruments')?[contract]:[{ts:String(now),bids:[['100','10']],asks:[['101','20']]}]});
 feed.start();await new Promise(resolve=>setImmediate(resolve));feed.socket.onerror();assert.equal(states.at(-1),'live');feed.stop();
 assert.equal(books.find(b=>b)?.transport,'OKX REST');assert.equal(books.find(b=>b)?.bids.get(100),.1);
});
test('shared statistics preserve native units, pagination and freshness',()=>{
 const s={source:'OKX',instId:'BTC-USDT-SWAP',period:'15m',collectedAt:now,flow:[[3,'10','20'],[2,'11','21']],oi:[[3,'100','1','100000']]};
 const path='/api/v5/rubik/stat/taker-volume-contract?period=15m&end=3&limit=1';
 assert.deepEqual(readStatisticsRows(s,path,now),[[2,'11','21']]);
 assert.throws(()=>readStatisticsRows(s,path,now+1800001));
 assert.throws(()=>readStatisticsRows({...s,instId:'BTC-USD-SWAP'},path,now));
 assert.throws(()=>readStatisticsRows({...s,flow:[[3,'NaN','2']]},path,now));
});
test('native candle units and native taker quote volume, no candle-direction estimate',()=>{
 const bars=parseOkxCandles([raw(now-now%step)],step,now);const rows=attachOkxFlow(bars,[[bars[0].t,'21','9']]);
 assert.equal(rows[0].v,1);assert.equal(rows[0].qCandle,30);assert.equal(rows[0].buy,9);assert.equal(rows[0].sell,21);assert.equal(rows[0].net,-12);assert.equal(rows[0].nf,-40);assert.ok(rows[0].c>rows[0].o);
 assert.equal(attachOkxFlow(bars,[]).length,0);assert.throws(()=>attachOkxFlow(bars,[[bars[0].t,-1,2]]));
 assert.throws(()=>validateOkxSwap([{...contract,instId:'BTC-USD-SWAP'}]));assert.equal(validateOkxSwap([contract]).ctVal,'0.01');
});
test('history pagination merges exact timestamps and keeps OKX-only cache',async()=>{
 const all=Array.from({length:220},(_,i)=>raw(Math.floor(now/step)*step-i*step)),flow=all.map(r=>[r[0],'21','9']),calls=[];
 const get=async path=>{calls.push(path);const u=new URL('https://www.okx.com'+path);if(path.includes('/time'))return [{ts:String(now)}];if(path.includes('/instruments'))return [contract];if(path.includes('/history-candles'))return all.filter(r=>Number(r[0])<Number(u.searchParams.get('after'))).slice(0,100);if(path.includes('/candles'))return all.slice(0,100);if(path.includes('taker-volume-contract')){assert.equal(u.searchParams.get('unit'),'2');const end=u.searchParams.get('end');return flow.filter(r=>!end||Number(r[0])<Number(end)).slice(0,100);}throw Error(path);};
 const s=storage(),previews=[];const first=await load('15m',30,{get,storage:s,onPreview:r=>previews.push(r)});
 assert.equal(first.source,'OKX');assert.equal(first.BTCUSDT.length,220);assert.equal(first.BTCUSDT[0].net,-12);assert.equal(previews.length,1);assert.ok(calls.every(p=>p.startsWith('/api/v5/')));
 calls.length=0;await load('15m',30,{get,storage:s,previous:first});assert.ok(!calls.some(p=>p.includes('history-candles')));
 const saved=readOkxHistory('15m',30,now,s);assert.equal(saved.source,'OKX');s.setItem('netflow-ml-btc:okx-history:v1',JSON.stringify({...saved,source:'BINANCE'}));assert.equal(readOkxHistory('15m',30,now,s),null);
 await assert.rejects(okxRequest('/fapi/v1/time'),/Chỉ hỗ trợ/);
});
test('OI uses BTC coin units and preserves timestamps, current OI freshness guard',async()=>{
 const samples=await oiHistoryRows('15m',2,null,async path=>{assert.ok(path.includes('BTC-USDT-SWAP'));return [[String(now-now%step),'500','5','500000'],[String(now-now%step-step),'400','4','400000']];});
 assert.equal(samples[0].sumOpenInterest,4);assert.equal(samples[1].sumOpenInterest,5);
 const loader=new CurrentOiLoader({now:()=>now,get:async()=>[{instId:'BTC-USDT-SWAP',oi:'12300',oiCcy:'123',ts:String(now)}]});await loader.start();assert.equal(loader.sample.oi,123);assert.equal(loader.error,null);
 const stale=new CurrentOiLoader({now:()=>now,get:async()=>[{instId:'BTC-USDT-SWAP',oiCcy:'123',ts:String(now-16000)}]});await stale.start();assert.ok(stale.error);
});
test('book snapshot/increments validate checksum and gap, convert contracts to BTC',()=>{
 const book=new OkxBook(.01),row={ts:String(now),seqId:10,bids:[['100','200']],asks:[['101','300']]};
 row.checksum=crc32('100:200:101:300');book.apply(row,'snapshot',now);assert.equal(book.bids.get(100),2);assert.equal(book.asks.get(101),3);
 const next={ts:String(now),seqId:11,prevSeqId:10,bids:[['100','100']],asks:[],checksum:crc32('100:100:101:300')};book.apply(next,'update',now);assert.equal(book.bids.get(100),1);
 assert.throws(()=>book.apply({...next,seqId:12,prevSeqId:9},'update',now),/Mất chuỗi/);
 assert.throws(()=>book.apply({...next,seqId:12,prevSeqId:11,checksum:123},'update',now),/Checksum/);
 assert.equal(crc32('123456789'),-873187034);
});
test('depth stop aborts work and detaches old socket callbacks',async()=>{
 let socket,signal;class WS{constructor(){socket=this;}send(){}close(){this.closed=true;}}
 const f=new OkxDepthFeed({WebSocketImpl:WS,get:async(p,s)=>{signal=s;return [contract];}});f.start();await Promise.resolve();await Promise.resolve();assert.ok(socket);f.stop();assert.ok(signal.aborted);assert.ok(socket.closed);assert.equal(socket.onmessage,null);assert.equal(f.timer,null);assert.equal(f.retry,null);
});

