import test from 'node:test';
import assert from 'node:assert/strict';
import {detectPriceWedges} from '../netflow-stumpy/price-wedge.mjs';
const step=900000,start=Date.UTC(2026,10,1);
function bars({length=80,slope=0,shrink=.045}={}){
  return Array.from({length},(_,i)=>{const c=100+slope*i+(6-shrink*i)*Math.cos(i*Math.PI/4);return {t:start+i*step,end:start+(i+1)*step-1,o:c-.08,h:c+.15,l:c-.15,c};});
}
const detect=input=>detectPriceWedges(input,{step,now:input.at(-1)?.t+step});
const rails=p=>({upper:p.upper,lower:p.lower,startTime:p.startTime,formedTime:p.formedTime,knownAt:p.knownAt,formationBars:p.formationBars});
test('recognizes contracting price consolidation in all three wedge orientations',()=>{
  for(const [slope,kind] of [[0,'converging'],[.09,'rising'],[-.09,'falling']]){
    const result=detect(bars({slope})),p=result.patterns[0];assert.ok(p);assert.equal(p.kind,kind);
    assert.ok(p.formationBars>=16);assert.ok(p.upperTouches>=2&&p.lowerTouches>=2);assert.ok(p.inside>=.9);
    assert.ok(p.formationCompression>=.2);assert.ok(p.upperStart>p.lowerStart);assert.ok(p.upperEnd>p.lowerEnd);
    assert.equal(p.knownAt,p.formedTime+step);
  }
});
test('rejects parallel ranges, expanding ranges, straight trends and insufficient history',()=>{
  for(const input of [bars({shrink:0}),bars({shrink:-.035}),bars({length:15}),bars().map((b,i)=>({...b,o:100+i,h:100+i+.15,l:100+i-.15,c:100+i}))])assert.equal(detect(input).patterns.length,0);
});
test('forming candles and future extremes cannot change any confirmed wedge',()=>{
  const history=bars({length:60}),now=history.at(-1).t+step,before=detectPriceWedges(history,{step,now});
  const live={t:now,o:100,h:10000,l:1,c:9999};
  assert.deepEqual(detectPriceWedges([...history,live],{step,now:now+step-1}),before);
  assert.deepEqual(detectPriceWedges([...history,live,{...live,t:now+step}],{step,now}),before);
});
test('recognized rails and formation times stay fixed as later closed candles arrive',()=>{
  const input=bars({length:80}),short=detect(input.slice(0,55)),long=detect(input);
  assert.ok(short.current);assert.deepEqual(rails(short.current),rails(long.patterns.find(p=>p.id===short.current.id)));
  assert.ok(long.current.bars>short.current.bars);
});
test('a closed close beyond either rail marks a breakout without changing the frozen shape',()=>{
  for(const direction of [1,-1]){
    const input=bars({length:60}),before=detect(input),p=before.current;assert.ok(p);
    const t=input.at(-1).t+step,c=direction>0?150:50;
    const after=detect([...input,{t,o:c,h:c+.2,l:c-.2,c}]),finished=after.patterns.find(item=>item.id===p.id);
    assert.equal(finished.status,direction>0?'break-up':'break-down');assert.equal(finished.breakout.direction,direction);
    assert.equal(finished.breakout.knownAt,t+step);assert.deepEqual(rails(finished),rails(p));
    assert.equal(finished.endTime,p.endTime);assert.equal(after.current,null);
  }
});
test('gaps and malformed OHLC never join separate accumulation regions',()=>{
  const input=bars({length:80}),first=input.slice(0,55),later=input.slice(55).map(b=>({...b,t:b.t+10*step}));
  const result=detect([...first,...later]);assert.equal(result.patterns[0].status,'gap');
  assert.equal(result.patterns[0].endTime,first.at(-1).t);
  const malformed=input.map((b,i)=>i===55?{...b,h:b.l-1}:b),bad=detect(malformed);
  assert.ok(bad.patterns.every(p=>!(p.startTime<input[55].t&&p.endTime>input[55].t)));
});
test('closed historical wedges are prefix invariant after a later separate consolidation',()=>{
  const first=bars({length:60}),end=first.at(-1).t+step,c=150,breakBar={t:end,o:c,h:c+.1,l:c-.1,c};
  const prefix=detect([...first,breakBar]);
  const tail=bars().map((b,i)=>({...b,t:end+(i+1)*step}));
  const later=detect([...first,breakBar,...tail]);
  assert.deepEqual(later.patterns.find(p=>p.id===prefix.patterns[0].id),prefix.patterns[0]);
});
