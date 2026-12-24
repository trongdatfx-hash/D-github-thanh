import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exposureQuery,exposureLabel,exposureUnit,selectedAutoSymbols,readGammaSnapshot} from '../exposure-pair.mjs';
import {dexAutoSession,claimDexAttempt,dexLinePoints} from '../dex-0dte.mjs';
const day='2026-12-22',now=Date.parse(day+'T15:36:00Z');
const session={day,live:true};
test('GEX 5DTE SPX/SPY uses gamma with dte 5 and no exact expiry',()=>{
  for(const symbol of ['SPX','SPY']){
    assert.deepEqual(exposureQuery('gex',symbol,session),{symbol,greek:'gamma',dte:5,by:'strike'});
    assert.deepEqual(exposureQuery('dex',symbol,session),{symbol,greek:'delta',dte:0,by:'strike',expiry:day});
    assert.deepEqual(exposureQuery('gex',symbol,{day,live:false}),{symbol,greek:'gamma',dte:5,by:'strike',date:day});
  }
  assert.throws(()=>exposureQuery('invalid','SPX',session));
  assert.equal(exposureLabel('gex'),'GEX 5DTE');
  assert.equal(exposureUnit('gex'),'USD/1%');
  assert.equal(exposureUnit('dex'),'cp EQ');
});
test('selection respects existing 20 slots and quotas: both, single, off',()=>{
  const slots=Array.from({length:1440},(_,i)=>dexAutoSession(Date.parse(day+'T05:00:00Z')+i*60000)).filter(Boolean);
  for(const [choice,count] of [['both',40],['SPX',20],['SPY',20],['off',0]]){
    let ledger;
    for(const slot of slots)for(const symbol of selectedAutoSymbols(choice)){
      ledger=claimDexAttempt(ledger,slot,symbol);
      assert.ok(ledger);
    }
    assert.equal(ledger?.claims.length??0,count);
  }
});
const gamma=(symbol='SPX')=>({data:{symbol,greek:'gamma',unit:'usd_per_1pct_move',dte:5,date:day,
  time:day+'T15:35:00Z',spot:symbol==='SPX'?7350:735,total:1500,
  rows:[{strike:symbol==='SPX'?7300:730,call:1000,put:-1500,net:-500},{strike:symbol==='SPX'?7350:735,call:3000,put:-1000,net:2000}]}});
test('gamma data stays independent and maps both sources onto chart price',()=>{
  for(const symbol of ['SPX','SPY']){
    const result=readGammaSnapshot(gamma(symbol),symbol,now);
    assert.equal(result.greek,'gamma');
    assert.equal(result.dte,5);
    assert.equal(result.unit,'usd_per_1pct_move');
    assert.deepEqual(dexLinePoints({...result,reference:735},5).map(r=>r.delta),[-.25,1]);
  }
});
test('reject wrong Greek, horizon, unit, partial pages, wrong symbol and total',()=>{
  for(const override of [{greek:'delta'},{dte:0},{unit:'shares'},{next_cursor:'more'},{symbol:'SPY'},{total:5000}]){
    const body=gamma();Object.assign(body.data,override);
    assert.throws(()=>readGammaSnapshot(body,'SPX',now));
  }
});
test('actual UI timer only calls gamma; delta only manual and separate storage',()=>{
  const src=readFileSync(new URL('../dex-0dte-ui.mjs',import.meta.url),'utf8');
  const timer=src.slice(src.indexOf('function tick()'));
  assert.match(timer,/run\('gex',session\)/);
  assert.doesNotMatch(timer,/run\('dex'/);
  assert.match(src,/\(session&&kind!=='gex'\)/);
  assert.match(src,/fetchButton\.addEventListener\('click',\(\)=>\{setMode\('dex'\);void run\('dex'\)/);
  assert.match(src,/mode==='gex'\?GEX_LIVE_KEY:LIVE_KEY/);
  assert.match(src,/mode==='gex'\?GEX_BACKUP_KEY:BACKUP_KEY/);
});
