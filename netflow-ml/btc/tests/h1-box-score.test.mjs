import test from 'node:test';
import assert from 'node:assert/strict';
import {h1ScoreBars,lockedH1Blocks,scoreableH1Blocks,randomWalkBounds,scoreH1Box,H1ScoreLedger,scoreTitle,H1_SCORE_VERSION,SCORE_STEP as S,HOUR} from '../h1-box-score.mjs';
const start=1793959200000;

test('72-slot histogram includes preview while retaining the generic 36-slot default',()=>{
 const f=fixture(),states=new Map();for(let i=1;i<=110;i++){const t=start-i*HOUR;states.set(t,{blockStart:t,blockEnd:t+HOUR-1,preview:false,direction:1,t});}
 states.set(start,{...f.block,preview:true,t:start+3*S});
 const slots=scoreableH1Blocks(states,f.input.bars,start+3*S,Infinity,72);
 assert.equal(slots.length,72);assert.equal(slots[0].blockStart,start-71*HOUR);assert.equal(slots.at(-1).preview,true);
 assert.equal(scoreableH1Blocks(states,f.input.bars,start+3*S).length,36);
 const past=scoreableH1Blocks(states,f.input.bars,start+3*S,start-10*HOUR,72);
 assert.equal(past.length,72);assert.ok(past.every(b=>b.blockEnd<=start-10*HOUR));
});
test('bounded score window preserves full-history score including gaps and three-bar preview',()=>{
 for(const direction of [-1,1]){
  const f=fixture(direction),older=Array.from({length:20000},(_,i)=>({...f.prior[0],t:f.prior[0].t-(20000-i)*S}));f.input.bars=[...older,...f.input.bars];
  const bounded=h1ScoreBars(f.input.bars,start);assert.equal(bounded.length,69);
  assert.deepEqual(scoreH1Box(f.block,{...f.input,bars:bounded}),scoreH1Box(f.block,f.input));
  const block={...f.block,preview:true},input={...f.input,now:start+3*S};assert.deepEqual(scoreH1Box(block,{...input,bars:bounded}),scoreH1Box(block,input));
  f.input.bars=f.input.bars.filter(b=>b.t!==start-10*S);assert.deepEqual(scoreH1Box(f.block,{...f.input,bars:h1ScoreBars(f.input.bars,start)}),scoreH1Box(f.block,f.input));
 }
});
function fixture(direction=1){
  const prior=Array.from({length:65},(_,i)=>{const c=200+direction*i*.1;return {t:start-(65-i)*S,o:c-direction*.05,h:c+.2,l:c-.2,c};});
  const sample=Array.from({length:4},(_,i)=>{const o=prior.at(-1).c+direction*i;return {t:start+i*S,o,h:Math.max(o,o+direction)+.1,l:Math.min(o,o+direction)-.1,c:o+direction};});
  const bars=[...prior,...sample],bands=new Map(sample.map(b=>[b.t,{mid:b.c-direction*.5}])),deltas=new Map(sample.map(b=>[b.t,{value:direction}])),flows=new Map(sample.map(b=>[b.t,{net:direction*100}])),oi=new Map([[start-S,{oi:1000}],...sample.map((b,i)=>[b.t,{oi:1010+10*i}])]),oiPoints=new Map(sample.map(b=>[b.t,{delta:10,matched:true,gateReady:true,kind:direction>0?'up-oi-increase':'down-oi-increase'}]));
  return {block:{blockStart:start,blockEnd:start+HOUR-1,preview:false,direction},input:{bars,bands,deltas,flows,oi,oiPoints,now:start+HOUR},sample,prior};
}
test('strong upward and downward evidence reach +5 and -5 symmetrically',()=>{for(const d of [-1,1]){const f=fixture(d),r=scoreH1Box(f.block,f.input);assert.equal(r.score,5*d);assert.equal(r.status,'LOCKED');assert.deepEqual(r.missing,[]);assert.ok(Object.values(r.parts).every(x=>x===d));}});
test('future bars, future OI and current open H1 never affect a completed H1',()=>{const f=fixture(),a=scoreH1Box(f.block,f.input);f.input.bars.push({t:start+HOUR,o:999,h:10000,l:1,c:999});f.input.oi.set(start+HOUR,{oi:999999});assert.deepEqual(scoreH1Box(f.block,f.input),a);assert.equal(scoreH1Box({...f.block,preview:true},f.input),null);assert.equal(scoreH1Box(f.block,{...f.input,now:start+HOUR-1}),null);});
test('RW boundaries use only preceding data and reproducible seed',()=>{const f=fixture(),a=randomWalkBounds(f.prior,f.sample[0].o,start),b=randomWalkBounds([...f.prior],f.sample[0].o,start);assert.deepEqual(a,b);assert.equal(a.paths,512);assert.ok(a.p20<a.p80);assert.equal(randomWalkBounds(f.prior.slice(1),200,start),null);const g=[...f.prior];g.splice(10,1);assert.equal(randomWalkBounds(g,200,start),null);});
test('missing OI is partial, whereas known OI decrease is zero confirmation',()=>{const f=fixture();f.input.oi.delete(start+S);const partial=scoreH1Box(f.block,f.input);assert.equal(partial.score,5);assert.equal(partial.available,4);assert.equal(partial.bonus.randomWalkAlignment,1);assert.equal(partial.parts.oi,null);assert.equal(partial.status,'PARTIAL');assert.match(scoreTitle(partial),/OI_P62/);const g=fixture();for(const [i,b] of g.sample.entries())g.input.oi.set(b.t,{oi:990-10*i});const r=scoreH1Box(g.block,g.input);assert.equal(r.parts.oi,0);assert.equal(r.status,'LOCKED');assert.equal(r.score,5);assert.equal(r.parts.oi,0);});
test('unmatched threshold and conflicting NF do not receive an OI direction point',()=>{const f=fixture();for(const p of f.input.oiPoints.values())p.matched=false;assert.equal(scoreH1Box(f.block,f.input).parts.oi,0);const g=fixture();for(const p of g.input.flows.values())p.net=-100;const r=scoreH1Box(g.block,g.input);assert.equal(r.parts.deltaNF,0);assert.equal(r.parts.oi,0);});
test('only 36 genuinely locked H1 selected; excludes H4, preview, future and hours beyond viewport',()=>{const states=new Map();for(let i=0;i<40;i++){const b=start+i*HOUR;states.set(b,{t:b+3*S,blockStart:b,blockEnd:b+HOUR-1,preview:false,direction:1});}states.set('preview',{t:start+41*HOUR,blockStart:start+41*HOUR,blockEnd:start+42*HOUR-1,preview:true,direction:1});states.set('h4',{t:start,blockStart:start-HOUR,blockEnd:start+3*HOUR-1,preview:false,direction:1});const out=lockedH1Blocks(states,start+40*HOUR,start+38*HOUR-1);assert.equal(out.length,36);assert.equal(out[0].blockStart,start+2*HOUR);assert.equal(out.at(-1).blockStart,start+37*HOUR);});
test('ledger freezes full score through reload, but never freezes missing OI',()=>{let text=null;const storage={getItem:()=>text,setItem:(_,v)=>{text=v;}};const f=fixture(),ledger=new H1ScoreLedger(storage);const partial=ledger.get(f.block,{...f.input,oi:new Map()});assert.equal(partial.status,'PARTIAL');assert.equal(text,null);const full=ledger.get(f.block,f.input);assert.equal(full.score,5);assert.ok(text.includes(H1_SCORE_VERSION));const reloaded=new H1ScoreLedger(storage);assert.deepEqual(reloaded.get(f.block,{...f.input,oi:new Map(),bands:new Map()}),full);assert.equal(reloaded.get({...f.block,preview:true},f.input),null);});
test('missing or non-contiguous M15s cannot be treated as a flat zero score',()=>{const f=fixture();f.input.bars=f.input.bars.filter(b=>b.t!==start+S);const r=scoreH1Box(f.block,f.input);assert.equal(r.score,null);assert.equal(r.status,'WAIT_DATA');});
test('running H1 appears exactly at third M15 close, uses no forming fourth data and never freezes',()=>{
  const f=fixture(),block={...f.block,preview:true},states=new Map([[start,block]]),now=start+3*S;
  assert.equal(scoreableH1Blocks(states,f.input.bars,now-1).length,0);
  assert.equal(scoreableH1Blocks(states,f.input.bars,now).length,1);
  let writes=0;const ledger=new H1ScoreLedger({getItem:()=>null,setItem:()=>writes++});
  assert.equal(ledger.get(block,{...f.input,now:now-1}),null);
  const score=ledger.get(block,{...f.input,now});
  assert.equal(score.status,'PREVIEW');assert.equal(score.closedBars,3);assert.equal(score.score,5);assert.equal(score.lockedAt,null);assert.equal(writes,0);
  const fourth=f.input.bars.at(-1);fourth.c=-999;f.input.bands.set(fourth.t,{mid:99999});f.input.flows.set(fourth.t,{net:-999999});f.input.oi.set(fourth.t,{oi:1});
  assert.deepEqual(ledger.get(block,{...f.input,now:now+S-1}),score);
  const full=ledger.get(f.block,{...f.input,now:start+HOUR});assert.equal(full.status,'LOCKED');assert.equal(full.closedBars,4);assert.equal(writes,1);assert.notEqual(full.score,score.score);
  assert.match(scoreTitle(score),/ĐIỂM TẠM/);
});
test('three-slot preview must start at H1 open and cannot contain an incomplete source bar',()=>{
  const f=fixture(),block={...f.block,preview:true,blockEnd:start+3*S-1},now=start+3*S;
  assert.equal(scoreH1Box(block,{...f.input,now}).closedBars,3);
  f.sample[1].sourceComplete=false;
  assert.equal(scoreH1Box(block,{...f.input,now}),null);assert.equal(scoreableH1Blocks(new Map([[start,block]]),f.input.bars,now).length,0);
  delete f.sample[1].sourceComplete;f.input.bars=f.input.bars.filter(b=>b.t!==start);
  assert.equal(scoreH1Box(block,{...f.input,now}),null);
});
test('preview replaces oldest locked slot, respects viewport and never reuses a future locked cache',()=>{
  const f=fixture(),states=new Map();for(let i=1;i<=36;i++){const t=start-i*HOUR;states.set(t,{blockStart:t,blockEnd:t+HOUR-1,preview:false,direction:1,t});}
  const preview={...f.block,preview:true,t:start+3*S};states.set(start,preview);
  const out=scoreableH1Blocks(states,f.input.bars,start+3*S);assert.equal(out.length,36);assert.equal(out.at(-1).preview,true);assert.equal(out[0].blockStart,start-35*HOUR);
  assert.equal(scoreableH1Blocks(states,f.input.bars,start+3*S,start+3*S-2).at(-1).preview,false);
  const ledger=new H1ScoreLedger();ledger.get(f.block,f.input);
  const r=ledger.get(preview,{...f.input,now:start+3*S});assert.equal(r.status,'PREVIEW');assert.equal(r.closedBars,3);
  const partial=scoreH1Box(preview,{...f.input,now:start+3*S,oi:new Map()});assert.equal(partial.parts.oi,null);assert.equal(partial.status,'PREVIEW');assert.ok(partial.missing.includes('OI_P62'));
});
test('RW alignment rewards WLR first and uses locked H1 only for neutral WLR',()=>{
  for(const d of [-1,1]){
    const f=fixture(d),both=scoreH1Box(f.block,f.input);
    assert.equal(both.bonus.randomWalkAlignment,d);assert.equal(both.rawScore,6*d);assert.equal(both.score,5*d);
    assert.equal(both.details.randomWalk.alignment.matchedWLR,true);assert.equal(both.details.randomWalk.alignment.matchedBox,false);assert.equal(both.details.randomWalk.alignment.referenceSource,'WLR');
    const wlrOnly=scoreH1Box({...f.block,direction:-d},f.input);
    assert.equal(wlrOnly.bonus.randomWalkAlignment,d);assert.equal(wlrOnly.details.randomWalk.alignment.matchedBox,false);
    for(const b of f.sample)f.input.bands.set(b.t,{mid:200});
    const colorOnly=scoreH1Box(f.block,f.input);
    assert.equal(colorOnly.parts.slope,0);assert.equal(colorOnly.bonus.randomWalkAlignment,d);
    const neither=scoreH1Box({...f.block,direction:-d},f.input);
    assert.equal(neither.parts.randomWalk,d);assert.equal(neither.bonus.randomWalkAlignment,-d);
    assert.equal(neither.rawScore,Object.values(neither.parts).reduce((a,b)=>a+b,0)-d);
  }
});
test('central RW quantiles and missing RW history cannot earn alignment bonus',()=>{
  const f=fixture(),bounds=randomWalkBounds(f.prior,f.sample[0].o,start);
  for(const close of [bounds.p20,(bounds.p20+bounds.p80)/2,bounds.p80]){
    f.sample[3].c=close;const r=scoreH1Box(f.block,f.input);assert.equal(r.parts.randomWalk,0);assert.equal(r.bonus.randomWalkAlignment,0);
  }
  f.input.bars=f.input.bars.slice(1);const r=scoreH1Box(f.block,f.input);assert.equal(r.parts.randomWalk,null);assert.equal(r.bonus.randomWalkAlignment,0);assert.ok(r.missing.includes('RW64'));
});
test('preview never derives the RW color bonus from a forming H1 color',()=>{
  const f=fixture(),preview={...f.block,preview:true};for(const b of f.sample)f.input.bands.set(b.t,{mid:200});
  const input={...f.input,now:start+3*S},a=scoreH1Box(preview,input),b=scoreH1Box({...preview,direction:-1},input);
  assert.equal(a.bonus.randomWalkAlignment,0);assert.equal(a.score,b.score);assert.equal(a.details.randomWalk.alignment.boxEligible,false);
  assert.equal(scoreH1Box(f.block,f.input).bonus.randomWalkAlignment,1);
});
test('v3 ledger retains saturated score and raw bonus, ignores old formula caches',()=>{
  let saved=null;const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value;}},f=fixture(),first=new H1ScoreLedger(storage).get(f.block,f.input);
  assert.equal(first.rawScore,6);assert.equal(first.score,5);assert.deepEqual(new H1ScoreLedger(storage).get(f.block,{...f.input,oi:new Map()}),first);
  const old=JSON.parse(saved);old.version='h1-score-rw64-p62-v1';saved=JSON.stringify(old);
  assert.equal(new H1ScoreLedger(storage).get(f.block,{...f.input,oi:new Map()}).status,'PARTIAL');
});
test('opposing WLR neutralizes P80 and P20 RW points, even when H1 color supports RW',()=>{
  for(const d of [-1,1]){
    const f=fixture(d);f.sample.forEach((b,i)=>f.input.bands.set(b.t,{mid:500-d*i}));
    const r=scoreH1Box(f.block,f.input),a=r.details.randomWalk.alignment;
    assert.equal(r.parts.randomWalk,d);assert.equal(r.parts.slope,-d);assert.equal(r.bonus.randomWalkAlignment,-d);
    assert.equal(r.parts.randomWalk+r.bonus.randomWalkAlignment,0);assert.equal(a.referenceSource,'WLR');assert.equal(a.opposed,true);assert.equal(a.matchedBox,false);
    assert.equal(r.rawScore,r.parts.position+r.parts.slope+r.parts.deltaNF+r.parts.oi);
    assert.equal(scoreH1Box({...f.block,direction:-d},f.input).score,r.score);
    assert.match(scoreTitle(r),/nghịch chiều/);
  }
});
test('only known neutral WLR allows H1 fallback; missing WLR remains unknown',()=>{
  for(const d of [-1,1]){
    const f=fixture(d);for(const b of f.sample)f.input.bands.set(b.t,{mid:200});
    const yes=scoreH1Box(f.block,f.input),no=scoreH1Box({...f.block,direction:-d},f.input),gray=scoreH1Box({...f.block,direction:0},f.input);
    assert.equal(yes.details.randomWalk.alignment.referenceSource,'H1');assert.equal(yes.bonus.randomWalkAlignment,d);
    assert.equal(no.bonus.randomWalkAlignment,-d);assert.equal(gray.bonus.randomWalkAlignment,0);
    const missing=scoreH1Box(f.block,{...f.input,bands:new Map()});assert.equal(missing.parts.slope,null);assert.equal(missing.bonus.randomWalkAlignment,0);assert.ok(missing.missing.includes('WLR'));
  }
});
test('cached records cannot preserve an adjustment that violates WLR priority',()=>{
  let saved=null;const storage={getItem:()=>saved,setItem:(_,s)=>{saved=s;}},f=fixture();
  f.sample.forEach((b,i)=>f.input.bands.set(b.t,{mid:500-i}));
  const r=new H1ScoreLedger(storage).get(f.block,f.input);assert.equal(r.bonus.randomWalkAlignment,-1);
  assert.deepEqual(new H1ScoreLedger(storage).get(f.block,{...f.input,oi:new Map()}),r);
  const corrupt=JSON.parse(saved);const row=corrupt.records[0];row.bonus.randomWalkAlignment=1;row.rawScore+=2;row.score=Math.max(-5,Math.min(5,row.rawScore));saved=JSON.stringify(corrupt);
  assert.equal(new H1ScoreLedger(storage).get(f.block,{...f.input,oi:new Map()}).status,'PARTIAL');
  saved=JSON.stringify({...corrupt,version:'h1-score-rw64-p62-align-v2'});
  assert.equal(new H1ScoreLedger(storage).get(f.block,{...f.input,oi:new Map()}).status,'PARTIAL');
});




