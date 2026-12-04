import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDeribitExposure,deribitContracts,validExposureSnapshot,watchDeribitExposure,DERIBIT_OI_DELAY_MS} from './deribit-options.mjs';
const now=Date.UTC(2026,11,5,1),expiry=Date.UTC(2026,11,6,8);
const instrument=(name,type='call',end=expiry)=>({instrument_name:name,kind:'option',base_currency:'BTC',quote_currency:'USD',settlement_currency:'BTC',is_active:true,expiration_timestamp:end,strike:100000,option_type:type,contract_size:1});
const instruments=[instrument('BTC-6DEC26-100000-C'),instrument('BTC-6DEC26-100000-P','put')];
const tickers=new Map(instruments.map((c,i)=>[c.instrument_name,{instrument_name:c.instrument_name,timestamp:now,open_interest:2,greeks:{delta:i?-.4:.6,gamma:.00002}}]));
const build=(extra={})=>buildDeribitExposure({instruments,tickers,spot:100000,now,...extra});
test('BTC amount OI, USD exposure and delayed OI metadata',()=>{
 const s=build();assert.equal(s.rows[0].call,4000);assert.equal(s.rows[0].put,-4000);assert.equal(s.rows[0].net,0);assert.equal(s.rows[0].netDex,40000);assert.equal(s.oiEffectiveAt,now-DERIBIT_OI_DELAY_MS);assert.equal(s.dexUnit,'USD');assert.equal(s.byExpiry.length,1);
 assert.ok(validExposureSnapshot(s,now,'5dte','BTCUSDT','DERIBIT_OPTIONS'));assert.ok(!validExposureSnapshot(s,now,'5dte','BTCUSDT','BINANCE_OPTIONS'));
 assert.ok(!validExposureSnapshot({...s,oiDelayMs:0},now,'5dte','BTCUSDT','DERIBIT_OPTIONS'));
});
test('reject incomplete, stale and invalid Greeks; expired snapshots hidden',()=>{
 const missing=new Map(tickers);missing.delete(instruments[0].instrument_name);assert.throws(()=>build({tickers:missing}),/Chờ ticker/);
 assert.throws(()=>build({now:now+16*60000}),/Chờ ticker/);
 const bad=new Map(tickers);bad.set(instruments[0].instrument_name,{...bad.get(instruments[0].instrument_name),greeks:{gamma:-1,delta:.5}});assert.throws(()=>build({tickers:bad}),/Greeks/);
 const s=build();assert.ok(!validExposureSnapshot(s,s.validUntil,'5dte','BTCUSDT','DERIBIT_OPTIONS'));
});
test('metadata dates select EOW, excludes other settlement currency',()=>{
 const friday=Date.UTC(2026,11,11,8),all=[...instruments,instrument('BTC-11DEC26-100000-C','call',friday),{...instruments[0],settlement_currency:'USDC'}];
 assert.equal(deribitContracts(all,now,'5dte').length,2);assert.equal(deribitContracts(all,now,'eow').length,3);
});
test('WebSocket waits for full chain, emits, handles heartbeat and cleans up',()=>{
 let socket;class WS{constructor(url){this.url=url;this.sent=[];socket=this;}send(body){this.sent.push(JSON.parse(body));}close(){this.closed=true;}}
 const timers=new Map();let nextId=1;const states=[],snapshots=[];
 const feed=watchDeribitExposure({WebSocketImpl:WS,now:()=>now,setTimer:(f,ms)=>{const id=nextId++;timers.set(id,{f,ms});return id;},clearTimer:id=>timers.delete(id),onStatus:s=>states.push(s),onSnapshot:s=>snapshots.push(s)});
 socket.onopen();assert.ok(socket.url.includes('www.deribit.com'));assert.ok(socket.sent.some(r=>r.method==='public/get_instruments'));
 const receive=body=>socket.onmessage({data:JSON.stringify(body)});
 receive({id:1,result:instruments});assert.ok(socket.sent.some(r=>r.params.channels?.includes('ticker.BTC-6DEC26-100000-C.agg2')));
 receive({method:'subscription',params:{channel:'ticker.BTC-PERPETUAL.agg2',data:{index_price:100000,timestamp:now}}});assert.equal(snapshots.length,0);
 for(const r of tickers.values())receive({method:'subscription',params:{channel:'ticker.'+r.instrument_name+'.agg2',data:r}});
 assert.equal(snapshots.length,1);assert.equal(states.at(-1).state,'live');
 receive({method:'heartbeat',params:{type:'test_request'}});assert.equal(socket.sent.at(-1).method,'public/test');
 feed.close();assert.ok(socket.closed);assert.equal(timers.size,0);assert.equal(socket.onmessage,null);
});
test('errors back off, no retry after close',()=>{
 let socket;class WS{constructor(){socket=this;}close(){}}const timers=new Map();let next=0;
 const feed=watchDeribitExposure({WebSocketImpl:WS,now:()=>now,setTimer:(f,ms)=>{timers.set(++next,{f,ms});return next;},clearTimer:id=>timers.delete(id)});
 socket.onerror();assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,10000);feed.close();assert.equal(timers.size,0);
});

