import test from 'node:test';
import assert from 'node:assert/strict';
import {saveGexDeviceSnapshot,saveDexDeviceSnapshot,GEX_DEVICE_KEY,DEX_DEVICE_KEY} from './gex-device-save.mjs';
import {buildTradyticsSnapshot,requireTradyticsScope} from './gex-tradytics.mjs';
import {buildDexSnapshot,validateDexSnapshot} from './dex-tradytics.mjs';

const time=Date.parse('2026-12-02T16:00:21.000Z');
const base={symbol:'SPX',time:new Date(time).toISOString(),date:'2026-12-02',spot:7400,rows:[{strike:7400,call:150,put:-50,net:100}]};
const gex=buildTradyticsSnapshot({data:{...base,greek:'gamma',unit:'usd_per_1pct_move',total:100,levels:{flip:7390}}},{price:740,time:time-1000},time+1000,{dte:5,group:'5dte'});
const dex=buildDexSnapshot({data:{...base,greek:'delta',unit:'shares',total:100}},{price:740,time:time-1000},time+1000);
const memory=()=>{const values=new Map();return {values,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};};

test('GEX and DEX save to separate browser keys without putting one dataset in the other',()=>{
  const storage=memory();
  assert.deepEqual(saveGexDeviceSnapshot(storage,gex),{ok:true});
  assert.equal(storage.getItem(DEX_DEVICE_KEY),null);
  const savedGex=JSON.parse(storage.getItem(GEX_DEVICE_KEY));
  assert.equal(savedGex.revision,gex.revision);assert.equal('profile' in savedGex,false);
  assert.equal(requireTradyticsScope(savedGex,'5dte').mapping.target,740);
  assert.deepEqual(saveDexDeviceSnapshot(storage,dex),{ok:true});
  assert.equal(validateDexSnapshot(JSON.parse(storage.getItem(DEX_DEVICE_KEY))).revision,dex.revision);
  assert.equal(JSON.parse(storage.getItem(GEX_DEVICE_KEY)).revision,gex.revision);
});

test('Missing data, blocked storage and quota errors report a failed save',()=>{
  assert.equal(saveGexDeviceSnapshot(null,gex).ok,false);
  assert.equal(saveDexDeviceSnapshot(memory(),null).ok,false);
  const blocked={getItem:()=>null,setItem(){throw new Error('denied');}};
  assert.equal(saveGexDeviceSnapshot(blocked,gex).ok,false);
  const full={getItem:()=>null,setItem(){const error=Error('quota');error.name='QuotaExceededError';throw error;}};
  assert.match(saveDexDeviceSnapshot(full,dex).message,/đầy/);
  assert.equal(saveGexDeviceSnapshot(memory(),{...gex,text:'not a valid GEX snapshot'}).ok,false);
});
