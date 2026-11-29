import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {detectPriceWedges} from '../price-wedge.mjs';
import {closedWedgeStates,buildWedgeContexts,adjustParametersForWedge,createClosedWedgeCache} from '../spy-adaptive-wedge.mjs';
import {adaptiveBodyStrength,STEP} from '../spy-adaptive-core.mjs';
import {SPY_ADAPTIVE_MODEL as model} from '../spy-adaptive-model.mjs';
import {SPY_ADAPTIVE_WEDGE_CONFIG as config} from '../spy-adaptive-wedge-config.mjs';
import {sessionAt} from '../engine.mjs';
import {readChartSetup,restoreSetupControls,CHART_SETUP_KEY} from '../chart-setup-state.mjs';
const start=Date.UTC(2026,10,1);
function wedge(length=80){return Array.from({length},(_,i)=>{
 const c=100+(6-.045*i)*Math.cos(i*Math.PI/4);return {t:start+i*STEP,end:start+(i+1)*STEP-1,o:c-.08,h:c+.15,l:c-.15,c,v:100,q:10000,net:2500,...sessionAt(start+i*STEP)};
});}
test('as-known snapshots preserve the original drawings and cannot inherit final wedge status',()=>{
 const bars=wedge(),snapshots=[],now=bars.at(-1).t+STEP;
 assert.deepEqual(detectPriceWedges(bars,{now,onState:s=>snapshots.push(s)}),detectPriceWedges(bars,{now}));
 const short=closedWedgeStates(bars.slice(0,55));
 assert.deepEqual(snapshots.slice(0,55),short);
 const last=bars.at(-1).t+STEP,breakBar={...bars.at(-1),t:last,end:last+STEP-1,o:150,c:150,h:151,l:149};
 const extended=closedWedgeStates([...bars,breakBar]);assert.deepEqual(extended.slice(0,80),snapshots);
 assert.equal(extended.at(-1).status,'break-up');assert.equal(snapshots.at(-1).status,'inside');
});
test('formation is usable only from the following bar; no backfill into the accumulation region',()=>{
 const bars=wedge(),states=closedWedgeStates(bars),formed=states.find(s=>s.status==='inside');assert.ok(formed);
 const contexts=buildWedgeContexts(bars,{states});
 assert.ok(contexts.filter(c=>c.t<formed.knownAt).every(c=>c.mode==='none'));
 assert.ok(contexts.some(c=>c.mode==='inside'));assert.ok(contexts.filter(c=>c.knownAt!==null).every(c=>c.knownAt<=c.t));
});
test('live boundary penetration stays a probe until a closed breakout becomes available',()=>{
 for(const direction of [1,-1]){
  const bars=wedge(60),t=bars.at(-1).t+STEP,c=direction>0?150:50;
  const live={...bars.at(-1),t,end:t+STEP-1,o:c-.1*direction,c,h:c+.2,l:c-.2,net:direction*2500};
  const partial=closedWedgeStates([...bars,live],{now:t+STEP-1});assert.equal(partial.length,bars.length);
  const contexts=buildWedgeContexts([...bars,live],{states:partial});assert.equal(contexts.at(-1).mode,'probe');assert.equal(contexts.at(-1).direction,0);
  const next={...live,t:t+STEP,end:t+2*STEP-1};
  const after=buildWedgeContexts([...bars,live,next]);assert.equal(after.at(-1).mode,'breakout');assert.equal(after.at(-1).direction,direction);
  assert.deepEqual(after.slice(0,bars.length+1),contexts);
 }
});
test('compression damps alpha; confirmed price and taker agreement accelerates without forcing a sign',()=>{
 const base={alpha:.32,threshold:.05},bar={t:100*STEP,o:100,c:101,q:100,net:30};
 const inside=adjustParametersForWedge(base,{mode:'inside',knownAt:bar.t,compression:.65},bar,config);
 assert.ok(inside.alpha<base.alpha);assert.ok(inside.threshold>base.threshold);
 for(const direction of [1,-1]){
  const b={...bar,c:100+direction,net:30*direction},ctx={mode:'breakout',knownAt:bar.t,compression:.5,direction,age:0};
  const aligned=adjustParametersForWedge(base,ctx,b,config);assert.ok(aligned.alpha>base.alpha);assert.ok(aligned.threshold<base.threshold);
  const opposed=adjustParametersForWedge(base,ctx,{...b,net:-b.net},config);assert.equal(opposed.alpha,base.alpha);assert.equal(opposed.wedgeMode,'breakout-wait');
  assert.equal('direction' in aligned,false);assert.equal('value' in aligned,false);
 }
 assert.throws(()=>adjustParametersForWedge(base,{mode:'inside',knownAt:bar.t+STEP},bar,config),/Future/);
 assert.throws(()=>adjustParametersForWedge(base,null,bar,{insideSlow:NaN}));
});
test('breakout context expires after four bars and does not bridge a data gap',()=>{
 const bars=wedge(60),t=bars.at(-1).t+STEP,tail=Array.from({length:8},(_,i)=>({...bars.at(-1),t:t+i*STEP,end:t+(i+1)*STEP-1,o:149,c:150,h:151,l:148}));
 const full=[...bars,...tail],contexts=buildWedgeContexts(full);
 assert.equal(contexts[61].mode,'breakout');assert.equal(contexts[64].mode,'breakout');assert.equal(contexts[65].mode,'none');
 const gap=[...bars,tail[0],...tail.slice(1).map(b=>({...b,t:b.t+STEP,end:b.end+STEP}))];
 assert.equal(buildWedgeContexts(gap)[61].mode,'none');
});
test('geometry cache ignores a partial live candle but invalidates corrections and newly closed bars',()=>{
 const bars=wedge(60),now=bars.at(-1).t+STEP,t=now,live={...bars.at(-1),t,end:t+STEP-1};
 const cache=createClosedWedgeCache(),a=cache.get([...bars,live],now+1000);
 assert.equal(cache.get([...bars,{...live,c:150,h:151,l:149}],now+2000),a);
 assert.notEqual(cache.get([...bars,live],now+STEP),a);
 const b=cache.get(bars,now),corrected=bars.map((r,i)=>i===30?{...r,h:r.h+.1}:r);
 assert.notEqual(cache.get(corrected,now),b);
});
test('NN plus wedge remains invariant to future data and repeated live updates on real archived data',()=>{
 const data=JSON.parse(fs.readFileSync(new URL('../data/binance/m15/2026-11.json',import.meta.url),'utf8'));
 const bars=data.SPYUSDT.map(k=>{const [t,o,h,l,c,v,end,q,buy]=k;return {t,o,h,l,c,v,end,q,net:2*buy-q,...sessionAt(t)};}).slice(-1500);
 const prefix=bars.slice(0,-8),expected=adaptiveBodyStrength(prefix,{model,wedgeOptions:config});
 const full=adaptiveBodyStrength(bars,{model,wedgeOptions:config});assert.deepEqual(full.slice(0,prefix.length),expected);
 assert.ok(full.some(r=>r.ready));assert.ok(full.some(r=>r.wedgeMode==='inside'||r.wedgeMode==='breakout'));
 const last=bars.at(-1),changed=bars.slice(0,-1).concat({...last,c:last.c+.1,h:Math.max(last.h,last.c+.1)});
 assert.deepEqual(adaptiveBodyStrength(changed,{model,wedgeOptions:config}).slice(0,-1),full.slice(0,-1));
 assert.deepEqual(adaptiveBodyStrength(bars,{model,wedgeOptions:config}),full);
 for(const r of full)if(r.ready){assert.ok(r.alpha>=.15&&r.alpha<=.55);assert.ok(r.threshold>=0&&r.threshold<=.12);assert.ok(r.wedgeKnownAt===null||r.wedgeKnownAt<=r.t);}
});
test('saved setup restores independent NN and wedge checkbox choices',()=>{
 const storage={getItem:key=>key===CHART_SETUP_KEY?JSON.stringify({version:1,controls:{'spy-adaptive-toggle':true,'spy-adaptive-wedge-toggle':false}}):null};
 const controls={'spy-adaptive-toggle':{type:'checkbox',checked:false},'spy-adaptive-wedge-toggle':{type:'checkbox',checked:true}};
 restoreSetupControls(readChartSetup(storage).controls,Object.keys(controls),id=>controls[id]);
 assert.equal(controls['spy-adaptive-toggle'].checked,true);assert.equal(controls['spy-adaptive-wedge-toggle'].checked,false);
});
