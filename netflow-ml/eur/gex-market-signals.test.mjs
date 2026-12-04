import test from 'node:test';
import assert from 'node:assert/strict';
import {createGexMarketSignals} from './gex-market-signals.mjs';
import {createSlGexRefresh,isGexRth} from './gex-sl-refresh.mjs';
const t=Date.parse('2026-11-30T15:00:00Z');
const snapshot={revision:'r1',snapshotAt:new Date(t-600000).toISOString(),mapping:{mode:'PAIR_SHIFT',source:100,target:100,scale:1,referenceTime:t-600000},levels:{call_wall:101,put_wall:99}};
const sample=(signals,c,time=t,price=100,s=snapshot)=>signals({snapshot:s,closed:{c,time},price,time});
test('M5 closes cross supplied walls only after a live baseline, then rearm after return',()=>{
 const signals=createGexMarketSignals();
 assert.deepEqual(sample(signals,102),[]);
 assert.deepEqual(sample(signals,102,t+300000),[]);
 assert.deepEqual(sample(signals,100,t+600000),[]);
 assert.equal(sample(signals,102,t+900000)[0].label,'M5 vượt Call Wall');
 assert.deepEqual(sample(signals,102,t+1200000),[]);
 assert.equal(sample(signals,98,t+1500000)[0].label,'M5 vượt Put Wall');
 assert.deepEqual(sample(signals,98,t+1800000),[]);
 sample(signals,100,t+2100000);
 assert.equal(sample(signals,98,t+2400000)[0].label,'M5 vượt Put Wall');
});
test('0.5% displacement triggers once per source revision and either direction',()=>{
 const signals=createGexMarketSignals();
 assert.equal(sample(signals,100,t,100.49).length,0);
 assert.equal(sample(signals,100,t+300000,100.51)[0].reason,'market-event');
 assert.equal(sample(signals,100,t+600000,101).length,0);
 assert.equal(sample(signals,100,t+900000,99.49,{...snapshot,revision:'r2'}).length,1);
});
test('No replay, duplicate, stale, future, missing mapping or outside-RTH wall events',()=>{
 const signals=createGexMarketSignals();sample(signals,100);
 assert.equal(sample(signals,102,t).length,0);
 assert.equal(signals({snapshot,closed:{c:102,time:t-600000},price:100,time:t+300000}).length,0);
 assert.equal(signals({snapshot,closed:{c:102,time:t+600000},price:100,time:t+300000}).length,0);
 assert.equal(signals({snapshot:{...snapshot,mapping:null},price:110,time:t}).length,0);
 assert.equal(signals({snapshot,price:110,time:Date.parse('2026-11-30T21:00Z')}).length,0);
 assert.equal(isGexRth(Date.parse('2026-07-06T13:30Z')),true);
 assert.equal(isGexRth(Date.parse('2026-11-26T15:00Z')),false);
});
test('SL and market events share ten-minute cooldown, batch reasons and queue remaining events',async()=>{
 let now=t;const calls=[],notes=[];
 const trigger=createSlGexRefresh({now:()=>now,token:()=> 'test',notify:n=>notes.push(n),fetcher:async(u,o)=>{calls.push(JSON.parse(o.body));return {ok:true};}});
 const event=(id,reason='sl-break')=>({observed:true,time:now,zoneId:id,label:id,reason});
 await trigger([event('SL BUY'),event('Call Wall','market-event')]);
 assert.equal(calls.length,1);assert.equal(calls[0].inputs.reason,'market-event');assert.match(notes.at(-1),/SL BUY \+ Call Wall/);
 now+=60000;await trigger(event('SL SELL'));assert.equal(calls.length,1);
 now=t+599999;await trigger();assert.equal(calls.length,1);
 now=t+600000;await trigger();assert.equal(calls.length,2);assert.equal(calls[1].inputs.reason,'sl-break');
 await trigger();assert.equal(calls.length,2);
});
test('Failed requests retry after a minute, missing credentials preserve event, stale queued events expire',async()=>{
 let now=t,token='',ok=false,calls=0;
 const trigger=createSlGexRefresh({now:()=>now,token:()=>token,notify:()=>{},fetcher:async()=>{calls++;return {ok,status:403};}});
 await trigger({observed:true,time:now,zoneId:'x',label:'SL'});assert.equal(calls,0);
 token='test';await trigger();assert.equal(calls,1);
 await trigger();assert.equal(calls,1);
 now+=60000;ok=true;await trigger();assert.equal(calls,2);
 now+=1000;await trigger({observed:true,time:now,zoneId:'y',label:'wall'});
 now+=900000;await trigger();assert.equal(calls,2);
});
