import test from 'node:test';import assert from 'node:assert/strict';
import {optionContract,exposureFromStream,fetchOptionsStream} from './binance-options-stream.mjs';
test('native expiry follows BTC UTC and XAU New York daylight saving',()=>{
assert.equal(optionContract('BTC-261204-50000-P','BTCUSDT').expiryDate,Date.parse('2026-12-04T08:00:00Z'));
assert.equal(optionContract('XAU-261204-3700-C','XAUUSDT').expiryDate,Date.parse('2026-12-04T22:00:00Z'));
assert.equal(optionContract('XAU-260710-3700-C','XAUUSDT').expiryDate,Date.parse('2026-07-10T21:00:00Z'));
});
test('WS joins actual Greeks and OI and refuses a missing positive position',()=>{
const now=Date.parse('2026-12-04T07:00:00Z'),symbol='BTC-261204-50000-C';
const marks=[{symbol,delta:'.6',gamma:'.0001',spot:50000,time:now}],interest=[{symbol,sumOpenInterest:'2',timestamp:now}];
const s=exposureFromStream({marks,interest,underlying:'BTCUSDT',group:'5dte',now});assert.equal(s.rows[0].call,5000);assert.equal(s.transport,'WEBSOCKET');
assert.throws(()=>exposureFromStream({marks,interest:[...interest,{symbol:'BTC-261204-51000-C',sumOpenInterest:'1',timestamp:now}],underlying:'BTCUSDT',group:'5dte',now}),/Thiếu Greeks/);
});
test('WS public subscription produces a complete snapshot and closes after collection',async()=>{
let closed=false;
class FakeWS{
constructor(){queueMicrotask(()=>this.onopen());}
send(raw){const p=JSON.parse(raw),now=Date.now(),d=new Date(now);let exp=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),8);if(exp<=now)exp+=86400000;const date=new Date(exp).toISOString().slice(2,10).replaceAll('-',''),s='BTC-'+date+'-50000-C';queueMicrotask(()=>this.onmessage({data:JSON.stringify({stream:p.params[0],data:[p.id===1?{e:'markPrice',E:now,s,d:'.6',g:'.0001',i:'50000'}:{e:'openInterest',E:now,s,o:'2'}]})}));}
close(){closed=true;}
}
const s=await fetchOptionsStream({WebSocketImpl:FakeWS,timeout:1000});assert.equal(s.rows[0].net,5000);assert(closed);
});
