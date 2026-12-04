import test from 'node:test';
import assert from 'node:assert/strict';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
import {buildTradyticsSnapshot,TRADYTICS_CACHE_KEY} from './gex-tradytics.mjs';
import {buildDexSnapshot} from './dex-tradytics.mjs';
import {GEX_AUTO_KEY} from './gex-auto-refresh.mjs';

const sourceAt='2026-12-02T16:00:21.000Z',time=Date.parse(sourceAt),now=time+160000;
const body={data:{symbol:'SPX',time:sourceAt,date:'2026-12-02',spot:7400,greek:'gamma',unit:'usd_per_1pct_move',total:100,levels:{flip:7390},rows:[{strike:7400,call:150,put:-50,net:100}]}};
const gex=buildTradyticsSnapshot(body,{price:740,time:time-1000},time+1000,{dte:5,group:'5dte'});
const dex=buildDexSnapshot({data:{...body.data,greek:'delta',unit:'shares'}},{price:740,time:time-1000},time+1000);
const receipt={mode:'schedule',slot:'rth-1100',slotKey:'2026-12-02/rth-1100',outcome:'updated',finishedAt:sourceAt,groups:{'5dte':{apiCalled:true,outcome:'updated',sourceAt}}};
const status={version:1,updatedAt:sourceAt,lastScheduled:receipt,lastAttempt:receipt};
const flush=async()=>{for(let i=0;i<40;i++)await new Promise(setImmediate);};
const response=data=>({ok:true,json:async()=>structuredClone(data)});

async function page(options,run){
 const names=['document','localStorage','fetch','navigator','setInterval','addEventListener'];
 const originals=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 const nodes=new Map(),saved=new Map(options.saved??[]),events=new Map();let tick,redraws=0;
 const add=(name,fn)=>{const list=events.get(name)??[];list.push(fn);events.set(name,list);};
 const node=()=>({style:{},append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(html){for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],node());}});
 const doc={hidden:options.hidden??false,createElement:node,getElementById:id=>nodes.get(id),addEventListener:add};
 const values={document:doc,localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},fetch:options.fetcher,navigator:{maxTouchPoints:5,locks:{request:async(n,o,fn)=>fn({name:n})}},setInterval:fn=>{tick=fn;return {unref(){}};},addEventListener:add};
 for(const n of names)Object.defineProperty(globalThis,n,{configurable:true,writable:true,value:values[n]});
 try{
  const layer=mountTradyticsGex({panel:{prepend(){}},show(){},context:()=>({now}),onChange:()=>redraws++,onDisplayChange:()=>redraws++});
  await run({layer,nodes,saved,doc,tick:()=>tick(),emit:name=>{for(const fn of events.get(name)??[])fn();},redraws:()=>redraws});
 }finally{for(const n of names){if(originals[n])Object.defineProperty(globalThis,n,originals[n]);else delete globalThis[n];}}
}

test('Touchscreen gets the scheduled fallback by default, with one GEX/DEX request pair per slot',async()=>{
 let calls=0;
 await page({fetcher:async url=>{
  if(url.includes('tradytics-public-config'))return response({version:1,apiKey:'test-key-public'});
  if(url.startsWith('https://tradytics.com/'))calls++;
  return {ok:false,status:429};
 }},async p=>{
  assert.equal(p.nodes.get('gex-auto-refresh').checked,true);
  await flush();p.tick();await flush();assert.equal(calls,2);
  p.tick();p.emit('focus');p.emit('pageshow');await flush();
  assert.equal(calls,2);
 });
});

test('Returning from phone lock screen immediately adopts a published update inside the polling cooldown',async()=>{
 let latest=gex,providerCalls=0;
 const newer=buildTradyticsSnapshot({data:{...body.data,time:new Date(time+60000).toISOString()}},{price:741,time:time+59000},time+61000,{dte:5,group:'5dte'});
 await page({fetcher:async url=>{
  if(url.startsWith('https://tradytics.com/'))providerCalls++;
  if(url.includes('/gex-tradytics.json'))return response(latest);
  if(url.includes('/dex-tradytics.json'))return response(dex);
  return response(status);
 }},async p=>{
  await flush();assert.equal(p.layer.selection().snapshot.snapshotAt,gex.snapshotAt);
  p.doc.hidden=true;latest=newer;p.tick();await flush();
  assert.equal(p.layer.selection().snapshot.snapshotAt,gex.snapshotAt);
  p.doc.hidden=false;p.emit('visibilitychange');p.emit('pageshow');await flush();
  assert.equal(p.layer.selection().snapshot.snapshotAt,newer.snapshotAt);
  assert.equal(JSON.parse(p.saved.get(TRADYTICS_CACHE_KEY)).mapping.target,741);
  assert.equal(providerCalls,0);assert.ok(p.redraws()>0);
 });
});

test('Resume downloads the in-flight server receipt before deciding whether to spend provider quota',async()=>{
 let release,providerCalls=0;
 const held=new Promise(resolve=>{release=resolve;});
 await page({hidden:true,fetcher:async url=>{
  if(url.startsWith('https://tradytics.com/'))providerCalls++;
  if(url.includes('/gex-collection-status.json')){await held;return response(status);}
  if(url.includes('/gex-tradytics.json'))return response(gex);
  if(url.includes('/dex-tradytics.json'))return response(dex);
  return {ok:false,status:404};
 }},async p=>{
  p.doc.hidden=false;p.emit('online');await flush();
  assert.equal(providerCalls,0);release();await flush();
  assert.equal(providerCalls,0);assert.equal(p.layer.selection().snapshot.revision,gex.revision);
 });
});

test('Explicitly disabled fallback is respected on phone; shared data still synchronizes on resume',async()=>{
 let providerCalls=0;
 await page({hidden:true,saved:[[GEX_AUTO_KEY,'false']],fetcher:async url=>{
  if(url.startsWith('https://tradytics.com/'))providerCalls++;
  if(url.includes('/gex-tradytics.json'))return response(gex);
  if(url.includes('/dex-tradytics.json'))return response(dex);
  return response(status);
 }},async p=>{
  assert.equal(p.nodes.get('gex-auto-refresh').checked,false);
  p.doc.hidden=false;p.emit('online');await flush();
  assert.equal(p.layer.selection().snapshot.revision,gex.revision);assert.equal(providerCalls,0);
 });
});

test('Equal source timestamp replaces private PC calibration with shared calibration automatically',async()=>{
 const direct={...gex,mapping:{...gex.mapping,target:740.04},viewerOrigin:'direct'};
 await page({saved:[[TRADYTICS_CACHE_KEY,JSON.stringify(direct)]],fetcher:async url=>{
  if(url.includes('/gex-tradytics.json'))return response(gex);
  if(url.includes('/dex-tradytics.json'))return response(dex);
  return response(status);
 }},async p=>{
  await flush();assert.equal(p.layer.selection().snapshot.mapping.target,740);
  assert.equal(p.layer.selection().snapshot.viewerOrigin,'shared');
 });
});
