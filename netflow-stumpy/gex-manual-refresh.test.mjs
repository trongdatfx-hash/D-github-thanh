import test from 'node:test';
import assert from 'node:assert/strict';
import {requestManualGex,manualReceipt} from './gex-manual-refresh.mjs';
const time=Date.parse('2026-12-01T16:00:00Z');
const receipt=(outcome='updated')=>({mode:'manual',startedAt:new Date(time+1000).toISOString(),finishedAt:new Date(time+2000).toISOString(),outcome,groups:{'5dte':{outcome},dex5dte:{outcome:'updated'}}});
test('Manual action bypasses scheduling with reason manual and waits for a real receipt',async()=>{
 let clock=time,calls=0,reads=0;const states=[];
 const result=await requestManualGex({token:'test-only',now:()=>clock,sleep:async ms=>{clock+=ms;},
 fetcher:async(url,options)=>{calls++;assert.match(url,/dispatches$/);assert.equal(JSON.parse(options.body).inputs.reason,'manual');return {ok:true};},
 readStatus:async()=>{reads++;return reads===1?{lastScheduled:receipt()}:{lastManual:receipt()};},onState:s=>states.push(s)});
 assert.equal(calls,1);assert.equal(reads,2);assert.equal(result.outcome,'updated');assert.deepEqual(states,['sending','queued','updated']);
});
test('Missing token and rejected dispatch never poll or report success',async()=>{
 let calls=0;
 const empty=await requestManualGex({token:'',fetcher:async()=>calls++});
 assert.equal(empty.outcome,'missing-token');assert.equal(calls,0);
 const bad=await requestManualGex({token:'test',fetcher:async()=>({ok:false,status:403}),readStatus:async()=>{throw Error('must not poll')}});
 assert.equal(bad.outcome,'dispatch-error');assert.equal(bad.status,403);
});
test('Old manual and conditional receipts do not complete a fresh request',()=>{
 assert.equal(manualReceipt({lastManual:{...receipt(),startedAt:new Date(time-60000).toISOString()}},time),null);
 assert.equal(manualReceipt({lastManual:{...receipt(),mode:'condition'}},time),null);
});
test('No newer source is reported as unchanged, and timeout never redispatches',async()=>{
 for(const outcome of ['unchanged','waiting','error']){
  let clock=time;
  const r=await requestManualGex({token:'test',now:()=>clock,sleep:async ms=>clock+=ms,fetcher:async()=>({ok:true}),readStatus:async()=>({lastManual:receipt(outcome)})});
  assert.equal(r.outcome,outcome);
 }
 let clock=time,calls=0;
 const r=await requestManualGex({token:'test',timeoutMs:30000,now:()=>clock,sleep:async ms=>clock+=ms,fetcher:async()=>{calls++;return {ok:true};},readStatus:async()=>({})});
 assert.equal(r.outcome,'timeout');assert.equal(calls,1);
});
