import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
import {buildTradyticsSnapshot,TRADYTICS_CACHE_KEY} from './gex-tradytics.mjs';
import {fetchPublishedExposure} from './exposure-published.mjs';

test('PC with newer private cache and phone with no cache converge after explicit shared reload',async()=>{
 const published=JSON.parse(await readFile(new URL('./data/gex-tradytics.json',import.meta.url)));
 const time=Date.parse(published.snapshotAt);
 const shared=buildTradyticsSnapshot({data:{...published,time:published.snapshotAt,greek:'gamma'}},{price:740,time:time-1000},time+1000,{dte:5,group:'5dte'});
 const newer=buildTradyticsSnapshot({data:{...published,time:new Date(time+60000).toISOString(),greek:'gamma'}},{price:741,time:time+59000},time+61000,{dte:5,group:'5dte'});
 const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,setInterval:globalThis.setInterval};
 const results=[];
 try{
  for(const local of [newer,null]){
   const nodes=new Map(),storage=new Map(local?[[TRADYTICS_CACHE_KEY,JSON.stringify(local)]]:[]);
   globalThis.document={hidden:true,createElement:()=>({append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(html){for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}}),getElementById:id=>nodes.get(id)};
   globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
   globalThis.setInterval=()=>({unref(){}});
   globalThis.fetch=async url=>({ok:true,json:async()=>{if(url.includes('/gex-tradytics.json'))return shared;throw Error('unavailable');}});
   const layer=mountTradyticsGex({panel:{prepend(){}},onChange(){},onDisplayChange(){},show(){}});
   nodes.get('gex-tradytics-refresh').onclick();
   for(let i=0;i<30;i++)await new Promise(resolve=>setImmediate(resolve));
   assert.equal(nodes.get('gex-tradytics-refresh').disabled,false);
   assert.equal(layer.selection().snapshot.revision,shared.revision);
   assert.deepEqual(layer.selection().snapshot.mapping.target,740);
   assert.strictEqual(layer.selection().snapshot,layer.selection().snapshot);
   assert.equal(JSON.parse(storage.get(TRADYTICS_CACHE_KEY)).revision,shared.revision);
   results.push(layer.selection().snapshot);
  }
  assert.deepEqual(results[0],results[1]);
 }finally{Object.assign(globalThis,original);}
});

test('Each published fallback gets a fresh signal and cache-busted URL',async()=>{
 const calls=[];
 const value=await fetchPublishedExposure('gex-tradytics.json',v=>v,async(url,options)=>{
  calls.push({url,options});if(calls.length===1)throw Error('network');return {ok:true,json:async()=>({version:1})};
 });
 assert.equal(value.version,1);assert.equal(calls.length,2);
 assert.notEqual(calls[0].options.signal,calls[1].options.signal);
 for(const c of calls){assert.match(c.url,/[?&]t=\d+/);assert.equal(c.options.cache,'no-store');}
});
