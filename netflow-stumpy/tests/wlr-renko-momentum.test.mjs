import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildWrm,createWrmCache,wrmRth,wrmScore} from '../wlr-renko-momentum.mjs';
import {sessionAt} from '../engine.mjs';
const step=900000,t0=Date.UTC(2026,11,1);
const make=n=>Array.from({length:n},(_,i)=>{
  const t=t0+i*step,c=700+Math.sin(i/18)*4+i*.01,o=c-.3*Math.sin(i/5),q=1000000,net=Math.sin(i/7)*q*.5;
  return {t,c,o,h:Math.max(c,o)+.5,l:Math.min(c,o)-.5,q,net,...sessionAt(t)};
});
test('WRM bounded, RTH only, and identical for the past when future data is appended',()=>{
  const bars=make(1000),last=bars[700].t+step;
  const past=buildWrm(bars.slice(0,701),{now:last}),all=buildWrm(bars,{now:bars.at(-1).t+step});
  assert.ok(past.length>50);
  assert.deepEqual(all.filter(p=>p.t<last),past);
  for(const p of all){assert.ok(Math.abs(p.score)<=100);assert.ok(wrmRth(bars.find(b=>b.t===p.t)));}
});
test('open-candle change does not affect WRM or invalidate cache',()=>{
  const bars=make(300),now=bars.at(-1).t+step-1,cache=createWrmCache();
  const opts={now,step,brickMode:'auto',brickAtr:.5};
  const a=cache.get(bars,opts),b=cache.get([...bars.slice(0,-1),{...bars.at(-1),c:800,h:801,net:0}],opts);
  assert.equal(a,b);assert.ok(a.every(p=>p.t+step<=now));
  const changed=bars.map((b,i)=>i===100?{...b,c:b.c+.1}:b);
  assert.notEqual(cache.get(changed,opts),a);
});
test('missing flow does not create false neutral signal',()=>{
  const b={t:0,c:700,q:0,net:0};
  assert.equal(wrmScore(b,{upper:702,lower:698,slope:.2,groupTrend:1,legs:2},1,b,[b,b,b,b]),null);
});
test('RTH excludes full holidays and early close afternoon',()=>{
  for(const [t,want] of [[Date.UTC(2026,11,24,17,45),true],[Date.UTC(2026,11,24,18),false],[Date.UTC(2026,11,25,15),false]]){
    assert.equal(wrmRth({t,...sessionAt(t)}),want);
  }
});
