import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {replayStopBreaks,stopBreakEvent,latestStopBreaks} from '../sl-breaks.mjs';
import {mountStopBreaks} from '../sl-breaks-ui.mjs';
const step=900000;
const bar=(i,c=100)=>({t:i*step,o:100,c,h:Math.max(101,c),l:Math.min(99,c),sourceComplete:true});
const zone=(kind,level,start=0)=>({kind,level,low:level-.1,high:level+.1,start,source:'H1'});

test('crossing uses a previously available level, exact level and at most two recent arrows',()=>{
 const bars=Array.from({length:12},(_,i)=>bar(i));bars[3].l=97;bars[6].h=103;bars[9].l=96;
 const resolveZones=(_prefix,at)=>at<=3*step?{support:zone('support',98)}:at<=6*step?{resistance:zone('resistance',102,4*step)}:{support:zone('support',97,7*step)};
 const result=replayStopBreaks({price:bars,resolveZones});
 assert.equal(result.events.length,2);assert.deepEqual(result.events.map(e=>[e.time,e.level,e.direction]),[[6*step,102,1],[9*step,97,-1]]);
 for(const event of result.events)assert.ok(event.knownAt<=event.time);
 for(let n=1;n<=bars.length;n++){
   const prefix=replayStopBreaks({price:bars.slice(0,n),resolveZones});
   const later=replayStopBreaks({price:bars.slice(0,n+1),resolveZones,now:n*step});
   assert.deepEqual(prefix,later);
 }
});
test('a new level cannot be backfilled into its creation bar; gaps never imply a known crossing time',()=>{
 const bars=[bar(0),{...bar(1),l:90},bar(2),bar(3)];
 assert.equal(replayStopBreaks({price:bars,resolveZones:(_p,at)=>at>=2*step?{support:zone('support',95)}:{}}).events.length,0);
 const missing=[bar(0),{...bar(3),l:90}];
 assert.equal(replayStopBreaks({price:missing,resolveZones:()=>({support:zone('support',95)})}).events.length,0);
});
test('wick penetration counts, touching alone does not; invalid and missing source candles do not count',()=>{
 const z=zone('support',98),b={...bar(1),l:97};
 assert.equal(stopBreakEvent(z,b).level,98);assert.equal(stopBreakEvent(z,b,{closeOnly:true}),null);
 assert.equal(stopBreakEvent(z,{...b,l:98}),null);
 assert.equal(stopBreakEvent(z,{...b,sourceComplete:false}),null);
 const events=[{...stopBreakEvent(z,b),observed:true},{...stopBreakEvent({...z,level:97.5},b)}];
 assert.equal(latestStopBreaks(events)[0].level,98);
});
test('real historical replay is finite and does not mutate candle data',()=>{
 const data=JSON.parse(fs.readFileSync(new URL('../data/binance/m15/2026-11.json',import.meta.url),'utf8'));
 const price=data.SPYUSDT.slice(-360).map(k=>({t:k[0],o:k[1],h:k[2],l:k[3],c:k[4],v:k[5],q:k[7],net:2*k[8]-k[7]}));
 const copy=structuredClone(price),result=replayStopBreaks({price,lookback:40});
 assert.deepEqual(price,copy);assert.ok(result.events.length<=2);for(const e of result.events){assert.ok(Number.isFinite(e.level));assert.ok(e.knownAt<=e.time);}
});
test('live tracking does not reuse an earlier wick and stops drawing when SL zones are hidden',()=>{
 let primitive,worker;const host={dataset:{}};
 const layer=mountStopBreaks({chart:{timeScale:()=>({timeToCoordinate:()=>20})},price:{attachPrimitive:p=>primitive=p,priceToCoordinate:v=>v},host,
   workerFactory:()=>worker={postMessage(){}}});
 const context={enabled:true,symbol:'SPYUSDT',interval:'15m',price:[{...bar(2),l:90}],selected:{support:zone('support',95)},records:[],oiSamples:[],h1Colors:[],volume:[],now:2*step+1000};
 layer.update(context);assert.equal(host.dataset.slBrokenMarkers,'0');
 layer.update({...context,now:context.now+1000});assert.equal(host.dataset.slBrokenMarkers,'0');
 layer.update({...context,price:[bar(2,94)],now:context.now+2000});assert.equal(host.dataset.slBrokenMarkers,'1');
 const event=JSON.parse(host.dataset.slBrokenEvents)[0];assert.equal(event.level,95);assert.equal(event.provisional,true);
 const calls=[],ctx={beginPath(){},rect(){},clip(){},moveTo(){},lineTo(){},stroke(){},closePath(){},fill(){},strokeText(){},fillText:t=>calls.push(t)};
 primitive.paint({context:ctx,mediaSize:{width:500,height:500}});assert.deepEqual(calls,['SL BUY']);
 layer.update({...context,enabled:false});assert.equal(host.dataset.slBrokenMarkers,'0');
});
