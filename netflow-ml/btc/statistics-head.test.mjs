import test from 'node:test';
import assert from 'node:assert/strict';
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};};
test('resolve immutable statistics revision once for concurrent callers and cache for 2 minutes',async()=>{
 const {resolveStatisticsHead}=await import('./data.mjs?coalescing');const storage=memory();let calls=0;
 const sha='a'.repeat(40),next='b'.repeat(40),fetcher=async()=>{calls++;return {ok:true,json:async()=>({object:{sha:calls===1?sha:next}})};};
 const opts={fetcher,storage,now:1000};assert.deepEqual(await Promise.all([resolveStatisticsHead(opts),resolveStatisticsHead(opts)]),[sha,sha]);assert.equal(calls,1);
 assert.equal(await resolveStatisticsHead({...opts,now:61000}),sha);assert.equal(calls,1);
 assert.equal(await resolveStatisticsHead({...opts,now:121001}),next);assert.equal(calls,2);
});
test('shared saved revision avoids duplicate GitHub API polling across tabs',async()=>{
 const {resolveStatisticsHead}=await import('./data.mjs?stored');const sha='c'.repeat(40),storage=memory();
 storage.setItem('netflow-ml-btc:okx-statistics-head:v1',JSON.stringify({sha,at:5000}));
 assert.equal(await resolveStatisticsHead({storage,now:6000,fetcher:async()=>{throw Error('Should not request');}}),sha);
});
test('rate limits and invalid revisions safely fall back to public branch data',async()=>{
 const a=await import('./data.mjs?rate-limited');assert.equal(await a.resolveStatisticsHead({storage:null,now:1000,fetcher:async()=>({ok:false,status:403})}),'main');
 const b=await import('./data.mjs?invalid');assert.equal(await b.resolveStatisticsHead({storage:null,now:1000,fetcher:async()=>({ok:true,json:async()=>({object:{sha:'../../other'}})})}),'main');
});
