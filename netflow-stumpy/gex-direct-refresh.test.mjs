import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchDirectTradytics,loadPublicTradyticsKey} from './gex-direct-refresh.mjs';
const now=Date.parse('2026-12-02T15:00:00Z'),source=now-60000;
const exposure=greek=>({data:{symbol:'SPX',greek,unit:greek==='gamma'?'usd_per_1pct_move':'shares',date:'2026-12-02',time:new Date(source).toISOString(),spot:7400,total:150,levels:{flip:7380},rows:[{strike:7400,call:200,put:-50,net:150}]}});
function mock({gammaStatus=200,deltaStatus=200,malformed=false,calibration=true}={}){
 const calls=[];
 return {calls,fetcher:async(url,options)=>{
  calls.push({url,options});
  if(String(url).includes('tradytics-public-config.json'))return {ok:true,json:async()=>({version:1,apiKey:'test-key-public'})};
  if(String(url).startsWith('https://tradytics.com/')){
   const greek=new URL(url).searchParams.get('greek'),status=greek==='gamma'?gammaStatus:deltaStatus;
   return {ok:status===200,status,json:async()=>malformed?{data:{}}:exposure(greek)};
  }
  if(String(url).includes('binance'))return {ok:calibration,json:async()=>[[source-120000,0,0,0,'740',0,source-18001]]};
  throw Error('Unexpected fetch');
 }};
}
test('One click calls gamma and delta 5DTE directly and uses only source-time calibration',async()=>{
 const m=mock(),result=await fetchDirectTradytics({fetcher:m.fetcher,now});
 assert.equal(result['5dte'].outcome,'updated');assert.equal(result.dex5dte.outcome,'updated');
 assert.equal(result['5dte'].snapshot.mapping.target,740);assert.equal(result['5dte'].sourceAt,new Date(source).toISOString());
 const api=m.calls.filter(c=>c.url.startsWith('https://tradytics.com/'));assert.equal(api.length,2);
 for(const {url,options}of api){const u=new URL(url);assert.equal(u.searchParams.get('dte'),'5');assert.equal(u.searchParams.get('apiKey'),'test-key-public');assert.equal(options.credentials,'omit');}
 assert.equal(m.calls.some(c=>c.url.includes('/dispatches')),false);
 assert.equal(m.calls.some(c=>c.url.includes('binance')&&c.url.includes('test-key-public')),false);
});
test('Same or older source does not overwrite a newer calibrated snapshot',async()=>{
 const m=mock(),current={snapshotAt:new Date(now).toISOString(),mapping:{target:741},dte:5,group:'5dte'};
 const r=await fetchDirectTradytics({fetcher:m.fetcher,currentGex:current,currentDex:current,now});
 assert.equal(r['5dte'].outcome,'unchanged');assert.equal(r['5dte'].snapshot,current);assert.equal(r.dex5dte.snapshot,current);
 assert.equal(m.calls.filter(c=>c.url.includes('binance')).length,0);
});
test('A gamma rate limit preserves GEX while independent DEX can succeed; error never contains key',async()=>{
 const m=mock({gammaStatus:429}),r=await fetchDirectTradytics({fetcher:m.fetcher,now});
 assert.equal(r['5dte'].outcome,'error');assert.match(r['5dte'].error,/429/);assert.equal(r.dex5dte.outcome,'updated');
 assert.equal(JSON.stringify(r).includes('test-key-public'),false);
});
test('Malformed data and failed calibration never return a replacement snapshot',async()=>{
 for(const options of [{malformed:true},{calibration:false}]){
  const m=mock(options),r=await fetchDirectTradytics({fetcher:m.fetcher,now});
  for(const value of Object.values(r)){assert.equal(value.outcome,'error');assert.equal(value.snapshot,undefined);}
 }
});
test('Missing public key stops before exposure calls; GitHub contents wrapper decodes correctly',async()=>{
 let exposureCalls=0;
 await assert.rejects(fetchDirectTradytics({fetcher:async url=>{if(String(url).includes('/exposure'))exposureCalls++;return {ok:false};},now}),/cấu hình/);
 assert.equal(exposureCalls,0);
 const key=await loadPublicTradyticsKey(async()=>({ok:true,json:async()=>({content:Buffer.from(JSON.stringify({version:1,apiKey:'test-key-public'})).toString('base64')})}));
 assert.equal(key,'test-key-public');
});

test('Quota observer receives every exposure response even if decoding or calibration fails; key loading is excluded',async()=>{
 for(const options of [{},{malformed:true},{gammaStatus:429},{calibration:false}]){
  const m=mock(options),seen=[];await fetchDirectTradytics({fetcher:m.fetcher,now,onApiResponse:r=>seen.push(r)});
  assert.equal(seen.length,2);assert.equal(seen.filter(r=>r.ok).length,options.gammaStatus===429?1:2);
 }
 let count=0;await assert.rejects(fetchDirectTradytics({fetcher:async()=>({ok:false}),now,onApiResponse:()=>count++}));assert.equal(count,0);
});
