import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exposureQuery,exposureLabel,selectedAutoSymbols,readGammaSnapshot,EXPOSURE_MODES} from '../exposure-pair.mjs';
import {dexAutoSession,claimDexAttempt,dexLinePoints} from '../dex-0dte.mjs';
import {weeklyExpiry} from '../weekly-expiry.mjs';

const day='2026-12-29',now=Date.parse('2026-12-29T15:36:00Z');
const session={day,live:true};
const expiry='2026-12-31'; // New Year's Day is closed
test('SPX and SPY use the same exact weekly expiry and DEX cannot be requested',()=>{
  assert.equal(weeklyExpiry(day),expiry);
  for(const symbol of ['SPX','SPY']){
    assert.deepEqual(exposureQuery('gex',symbol,session),{symbol,greek:'gamma',expiry,by:'strike'});
    assert.deepEqual(exposureQuery('gex',symbol,{day,live:false}),{symbol,greek:'gamma',expiry,by:'strike',date:day});
  }
  assert.deepEqual(EXPOSURE_MODES,['gex']);
  assert.throws(()=>exposureQuery('dex','SPX',session));
  assert.equal(exposureLabel('gex'),'GEX tuần');
});
test('20 scheduled slots for two symbols reserve at most 40 calls per day',()=>{
  const slots=Array.from({length:1440},(_,i)=>dexAutoSession(Date.parse(day+'T05:00:00Z')+i*60000)).filter(Boolean);
  let ledger;
  for(const slot of slots)for(const symbol of selectedAutoSymbols('both')){
    ledger=claimDexAttempt(ledger,slot,symbol);assert.ok(ledger);
  }
  assert.equal(ledger.claims.length,40);
});
const gamma=(symbol='SPX')=>({data:{symbol,greek:'gamma',unit:'usd_per_1pct_move',expiry,date:day,
  time:day+'T15:35:00Z',spot:symbol==='SPX'?7350:735,total:1500,
  rows:[{strike:symbol==='SPX'?7300:730,expiry,call:1000,put:-1500,net:-500},
        {strike:symbol==='SPX'?7350:735,expiry,call:3000,put:-1000,net:2000}]}});
test('weekly gamma validates expiry and preserves signed strike mapping',()=>{
  for(const symbol of ['SPX','SPY']){
    const result=readGammaSnapshot(gamma(symbol),symbol,expiry,now);
    assert.equal(result.expiry,expiry);
    assert.deepEqual(dexLinePoints({...result,reference:735},5).map(r=>r.delta),[-.25,1]);
  }
  for(const edit of [
    b=>{b.data.greek='delta';},b=>{b.data.expiry='2027-01-08';},
    b=>{b.data.rows[0].expiry='2027-01-08';},b=>{b.data.total=5000;},
    b=>{b.data.next_cursor='more';}
  ]){
    const body=gamma();edit(body);assert.throws(()=>readGammaSnapshot(body,'SPX',expiry,now));
  }
});
test('active page only offers gamma calls on its timer and manual button',()=>{
  const src=readFileSync(new URL('../dex-0dte-ui.mjs',import.meta.url),'utf8');
  assert.match(src,/void run\(mode,session\)/);
  assert.match(src,/mode='gex'/);
  assert.doesNotMatch(src,/request\('options\/exposure',[\s\S]*greek:'delta'/);
  assert.match(src,/DEX is disabled/);
});
