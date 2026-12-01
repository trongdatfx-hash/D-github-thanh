import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeExposure,targetReference,buildTradyticsSnapshot,validateTradyticsSnapshot,shouldReplaceTradytics,calibrateTradyticsSnapshot,selectTradyticsProfile,tradyticsZeroGamma,tradyticsStatus,TRADYTICS_CACHE_KEY,requireTradyticsScope,fetchTradyticsSnapshot} from './gex-tradytics.mjs';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
import {readFile} from 'node:fs/promises';
import {drawGex} from './gex-profile.mjs';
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
test('Published snapshot draws the same ZG price and y at 3%, 5%, full and narrow display windows',async()=>{
  const raw=JSON.parse(await readFile(new URL('./data/gex-tradytics.json',import.meta.url),'utf8'));
  const s=validateTradyticsSnapshot(buildTradyticsSnapshot({data:{...raw,time:raw.snapshotAt,greek:'gamma'}},{price:730.93,time:Date.parse(raw.snapshotAt)-18001},Date.parse(raw.collectedAt)));
  const original=JSON.stringify(s),labels=[],zg=tradyticsZeroGamma(s);
  const ctx=new Proxy({measureText:()=>({width:130}),fillText:(label,x,y)=>{if(label.startsWith('Zero Gamma'))labels.push({label,y});}},{get:(o,k)=>o[k]??(()=>{})});
  for(const range of [3,5,0,1,3]){
    const profile=selectTradyticsProfile(s,range);
    drawGex({context:ctx,mediaSize:{width:900,height:500},profile,mapping:s.mapping,anchor:600,priceToY:p=>250-(p-(zg.target??730))*10});
    const status=tradyticsStatus({...s,displayRangePct:range});
    if(zg.source===null)assert.match(status,/nguồn không trả về mức flip/);
    else assert.ok(status.includes(`SPX ${zg.source.toFixed(2)} → SPYUSDT ${zg.target.toFixed(2)}`));
  }
  assert.equal(labels.length,zg.source===null?0:5);for(const label of labels)assert.deepEqual(label,labels[0]);
  assert.equal(JSON.stringify(s),original);assert.equal(tradyticsZeroGamma({...s,levels:{flip:null}}).target,null);
});
test('Range-only UI changes never fetch, switch source or recalibrate even when polling is due',()=>{
  const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
  const nodes=new Map(),storage=new Map();let calls=0,layer;
  storage.set(TRADYTICS_CACHE_KEY,JSON.stringify(buildTradyticsSnapshot(body(),{price:730.93,time:t},t+1000,{dte:5})));
  globalThis.document={hidden:true,createElement:()=>({append(){},querySelector:selector=>nodes.get(selector.slice(1)),set innerHTML(html){for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}}),getElementById:id=>nodes.get(id)};
  globalThis.addEventListener=()=>{};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  globalThis.fetch=async()=>{calls++;throw Error('Unexpected range fetch');};
  try{
    layer=mountTradyticsGex({panel:{prepend(){}},onChange:()=>layer?.update(),onDisplayChange:()=>layer.update({refresh:false}),show(){}});
    globalThis.document.hidden=false;
    const initial=layer.selection().snapshot;
    assert.equal(nodes.get('gex-last-updated').textContent,'Cập nhật GEX gần nhất: 06:05:18 28/11/2026 (giờ Việt Nam)');
    for(const range of [5,3,0,1,5]){
      nodes.get('gex-tradytics-range').value=String(range);nodes.get('gex-tradytics-range').onchange();
      const selected=layer.selection();assert.equal(selected.enabled,true);
      assert.deepEqual(selected.snapshot.mapping,initial.mapping);assert.equal(selected.snapshot.profile.zeroGamma,initial.profile.zeroGamma);
      assert.equal(selected.snapshot.snapshotAt,initial.snapshotAt);
    }
    assert.equal(calls,0);
  }finally{Object.assign(globalThis,original);}
});
test('5DTE replaces all-expiry at the same timestamp and keeps expiry scope through client calibration',async()=>{
  const all=buildTradyticsSnapshot(body(),null,t+1000),five=buildTradyticsSnapshot(body(),null,t+1000,{dte:5});
  assert.equal(shouldReplaceTradytics(all,five),true);assert.equal(shouldReplaceTradytics(five,five),false);
  assert.throws(()=>requireTradyticsScope(all));assert.equal(requireTradyticsScope(five).dte,5);
  const mapped=await calibrateTradyticsSnapshot(requireTradyticsScope(five),async()=>({ok:true,json:async()=>[[t-78000,0,0,0,'730.93',0,t-18001]]}));
  assert.equal(mapped.dte,5);assert.equal(mapped.mapping.target,730.93);assert.match(tradyticsStatus(mapped),/5DTE \(0–5 ngày\)/);
  for(const range of [1,3,5,0])assert.equal(selectTradyticsProfile(mapped,range).zeroGamma,five.levels.flip);
});
test('Viewer rejects legacy/all-expiry shared files instead of relabeling them as 5DTE',async()=>{
  const all=buildTradyticsSnapshot(body(),null,t+1000),five=buildTradyticsSnapshot(body(),null,t+1000,{dte:5});
  await assert.rejects(()=>fetchTradyticsSnapshot(async()=>({ok:true,json:async()=>all})));
  assert.equal((await fetchTradyticsSnapshot(async()=>({ok:true,json:async()=>five}))).dte,5);
});

