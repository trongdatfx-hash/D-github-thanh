import test from 'node:test';
import assert from 'node:assert/strict';
import {GEX_API_MARKER_KEY,markerFromManualReceipt,gexApiMarkerX,drawGexApiMarker} from './gex-api-marker.mjs';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
import {TRADYTICS_CACHE_KEY,buildTradyticsSnapshot} from './gex-tradytics.mjs';
const t=Date.parse('2026-12-02T03:00:00Z'),step=900000;
const marker={version:1,origin:'browser-direct',calledAt:new Date(t+step/2).toISOString(),receivedAt:new Date(t+step/2+2000).toISOString(),sourceAt:new Date(t-60000).toISOString()};
test('Only a successful manual GEX update produces a call-time marker; DEX and source time cannot move it',()=>{
 const receipt={origin:'browser-direct',mode:'manual',startedAt:marker.calledAt,finishedAt:marker.receivedAt,groups:{'5dte':{outcome:'updated',sourceAt:marker.sourceAt}}};
 assert.deepEqual(markerFromManualReceipt(receipt),marker);
 for(const outcome of ['unchanged','error','waiting'])assert.equal(markerFromManualReceipt({...receipt,groups:{'5dte':{outcome},dex5dte:{outcome:'updated'}}}),null);
 assert.equal(markerFromManualReceipt({...receipt,mode:'schedule'}),null);
});
test('Vertical line follows exact request time inside a candle, pan/zoom and the current forming candle',()=>{
 const bars=[{t:t-step},{t},{t:t+step}],xs=new Map([[bars[0].t/1000,10],[t/1000,30],[(t+step)/1000,50]]);
 const timeScale={timeToCoordinate:s=>xs.get(s)??null};
 assert.equal(gexApiMarkerX({marker,bars,step,timeScale}),40);
 assert.equal(gexApiMarkerX({marker,bars:bars.slice(0,2),step,timeScale}),40);
 for(const [key,value]of xs)xs.set(key,value*2+100);
 assert.equal(gexApiMarkerX({marker,bars,step,timeScale}),180);
 assert.equal(gexApiMarkerX({marker:{...marker,calledAt:new Date(t-60000).toISOString()},bars,step,timeScale}),157.33333333333334);
 assert.equal(gexApiMarkerX({marker,bars:[{t:t-2*step},{t:t+2*step}],step,timeScale}),null);
});
test('Renderer draws one dashed vertical line and a Vietnam-time label, hides it outside viewport',()=>{
 const strokes=[],labels=[],dashes=[];let current;
 const ctx=new Proxy({save(){},restore(){},beginPath(){},rect(){},clip(){},setLineDash:d=>dashes.push(d),moveTo:(x,y)=>{current={x,y};},lineTo:(x,y)=>strokes.push([current,{x,y}]),stroke(){},measureText:()=>({width:95}),fillRect(){},fillText:label=>labels.push(label)},{set:(o,k,v)=>{o[k]=v;return true;}});
 const args={context:ctx,mediaSize:{width:360,height:240},marker,bars:[{t}],step,timeScale:{timeToCoordinate:()=>100,options:()=>({barSpacing:20})}};
 drawGexApiMarker(args);
 assert.deepEqual(strokes,[[{x:110,y:0},{x:110,y:240}]]);assert.deepEqual(labels,['GEX API 10:07']);assert.deepEqual(dashes,[[4,4],[]]);
 drawGexApiMarker({...args,timeScale:{timeToCoordinate:()=>1000,options:()=>({barSpacing:20})}});assert.equal(strokes.length,1);
});
test('Manual GEX update persists one marker across reload; unchanged/error requests keep it intact',async()=>{
 const old={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 const storage=new Map(),nodes=new Map();let mode='updated',source=Date.now()-60000;
 const body=()=>({data:{symbol:'SPX',greek:'gamma',unit:'usd_per_1pct_move',date:new Date(source).toISOString().slice(0,10),time:new Date(source).toISOString(),spot:7400,total:150,levels:{flip:7390},rows:[{strike:7400,call:200,put:-50,net:150}]}});
 const oldBody=body();oldBody.data.time=new Date(source-300000).toISOString();
 storage.set(TRADYTICS_CACHE_KEY,JSON.stringify(buildTradyticsSnapshot(oldBody,{price:740,time:source-300001},Date.now(),{dte:5,group:'5dte'})));
 globalThis.document={hidden:true,createElement:()=>({append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(value){for(const m of value.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}}),getElementById:id=>nodes.get(id)};
 globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};globalThis.addEventListener=()=>{};
 globalThis.fetch=async url=>{
  if(String(url).includes('tradytics-public-config.json'))return {ok:true,json:async()=>({version:1,apiKey:'test-key-public'})};
  if(String(url).includes('binance'))return {ok:true,json:async()=>[[source-120000,0,0,0,'740',0,source-1000]]};
  if(String(url).includes('greek=gamma')&&mode!=='error')return {ok:true,json:async()=>body()};
  return {ok:false,status:429};
 };
 const mount=()=>mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},onDisplayChange(){}});
 try{
  let layer=mount();assert.equal(layer.selection().manualMarker,null);
  const before=Date.now();await nodes.get('gex-direct-refresh').onclick();const after=Date.now();
  const recorded=layer.selection().manualMarker;assert.ok(recorded);
  assert.ok(Date.parse(recorded.calledAt)>=before&&Date.parse(recorded.calledAt)<=after);
  assert.equal(recorded.sourceAt,new Date(source).toISOString());
  assert.deepEqual(JSON.parse(storage.get(GEX_API_MARKER_KEY)),recorded);
  assert.equal(recorded.calledAt===recorded.sourceAt,false);
  layer=mount();assert.deepEqual(layer.selection().manualMarker,recorded);
  mode='unchanged';await nodes.get('gex-direct-refresh').onclick();assert.deepEqual(layer.selection().manualMarker,recorded);
  layer=mount();mode='error';await nodes.get('gex-direct-refresh').onclick();assert.deepEqual(layer.selection().manualMarker,recorded);
  const replacement=layer.selection().manualMarker;replacement.calledAt='invalid';assert.deepEqual(layer.selection().manualMarker,recorded);
 }finally{Object.assign(globalThis,old);}
});
