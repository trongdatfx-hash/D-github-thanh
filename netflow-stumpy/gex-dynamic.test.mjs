import test from 'node:test';
import assert from 'node:assert/strict';
import {curvePointAtPrice,gexDynamicMarks,createGexM5Feed} from './gex-dynamic.mjs';
import {drawGex,gexLayout} from './gex-profile.mjs';
const now=Date.parse('2026-11-30T15:00:00Z');
const points=[{strike:99,value:0},{strike:100,value:-.6},{strike:101,value:0},{strike:102,value:-.9},{strike:103,value:0}];
const args=()=>({profile:{bins:[],potential:{points}},mapping:{ratio:1,offset:0},price:101.4,m5:[100.8,101,101.2].map((c,i)=>({c,time:now-(2-i)*300000})),now,snapshotAt:new Date(now-300000).toISOString(),spyV:1,takerNf:20,signalAt:now-300000});
test('White dot interpolates on the displayed curve, without extrapolation',()=>{
 const p=curvePointAtPrice(points,{ratio:.1,offset:10},20.14);
 assert.ok(Math.abs(p.strike-101.4)<1e-10);assert.ok(Math.abs(p.value+.36)<1e-10);
 assert.equal(curvePointAtPrice(points,{ratio:1,offset:0},105),null);
});
test('Only one nearby positive GEX well becomes solid after three approaching M5 closes and both fresh M15 confirmations',()=>{
 const marks=gexDynamicMarks(args());
 assert.equal(marks.target.strike,102);assert.equal(marks.target.confirmed,true);assert.equal(marks.target.alpha,1);
 assert.ok(Math.abs(marks.current.value+.36)<1e-10);
 for(const extra of [{spyV:-1},{takerNf:-1},{spyV:undefined},{signalAt:now-1200001},{signalAt:now+1},{snapshotAt:new Date(now-3600001).toISOString()}]){
  const m=gexDynamicMarks({...args(),...extra});assert.equal(m.target.confirmed,false);assert.ok(m.target.alpha<1);
 }
});
test('Diverging, gapped, stale or unfinished M5 data keep the reference dot but cannot confirm it',()=>{
 const m5=cs=>cs.map((c,i)=>({c,time:now-(2-i)*300000}));
 assert.equal(gexDynamicMarks({...args(),m5:m5([100.8,101.3,101.2])}).target.confirmed,false);
 for(const bars of [[],m5([100.8,101,101.2]).map(r=>({...r,time:r.time-600000})),m5([100.8,101,101.2]).map((r,i)=>({...r,time:r.time+(i===1?1:0)})),m5([100.8,101,101.2]).map(r=>({...r,time:r.time+1}))]){
  const target=gexDynamicMarks({...args(),m5:bars}).target;assert.ok(target);assert.equal(target.confirmed,false);
 }
});
test('No positive GEX trough means no target; distant troughs remain visible as references',()=>{
 assert.equal(gexDynamicMarks({...args(),profile:{potential:{points:points.map(p=>({...p,value:Math.abs(p.value)}))}}}).target,null);
 const distant=gexDynamicMarks({...args(),price:99,m5:[97,98,98.5].map((c,i)=>({c,time:now-(2-i)*300000}))}).target;
 assert.ok(distant);assert.equal(distant.strike,100);
});
test('Two dots render at curve coordinates on mobile and desktop, and disappear with line disabled',()=>{
 for(const width of [320,900]){
  const marks=gexDynamicMarks(args()),arcs=[],fills=[];
  const ctx=new Proxy({arc:(...p)=>arcs.push(p),fill:()=>fills.push(ctx.fillStyle),measureText:()=>({width:90})},{get:(o,k)=>o[k]??(()=>{})});
  const scope={context:ctx,mediaSize:{width,height:400},profile:args().profile,mapping:args().mapping,anchor:100,priceToY:p=>200-(p-101)*20,markers:marks};
  drawGex({...scope,lineProfile:false});assert.equal(arcs.length,0);
  drawGex({...scope,lineProfile:true});assert.equal(arcs.length,2);
  const {x,half}=gexLayout(width,100);
  assert.ok(Math.abs(arcs[1][0]-(x+marks.current.value*half))<1e-10);
  assert.equal(arcs[1][1],scope.priceToY(101.4));assert.deepEqual(fills,['#ffd166','#ffffff']);
 }
});
test('Shared M5 feed deduplicates concurrent requests and caches for 30 seconds without any Tradytics request',async()=>{
 let clock=now,calls=0;
 const rows=Array.from({length:5},(_,i)=>[now-(5-i)*300000,0,0,0,100+i,0,now-(4-i)*300000-1]);
 const feed=createGexM5Feed({now:()=>clock,fetcher:async url=>{calls++;assert.ok(url.includes('binance.com/fapi/v1/klines'));assert.ok(url.includes('interval=5m&limit=5'));return {ok:true,json:async()=>rows};}});
 const [a,b]=await Promise.all([feed(),feed()]);assert.equal(calls,1);assert.equal(a,b);
 await feed();assert.equal(calls,1);clock+=30000;await feed();assert.equal(calls,2);
});
