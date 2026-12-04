import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spyBodyDivergences} from '../spy-body-divergence.mjs';
import {mountSpyBodyDivergence} from '../spy-body-divergence-ui.mjs';
import {restoreSetupControls} from '../chart-setup-state.mjs';
const step=900000,start=Date.UTC(2026,10,1);
function fixture(direction='bearish'){
  const bars=Array.from({length:60},(_,i)=>({t:start+i*step,o:100,c:100,h:101,l:99}));
  const body=bars.map(b=>({t:b.t,adjusted:.4}));
  if(direction==='bearish'){bars[20].h=105;bars[40].h=107;body[20].adjusted=.7;body[40].adjusted=.3;}
  else{bars[20].l=95;bars[40].l=93;body[20].adjusted=.1;body[40].adjusted=.5;}
  return {bars,body};
}
for(const direction of ['bullish','bearish']){
  test(direction+': price pivots pair with body SPY V at the exact same candles',()=>{
    const {bars,body}=fixture(direction),{events}=spyBodyDivergences(bars,body);
    assert.equal(events.length,1);assert.equal(events[0].direction,direction);
    assert.equal(events[0].first.t,bars[20].t);assert.equal(events[0].second.t,bars[40].t);
    assert.equal(events[0].confirmedAt,bars[42].t+step);
    assert.equal(events[0].first.strength,body[20].adjusted);
    assert.equal(events[0].second.strength,body[40].adjusted);
    for(let n=1;n<=bars.length;n++){
      const now=bars[n-1].t+step;
      assert.deepEqual(spyBodyDivergences(bars.slice(0,n),body.slice(0,n),{now}).events,events.filter(e=>e.confirmedAt<=now));
    }
    const changed=structuredClone(bars);changed[42].h=200;
    assert.equal(spyBodyDivergences(changed,body,{now:bars[42].t+step-1}).events.length,0);
  });
}
test('no signal for aligned price/strength, missing data, or negligible differences',()=>{
  const {bars,body}=fixture();
  const aligned=structuredClone(body);aligned[40].adjusted=.9;
  assert.equal(spyBodyDivergences(bars,aligned).events.length,0);
  const tiny=structuredClone(body);tiny[40].adjusted=.66;
  assert.equal(spyBodyDivergences(bars,tiny).events.length,0);
  const missing=body.filter((_,i)=>i!==30);
  assert.equal(spyBodyDivergences(bars,missing).events.length,0);
  const gap=bars.filter((_,i)=>i!==30);
  assert.equal(spyBodyDivergences(gap,body).events.length,0);
});
test('future extremes cannot revise a confirmed event',()=>{
  const {bars,body}=fixture(),expected=spyBodyDivergences(bars.slice(0,43),body).events;
  const future=bars.map((b,i)=>i>43?{...b,h:200+i,l:20-i}:b);
  const result=spyBodyDivergences(future,body);
  assert.deepEqual(result.events.filter(e=>e.confirmedAt<=bars[42].t+step),expected);
});
test('UI draws matched lines in the two native panes, toggles and restores',()=>{
  const originalDocument=globalThis.document;
  class Element{constructor(){this.checked=false;this.dataset={};}append(){}setAttribute(){}}
  globalThis.document={createElement:()=>new Element()};
  try{
    const pricePrimitives=[],bodyPrimitives=[],host=new Element();let renders=0;
    const price={attachPrimitive:p=>pricePrimitives.push(p),priceToCoordinate:v=>v};
    let visible,anchorData,anchorOptions;
    const bodySeries={attachPrimitive:p=>bodyPrimitives.push(p),priceToCoordinate:v=>v*100,applyOptions:o=>visible=o.visible};
    const chart={timeScale:()=>({timeToCoordinate:t=>(t-start/1000)/900}),addSeries:(_type,options,pane)=>{assert.equal(pane,1);anchorOptions=options;return bodySeries;}};
    const ui=mountSpyBodyDivergence({chart,L:{LineSeries:'line'},price,writeSeries:(_name,_series,data)=>anchorData=data,controls:new Element(),actions:new Element(),host,requestRender:()=>renders++});
    const {bars,body}=fixture(),context={bars,bodyRows:body,now:Infinity,symbol:'SPYUSDT',interval:'15m',bodyVisible:true};
    ui.update(context);assert.equal(host.dataset.spyBodyDivergences,'1');
    function paint(primitive){const strokes=[],ctx={beginPath(){},rect(){},clip(){},setLineDash(){},moveTo(x,y){strokes.push([x,y]);},lineTo(x,y){strokes.push([x,y]);},stroke(){},arc(){},fill(){}};primitive.paint({context:ctx,mediaSize:{width:100,height:1000}});return strokes;}
    assert.deepEqual(paint(pricePrimitives[0]),[[20,105],[40,107]]);
    assert.deepEqual(paint(bodyPrimitives[0]),[[20,70],[40,30]]);
    assert.equal(anchorOptions.lineVisible,false);assert.equal(visible,true);assert.equal(anchorData.length,body.length);
    ui.button.onclick();ui.update(context);assert.equal(renders,1);assert.equal(host.dataset.spyBodyDivergences,'0');assert.deepEqual(paint(pricePrimitives[0]),[]);
    restoreSetupControls({'spy-body-divergence-toggle':true},['spy-body-divergence-toggle'],()=>ui.input);
    ui.update(context);assert.equal(host.dataset.spyBodyDivergences,'1');
    ui.update({...context,symbol:'QQQUSDT'});assert.equal(host.dataset.spyBodyDivergences,'0');
    ui.update({...context,bodyVisible:false});assert.equal(host.dataset.spyBodyDivergences,'1');
    assert.equal(visible,true);assert.deepEqual(paint(pricePrimitives[0]),[[20,105],[40,107]]);assert.deepEqual(paint(bodyPrimitives[0]),[[20,70],[40,30]]);
    ui.button.onclick();ui.update({...context,bodyVisible:false});assert.equal(visible,false);assert.deepEqual(anchorData,[]);
  }finally{globalThis.document=originalDocument;}
});
