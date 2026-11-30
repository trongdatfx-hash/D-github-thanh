import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeExposure,targetReference,buildTradyticsSnapshot,validateTradyticsSnapshot,shouldReplaceTradytics,calibrateTradyticsSnapshot,selectTradyticsProfile} from './gex-tradytics.mjs';
const t=Date.parse('2026-11-27T23:05:18Z');
const body=()=>({data:{symbol:'SPX',time:new Date(t).toISOString(),date:'2026-11-27',spot:7304.1,greek:'gamma',unit:'usd_per_1pct_move',total:100,levels:{call_wall:7500,put_wall:7150,flip:7385.97},rows:[{strike:7300,call:200,put:-50,net:150},{strike:7350,call:0,put:-50,net:-50}]}});
test('Converts signed dollars to normalized bars and uses source flip',()=>{
  const s=buildTradyticsSnapshot(body(),{price:730,time:t-500},t+1000),valid=validateTradyticsSnapshot(s);
  assert.equal(valid.profile.bins.length,2);assert.equal(valid.profile.bins[0].force,10);assert.equal(valid.profile.bins[1].sign,-1);
  assert.equal(valid.profile.zeroGamma,7385.97);assert.equal(valid.mapping.source,7304.1);assert.equal(valid.mapping.target,730);
  assert.equal(valid.mapping.referenceTime,t);assert.ok(!JSON.stringify(s).includes('apiKey'));
});
test('Rejects missing rows, duplicate strikes, wrong units and incomplete totals',()=>{
  for(const mutate of [d=>d.rows=[],d=>d.rows.push({...d.rows[0]}),d=>d.unit='shares',d=>d.total=10000,d=>d.next_cursor='more']){
    const b=body();mutate(b.data);assert.throws(()=>normalizeExposure(b));
  }
});
test('As-of target uses latest trade before source time, no future or stale substitution',()=>{
  assert.deepEqual(targetReference([{T:t-500,p:'730'},{T:t+1,p:'999'},{T:t-100,p:'731'}],new Date(t).toISOString()),{price:731,time:t-100});
  assert.throws(()=>targetReference([{T:t-60001,p:'730'}],new Date(t).toISOString()));
  assert.throws(()=>buildTradyticsSnapshot(body(),{price:730,time:t+1},t));
});
test('Rejects mutated profile and calibration, keeps newer snapshot',()=>{
  const s=buildTradyticsSnapshot(body(),{price:730,time:t},t+1000);
  assert.throws(()=>validateTradyticsSnapshot({...s,text:'P:7300,10,1'}));
  assert.throws(()=>validateTradyticsSnapshot({...s,mapping:{...s.mapping,source:9999}}));
  assert.equal(shouldReplaceTradytics(s,{...s,snapshotAt:new Date(t-1).toISOString()}),false);
  assert.equal(shouldReplaceTradytics(s,s),false);assert.equal(shouldReplaceTradytics(null,s),true);
});
test('Zero exposure remains valid without fabricating bars or a flip',()=>{
  const b=body();b.data.rows.forEach(r=>Object.assign(r,{call:0,put:0,net:0}));b.data.total=0;b.data.levels.flip=null;
  const s=validateTradyticsSnapshot(buildTradyticsSnapshot(b,{price:730,time:t},t));
  assert.equal(s.profile.zeroGamma,null);assert.ok(s.profile.bins.every(r=>r.force===0&&r.sign===0));
});
test('Server can publish source only, client uses closed M1 and never the live unfinished candle',async()=>{
  const s=validateTradyticsSnapshot(buildTradyticsSnapshot(body(),null,t+1000));assert.equal(s.mapping,null);
  const fetcher=async()=>({ok:true,json:async()=>[[t-78000,0,0,0,'730.93',0,t-18001],[t-18000,0,0,0,'999',0,t+41999]]});
  const mapped=await calibrateTradyticsSnapshot(s,fetcher);
  assert.equal(mapped.mapping.target,730.93);assert.equal(mapped.targetReferenceKind,'m1-close');assert.equal(mapped.mapping.referenceTime,t);
  await assert.rejects(()=>calibrateTradyticsSnapshot(s,async()=>({ok:true,json:async()=>[]})));
});
test('Display range keeps full source totals, normalizes visible strikes and retains source flip',()=>{
  const b=body();b.data.rows.push({strike:12000,call:10000,put:0,net:10000});b.data.total+=10000;
  const s=buildTradyticsSnapshot(b,null,t+1000),before=JSON.stringify(s.rows),p=selectTradyticsProfile(s,3);
  assert.equal(p.bins.length,2);assert.equal(p.bins[0].force,10);assert.equal(p.zeroGamma,s.levels.flip);
  assert.equal(selectTradyticsProfile(s,0).bins.length,3);assert.equal(s.total,10100);assert.equal(JSON.stringify(s.rows),before);
});
