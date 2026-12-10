import test from 'node:test';
import assert from 'node:assert/strict';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
import {buildTradyticsSnapshot,gexCacheKey} from './gex-tradytics.mjs';
import {buildDexSnapshot,DEX_CACHE_KEY} from './dex-tradytics.mjs';

const sourceAt='2026-12-02T16:00:21.000Z',time=Date.parse(sourceAt),now=time+160000;
const gexBody={data:{symbol:'SPX',time:sourceAt,date:'2026-12-02',spot:7400,greek:'gamma',unit:'usd_per_1pct_move',total:100,levels:{flip:7390},rows:[{strike:7400,call:150,put:-50,net:100}]}};
const dexBody={data:{...gexBody.data,greek:'delta',unit:'shares'}};
const snapshot=(body,target,at,greek)=>greek==='gamma'
  ?buildTradyticsSnapshot(body,{price:target,time:at-1000},at+1000,{dte:5,group:'5dte'})
  :buildDexSnapshot(body,{price:target,time:at-1000},at+1000);
const desktopGex=snapshot(gexBody,739,time,'gamma'),desktopDex=snapshot(dexBody,739,time,'delta');
const remoteGex=snapshot({...gexBody,data:{...gexBody.data,time:new Date(time+60000).toISOString()}},740,time+60000,'gamma');
const remoteDex=snapshot({...dexBody,data:{...dexBody.data,time:new Date(time+60000).toISOString()}},740,time+60000,'delta');
const status={version:1,updatedAt:sourceAt};
const flush=async()=>{for(let i=0;i<35;i++)await new Promise(setImmediate);};
const response=data=>({ok:true,json:async()=>structuredClone(data)});
const encodeGex=value=>{const {profile,...persist}=value;return JSON.stringify(persist);};

async function openDevice(saved){
  const names=['document','localStorage','fetch','setInterval','addEventListener'];
  const original=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
  const nodes=new Map(),events=new Map(),writes=[],markup=[];let tick;
  const node=()=>({style:{},append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(html){markup.push(html);for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],node());}});
  const add=(name,fn)=>{const list=events.get(name)??[];list.push(fn);events.set(name,list);};
  const document={hidden:false,createElement:node,getElementById:id=>nodes.get(id),addEventListener:add};
  const localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>{saved.set(k,v);writes.push(k);}};
  const fetch=async url=>{
    if(url.includes('/gex-tradytics.json'))return response(remoteGex);
    if(url.includes('/dex-tradytics.json'))return response(remoteDex);
    if(url.includes('/gex-collection-status.json'))return response(status);
    if(String(url).startsWith('https://tradytics.com/'))throw Error('unexpected direct provider request');
    return {ok:false,status:404};
  };
  for(const n of names)Object.defineProperty(globalThis,n,{configurable:true,writable:true,value:{document,localStorage,fetch,setInterval:fn=>{tick=fn;return {unref(){}};},addEventListener:add}[n]});
  try{
    const layer=mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},onDisplayChange(){},context:()=>({now})});
    await flush();
    return {layer,nodes,saved,writes,markup,tick:()=>tick(),restore:()=>{for(const n of names){if(original[n])Object.defineProperty(globalThis,n,original[n]);else delete globalThis[n];}}};
  }catch(error){for(const n of names){if(original[n])Object.defineProperty(globalThis,n,original[n]);else delete globalThis[n];}throw error;}
}

test('Desktop and phone display newer published GEX/DEX while device saves remain explicit',async()=>{
  const desktop=new Map([[gexCacheKey('5dte'),encodeGex(desktopGex)],[DEX_CACHE_KEY,JSON.stringify(desktopDex)]]);
  const phone=new Map();
  const pc=await openDevice(desktop);
  try{
    assert.equal(pc.layer.selection().snapshot.mapping.target,740);
    assert.equal(pc.layer.selection().dex.mapping.target,740);
    assert.equal(JSON.parse(desktop.get(gexCacheKey('5dte'))).mapping.target,739);
    assert.equal(JSON.parse(desktop.get(DEX_CACHE_KEY)).mapping.target,739);
    assert.equal(pc.nodes.get('gex-device-save').disabled,false);
    assert.equal(pc.nodes.get('dex-device-save').disabled,false);
    assert.match(pc.markup.join(''),/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
    assert.equal((pc.markup.join('').match(/min-height:44px/g)??[]).length,2);
    await pc.nodes.get('gex-device-save').onclick();
    assert.match(pc.nodes.get('gex-device-save-status').textContent,/Đã lưu GEX/);
    assert.equal(pc.nodes.get('dex-device-save-status').textContent,'');
    await pc.nodes.get('dex-device-save').onclick();
    assert.match(pc.nodes.get('dex-device-save-status').textContent,/Đã lưu DEX/);
    assert.deepEqual(pc.writes.filter(k=>k===gexCacheKey('5dte')||k===DEX_CACHE_KEY).sort(),[DEX_CACHE_KEY,gexCacheKey('5dte')].sort());
  }finally{pc.restore();}

  const mobile=await openDevice(phone);
  try{
    assert.equal(mobile.layer.selection().snapshot.mapping.target,740);
    assert.equal(mobile.layer.selection().dex.mapping.target,740);
    assert.equal((mobile.markup.join('').match(/min-height:44px/g)??[]).length,2);
    await mobile.nodes.get('gex-device-save').onclick();await mobile.nodes.get('dex-device-save').onclick();
    assert.equal(JSON.parse(phone.get(gexCacheKey('5dte'))).mapping.target,740);
    assert.equal(JSON.parse(phone.get(DEX_CACHE_KEY)).mapping.target,740);
    assert.equal(JSON.parse(desktop.get(gexCacheKey('5dte'))).mapping.target,740);
    assert.equal(JSON.parse(desktop.get(DEX_CACHE_KEY)).mapping.target,740);
  }finally{mobile.restore();}

  const reloadedPc=await openDevice(desktop);
  try{assert.equal(reloadedPc.layer.selection().snapshot.mapping.target,740);assert.equal(reloadedPc.layer.selection().dex.mapping.target,740);}
  finally{reloadedPc.restore();}
});

test('The mobile resume timer never calls the direct Tradytics fallback automatically',async()=>{
  const device=await openDevice(new Map());
  try{
    assert.equal(device.nodes.has('gex-auto-refresh'),false);
    assert.equal(device.nodes.has('gex-auto-status'),false);
    device.tick();await flush();
    assert.equal(device.nodes.get('gex-device-save').disabled,false);
    assert.equal(device.nodes.get('dex-device-save').disabled,false);
  }finally{device.restore();}
});
