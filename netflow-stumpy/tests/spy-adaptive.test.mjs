import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {sessionAt} from '../engine.mjs';
import {adaptiveBodyStrength,bodyStrengthRows,buildAdaptiveFeatures,inferAdaptiveParameters,validateAdaptiveModel,EXPERTS,STEP,BASE_ALPHA} from '../spy-adaptive-core.mjs';
import {SPY_ADAPTIVE_MODEL as model} from '../spy-adaptive-model.mjs';
import {createClosedWedgeCache} from '../spy-adaptive-wedge.mjs';
import {SPY_ADAPTIVE_WEDGE_CONFIG} from '../spy-adaptive-wedge-config.mjs';
function archive(month){
 const data=JSON.parse(fs.readFileSync(new URL(`../data/binance/m15/${month}.json`,import.meta.url),'utf8'));
 return Object.fromEntries(['SPYUSDT','QQQUSDT'].map(symbol=>[symbol,data[symbol].map(k=>{
  const [t,o,h,l,c,v,end,q,buy]=k;return {t,o,h,l,c,v,end,q,buy,net:2*buy-q,...sessionAt(t)};
 })]));
}
const archives=[archive('2026-10'),archive('2026-11')];
const dataset={bars:archives.flatMap(a=>a.SPYUSDT),qqq:archives.flatMap(a=>a.QQQUSDT)};
const end=dataset.bars.findIndex(b=>b.t>=Date.UTC(2026,10,12)),bars=dataset.bars.slice(end-1200,end),qqq=dataset.qqq.filter(b=>b.t>=bars[0].t&&b.t<=bars.at(-1).t);

test('trained MLP uses bounded alpha/threshold, finite outputs and held-out dates only',()=>{
 assert.equal(validateAdaptiveModel(model),model);
 const rows=adaptiveBodyStrength(bars,{model,qqq}),ready=rows.filter(r=>r.ready);
 assert.ok(ready.length>100);
 for(const r of rows){assert.ok(r.alpha>=.15-1e-12&&r.alpha<=.55+1e-12);assert.ok(r.threshold>=0&&r.threshold<=.12+1e-12);if(r.ready)assert.ok(Number.isFinite(r.value));}
 const old=archive('2026-04').SPYUSDT.slice(0,1000);assert.ok(adaptiveBodyStrength(old,{model}).every(r=>!r.ready&&r.value===null));
 const invalid={...model,scale:model.scale.map(()=>0)};assert.throws(()=>validateAdaptiveModel(invalid));
});

test('appending or replacing future SPY/QQQ cannot revise a closed prefix',()=>{
 const prefix=bars.slice(0,-12),cutoff=prefix.at(-1).t;
 const expected=adaptiveBodyStrength(prefix,{model,qqq:qqq.filter(b=>b.t<=cutoff)});
 const changed=bars.map(b=>b.t<=cutoff?b:{...b,c:b.c+50,h:b.h+50,net:-b.net});
 const changedQqq=qqq.map(b=>b.t<=cutoff?b:{...b,net:-b.net});
 assert.deepEqual(adaptiveBodyStrength(changed,{model,qqq:changedQqq}).slice(0,prefix.length),expected);
});

test('live candle recomputes from the last closed state, without accumulating each refresh',()=>{
 const expected=adaptiveBodyStrength(bars,{model,qqq}),i=bars.length-1;
 const temporary=bars.map((b,j)=>j===i?{...b,c:b.c+.25,h:Math.max(b.h,b.c+.25)}:b);
 const preview=adaptiveBodyStrength(temporary,{model,qqq});
 assert.deepEqual(preview.slice(0,i),expected.slice(0,i));
 assert.deepEqual(adaptiveBodyStrength(bars,{model,qqq}),expected);
});

test('a missing interval restarts feature and EWMA warmup instead of bridging the gap',()=>{
 const gap=bars.slice(0,700).concat(bars.slice(701)),rows=adaptiveBodyStrength(gap,{model,qqq});
 assert.ok(rows.slice(700,732).every(r=>!r.ready&&r.value===null));
 const features=buildAdaptiveFeatures(gap,{qqq});assert.equal(features[700].ready,false);
});

