import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,collectionSlot} from './collect-spx-gex.mjs';
import {fromTradytics,fromTradytics0dte} from '../netflow-stumpy/gex-pair-data.mjs';

const now=Date.parse('2026-12-18T15:32:00Z');
const body=()=>({data:{symbol:'SPY',greek:'gamma',unit:'usd_per_1pct_move',
  time:'2026-12-18T15:30:00Z',date:'2026-12-18',spot:7100,total:5,
  rows:[{strike:7100,call:8,put:-3,net:5}]}});
test('slots follow New York time and skip weekends',()=>{
  assert.equal(collectionSlot(now),'2026-12-18/626');
  assert.equal(collectionSlot(Date.parse('2026-12-19T15:32:00Z')),null);
  assert.equal(collectionSlot(Date.parse('2026-12-18T22:00:00Z')),null);
});
test('validates totals and rejects incomplete data',()=>{
  assert.equal(fromTradytics(body(),5,now).dte,5);
  const bad=body();bad.data.total=500;
  assert.throws(()=>fromTradytics(bad,5,now));
  bad.data.next_cursor='next';assert.throws(()=>fromTradytics(bad,5,now));
});
test('accepts the separate 0DTE strike view',()=>{
  const s=fromTradytics0dte({data:{symbol:'SPX',spot:7100,time:'2026-12-18T15:30:00Z',
    strikes:[{strike:7100,net:5,call:8,put:-3}]}},now);
  assert.equal(s.dte,0);
  assert.equal(s.rows[0].net,5);
});
test('publishes both scopes and retains old data on failure',async()=>{
  const files=new Map();
  const options={now,key:'test-key',read:async p=>{if(!files.has(String(p)))throw Error();return files.get(String(p));},
    write:async(p,v)=>files.set(String(p),v),ensure:async()=>{},
    fetcher:async url=>({ok:true,json:async()=>url.includes('/0dte')
      ?{data:{...body().data,symbol:'SPX'}}:body()})};
  const report=await collect(options);
  assert.equal(report.complete,true);
  assert.equal(report.results[5].state,'updated');
  assert.equal(report.results[0].state,'updated');
  assert.equal((await collect(options)).skipped,true);
  const old=[...files.entries()].filter(([k])=>k.endsWith('dte.json'));
  const failed=await collect({...options,manual:true,fetcher:async()=>({ok:false,status:429})});
  assert.equal(failed.complete,false);
  for(const [k,v] of old)assert.equal(files.get(k),v);
});
