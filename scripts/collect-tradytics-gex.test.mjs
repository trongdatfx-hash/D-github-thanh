import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runGexCollection} from './collect-tradytics-gex.mjs';
import {buildTradyticsSnapshot,eowDte} from '../netflow-stumpy/gex-tradytics.mjs';
const time=Date.parse('2026-12-01T15:00:00Z');
function fixture({old=true,source='2026-11-30T23:05:18Z',env={},fail=false}={}){
 const t=Date.parse(source),date=source.slice(0,10);
 const body={data:{symbol:'SPX',time:source,date,spot:7345.91,greek:'gamma',unit:'usd_per_1pct_move',total:100,rows:[{strike:7350,call:150,put:-50,net:100}],levels:{flip:7204.74}}};
 const files=new Map(),calls=[];
 if(old)for(const group of ['5dte','eow'])files.set(group==='eow'?'gex-tradytics-eow.json':'gex-tradytics.json',JSON.stringify(buildTradyticsSnapshot(body,null,time,{group,dte:group==='eow'?eowDte(date):5})));
 const name=p=>new URL(p).pathname.split('/').at(-1);
 return {files,calls,options:{now:time,env:{TRADYTICS_API_KEY:'test-secret-never-publish',...env},read:async p=>{if(!files.has(name(p)))throw Error('missing');return files.get(name(p));},write:async(p,s)=>files.set(name(p),s),ensureDir:async()=>{},fetcher:async url=>{
   const u=new URL(url);calls.push(u.hostname);
   if(fail)return {ok:false,status:429};
   return {ok:true,json:async()=>u.hostname==='tradytics.com'?(u.searchParams.get('greek')==='delta'?{data:{...body.data,greek:'delta',unit:'shares'}}:body):[{T:t,p:'734.59'}]};
 }}};
}
test('Successful API checks without new source persist a receipt and preserve both profiles',async()=>{
 const f=fixture(),before=f.files.get('gex-tradytics.json'),r=await runGexCollection(f.options);
 assert.equal(r.outcome,'updated');assert.equal(f.calls.length,2);
 assert.equal(f.files.get('gex-tradytics.json'),before);
 const status=JSON.parse(f.files.get('gex-collection-status.json'));
 assert.equal(status.lastManual.groups['5dte'].sourceAt,'2026-11-30T23:05:18.000Z');
 assert.equal(status.lastManual.groups.eow,undefined);
 assert.equal(status.lastManual.groups.dex5dte.outcome,'updated');
 assert.equal(JSON.parse(f.files.get('dex-tradytics.json')).unit,'shares');
 const oldDex=f.files.get('dex-tradytics.json');
 assert.equal((await runGexCollection(f.options)).outcome,'unchanged');
 assert.equal(f.files.get('dex-tradytics.json'),oldDex);
 assert.ok(!JSON.stringify(status).includes('test-secret'));
});
test('A conditional run records updated GEX for both groups',async()=>{
 const f=fixture({old:false,source:'2026-12-01T15:00:00Z',env:{GEX_TRIGGER:'sl-break'}});
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'updated');assert.equal(r.mode,'condition');
 assert.equal(r.groups.dex5dte.outcome,'updated');
 assert.equal(JSON.parse(f.files.get('gex-collection-status.json')).lastConditional.groups.dex5dte.outcome,'updated');
 assert.equal(JSON.parse(f.files.get('gex-tradytics.json')).snapshotAt,'2026-12-01T15:00:00.000Z');
});
test('Rate-limit failures are published as errors and never change the GEX profile',async()=>{
 const f=fixture({fail:true}),before=f.files.get('gex-tradytics.json');
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'error');assert.equal(r.groups['5dte'].error,'HTTP 429');
 assert.equal(f.files.get('gex-tradytics.json'),before);
 assert.equal(JSON.parse(f.files.get('gex-collection-status.json')).lastManual.outcome,'error');
});
test('Non-trading-day heartbeats skip without API calls or unnecessary publication',async()=>{
 const f=fixture({env:{GEX_SCHEDULE:'1 22,23 * * 0-4'}});
 f.options.now=Date.parse('2026-12-05T15:00:00Z');
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'skipped');assert.equal(f.calls.length,0);
 assert.equal(f.files.has('gex-collection-status.json'),false);
});
test('Delayed scheduled collection calls both groups once and persists deduplication across runs',async()=>{
 const f=fixture({old:false,source:'2026-12-01T15:00:00Z',env:{GEX_SCHEDULE:'active-market-check'}});
 f.options.now=Date.parse('2026-12-01T15:22:00Z');
 const first=await runGexCollection(f.options);
 assert.equal(first.outcome,'updated');assert.equal(first.slot,'rth-1020');
 const count=f.calls.filter(h=>h==='tradytics.com').length;
 assert.equal(count,2);
 const second=await runGexCollection(f.options);
 assert.equal(second.outcome,'skipped');
 assert.equal(f.calls.filter(h=>h==='tradytics.com').length,count);
 assert.equal(JSON.parse(f.files.get('gex-collection-status.json')).lastScheduled.slotKey,'2026-12-01/rth-1020');
});
test('A failed scheduled API attempt is recorded and does not loop on every heartbeat',async()=>{
 const f=fixture({fail:true,env:{GEX_SCHEDULE:'active-market-check'}});
 assert.equal((await runGexCollection(f.options)).outcome,'error');
 assert.equal((await runGexCollection(f.options)).outcome,'skipped');
 assert.equal(f.calls.length,2);
});
test('RTH runs receiving the previous session wait instead of reporting updated',async()=>{
 const f=fixture({env:{GEX_TRIGGER:'market-event'}});
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'waiting');assert.equal(f.calls.length,2);
 assert.equal(r.groups['5dte'].outcome,'waiting');assert.equal(r.groups.eow,undefined);
});


