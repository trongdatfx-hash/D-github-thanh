import test from 'node:test';import assert from 'node:assert/strict';
import {buildLiveExposure,exposureSlice,watchOptionsExposure} from './binance-options-live.mjs';
import {btcExposureView} from './btc-exposure-view.mjs';
const start=Date.parse('2026-12-04T09:00:00Z');
function data(t=start,dates=['261205','261206']){
 const symbols=dates.flatMap(date=>['C','P'].map(side=>'BTC-'+date+'-50000-'+side));
 const marks=symbols.map(symbol=>({symbol,delta:symbol.endsWith('C')?.5:-.4,gamma:.0001,spot:50000,time:t}));
 const interest=symbols.map(symbol=>({symbol,sumOpenInterest:10,timestamp:t}));
 return {marks,interest,underlying:'BTCUSDT',group:'5dte',now:t};
}
function harness(){
 let time=start,id=0;const tasks=new Map(),sockets=[],snapshots=[],states=[];
 const setTimer=(fn,ms)=>{tasks.set(++id,{at:time+ms,fn});return id;},clearTimer=id=>tasks.delete(id);
 function advance(ms){const target=time+ms;while(true){const next=[...tasks.entries()].filter(([,v])=>v.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;time=next[1].at;tasks.delete(next[0]);next[1].fn();}time=target;}
 class WS{constructor(){this.sent=[];this.closed=false;sockets.push(this);}send(s){this.sent.push(JSON.parse(s));}close(){this.closed=true;}open(){this.onopen?.();}emit(rows){this.onmessage?.({data:JSON.stringify(rows)});}}
 const feed=watchOptionsExposure({WebSocketImpl:WS,now:()=>time,setTimer,clearTimer,onSnapshot:s=>snapshots.push(s),onStatus:s=>states.push(s)});
 function marks(ws=sockets.at(-1),extra={}){ws.emit(data(time).marks.map(r=>({e:'markPrice',s:r.symbol,E:r.time,d:r.delta,g:r.gamma,i:r.spot,...extra})));}
 function oi(ws=sockets.at(-1),timestamp=time){ws.emit(data(time).interest.map(r=>({e:'openInterest',s:r.symbol,E:timestamp,o:r.sumOpenInterest})));}
 return {feed,sockets,snapshots,states,advance,marks,oi,get time(){return time;},get tasks(){return tasks.size;}};
}
test('sum of per-expiry exposures equals aggregate, nearest rolls at expiry',()=>{
 const s=buildLiveExposure(data());
 assert.equal(s.byExpiry.length,2);
 for(const key of ['call','put','net','callDex','putDex','netDex'])assert(Math.abs(s.rows[0][key]-s.byExpiry.reduce((sum,p)=>sum+p.rows[0][key],0))<1e-8);
 assert.equal(exposureSlice(s,'nearest',start).sliceLabel,'261205');
 assert.equal(exposureSlice(s,'nearest',Date.parse('2026-12-05T08:00Z')).sliceLabel,'261206');
 assert.equal(exposureSlice(s,'nearest',Date.parse('2026-12-06T08:00Z')),null);
 assert.equal(exposureSlice({...s,byExpiry:undefined},'nearest'),null);
});
test('EOW individual expiry supports Friday more than five days away',()=>{
 const d=data(start,['261211']);d.group='eow';
 assert.equal(buildLiveExposure(d).byExpiry[0].date,'261211');
});
test('socket stays open, requires complete OI and throttles Greek recomputation',()=>{
 const h=harness(),ws=h.sockets[0];ws.open();h.marks();
 assert.equal(h.snapshots.length,0);assert(ws.sent.some(r=>r.params.includes('btcusdt@optionOpenInterest@261205')));
 const missing=data(h.time).interest.slice(0,3);ws.emit(missing.map(r=>({e:'openInterest',s:r.symbol,E:r.timestamp,o:r.sumOpenInterest})));
 assert.equal(h.snapshots.length,0);h.oi();assert.equal(h.snapshots.length,1);assert.equal(ws.closed,false);
 h.advance(1000);h.marks(ws,{i:51000});assert.equal(h.snapshots.length,1);
 h.advance(4000);assert.equal(h.snapshots.length,2);assert.equal(h.snapshots.at(-1).spot,51000);
 h.feed.close();assert.equal(h.tasks,0);assert(ws.closed);
});
test('reconnects after error and ignores callbacks from previous connection',()=>{
 const h=harness(),ws=h.sockets[0];ws.open();const old=ws.onmessage;
 ws.onerror();assert(ws.closed);h.advance(1000);assert.equal(h.sockets.length,2);
 old({data:JSON.stringify([{e:'markPrice',s:'BTC-261205-50000-C',E:h.time,d:.5,g:.0001,i:90000}])});
 h.sockets[1].open();h.marks();h.oi();assert.equal(h.snapshots.length,1);assert.equal(h.snapshots[0].spot,50000);
 h.feed.close();
});
test('fresh Greeks cannot turn stale OI into a fresh exposure',()=>{
 const h=harness();h.sockets[0].open();h.marks();h.oi(h.sockets[0],h.time-151000);
 assert.equal(h.snapshots.length,0);h.oi();assert.equal(h.snapshots.length,1);h.feed.close();
});
test('older Greek packets cannot overwrite a newer mark',()=>{
 const h=harness(),ws=h.sockets[0];ws.open();h.marks(ws,{i:51000});h.marks(ws,{E:start-1000,i:40000});h.oi();
 assert.equal(h.snapshots[0].spot,51000);h.feed.close();
});
test('watchdog reconnects a silent connection and close cancels pending retry',()=>{
 const h=harness();h.sockets[0].open();h.advance(31000);assert(h.sockets[0].closed);h.feed.close();h.advance(60000);assert.equal(h.sockets.length,1);
});
test('GEX and DEX share the selected 5/10/18% range',()=>{
 const row=strike=>({strike,call:2,put:-1,net:1,callDex:3,putDex:-1,netDex:2});
 const s={spot:50000,group:'5dte',rows:[41000,45000,47500,50000,52500,55000,59000].map(row)};
 for(const pct of [5,10,18]){const v=btcExposureView(s,{gexRangePct:pct});assert.equal(v.rangePct,pct);assert.equal(v.profile.potential.rangePct,pct);assert.equal(v.dex.potentialRangePct,pct);assert.deepEqual(v.dex.rows.map(r=>r.strike),v.profile.bins.map(r=>r.strike));assert.match(v.dex.label,new RegExp('±'+pct+'%'));}
 assert.equal(btcExposureView(s).rangePct,10);
});
