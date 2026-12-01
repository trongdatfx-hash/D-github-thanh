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
   return {ok:true,json:async()=>u.hostname==='tradytics.com'?body:[{T:t,p:'734.59'}]};
 }}};
}
test('Successful API checks without new source persist a receipt and preserve both profiles',async()=>{
 const f=fixture(),before=f.files.get('gex-tradytics.json'),r=await runGexCollection(f.options);
 assert.equal(r.outcome,'unchanged');assert.equal(f.calls.length,2);
 assert.equal(f.files.get('gex-tradytics.json'),before);
 const status=JSON.parse(f.files.get('gex-collection-status.json'));
 assert.equal(status.lastManual.groups['5dte'].sourceAt,'2026-11-30T23:05:18.000Z');
 assert.equal(status.lastManual.groups.eow.outcome,'unchanged');
 assert.ok(!JSON.stringify(status).includes('test-secret'));
});
test('A conditional run records updated GEX for both groups',async()=>{
 const f=fixture({old:false,source:'2026-12-01T15:00:00Z',env:{GEX_TRIGGER:'sl-break'}});
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'updated');assert.equal(r.mode,'condition');
 assert.equal(JSON.parse(f.files.get('gex-collection-status.json')).lastConditional.groups.eow.outcome,'updated');
 assert.equal(JSON.parse(f.files.get('gex-tradytics.json')).snapshotAt,'2026-12-01T15:00:00.000Z');
});
test('Rate-limit failures are published as errors and never change the GEX profile',async()=>{
 const f=fixture({fail:true}),before=f.files.get('gex-tradytics.json');
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'error');assert.equal(r.groups['5dte'].error,'HTTP 429');
 assert.equal(f.files.get('gex-tradytics.json'),before);
 assert.equal(JSON.parse(f.files.get('gex-collection-status.json')).lastManual.outcome,'error');
});
test('Out-of-window scheduled runs publish skipped without pretending API success',async()=>{
 const f=fixture({env:{GEX_SCHEDULE:'1 22,23 * * 0-4'}});
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'skipped');assert.equal(f.calls.length,0);
 const s=JSON.parse(f.files.get('gex-collection-status.json'));
 assert.equal(s.lastScheduled,undefined);assert.equal(s.lastAttempt.outcome,'skipped');
});
test('RTH runs receiving the previous session wait instead of reporting updated',async()=>{
 const f=fixture({env:{GEX_TRIGGER:'market-event'}});
 const r=await runGexCollection(f.options);
 assert.equal(r.outcome,'waiting');assert.equal(f.calls.length,1);
 assert.equal(r.groups['5dte'].outcome,'waiting');assert.equal(r.groups.eow.apiCalled,false);
});
