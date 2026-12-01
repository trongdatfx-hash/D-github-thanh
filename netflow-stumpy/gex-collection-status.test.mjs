import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordCollection,collectionStatusLines,fetchCollectionStatus} from './gex-collection-status.mjs';
const receipt=(mode,outcome,extra={})=>({mode,slot:mode==='schedule'?'pre-open':mode==='condition'?'sl-break':'manual',startedAt:'2026-12-01T13:00:00Z',finishedAt:'2026-12-01T13:00:10Z',outcome,groups:{'5dte':{outcome},eow:{outcome}},...extra});
test('Scheduled, conditional and manual receipts stay separate; skipped runs cannot erase a completed check',()=>{
 let s=recordCollection(null,receipt('schedule','unchanged'));
 s=recordCollection(s,receipt('condition','updated'));
 s=recordCollection(s,receipt('schedule','skipped',{groups:{}}));
 assert.equal(s.lastScheduled.outcome,'unchanged');assert.equal(s.lastConditional.outcome,'updated');
 const lines=collectionStatusLines(s);
 assert.match(lines[0],/20:00:10 01\/12\/2026/);assert.match(lines[0],/nguồn chưa có bản mới/);
 assert.match(lines[1],/Đã cập nhật GEX mới/);assert.match(lines.at(-1),/Bỏ qua/);
});
test('Each selected expiry group displays its own result including partial failures',()=>{
 const s=recordCollection(null,receipt('manual','error',{groups:{'5dte':{outcome:'updated'},eow:{outcome:'error',error:'HTTP 429'}}}));
 assert.match(collectionStatusLines(s,'5dte')[2],/Đã cập nhật GEX mới/);
 assert.match(collectionStatusLines(s,'eow')[2],/thất bại.*HTTP 429/);
});
test('Status fetch falls back to the deployed file if GitHub is unavailable',async()=>{
 const s=recordCollection(null,receipt('manual','unchanged'));let calls=0;
 assert.deepEqual(await fetchCollectionStatus(async()=>++calls===1?{ok:false,status:503}:{ok:true,json:async()=>s}),s);
 assert.equal(calls,2);
});
test('Malformed status must not become a successful check',async()=>{
 await assert.rejects(fetchCollectionStatus(async()=>({ok:true,json:async()=>({version:1,updatedAt:'invalid'})})));
});

test('UI shows server check results independently of snapshot download failures and uses selected group',async()=>{
 const {mountTradyticsGex}=await import('./gex-tradytics-ui.mjs');
 const nodes=new Map();
 class Element{
   constructor(){this.style={};this.value='';this.textContent='';}
   set innerHTML(s){for(const m of s.matchAll(/id="([^"]+)"/g))nodes.set(m[1],new Element());}
   querySelector(s){return nodes.get(s.slice(1));}
   prepend(){} append(){}
 }
 const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 const s=recordCollection(null,receipt('schedule','error',{groups:{'5dte':{outcome:'unchanged'},eow:{outcome:'error',error:'HTTP 429'}}}));
 const saved=new Map();
 globalThis.document={hidden:false,createElement:()=>new Element(),getElementById:id=>nodes.get(id)};
 globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
 globalThis.addEventListener=()=>{};
 globalThis.fetch=async url=>String(url).includes('gex-collection-status.json')?{ok:true,json:async()=>s}:{ok:false,status:503};
 try{
   mountTradyticsGex({panel:new Element(),onChange:()=>{},show:()=>{}});
   for(let i=0;i<5;i++)await new Promise(setImmediate);
   assert.equal(nodes.get('gex-tradytics-refresh').disabled,false);
   assert.match(nodes.get('gex-collection-status').textContent,/nguồn chưa có bản mới/);
   assert.match(nodes.get('gex-collection-status').textContent,/chưa kết nối GitHub/);
   assert.match(nodes.get('gex-last-updated').textContent,/Chưa có dữ liệu/);
   nodes.get('gex-tradytics-group').value='eow';nodes.get('gex-tradytics-group').onchange();
   for(let i=0;i<5;i++)await new Promise(setImmediate);
   assert.match(nodes.get('gex-collection-status').textContent,/thất bại.*HTTP 429/);
 }finally{Object.assign(globalThis,original);}
});
