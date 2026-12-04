import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountGex} from './gex-ui.mjs';
import {buildTradyticsSnapshot,TRADYTICS_CACHE_KEY} from './gex-tradytics.mjs';
import {buildDexSnapshot,DEX_CACHE_KEY} from './dex-tradytics.mjs';
test('Automatic 5DTE UI removes manual import/source switch and saves visibility and profile line',()=>{
 const nodes=new Map(),htmls=[];
 class Element{
  constructor(){this.style={};this.value='';this.checked=false;this.textContent='';}
  set innerHTML(html){htmls.push(html);for(const match of html.matchAll(/id="([^"]+)"/g))nodes.set(match[1],new Element());}
  querySelector(selector){if(selector.startsWith('#'))return nodes.get(selector.slice(1));if(selector==='input')return nodes.get('gex-spectrum-toggle');return new Element();}
  append(){} prepend(){} after(){} closest(){return new Element();}
  addEventListener(name,fn){this['on'+name]=fn;}
 }
 const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 globalThis.addEventListener=()=>{};
 const storage=new Map([['netflow:gex:tradytics:enabled','false'],['netflow:gex:v1','{"text":"old manual data","enabled":false}']]);
 const t=Date.parse('2026-11-27T23:05:18Z');
 const body={data:{symbol:'SPX',time:new Date(t).toISOString(),date:'2026-11-27',spot:7304.1,greek:'gamma',unit:'usd_per_1pct_move',total:100,levels:{flip:7385.97},rows:[{strike:7300,call:150,put:-50,net:100}]}};
 storage.set(TRADYTICS_CACHE_KEY,JSON.stringify(buildTradyticsSnapshot(body,{price:730.93,time:t},t+1000,{dte:5})));
 storage.set(DEX_CACHE_KEY,JSON.stringify(buildDexSnapshot({data:{...body.data,greek:'delta',unit:'shares'}},{price:730.93,time:t},t+1000)));
 globalThis.document={hidden:true,createElement:()=>new Element(),getElementById:id=>nodes.get(id),querySelector:()=>new Element()};
 globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
 let fetches=0,primitive,redraws=0;
 globalThis.fetch=async()=>{fetches++;throw Error('offline');};
 const mount=()=>{nodes.set('cvd-spectrum-toggle',new Element());return mountGex({chart:{timeScale:()=>({timeToCoordinate:()=>100})},price:{attachPrimitive:p=>{primitive=p;p.attached({requestUpdate:()=>redraws++});},priceToCoordinate:v=>v},context:()=>({symbol:'SPYUSDT',anchor:t})});};
 try{
  let layer=mount();
  assert.equal(nodes.get('gex-last-updated').textContent,'Cập nhật GEX gần nhất: 06:05:18 28/11/2026 (giờ Việt Nam)');
  for(const id of ['gex-file','gex-data','gex-load','gex-map-mode','gex-github-token','gex-cloud-save','gex-tradytics-auto'])assert.equal(nodes.has(id),false,id);
  assert.equal(htmls.some(h=>h.includes('Dùng GEX Tradytics tự động')),false);
  assert.equal(nodes.get('gex-spectrum-toggle').checked,true);
  assert.equal(nodes.get('gex-dots-toggle').checked,true);
  assert.equal(nodes.get('dex-line-toggle').checked,true);
  nodes.get('dex-line-toggle').checked=false;nodes.get('dex-line-toggle').onchange();
  assert.equal(layer.saveSetup().dexLineEnabled,false);
  nodes.get('gex-dots-toggle').checked=false;nodes.get('gex-dots-toggle').onchange();
  assert.equal(layer.saveSetup().dotsEnabled,false);
  nodes.get('gex-line-toggle').checked=true;nodes.get('gex-line-toggle').onchange();
  assert.equal(layer.saveSetup().lineEnabled,true);
  nodes.get('gex-panel-toggle').checked=false;nodes.get('gex-panel-toggle').onchange();
  assert.equal(layer.saveSetup().enabled,false);
  layer=mount();assert.equal(nodes.get('gex-dots-toggle').checked,false);assert.equal(nodes.get('gex-line-toggle').checked,true);assert.equal(nodes.get('gex-spectrum-toggle').checked,false);
  assert.equal(nodes.get('dex-line-toggle').checked,false);
  nodes.get('dex-line-toggle').checked=true;nodes.get('dex-line-toggle').onchange();
  nodes.get('gex-panel-toggle').checked=true;nodes.get('gex-panel-toggle').onchange();
  const text=[];const ctx=new Proxy({measureText:()=>({width:100}),fillText:label=>text.push(label)},{get:(o,k)=>o[k]??(()=>{})});
  primitive.paint({context:ctx,mediaSize:{width:900,height:1000}});
  assert.ok(text.includes('GEX 5DTE'));assert.ok(text.includes('Call'));assert.ok(text.includes('Put'));
  assert.ok(text.includes('DEX 5DTE'));assert.ok(text.includes('UΔ · thế năng'));
  nodes.get('gex-panel-toggle').checked=false;nodes.get('gex-panel-toggle').onchange();text.length=0;primitive.paint({context:ctx,mediaSize:{width:390,height:1000}});
  assert.ok(text.includes('DEX 5DTE'));assert.ok(text.includes('UΔ · thế năng'));assert.ok(!text.includes('GEX 5DTE'));
  nodes.get('dex-spectrum-toggle').checked=false;nodes.get('dex-spectrum-toggle').onchange();
  assert.equal(layer.saveSetup().dexEnabled,false);
  layer=mount();assert.equal(nodes.get('dex-spectrum-toggle').checked,false);
  assert.equal(fetches,0);assert.ok(redraws>0);
  assert.equal(storage.get('netflow:gex:v1'),'{"text":"old manual data","enabled":false}');
 }finally{Object.assign(globalThis,original);}
});




