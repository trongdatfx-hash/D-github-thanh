import test from 'node:test';
import assert from 'node:assert/strict';
import {CHART_SETUP_KEY,writeSetupJSON,readChartSetup,saveReversalSetup} from './chart-setup-state.mjs';
function memory(entries={},limit=Infinity){
 const values=new Map(Object.entries(entries)),removed=[];
 return {values,removed,get length(){return values.size;},key(i){return [...values.keys()][i]??null;},getItem(k){return values.get(k)??null;},removeItem(k){removed.push(k);values.delete(k);},setItem(k,v){v=String(v);const size=[...values].reduce((n,[key,text])=>n+(key===k?0:text.length),0)+v.length;if(size>limit)throw Object.assign(new Error('storage full'),{name:'QuotaExceededError'});values.set(k,v);}};
}
test('quota recovery preserves all preferences, locked H1 records and option snapshots',()=>{
 const old={version:1,controls:{symbol:'BTCUSDT',interval:'15m'}},ledger='L'.repeat(150),options='O'.repeat(100);
 const storage=memory({[CHART_SETUP_KEY]:JSON.stringify(old),'netflow-ml-xau:chart-setup:v1':'other setup','dvp-native-btcusdt:h1-box-score:rw64-p62-align-v3':ledger,'netflow-ml:BTCUSDT:options:v1:5dte':options,'netflow-ml-btc:binance-history:v1':'C'.repeat(900)},1300);
 const next={...old,controls:{symbol:'BTCUSDT',interval:'1h',days:'30'},paneHeightRatios:[.6,.3,.1],priceRanges:[{minValue:48000,maxValue:52000}],extra:'X'.repeat(200)};
 const result=writeSetupJSON(CHART_SETUP_KEY,next,storage);
 assert.equal(result.cacheEntriesRemoved,1);assert.deepEqual(storage.removed,['netflow-ml-btc:binance-history:v1']);assert.deepEqual(readChartSetup(storage),next);
 assert.equal(storage.getItem('dvp-native-btcusdt:h1-box-score:rw64-p62-align-v3'),ledger);assert.equal(storage.getItem('netflow-ml:BTCUSDT:options:v1:5dte'),options);assert.equal(storage.getItem('netflow-ml-xau:chart-setup:v1'),'other setup');
});
test('shared downloadable caches can free space without clearing unrelated site data',()=>{
 const storage=memory({'netflow:single-market-history:v4:XAUUSDT':'C'.repeat(500),'netflow:h1-h4-colors:v1:15m:30':'D'.repeat(300),'user-note':'keep'},700);
 writeSetupJSON(CHART_SETUP_KEY,{version:1,controls:{},padding:'S'.repeat(300)},storage);
 assert(storage.removed.length>0);assert.equal(storage.getItem('user-note'),'keep');
});
test('non-quota errors never evict cached data',()=>{
 const storage=memory({'netflow-ml-btc:binance-history:v1':'cache'});
 storage.setItem=()=>{throw Object.assign(new Error('storage blocked'),{name:'SecurityError'});};
 assert.throws(()=>writeSetupJSON(CHART_SETUP_KEY,{version:1,controls:{}},storage),/blocked/);assert.deepEqual(storage.removed,[]);
});
test('exhausted capacity keeps the previously saved setup',()=>{
 const previous=JSON.stringify({version:1,controls:{days:'7'}}),storage=memory({[CHART_SETUP_KEY]:previous},previous.length);
 assert.throws(()=>writeSetupJSON(CHART_SETUP_KEY,{version:1,controls:{days:'30'},padding:'large'},storage),/vẫn đầy/);assert.equal(storage.getItem(CHART_SETUP_KEY),previous);
});
test('silent discarded writes cannot report success',()=>{
 const storage=memory();storage.setItem=()=>{};assert.throws(()=>writeSetupJSON(CHART_SETUP_KEY,{version:1,controls:{}},storage),/chưa xác nhận/);
});
test('TK V2 shares the quota recovery path and preserves chart controls',()=>{
 const storage=memory({[CHART_SETUP_KEY]:JSON.stringify({version:1,controls:{days:'14'}}),'netflow-ml-btc:binance-history:v1':'C'.repeat(400)},450);
 saveReversalSetup({roundTripBps:2,trendFilter:true,holdStrongTrend:true,showTrades:false},storage);
 const saved=readChartSetup(storage);assert.equal(saved.controls.days,'14');assert.equal(saved.tkV2.roundTripBps,2);assert.equal(saved.tkV2.showTrades,false);
});
