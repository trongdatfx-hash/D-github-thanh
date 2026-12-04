import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDexSnapshot,validateDexSnapshot,calibrateDexSnapshot,selectDexRows,exposureLayouts,drawDex} from './dex-tradytics.mjs';
const now=Date.parse('2026-12-01T15:15:20Z');
const body=()=>({data:{symbol:'SPX',greek:'delta',unit:'shares',time:new Date(now).toISOString(),date:'2026-12-01',spot:7377,total:100,rows:[{strike:7360,call:200,put:-50,net:150},{strike:7380,call:30,put:-80,net:-50}]}});
const mapped=()=>validateDexSnapshot(buildDexSnapshot(body(),{price:738,time:now},now));
test('DEX validates shares, signs, totals and 5DTE without fabricating gamma levels',()=>{
 const s=mapped();assert.equal(s.unit,'shares');assert.equal(s.rows[1].net,-50);
 assert.equal(s.levels,undefined);assert.equal(s.profile,undefined);
 for(const edit of [b=>b.data.greek='gamma',b=>b.data.unit='usd_per_1pct_move',b=>b.data.total=999,b=>b.data.rows[1].strike=7360,b=>b.data.rows[0].net=10,b=>b.data.next_cursor='more']){const b=body();edit(b);assert.throws(()=>buildDexSnapshot(b,null,now));}
 assert.throws(()=>validateDexSnapshot({...s,dte:4}));
 assert.throws(()=>validateDexSnapshot({...s,group:'eow'}));
});
test('DEX calibration uses its own snapshot, only closed M1 and no future prices',async()=>{
 const s=validateDexSnapshot(buildDexSnapshot(body(),null,now));
 const result=await calibrateDexSnapshot(s,async()=>({ok:true,json:async()=>[[now-120000,0,0,0,'737',0,now-60001],[now-60000,0,0,0,'738',0,now-1],[now,0,0,0,'999',0,now+59999]]}));
 assert.equal(result.mapping.target,738);assert.equal(result.mapping.source,7377);assert.equal(result.targetReferenceKind,'m1-close');
 assert.equal(validateDexSnapshot(JSON.parse(JSON.stringify(result))).mapping.target,738);
});
test('GEX and DEX columns do not overlap on phone and desktop, including edges',()=>{
 for(const width of [320,390,900,1600])for(const anchor of [-50,100,width]){
  const {gex,dex}=exposureLayouts(width,anchor,true);
  assert.ok(gex.x-gex.half>=0);assert.ok(gex.x+gex.half<dex.x-dex.half);
  assert.ok(dex.x+dex.half<=width);
 }
});
test('DEX paints independent signed net bars at mapped strike prices',()=>{
 const snapshot=mapped(),texts=[],bars=[];let color='';
 const ctx=new Proxy({fillText:s=>texts.push(s),fillRect:(...args)=>bars.push({color,args})},{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>{o[k]=v;if(k==='fillStyle')color=v;return true;}});
 drawDex({context:ctx,mediaSize:{width:390,height:400},snapshot,range:5,layout:exposureLayouts(390,60,true).dex,priceToY:p=>100+(p-738)*10});
 assert.ok(texts.includes('DEX 5DTE'));assert.ok(!texts.some(s=>s.includes('Zero Gamma')));
 const positive=bars.find(b=>b.color==='#41c9edcc'),negative=bars.find(b=>b.color==='#ffb454cc');
 assert.ok(positive&&negative);assert.ok(Math.abs(positive.args[2]/negative.args[2]-3)<1e-8);
 assert.equal(selectDexRows(snapshot,0).length,2);
});
