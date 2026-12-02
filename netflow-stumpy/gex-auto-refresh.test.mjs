import test from 'node:test';
import assert from 'node:assert/strict';
import {browserRefreshDue,claimBrowserSlot,GEX_AUTO_SLOT_KEY} from './gex-auto-refresh.mjs';
const now=Date.parse('2026-12-02T16:03:00Z');
test('Fallback waits two minutes for the server, operates only during RTH, and respects visibility/readiness',()=>{
 assert.equal(browserRefreshDue({now,ready:true}).slotKey,'2026-12-02/rth-1100');
 for(const args of [{now:now-120000},{hidden:true},{enabled:false},{ready:false},{now:Date.parse('2026-12-02T14:20:00Z')},{now:Date.parse('2026-12-25T16:03:00Z')}])assert.equal(browserRefreshDue({now,ready:true,...args}),null);
});
test('Completed server/manual attempts, persisted slots and exhausted quota suppress extra requests',()=>{
 const scheduled={slotKey:'2026-12-02/rth-1100',groups:{'5dte':{apiCalled:true}}};
 assert.equal(browserRefreshDue({now,ready:true,collection:{lastScheduled:scheduled}}),null);
 assert.equal(browserRefreshDue({now,ready:true,collection:{lastManual:{finishedAt:'2026-12-02T16:01:00Z',groups:{'5dte':{apiCalled:true}}}}}),null);
 assert.equal(browserRefreshDue({now,ready:true,lastSlot:scheduled.slotKey}),null);
 assert.equal(browserRefreshDue({now,ready:true,usage:[{provider:{day:'2026-12-02',remaining:1}}]}),null);
 assert.ok(browserRefreshDue({now,ready:true,collection:{lastScheduled:{...scheduled,slotKey:'2026-12-02/opening-range'}}}));
 assert.ok(browserRefreshDue({now,ready:true,usage:[{provider:{day:'2026-12-01',remaining:0}}]}));
});
test('Cross-tab lock plus persisted slot allows only one action and does not retry failed slots',async()=>{
 const saved=new Map(),storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
 let held=false,count=0;
 const locks={request:async(name,options,fn)=>{if(held)return fn(null);held=true;try{return await fn({name});}finally{held=false;}}};
 const action=async()=>{count++;await new Promise(setImmediate);};
 await Promise.all([claimBrowserSlot(storage,'today/slot',action,locks),claimBrowserSlot(storage,'today/slot',action,locks)]);
 assert.equal(count,1);assert.equal(saved.get(GEX_AUTO_SLOT_KEY),'today/slot');
 assert.equal(await claimBrowserSlot(storage,'today/slot',action,locks),false);
 assert.equal(await claimBrowserSlot(storage,'next/slot',action,null),false);
 await assert.rejects(claimBrowserSlot(storage,'failed/slot',async()=>{count++;throw Error('network');},locks));
 assert.equal(await claimBrowserSlot(storage,'failed/slot',action,locks),false);assert.equal(count,2);
});
test('Visible web automatically runs the same exposure fetch without clicking; timer repeats do not duplicate',async()=>{
 const {mountTradyticsGex}=await import('./gex-tradytics-ui.mjs');
 const names=['document','localStorage','fetch','setInterval','navigator'],descriptors=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 const nodes=new Map(),saved=new Map();let tick,apiCalls=0;
 const node=()=>({style:{},append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(s){for(const m of s.matchAll(/id="([^"]+)"/g))nodes.set(m[1],node());}});
 const values={document:{hidden:false,createElement:node,getElementById:id=>nodes.get(id)},localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},setInterval:fn=>{tick=fn;return {unref(){}};},navigator:{maxTouchPoints:0,locks:{request:async(n,o,fn)=>fn({name:n})}},fetch:async url=>{
  if(String(url).includes('tradytics-public-config.json'))return {ok:true,json:async()=>({version:1,apiKey:'test-key-public'})};
  if(String(url).startsWith('https://tradytics.com/'))apiCalls++;
  return {ok:false,status:429};
 }};
 for(const name of names)Object.defineProperty(globalThis,name,{configurable:true,writable:true,value:values[name]});
 try{
  const layer=mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},context:()=>({now})});
  for(let i=0;i<12;i++)await new Promise(setImmediate);
  assert.equal(apiCalls,0);tick();for(let i=0;i<15;i++)await new Promise(setImmediate);
  assert.equal(apiCalls,2);assert.match(nodes.get('gex-auto-status').textContent,/Đã tự kiểm tra/);
  tick();for(let i=0;i<5;i++)await new Promise(setImmediate);assert.equal(apiCalls,2);
  const receipt=JSON.parse(saved.get('netflow:gex:collection-status:v1')).lastScheduled;
  assert.equal(receipt.origin,'browser-auto');assert.equal(receipt.slotKey,'2026-12-02/rth-1100');
  assert.notEqual(layer.selection().planStatus.color,'#58dfb0');
 }finally{for(const name of names){if(descriptors[name])Object.defineProperty(globalThis,name,descriptors[name]);else delete globalThis[name];}}
});
