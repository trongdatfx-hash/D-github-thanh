import test from 'node:test';
import assert from 'node:assert/strict';
import {pamPlan,pamScore} from './pam-core.mjs';
import {spectrumLayout} from './spectrum-layout.mjs';
import {closeMinute} from './rth-structure.mjs';
import {mountPam} from './pam-ui.mjs';

class Element {
  constructor(tag='div'){this.tag=tag;this.children=new Map();this.events={};this.style={};this.textContent='';this.checked=false;this.disabled=false;}
  querySelector(q){if(!this.children.has(q))this.children.set(q,new Element(q));return this.children.get(q);}
  closest(){return this;}
  after(node){this.added=node;}
  append(node){this.appended=node;}
  addEventListener(name,cb){this.events[name]=cb;}
  fire(name){this.events[name]?.({target:this});}
}
const pause=()=>new Promise(r=>setTimeout(r,20));
test('PAM loads cached snapshot without Tradytics, mounts and removes a fourth pane, leaves existing three intact',async()=>{
  const storage=new Map([['netflow:pam:prefs:v1',JSON.stringify({enabled:true,auto:false})]]);
  const weekly=new Element(),toggles=new Element(),settings=new Element();
  const prior={document:globalThis.document,localStorage:globalThis.localStorage,LightweightCharts:globalThis.LightweightCharts,requestAnimationFrame:globalThis.requestAnimationFrame,addEventListener:globalThis.addEventListener};
  const panes=[];
  function makePane(){return {series:[],factor:1,getSeries(){return this.series;},getStretchFactor(){return this.factor;},setStretchFactor(v){this.factor=v;}};}
  panes.push(makePane(),makePane(),makePane());
  const series=[];
  const chart={panes:()=>panes,addSeries(_kind,_opts,i){if(!panes[i])panes[i]=makePane();const p=panes[i],s={data:[],setData(d){this.data=d;},createPriceLine(){},priceScale(){return {applyOptions(){}};}};p.series.push(s);series.push(s);return s;},
    removeSeries(s){const p=panes.find(p=>p.series.includes(s));p.series=p.series.filter(x=>x!==s);if(panes.length>3&&p.series.length===0)panes.splice(panes.indexOf(p),1);},
    timeScale:()=>({getVisibleRange:()=>null,timeToCoordinate:()=>10})};
  const start=Date.now()-900000,plan=pamPlan(Date.now(),closeMinute);
  const s={version:1,target:plan.target,source:plan.source,availableAt:start,gammaAt:start,spot:736,reference:736,offset:0,referenceFallback:false,
    zones:[{low:733,high:735,price:734,volume:1e9,gamma:1e8,mass:.4},{low:737,high:741,price:739,volume:5e9,gamma:4e8,mass:1}],
    flow:{date:plan.source,rows:[{t:start-86400000,value:1e7,cumulative:1e7}],total:1e7,last4:1e7}};
  let calls=0,primitive;
  try{
    globalThis.document={createElement:tag=>new Element(tag),getElementById:()=>weekly,querySelector:()=>toggles,hidden:false};
    globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
    globalThis.LightweightCharts={BaselineSeries:'baseline',LineSeries:'line',HistogramSeries:'hist',LineStyle:{Dashed:2}};
    globalThis.requestAnimationFrame=cb=>setTimeout(cb,0);
    globalThis.addEventListener=()=>{};
    const layer=mountPam({chart,price:{attachPrimitive(x){primitive=x;},priceToCoordinate(p){return 200-(p-736)*20;}},layoutFor:(w,state,pam)=>spectrumLayout(w,500,{weekly:true,pam}),context:()=>({symbol:'SPYUSDT',live:true,bars:[{t:start,c:736}],step:900000}),
      settings,profileStore:async()=>({archive:[s]}),openProfileDb:async()=>{throw Error('must not write');},request:async()=>{calls++;throw Error('unexpected API');},
      readUsage:()=>({attempts:0}),cooldown:()=>0,fetchTargetReference:async()=>({price:736}),getKey:async()=>({key:'mock'}),afterAccepted:async()=>{},onUsage:()=>{},canRun:()=>true,batchLock:'mock'});
    await pause();
    assert.equal(panes.length,4);
    const badge=settings.added,expected=pamScore(s,736);
    assert.equal(expected.usable,true);
    assert.match(badge.textContent,/^PAM [+-]?\d+ · /);
    assert.equal(badge.hidden,false);
    const fills=[],labels=[],ctx={fillStyle:'',fillRect(x,y,w,h){fills.push({x,y,w,h,color:this.fillStyle});},fillText(label,x,y,w){labels.push({label,x,y,w});},measureText(s){return {width:s.length*6};},beginPath(){},rect(){},clip(){},moveTo(){},lineTo(){},stroke(){},setLineDash(){},save(){},restore(){}};
    for(const width of [260,900]){
      fills.length=labels.length=0;
      const layout=spectrumLayout(width,500,{weekly:true,pam:true});
      primitive.paint({context:ctx,mediaSize:{width,height:400}});
      const purple=fills.filter(x=>x.color==='rgba(155,131,213,.75)');
      assert.equal(purple.length,2);
      assert.ok(purple.every(x=>x.x>=layout.pam.left&&x.x+x.w<=layout.pam.right));
      assert.ok(labels.some(x=>x.label===badge.textContent&&x.x>=layout.pam.left&&x.x+x.w<=layout.pam.right));
      assert.ok(layout.pam.right<layout.centers[0]-layout.half-2);
    }
    const panel=settings.querySelector('.dex-panel').appended;
    assert.match(panel.querySelector('[data-pam-status]').textContent,/Nguồn/);
    panel.querySelector('[data-pam-fetch]').fire('click');await pause();
    assert.equal(calls,0);assert.match(panel.querySelector('[data-pam-status]').textContent,/không gọi API lại/);
    const toggle=weekly.added.querySelector('input');toggle.checked=false;toggle.fire('change');await pause();
    assert.equal(panes.length,3);assert.equal(badge.hidden,true);
    toggle.checked=true;toggle.fire('change');await pause();
    assert.equal(panes.length,4);assert.equal(calls,0);assert.equal(badge.hidden,false);
    assert.equal(layer.autoEnabled(),false);
  }finally{for(const [key,value] of Object.entries(prior)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
