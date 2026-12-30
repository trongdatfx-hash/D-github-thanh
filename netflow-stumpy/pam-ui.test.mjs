import test from 'node:test';
import assert from 'node:assert/strict';
import {pamPlan,pamScore} from './pam-core.mjs';
import {spectrumLayout} from './spectrum-layout.mjs';
import {closeMinute} from './rth-structure.mjs';
import {mountPam} from './pam-ui.mjs';
import {PAM_BACKUP_KEY,makePamBackup} from './pam-backup.mjs';

class Element {
  constructor(tag='div'){this.tag=tag;this.children=new Map();this.events={};this.style={};this.textContent='';this.checked=false;this.disabled=false;this.options=[];this.value='';}
  querySelector(q){if(!this.children.has(q))this.children.set(q,new Element(q));return this.children.get(q);}
  closest(){return this;}
  after(node){this.added=node;}
  append(node){this.appended=node;(this.nodes??=[]).push(node);}
  replaceChildren(...nodes){this.options=nodes;this.value=nodes[0]?.value??'';}
  addEventListener(name,cb){this.events[name]=cb;}
  fire(name){this.events[name]?.({target:this});}
}
const pause=()=>new Promise(r=>setTimeout(r,10));
async function until(predicate,label){
  for(let i=0;i<100;i++){if(predicate())return;await pause();}
  throw Error('Timed out waiting for '+label);
}
function fakeDb(data){
  return {transaction(){
    let stopped=false;
    const tx={objectStore(){return {
      get(key){const req={};queueMicrotask(()=>{req.result=structuredClone(data.get(key));req.onsuccess?.();if(!stopped)queueMicrotask(()=>tx.oncomplete?.());});return req;},
      put(value,key){data.set(key,structuredClone(value));}
    };},abort(){stopped=true;tx.onabort?.();}};
    return tx;
  }};
}
test('PAM restores cached/current/stale saved data without Tradytics, and leaves existing panes intact',async()=>{
  const storage=new Map([['netflow:pam:prefs:v1',JSON.stringify({enabled:true,auto:false})]]);
  const weekly=new Element(),toggles=new Element(),settings=new Element();
  const prior={document:globalThis.document,localStorage:globalThis.localStorage,LightweightCharts:globalThis.LightweightCharts,requestAnimationFrame:globalThis.requestAnimationFrame,addEventListener:globalThis.addEventListener};
  const panes=[];
  function makePane(){return {series:[],factor:1,getSeries(){return this.series;},getStretchFactor(){return this.factor;},setStretchFactor(v){this.factor=v;}};}
  panes.push(makePane(),makePane(),makePane());
  const series=[];
  const chart={panes:()=>panes,addSeries(_kind,_opts,i){if(!panes[i])panes[i]=makePane();const p=panes[i],s={data:[],setData(d){this.data=d;},createPriceLine(){},priceScale(){return {applyOptions(){}};}};p.series.push(s);series.push(s);return s;},
    removeSeries(s){const p=panes.find(p=>p.series.includes(s));p.series=p.series.filter(x=>x!==s);if(panes.length>3&&p.series.length===0)panes.splice(panes.indexOf(p),1);},
    timeScale:()=>({getVisibleRange:()=>null,timeToCoordinate:()=>850})};
  const realNow=Date.now;let clock=Date.parse('2026-12-30T15:06:00Z');Date.now=()=>clock;
  const start=Date.now()-900000,plan=pamPlan(Date.now(),closeMinute);
  const s={version:1,target:plan.target,source:plan.source,availableAt:start,gammaAt:Date.parse(plan.source+'T21:00:00Z'),spot:736,reference:736,offset:0,referenceFallback:false,
    zones:[{low:733,high:735,price:734,volume:1e9,gamma:1e8,mass:.4},{low:737,high:741,price:739,volume:5e9,gamma:4e8,mass:1}],
    flow:{date:plan.source,rows:[{t:start-86400000,value:1e7,cumulative:1e7}],total:1e7,last4:1e7}};
  const oldPlan=pamPlan(Date.now()-7*86400000,closeMinute);
  const staleSnapshot={...s,source:oldPlan.source,target:oldPlan.target,availableAt:start-7*86400000,gammaAt:start-7*86400000,
    flow:{...s.flow,date:oldPlan.source,rows:s.flow.rows.map(r=>({...r,t:r.t-7*86400000}))}};
  const oldEntry=makePamBackup(staleSnapshot,null,start);
  const db=new Map([['netflow:pam:records:v1',{archive:[s]}],[PAM_BACKUP_KEY,{version:1,entries:[oldEntry]}]]);
  let calls=0,primitive,scale=20,allowGamma=false,gammaTime=Date.parse('2026-12-30T15:00:00Z');
  try{
    globalThis.document={createElement:tag=>new Element(tag),getElementById:()=>weekly,querySelector:()=>toggles,hidden:false};
    globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
    globalThis.LightweightCharts={BaselineSeries:'baseline',LineSeries:'line',HistogramSeries:'hist',LineStyle:{Dashed:2}};
    globalThis.requestAnimationFrame=cb=>setTimeout(cb,0);
    globalThis.addEventListener=()=>{};
    const layer=mountPam({chart,price:{attachPrimitive(x){primitive=x;},priceToCoordinate(p){return 200-(p-736)*scale;}},layoutFor:(w,state,pam)=>spectrumLayout(w,500,{weekly:true,pam}),context:()=>({symbol:'SPYUSDT',live:true,bars:[{t:start,c:736}],step:900000}),
      settings,profileStore:async key=>structuredClone(db.get(key)),openProfileDb:async()=>fakeDb(db),request:async(path,params)=>{calls++;if(!allowGamma)throw Error('unexpected API');assert.equal(path,'options/exposure');assert.equal(params.dte,5);assert.equal(params.date,undefined);return {data:{symbol:'SPY',date:plan.target,time:new Date(gammaTime).toISOString(),greek:'gamma',unit:'usd_per_1pct_move',total:500,rows:[{strike:734,net:400},{strike:739,net:100}]}};},
      readUsage:()=>({attempts:0}),cooldown:()=>0,fetchTargetReference:async()=>({price:736}),getKey:async()=>({key:'mock'}),afterAccepted:async()=>{},onUsage:()=>{},canRun:()=>true,batchLock:'mock'});
    await until(()=>panes.length===4&&settings.added?.textContent?.match(/^PAM [+-]?\d+ · /),'initial PAM render');
    assert.equal(panes.length,4);
    const badge=settings.added,expected=pamScore(s,736);
    assert.equal(expected.usable,true);
    assert.match(badge.textContent,/^PAM [+-]?\d+ · /);
    assert.equal(badge.hidden,false);
    assert.match(badge.added.nodes[0].textContent,/↑ PAM trên 739/);
    assert.match(badge.added.nodes[1].textContent,/↓ PAM dưới 734/);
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
      for(const [color,label] of [['#36e3b1','↑ PAM 739'],['#ff6870','↓ PAM 734']]){
        assert.ok(fills.some(x=>x.color===color&&x.w>10&&x.x+x.w<=layout.pam.left-4));
        assert.ok(labels.some(x=>x.label===label&&x.x+x.w<=layout.pam.left-4));
      }
    }
    // Target center beyond zoom range: no fake price band; label at actual edge.
    scale=220;fills.length=labels.length=0;
    primitive.paint({context:ctx,mediaSize:{width:900,height:400}});
    assert.ok(labels.some(x=>x.label==='↑ PAM 739 ↑'&&x.y===2));
    assert.ok(labels.some(x=>x.label==='↓ PAM 734 ↓'&&x.y===383));
    assert.equal(fills.some(x=>x.color==='#36e3b1'||x.color==='#ff6870'),false);
    scale=20;
    const panel=settings.querySelector('.dex-panel').appended;
    assert.match(panel.querySelector('[data-pam-status]').textContent,/Nguồn/);
    panel.querySelector('[data-pam-fetch]').fire('click');await until(()=>/không gọi API lại/.test(panel.querySelector('[data-pam-status]').textContent),'cached load');
    assert.equal(calls,0);assert.match(panel.querySelector('[data-pam-status]').textContent,/không gọi API lại/);
    const save=panel.querySelector('[data-pam-save-source]'),select=panel.querySelector('[data-pam-saved]'),
      restore=panel.querySelector('[data-pam-restore-source]'),current=panel.querySelector('[data-pam-return-live]'),
      storageStatus=panel.querySelector('[data-pam-backup-status]');
    await until(()=>!save.disabled&&select.options.length>0,'backup menu');
    assert.equal(save.disabled,false);
    save.fire('click');await until(()=>/Đã lưu nguồn.*0 API/.test(storageStatus.textContent),'source saved');
    assert.equal(db.get(PAM_BACKUP_KEY).entries.length,2);
    assert.match(storageStatus.textContent,/Đã lưu nguồn.*0 API/);
    assert.equal(select.value,s.target);
    restore.fire('click');await until(()=>/ĐANG XEM BẢN LƯU/.test(storageStatus.textContent),'current backup loaded');
    assert.match(storageStatus.textContent,/ĐANG XEM BẢN LƯU/);
    assert.match(badge.textContent,/^PAM [+-]?\d+ · /);
    assert.equal(panel.querySelector('[data-pam-fetch]').disabled,true);
    select.value=staleSnapshot.target;restore.fire('click');await until(()=>badge.textContent==='PAM CŨ · '+staleSnapshot.source,'stale backup label');
    assert.equal(badge.textContent,'PAM CŨ · '+staleSnapshot.source);
    assert.match(badge.added.nodes[0].textContent,/—/);assert.match(badge.added.nodes[1].textContent,/—/);
    fills.length=labels.length=0;
    primitive.paint({context:ctx,mediaSize:{width:900,height:400}});
    assert.ok(labels.some(x=>x.label===badge.textContent));
    assert.equal(fills.filter(x=>x.color==='rgba(155,131,213,.75)').length,2);
    assert.equal(fills.some(x=>x.color==='#36e3b1'||x.color==='#ff6870'),false);
    assert.equal(calls,0);current.fire('click');await until(()=>/^PAM [+-]?\d+ · /.test(badge.textContent),'live PAM restored');
    assert.match(badge.textContent,/^PAM [+-]?\d+ · /);
    assert.equal(panel.querySelector('[data-pam-fetch]').disabled,false);
    const toggle=weekly.added.querySelector('input');toggle.checked=false;toggle.fire('change');await until(()=>panes.length===3&&badge.hidden,'PAM off');
    assert.equal(panes.length,3);assert.equal(badge.hidden,true);assert.equal(badge.added.hidden,true);
    toggle.checked=true;toggle.fire('change');await until(()=>panes.length===4&&!badge.hidden,'PAM on');
    assert.equal(panes.length,4);assert.equal(calls,0);assert.equal(badge.hidden,false);
    assert.equal(layer.autoEnabled(),false);
    // At 10:06 ET the automatic intraday slot claims exactly one GEX, never live NDF.
    allowGamma=true;const auto=panel.querySelector('[data-pam-auto]');auto.checked=true;auto.fire('change');
    await until(()=>db.get('netflow:pam:records:v1').liveArchive?.length===1&&badge.added.nodes[2].textContent.includes('22:00'),'live GEX auto');
    assert.equal(calls,1);assert.match(badge.added.nodes[2].textContent,/NDF T-1/);
    assert.equal(db.get('netflow:pam:records:v1').archive[0].gammaAt,s.gammaAt);
    assert.equal(db.get('netflow:pam:records:v1').liveArchive[0].gammaDate,plan.target);
    clock+=16000;layer.tick();await pause();assert.equal(calls,1);
    // Explicit manual update uses only GEX; saving retains live GEX date and prior flow.
    clock=Date.parse('2026-12-30T15:30:00Z');gammaTime=clock-60000;
    const liveButton=panel.querySelector('[data-pam-live-gamma]');assert.equal(liveButton.disabled,false);
    liveButton.fire('click');await until(()=>db.get('netflow:pam:records:v1').liveArchive?.length===2&&!liveButton.disabled,'manual GEX');
    assert.equal(calls,2);
    save.fire('click');await until(()=>db.get(PAM_BACKUP_KEY).entries.find(e=>e.target===plan.target)?.snapshot.gammaAt===gammaTime,'saved live GEX');
    const saved=db.get(PAM_BACKUP_KEY).entries.find(e=>e.target===plan.target);
    assert.equal(saved.parts.gamma.date,plan.target);assert.equal(saved.parts.flow.date,plan.source);
    // A stale intraday response never overwrites the accepted snapshot.
    clock+=60000;gammaTime=Date.parse(plan.source+'T21:00:00Z');
    liveButton.fire('click');await until(()=>/giữ snapshot/.test(panel.querySelector('[data-pam-status]').textContent),'stale response');
    assert.equal(calls,3);assert.equal(db.get('netflow:pam:records:v1').liveArchive.length,2);
  }finally{Date.now=realNow;for(const [key,value] of Object.entries(prior)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