test('runtime MLP matches the independent matrix implementation and fixed expert',()=>{
 const f=buildAdaptiveFeatures(bars,{qqq}).findLast(r=>r.ready),x=f.x.map((v,i)=>Math.max(-5,Math.min(5,(v-model.mean[i])/model.scale[i])));
 const h=model.b1.map((v,j)=>Math.tanh(v+model.w1.reduce((s,row,i)=>s+row[j]*x[i],0)));
 const z=model.b2.map((v,k)=>v+model.w2.reduce((s,row,j)=>s+row[k]*h[j],0)),exp=z.map(v=>Math.exp(v-Math.max(...z))),sum=exp.reduce((a,b)=>a+b,0);
 const p=inferAdaptiveParameters(f.x,model);
 assert.ok(Math.abs(p.alpha-exp.reduce((s,v,i)=>s+v/sum*EXPERTS[i].alpha,0))<1e-12);
 assert.ok(Math.abs(p.threshold-exp.reduce((s,v,i)=>s+v/sum*EXPERTS[i].threshold,0))<1e-12);
 const fixed=bodyStrengthRows(bars),hook=bodyStrengthRows(bars,()=>BASE_ALPHA);assert.deepEqual(fixed,hook);
});

function fakeElement(tag){return {tag,children:[],attributes:{},style:{},checked:false,type:tag==='input'?'checkbox':undefined,append(...items){this.children.push(...items);},setAttribute(key,value){this.attributes[key]=value;}};}
async function loadMount(){
 let source=fs.readFileSync(new URL('../spy-adaptive-ui.mjs',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'').replace('export function mountSpyAdaptive','function mountSpyAdaptive');
 const sandbox={document:{createElement:fakeElement},adaptiveBodyStrength,validateAdaptiveModel,STEP,SPY_ADAPTIVE_MODEL:model,createClosedWedgeCache,SPY_ADAPTIVE_WEDGE_CONFIG};
 vm.createContext(sandbox);vm.runInContext(source+'\nthis.mount=mountSpyAdaptive;',sandbox);return sandbox.mount;
}
test('comparison toggle draws in pane 1, handles unsupported symbols and live labels',async()=>{
 const mount=await loadMount(),writes=[],options=[];let renders=0,pane;
 const line={applyOptions:o=>options.push(o)};
 const chart={addSeries:(_type,_options,index)=>{pane=index;return line;}};
 const ui=mount({chart,L:{BaselineSeries:'baseline',LineStyle:{Dashed:2}},controls:fakeElement('div'),actions:fakeElement('div'),writeSeries:(...args)=>writes.push(args),requestRender:()=>renders++});
 ui.update({bars,qqq,baseRows:bodyStrengthRows(bars),symbol:'SPYUSDT',interval:'15m',now:bars.at(-1).t+1000});
 assert.equal(pane,1);assert.match(ui.status.textContent,/NN thử.*tạm/);assert.ok(writes.at(-1)[2].some(r=>Number.isFinite(r.value)));
 assert.equal(ui.wedgeInput.checked,true);ui.wedgeInput.checked=false;ui.wedgeInput.onchange();assert.equal(renders,1);
 ui.update({bars,qqq,baseRows:bodyStrengthRows(bars),symbol:'SPYUSDT',interval:'15m',now:bars.at(-1).t+1000});
 ui.button.onclick();assert.equal(ui.input.checked,false);assert.equal(renders,2);
 ui.update({symbol:'SPYUSDT',interval:'15m'});assert.equal(options.at(-1).visible,false);assert.equal(writes.at(-1)[2].length,0);
 ui.input.checked=true;ui.update({symbol:'QQQUSDT',interval:'15m'});assert.match(ui.status.textContent,/chỉ SPY M15/);assert.equal(options.at(-1).visible,false);
});

test('saved setup captures the adaptive toggle without changing existing original consumers',()=>{
 const app=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
 assert.match(app,/SETUP_CONTROL_IDS=\['spy-adaptive-toggle'/);
 assert.match(app,/'spy-adaptive-wedge-toggle'/);
 assert.match(app,/spyAdaptiveLayer\?\.update\(\{bars:cache\?\.SPYUSDT/);
 assert.match(app,/bodyRows:bodyVolumeRows/);assert.match(app,/spyVByTime:bodyVolumeByTime/);
});
