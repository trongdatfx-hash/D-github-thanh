import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nfAbsorption} from '../nf-absorption.mjs';
import {nfOiWeights} from '../cluster-taker-nf.mjs';
import {cumulativeBtcFlow,btcPaneRatios} from '../btc-flow-pane.mjs';
import {buildWrm} from '../wlr-renko-momentum.mjs';
import {btcHedgeReference,btcHedgeSpectrum} from '../btc-hedge-pressure.mjs';
import {bodyReversalHistory,REVERSAL_MODEL} from '../spy-body-reversal.mjs';
const t0=Date.UTC(2026,11,18), make=(step,n=200)=>Array.from({length:n},(_,i)=>({t:t0+i*step,end:t0+(i+1)*step-1,o:100+i*.1,c:100+i*.1+.2,h:101+i*.1,l:99+i*.1,q:100,buy:55,net:10,session:'NIGHT',day:'2026-12-18',v:1}));
for(const step of [900000,3600000]){
 test('absorption on closed BTC bars 24/7, frame '+step,()=>{
  const b=make(step),last=b.at(-1);Object.assign(last,{buy:0,net:-100,c:last.h-.1,o:last.c-.05});
  assert.equal(nfAbsorption(b,last.t,step).has(last.t),false);
  const a=nfAbsorption(b,last.t+step,step).get(last.t);assert.equal(a?.direction,1);assert.equal(a?.value,100);
 });
 test('WRM causal and 24/7 frame '+step,()=>{
  const b=make(step,240),now=b.at(-2).t+step;const first=buildWrm(b,{now,step}),next=buildWrm(b,{now:now+step,step});
  assert.ok(first.length>0);assert.ok(first.every(x=>Math.abs(x.score)<=100));assert.deepEqual(first,next.filter(x=>x.t+step<=now));
 });
 test('one candle reversal supports frame '+step,()=>{
  const b=make(step,550);const r=bodyReversalHistory(b,new Map(),{now:b.at(-1).t+step,step,adaptive:false});
  assert.equal(REVERSAL_MODEL,'one-bar-directional-p85-v1');assert.ok(Array.isArray(r.points));
  assert.ok(r.points.every(x=>x.knownAt===x.time*1000+step));
 });
}
test('raw UTC cumulative resets, ignores gaps and never repeats live bars',()=>{
 const b=make(900000,99),f=cumulativeBtcFlow(b,900000,b.at(-1).t+100);
 assert.equal(f.runs.length,2);assert.equal(f.points.at(-1).raw,30);assert.equal(f.points.at(-1).live,true);
 const g=cumulativeBtcFlow(b.filter((_,i)=>i!==97),900000,b.at(-1).t+100);assert.equal(g.points.at(-1).raw,10);assert.equal(g.points.at(-1).complete,false);
});
test('OI missing falls back to 1 and expansion increases weight',()=>{
 const b=make(900000,30),oi=new Map(b.map((x,i)=>[x.t,{oi:100+i}]));const x=nfOiWeights(b,oi,900000,b.at(-1).t+900000);assert.ok(x.get(b.at(-1).t).weight>1);assert.equal(nfOiWeights(b,new Map(),900000,b.at(-1).t+900000).get(b.at(-1).t).weight,1);
});
test('hedge sign flips with actual M15 body and max strike is absolute max in spot range',()=>{
 const b=make(900000,1),now=t0+1000,r=btcHedgeReference(b,now,now,true);assert.ok(r.live);
 const snap={rows:[{strike:99,net:-100},{strike:105,net:300},{strike:150,net:999}]};
 assert.equal(btcHedgeSpectrum(snap,100,10,'hedge',1).peak.pressure,-300);
 assert.equal(btcHedgeSpectrum(snap,100,10,'hedge',-1).peak.pressure,300);
 assert.equal(btcHedgeSpectrum(snap,100,10,'sensitivity',null).peak.pressure,-30);
 assert.equal(btcHedgeSpectrum(snap,100,10,'hedge',null).peak,null);
});
test('old pane ratios migrate; toggle WRM retains 2 or 3 panes',()=>{
 assert.deepEqual(btcPaneRatios({paneHeightRatios:[.6,.3,.1]},2),[.6,.4]);
 assert.equal(btcPaneRatios({},3).length,3);
});
