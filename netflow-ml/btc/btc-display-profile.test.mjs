import test from 'node:test';import assert from 'node:assert/strict';
import {btcPaneRatios,btcSpectrumScale} from './btc-display-profile.mjs';
import {continuousCvdSpectrum} from './engine.mjs';
import {oiSpectrum} from './oi-spectrum.mjs';
import {buildSpectrumComparison} from './paired-spectrum.mjs';
import {drawGex} from './gex-profile.mjs';
import {drawDex} from './dex-tradytics.mjs';
import {dexPotentialFor} from './dex-potential.mjs';
const step=900000,start=Date.parse('2026-12-04T05:00:00Z');
function bars(mult=1){return Array.from({length:20},(_,i)=>({t:start+i*step,end:start+(i+1)*step-1,o:(50000+i*20)*mult,h:(50100+i*20)*mult,l:(49900+i*20)*mult,c:(50020+i*20)*mult,net:(i+1)*1000,v:100}));}
const now=start+20*step;
test('migrates old defaults while respecting saved custom pane sizes',()=>{
 assert.deepEqual(btcPaneRatios(null),[.62,.26,.12]);assert.deepEqual(btcPaneRatios({paneHeightRatios:[.67,.26,.07]}),[.62,.26,.12]);
 assert.deepEqual(btcPaneRatios({paneHeightRatios:[.5,.3,.2]}),[.5,.3,.2]);
 const r=btcPaneRatios({btcDisplayVersion:1,paneHeightRatios:[.67,.26,.07]});assert(Math.abs(r[0]-.67)<1e-10);
});
test('BTC scale follows price and volatility, independent of dollars quoted',()=>{
 const a=btcSpectrumScale(bars(),{now,step}),b=btcSpectrumScale(bars(2),{now,step});
 assert(a.range>=1000&&a.range<10000);assert(a.binStep>=25&&a.range/a.binStep<=64);assert.equal(b.range,a.range*2);assert.equal(b.binStep,a.binStep*2);
});
test('an unfinished or future giant candle cannot change the scale',()=>{
 const a=bars(),base=btcSpectrumScale(a,{now,step});
 assert.deepEqual(btcSpectrumScale([...a,{t:now,end:now+step-1,h:900000,l:1,c:800000}],{now,step}),base);
 assert.equal(btcSpectrumScale([],{now,step}).ready,false);
});
test('CVD, day CVD and OI use identical BTC price buckets and retain observations',()=>{
 const a=bars(),scale=btcSpectrumScale(a,{now,step}),oi=new Map(a.map((b,i)=>[b.t,{oi:10000+i*10}]));
 const total=continuousCvdSpectrum(a,{...scale,smooth:1}),profile=oiSpectrum(a,oi,step,now,scale),paired=buildSpectrumComparison(a,a,profile,now,{...scale});
 assert(profile.ready);assert(paired.pairedReady);assert(paired.rows.length>1);
 assert(total.bins.every(b=>Math.abs(b.price/scale.binStep-Math.round(b.price/scale.binStep))<1e-9));
 assert.equal(paired.rows.reduce((s,r)=>s+r.cvd,0),a.slice(1).reduce((s,r)=>s+r.net,0));
});
function canvas(){
 const rectangles=[];
 const ctx=new Proxy({fillRect(...args){rectangles.push(args);},measureText(){return {width:20};}}, {get(target,key){return key in target?target[key]:()=>{};},set(target,key,value){target[key]=value;return true;}});
 return {context:ctx,mediaSize:{width:800,height:100},rectangles};
}
test('offscreen GEX cannot flatten the visible BTC exposure',()=>{
 const c=canvas(),profile={view:'call-put',relativeToViewport:true,bins:[{strike:50000,force:1,sign:1,callForce:1,putForce:0},{strike:100000,force:1000,sign:1,callForce:1000,putForce:0}]};
 drawGex({...c,profile,anchor:200,mapping:{ratio:1,offset:0},priceToY:p=>p===50000?50:-100,layout:{x:200,half:60,mobile:false,rowPixels:2,font:12}});
 assert(c.rectangles.some(r=>r[0]===140&&r[2]===60));
});
test('offscreen DEX cannot flatten the visible BTC exposure',()=>{
 const c=canvas(),snapshot={spot:50000,mapping:{ratio:1,offset:0},rows:[{strike:50000,net:10},{strike:100000,net:1e9}]};
 drawDex({...c,snapshot,range:0,normalizeVisible:true,priceToY:p=>p===50000?50:-100,layout:{x:200,half:60,mobile:false,rowPixels:2,font:12}});
 assert(c.rectangles.some(r=>r[0]===140&&r[2]===60));
});
test('DEX potential respects the same view range as GEX and invalidates cache',()=>{
 const rows=[{strike:49000,net:20},{strike:51000,net:-10}],s={spot:50000,rows,potentialRangePct:5};
 assert.equal(dexPotentialFor(s).rangePct,5);assert.equal(dexPotentialFor({...s,potentialRangePct:10}).rangePct,10);
});
