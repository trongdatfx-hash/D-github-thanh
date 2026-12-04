import {test} from 'node:test';
import assert from 'node:assert/strict';
import {shapeWlrBands,priorBandAtr,wlrBandPlotData} from '../wlr-band-shape.mjs';
import {mountWlrBandShape} from '../wlr-band-shape-ui.mjs';
import {restoreSetupControls} from '../chart-setup-state.mjs';
const step=900000,start=Date.UTC(2026,10,1);
const data=n=>Array.from({length:n},(_,i)=>{const center=100+Math.sin(i/9)*3+i*.02,width=2+Math.cos(i/13)*1.5;return {t:start+i*step,mid:center,upper:center+width,lower:center-width,slope:Math.cos(i/9)};});
const atrByTime=new Map(data(300).map(r=>[r.t,1]));
const run=(bands,mode,now=Infinity)=>shapeWlrBands(bands,{mode,step,atrByTime,now});

for(const mode of ['segments','zigzag']){
  test(mode+': confirmed geometry is identical for every historical prefix',()=>{
    const bands=data(220),all=run(bands,mode);assert.ok(all.segments.length>5);
    for(let n=5;n<=bands.length;n++){
      const now=bands[n-1].t+step,prefix=run(bands.slice(0,n),mode,now);
      assert.deepEqual(prefix.segments,all.segments.filter(s=>s.confirmedAt<=now));
      for(const seg of prefix.segments){
        assert.ok(seg.confirmedAt>=seg.to+step);
        for(const row of prefix.rows.filter(r=>r.t>=seg.from&&r.t<=seg.to)){
          const full=all.rows.find(r=>r.t===row.t);
          assert.equal(row.upper,full.upper);assert.equal(row.lower,full.lower);
        }
      }
    }
  });
  test(mode+': both rails remain ordered, source untouched, only tail can move',()=>{
    const bands=data(150),copy=structuredClone(bands),result=run(bands,mode);
    assert.deepEqual(bands,copy);
    for(const row of result.rows){
      if(row.upper!==null)assert.ok(row.upper>=row.lower);
      if(row.previewUpper!==null)assert.ok(row.previewUpper>=row.previewLower);
    }
    assert.ok(result.rows.at(-1).previewUpper!==null);
    const before=run(bands.slice(0,-1),mode),liveNow=bands.at(-1).t+step-1;
    const changed=structuredClone(bands);changed.at(-1).upper+=100;changed.at(-1).lower+=90;
    assert.deepEqual(run(changed,mode,liveNow).segments,before.segments);
  });
  test(mode+': no segment crosses gaps or unavailable bands',()=>{
    const bands=data(150);bands[45].upper=null;bands.splice(85,4);
    const result=run(bands,mode);
    for(const s of result.segments){
      assert.ok(!(s.from<bands[45].t&&s.to>bands[45].t));
      assert.ok(!(s.from<bands[85].t&&s.to>=bands[85].t));
    }
    const plotted=wlrBandPlotData(result.rows,'upper',{step});
    assert.deepEqual(plotted.find(r=>r.time===(bands[84].t+step)/1000),{time:(bands[84].t+step)/1000});
  });
}
test('a straight channel needs very few vertices and preserves its exact line',()=>{
  const bands=data(80).map((r,i)=>({...r,upper:110+i*.1,lower:100+i*.05}));
  for(const mode of ['segments','zigzag']){
    const result=run(bands,mode);assert.equal(result.segments.length,0);
    for(let i=0;i<bands.length;i++)assert.ok(Math.abs(result.rows[i].previewUpper-bands[i].upper)<1e-10);
  }
});
test('original mode preserves band values and suppresses preview',()=>{
  const bands=data(20);bands[0].upper=null;
  const result=run(bands,'original');assert.deepEqual(result.segments,[]);
  assert.deepEqual(result.rows.map(({previewUpper,previewLower,...r})=>r),bands);
  assert.ok(wlrBandPlotData(result.rows,'upper',{step,preview:true}).every(r=>!('value' in r)));
});
test('ATR excludes current candle and resets at a missing candle',()=>{
  const bars=data(25).map(r=>({t:r.t,h:101,l:99,c:100}));
  const atr=priorBandAtr(bars,step);bars[14].h=500;
  assert.equal(atr.get(bars[13].t),null);assert.equal(atr.get(bars[14].t),2);
  const after=priorBandAtr(bars,step);assert.equal(after.get(bars[14].t),2);assert.ok(after.get(bars[15].t)>2);
  bars[16].t+=step/2;assert.equal(priorBandAtr(bars,step).get(bars[16].t),null);
});
test('selector survives independent storage and full Save setup restoration',()=>{
  const nodes=new Map(),values=new Map();let changes=0;
  class Element{
    constructor(tag){this.tag=tag;this.value='';this.options=tag==='select'?[]:undefined;}
    setAttribute(){} closest(){return {after(){}};}
    append(...children){if(this.options)this.options.push(...children);}
  }
  nodes.set('price-bands',new Element('input'));
  const document={createElement:tag=>new Element(tag),getElementById:id=>nodes.get(id)};
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const first=mountWlrBandShape({document,storage,onChange:()=>changes++});
  assert.equal(first.select.value,'segments');first.select.value='zigzag';first.select.onchange();assert.equal(changes,1);
  const next=mountWlrBandShape({document,storage,onChange(){}});next.restore(null);assert.equal(next.select.value,'zigzag');
  restoreSetupControls({'wlr-band-shape':'original'},['wlr-band-shape'],()=>next.select);
  next.restore({savedAt:Date.now()+1000});assert.equal(next.select.value,'original');
  restoreSetupControls({'wlr-band-shape':'bogus'},['wlr-band-shape'],()=>next.select);assert.equal(next.select.value,'original');
});