test('All collection modes stop EOW requests and leave the legacy EOW file untouched',async()=>{
 for(const env of [{},{GEX_TRIGGER:'sl-break'},{GEX_SCHEDULE:'active-market-check'}]){
  const f=fixture({env,source:'2026-12-01T15:00:00Z'});
  const old=f.files.get('gex-tradytics-eow.json'),requests=[],fetcher=f.options.fetcher;
  f.options.fetcher=async url=>{if(new URL(url).hostname==='tradytics.com')requests.push(new URL(url));return fetcher(url);};
  await runGexCollection(f.options);
  assert.equal(requests.length,2);
  assert.deepEqual(requests.map(u=>u.searchParams.get('greek')).sort(),['delta','gamma']);
  assert.ok(requests.every(u=>u.searchParams.get('dte')==='5'));
  assert.equal(f.files.get('gex-tradytics-eow.json'),old);
 }
});


test('Quota headers persist account usage, count only exposure HTTP200s, and survive duplicate heartbeats',async()=>{
 const f=fixture({old:false,source:'2026-12-01T15:00:00Z',env:{GEX_SCHEDULE:'active-market-check'}}),base=f.options.fetcher;let remaining=40;
 f.options.fetcher=async url=>{const r=await base(url);if(new URL(url).hostname==='tradytics.com')r.headers=new Headers({'X-RateLimit-Limit-Day':'50','X-RateLimit-Remaining-Day':String(--remaining)});return r;};
 await runGexCollection(f.options);const first=JSON.parse(f.files.get('gex-collection-status.json')).apiUsage;
 assert.equal(first.requests,2);assert.equal(first.answered,2);assert.equal(first.provider.used,12);
 await runGexCollection(f.options);assert.deepEqual(JSON.parse(f.files.get('gex-collection-status.json')).apiUsage,first);
 const fail=fixture({fail:true});await runGexCollection(fail.options);const errors=JSON.parse(fail.files.get('gex-collection-status.json')).apiUsage;
 assert.equal(errors.answered,0);assert.equal(errors.failed,2);
});
