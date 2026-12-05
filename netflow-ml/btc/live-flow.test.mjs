import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LiveTakerStore,LiveOiBoundaries,OkxLiveFlowFeed} from './okx-live-flow.mjs';
import {CurrentOiLoader} from './oi-current.mjs';
import {closedOiSamples} from './data.mjs';
const base=Math.floor(Date.now()/900000)*900000,trade=(id,ts,side='buy',sz='2')=>({instId:'BTC-USDT-SWAP',tradeId:String(id),ts:String(ts),px:'100',sz,side,count:'3'});
test('native aggregated quantity converts contracts once and duplicates do not accumulate',()=>{
 const s=new LiveTakerStore(.01);s.begin(base+100,'WS');s.add([trade(1,base+200),trade(1,base+200),trade(2,base+210,'sell','1')],base+300);
 const b=s.current('15m',base+300);assert.equal(b.buy,2);assert.equal(b.sell,1);assert.equal(b.net,1);assert.equal(s.seen.size,2);
});
test('partial first candle cannot replace full historical taker; next complete candle can',()=>{
 const s=new LiveTakerStore(.01);s.begin(base+100,'WS');s.add([trade(1,base+200)],base+300);
 const data={source:'OKX',interval:'5m',serverTime:base+300,BTCUSDT:[{t:base,net:99}]},p=t=>({t,end:t+299999,o:100,h:101,l:99,c:100,v:1});
 assert.equal(s.enrich(data,[p(base)],base+300).BTCUSDT[0].net,99);assert.equal(s.current('5m',base+300).complete,false);
 const next=base+300000;s.add([trade(2,next+100,'sell','3')],next+200);const e=s.enrich(data,[p(base),p(next)],next+200);
 assert.equal(e.BTCUSDT.at(-1).net,-3);assert.equal(e.liveCurrentComplete,true);assert.equal(e.BTCUSDT.at(-1).flowSource,'OKX_TRADES_COMPLETE');
});
test('reconnect invalidates unfinished candle without destroying previous complete close',()=>{
 const s=new LiveTakerStore(.01);s.begin(base-100,'WS');s.add([trade(1,base+10),trade(2,base+300010)],base+300020);
 s.invalidate(base+300030);assert.equal(s.bins.get('300000:'+base).complete,true);assert.equal(s.bins.has('300000:'+(base+300000)),false);
 s.begin(base+300040,'REST');s.add([trade(3,base+300050)],base+300060);assert.equal(s.current('5m',base+300060).complete,false);
});
test('invalid trades, other instruments and pre-subscription ticks are ignored',()=>{
 const s=new LiveTakerStore(.01);s.begin(base+100,'WS');s.add([trade(1,base),{...trade(2,base+200),instId:'ETH-USDT-SWAP'},{...trade(3,base+200),sz:'NaN'},trade(4,base+200)],base+300);
 assert.equal(s.current('15m',base+300).buy,2);
});
test('OI boundaries use last real sample before close and reject missing intervals',()=>{
 const sampler=new LiveOiBoundaries();assert.deepEqual(sampler.observe({time:base+299000,oi:100}),{});
 const samples=sampler.observe({time:base+301000,oi:105});assert.equal(samples['5m'][0].timestamp,base+300000);assert.equal(samples['5m'][0].sumOpenInterest,100);assert.equal(samples['5m'][0].observedAt,base+299000);assert.equal(samples['15m'],undefined);
 assert.deepEqual(sampler.observe({time:base+620000,oi:110}),{});
});
test('current OI accepts WS updates and ignores stale REST after a newer WS packet',async()=>{
 let now=base+1000,resolve;const loader=new CurrentOiLoader({now:()=>now,get:()=>new Promise(r=>resolve=r)});
 const pending=loader.start();assert.equal(loader.accept({instId:'BTC-USDT-SWAP',oiCcy:'101',ts:String(now+1)}),true);
 resolve([{instId:'BTC-USDT-SWAP',oiCcy:'100',ts:String(now)}]);await pending;assert.equal(loader.sample.oi,101);assert.equal(loader.error,null);
 assert.equal(loader.accept({instId:'BTC-USDT-SWAP',oiCcy:'1',ts:String(now-20000)}),false);
});
test('OI period snapshots become closed-candle boundary samples, never a provisional close',()=>{
 const out=closedOiSamples([[base,'100','1','100'],[base-900000,'200','2','200']],'15m',base+120000);
 assert.equal(out.length,1);assert.equal(out[0].timestamp,base);assert.equal(out[0].sumOpenInterest,2);assert.equal(out[0].source,'OKX_PERIOD_CLOSE');
});
test('REST response arriving after WS subscription does not stop the watchdog or double count',async()=>{
 let restResolve;const sockets=[];class Socket{constructor(){sockets.push(this);}send(){}close(){}}
 const feed=new OkxLiveFlowFeed({WebSocketImpl:Socket,now:()=>base+100,get:async path=>path.includes('/instruments')?[{instId:'BTC-USDT-SWAP',state:'live',settleCcy:'USDT',ctValCcy:'BTC',ctVal:'.01',ctMult:'1'}]:await new Promise(r=>restResolve=r)});
 feed.start();await new Promise(r=>setImmediate(r));const ws=sockets[0];ws.onopen();ws.onmessage({data:JSON.stringify({event:'subscribe',arg:{channel:'trades',instId:'BTC-USDT-SWAP'}})});
 restResolve([trade(1,base+50)]);await new Promise(r=>setImmediate(r));assert.ok(feed.timer);assert.equal(feed.store.mode,'WS');assert.equal(feed.store.current('15m',base+100).buy,0);feed.stop();assert.equal(ws.onmessage,null);
});
test('only BTC and XAU remain in both selectors and routers',()=>{
 for(const name of ['index.html','xau-index.html']){const html=fs.readFileSync(new URL('./'+name,import.meta.url),'utf8'),select=html.match(/<select id="symbol">([\s\S]*?)<\/select>/)[1],values=[...select.matchAll(/value="([^"]+)"/g)].map(m=>m[1]);assert.deepEqual(values.sort(),['BTCUSDT','XAUUSDT']);assert.ok(!html.includes('market-watchlist.mjs'));const route=html.match(/const routes=\{([^}]+)\}/)[1];assert.ok(!route.includes('SPYUSDT')&&!route.includes('EURUSDT'));}
});



test('a gap crossing candle close removes a previously marked complete streamed candle',()=>{
 const s=new LiveTakerStore(.01);s.begin(base-100,'WS');s.add([trade(1,base+100)],base+200);
 const price={t:base,end:base+299999,o:100,h:101,l:99,c:100,v:1},data={source:'OKX',interval:'5m',BTCUSDT:[]};
 const e=s.enrich(data,[price],base+200);assert.equal(e.BTCUSDT.length,1);
 s.invalidate(base+299000);const invalid=s.enrich(e,[price],base+301000);assert.equal(invalid.BTCUSDT.length,0);
 const official={...e,BTCUSDT:[{...e.BTCUSDT[0],flowSource:'OKX_CONTRACT_TAKER_USDT'}]};assert.equal(s.enrich(official,[price],base+301000).BTCUSDT.length,1);
});


