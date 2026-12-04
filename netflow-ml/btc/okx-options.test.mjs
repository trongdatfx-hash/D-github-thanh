import test from 'node:test';
import assert from 'node:assert/strict';
import {okxContracts,okxOiBtc,buildOkxExposure,validOkxSnapshot,watchOkxExposure} from './okx-options.mjs';
const initial=Date.UTC(2026,11,5,1),expiry=Date.UTC(2026,11,6,8);
const instrument=(id,type='C',end=expiry)=>({instId:id,instType:'OPTION',instFamily:'BTC-USD',settleCcy:'BTC',state:'live',expTime:String(end),optType:type,stk:'100000',ctVal:'0.01',ctValCcy:'BTC',ctMult:'1'});
const instruments=[instrument('BTC-USD-261206-100000-C'),instrument('BTC-USD-261206-100000-P','P')];
const rows=(now=initial)=>({greeks:instruments.map((c,i)=>({instId:c.instId,ts:String(now),deltaBS:i?'-.4':'.6',gammaBS:'.00002',delta:'-5',gamma:'-6'})),interest:instruments.map(c=>({instId:c.instId,ts:String(now),oi:'200',oiCcy:'2'})),index:{instId:'BTC-USD',idxPx:'100000',ts:String(now)}});
function build(extra={}){const r=rows();return buildOkxExposure({instruments,greeks:new Map(r.greeks.map(r=>[r.instId,r])),interest:new Map(r.interest.map(r=>[r.instId,r])),index:r.index,now:initial,...extra});}
test('convert contracts once, use BS Greeks not PA Greeks',()=>{
 const s=build();assert.equal(s.source,'OKX_OPTIONS');assert.equal(s.rows[0].call,4000);assert.equal(s.rows[0].put,-4000);assert.equal(s.rows[0].netDex,40000);assert.equal(s.dexUnit,'USD');assert.equal(s.byExpiry.length,1);assert.deepEqual(s.byExpiry[0].rows,s.rows);
 assert.equal(okxOiBtc(instruments[0],{oi:'200'}),2);assert.equal(okxOiBtc(instruments[0],{oi:'200',oiCcy:'2'}),2);assert.throws(()=>okxOiBtc(instruments[0],{oi:'200',oiCcy:'200'}),/khớp/);
});
test('reject incomplete, stale or missing BS source data',()=>{
 const s=build();assert.ok(validOkxSnapshot(s,initial));assert.ok(!validOkxSnapshot({...s,source:'DERIBIT_OPTIONS'},initial));assert.ok(!validOkxSnapshot(s,initial+91000));assert.ok(!validOkxSnapshot(s,initial,'eow'));
 assert.throws(()=>build({greeks:new Map()}),/Chờ Greeks/);assert.throws(()=>build({interest:new Map()}),/Chờ OI/);
 const r=rows();r.greeks[0].gammaBS='';assert.throws(()=>build({greeks:new Map(r.greeks.map(r=>[r.instId,r]))}),/gammaBS/);
 assert.throws(()=>build({now:initial+151000}),/cũ/);
});
test('metadata expiry selection, EOW and zero OI expiry',()=>{
 const friday=Date.UTC(2026,11,11,8),c=instrument('BTC-USD-261211-100000-C','C',friday);
 assert.equal(okxContracts([...instruments,c],initial,'5dte').length,2);assert.equal(okxContracts([...instruments,c],initial,'eow').length,3);
 const r=rows();r.interest.push({instId:c.instId,oi:'0',oiCcy:'0',ts:String(initial)});
 const s=build({group:'eow',instruments:[...instruments,c],interest:new Map(r.interest.map(r=>[r.instId,r]))});assert.equal(s.contracts,3);assert.equal(s.byExpiry.length,1);
});
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
function harness({noWs=false,deferred=false}={}){
 let time=initial,socket,next=0;const timers=new Map(),snapshots=[],states=[],calls=[];
 class WS{constructor(url){if(noWs)throw Error('offline');socket=this;this.url=url;this.sent=[];}send(s){this.sent.push(s);}close(){this.closed=true;}}
 const fetcher=async(url,options)=>{calls.push({url,options});if(deferred)return new Promise(()=>{});const r=rows(time),data=url.includes('/instruments?')?instruments:url.includes('/open-interest?')?r.interest:url.includes('/opt-summary?')?r.greeks:[r.index];return {ok:true,json:async()=>({code:'0',data})};};
 const feed=watchOkxExposure({WebSocketImpl:WS,fetcher,now:()=>time,setTimer:(f,ms)=>{timers.set(++next,{f,ms});return next;},clearTimer:id=>timers.delete(id),onSnapshot:s=>snapshots.push(s),onStatus:s=>states.push(s)});
 return {feed,timers,snapshots,states,calls,get socket(){return socket;},set time(t){time=t;},tick(ms=5000){const found=[...timers].find(([,v])=>v.ms===ms);assert.ok(found);timers.delete(found[0]);found[1].f();}};
}
test('REST seed, WS OI update, throttling and older packet rejection',async()=>{
 const h=harness();h.socket.onopen();await flush();assert.equal(h.calls.length,4);assert.equal(h.snapshots.length,1);assert.ok(h.socket.sent.some(s=>s.includes('open-interest')));
 const receive=(channel,data)=>h.socket.onmessage({data:JSON.stringify({arg:{channel},data})});
 h.time=initial+1000;receive('open-interest',[{instId:instruments[0].instId,ts:String(initial+1000),oi:'300',oiCcy:'3'}]);assert.equal(h.snapshots.length,1);
 h.time=initial+5000;h.tick();assert.ok(Math.abs(h.snapshots.at(-1).rows[0].call-6000)<1e-8);
 receive('open-interest',[{instId:instruments[0].instId,ts:String(initial),oi:'100',oiCcy:'1'}]);h.time=initial+10000;h.tick();assert.ok(Math.abs(h.snapshots.at(-1).rows[0].call-6000)<1e-8);
 h.time=initial+60000;h.tick();await flush();assert.equal(h.calls.length,7);h.feed.close();assert.ok(h.socket.closed);assert.equal(h.timers.size,0);assert.ok(h.calls[0].options.signal.aborted);
});
test('WebSocket failure uses REST, reconnect can be cancelled',async()=>{
 const h=harness({noWs:true});await flush();assert.equal(h.snapshots.length,1);assert.equal(h.snapshots[0].transport,'REST');assert.equal(h.states.at(-1).state,'rest');h.feed.close();assert.equal(h.timers.size,0);
});
test('close aborts pending fetch and stops timers',()=>{
 const h=harness({deferred:true});h.feed.close();assert.ok(h.calls.every(c=>c.options.signal.aborted));assert.equal(h.timers.size,0);assert.equal(h.snapshots.length,0);
});