test('EOW uses source-week calendar days and rejects mislabelled or mismatched groups',async()=>{
  const {eowDte,gexCacheKey}=await import('./gex-tradytics.mjs');
  assert.deepEqual(['2026-11-23','2026-11-24','2026-11-25','2026-11-26','2026-11-27'].map(eowDte),[4,3,2,1,0]);
  assert.throws(()=>eowDte('2026-11-28'));
  const eow=buildTradyticsSnapshot(body(),null,t+1000,{group:'eow',dte:0});
  assert.equal(requireTradyticsScope(eow,'eow').group,'eow');
  assert.throws(()=>requireTradyticsScope(eow,'5dte'));
  assert.throws(()=>requireTradyticsScope(buildTradyticsSnapshot(body(),null,t+1000,{dte:5}),'eow'));
  assert.throws(()=>buildTradyticsSnapshot(body(),null,t+1000,{group:'eow',dte:5}));
  assert.equal(selectTradyticsProfile(eow).label,'GEX EOW');
  assert.notEqual(gexCacheKey('eow'),gexCacheKey('5dte'));
  const mapped=await calibrateTradyticsSnapshot(eow,async()=>({ok:true,json:async()=>[[t-78000,0,0,0,'730.93',0,t-18001]]}));
  assert.equal(mapped.group,'eow');assert.equal(mapped.dte,0);
  assert.match(tradyticsStatus(mapped),/EOW/);
  assert.equal((await fetchTradyticsSnapshot(async()=>({ok:true,json:async()=>eow}),'eow')).group,'eow');
});
test('Switching groups keeps caches and source timestamps separate while responses arrive out of order',async()=>{
  const {gexCacheKey,TRADYTICS_GROUP_KEY}=await import('./gex-tradytics.mjs');
  const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
  const nodes=new Map(),storage=new Map(),pending=[];
  const five=buildTradyticsSnapshot(body(),{price:730,time:t},t+1000,{dte:5});
  const eow=buildTradyticsSnapshot(body(),{price:731,time:t},t+1000,{dte:0,group:'eow'});
  storage.set(gexCacheKey('5dte'),JSON.stringify(five));storage.set(gexCacheKey('eow'),JSON.stringify(eow));
  globalThis.document={hidden:true,createElement:()=>({append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(html){for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}}),getElementById:id=>nodes.get(id)};
  globalThis.addEventListener=()=>{};globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  globalThis.fetch=url=>String(url).includes('dex-tradytics.json')?Promise.resolve({ok:false,status:404}):String(url).includes('gex-collection-status.json')?Promise.resolve({ok:true,json:async()=>({version:1,updatedAt:new Date(t).toISOString()})}):new Promise(resolve=>pending.push({url:String(url),resolve}));
  try{
    const layer=mountTradyticsGex({panel:{prepend(){}},onChange(){},onDisplayChange(){},show(){}});
    const select=nodes.get('gex-tradytics-group');
    select.value='eow';select.onchange();assert.equal(layer.selection().snapshot.mapping.target,731);
    select.value='5dte';select.onchange();assert.equal(layer.selection().snapshot.mapping.target,730);
    assert.equal(pending.length,2);assert.match(pending[0].url,/gex-tradytics-eow/);
    pending[0].resolve({ok:true,json:async()=>eow});await new Promise(r=>setImmediate(r));
    assert.equal(layer.selection().group,'5dte');assert.equal(layer.selection().snapshot.mapping.target,730);
    pending[1].resolve({ok:true,json:async()=>five});await new Promise(r=>setImmediate(r));
    select.value='eow';select.onchange();assert.equal(storage.get(TRADYTICS_GROUP_KEY),'eow');
    pending[2].resolve({ok:true,json:async()=>eow});await new Promise(r=>setImmediate(r));
    const restored=mountTradyticsGex({panel:{prepend(){}},onChange(){},onDisplayChange(){},show(){}});
    assert.equal(restored.selection().group,'eow');assert.equal(restored.selection().snapshot.mapping.target,731);
  }finally{Object.assign(globalThis,original);}
});

