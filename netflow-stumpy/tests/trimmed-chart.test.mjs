import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {mountOrderBook} from '../orderbook-ui.mjs';
import {computeStudies} from '../studies-core.mjs';
import {analyze} from '../engine.mjs';

test('Depth-only OB mounts even if a saved setup enables old momentum; no trade feed or momentum controls',()=>{
 const names=['document','window','localStorage','requestAnimationFrame','WebSocket','fetch'];
 const saved=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 const nodes=new Map(),sockets=[],events=new Map();
 class Node{
  constructor(){this.dataset={};this.style={};this.children=[];}
  set innerHTML(v){for(const m of v.matchAll(/id="([^"]+)"/g))nodes.set(m[1],new Node());}
  querySelector(s){return nodes.get(s.slice(1));}append(...v){this.children.push(...v);}after(){}setAttribute(){}addEventListener(n,f){events.set(n,f);}contains(){return false;}
 }
 const values={document:{hidden:false,createElement:()=>new Node(),addEventListener(){}},window:{addEventListener(){}},localStorage:{getItem:()=>JSON.stringify({enabled:true,momentum:true,momentumHorizon:180}),setItem(){}},requestAnimationFrame:()=>1,WebSocket:class{constructor(url){sockets.push(url);}close(){}},fetch:async()=>({ok:false,status:503})};
 for(const n of names)Object.defineProperty(globalThis,n,{configurable:true,writable:true,value:values[n]});
 let layer;
 try{
  layer=mountOrderBook({chart:{},price:{attachPrimitive(){}},host:new Node(),actions:new Node(),symbolControl:{value:'SPYUSDT',addEventListener(){}}});
  assert.equal(layer.momentum,undefined);assert.equal(sockets.length,1);assert.match(sockets[0],/@depth/);
  assert.ok(!sockets.some(s=>s.includes('aggTrade')));
  assert.equal(nodes.has('orderbook-momentum-toggle'),false);assert.equal(nodes.has('orderbook-momentum-horizon'),false);
  assert.ok(nodes.has('orderbook-step'));assert.ok(nodes.has('orderbook-width'));
 }finally{layer?.feed.stop();for(const n of names){if(saved[n])Object.defineProperty(globalThis,n,saved[n]);else delete globalThis[n];}}
});

test('Removing display channels and divergence retains H1 colors, WLR support and SL calculations',()=>{
 const step=900000,start=Date.parse('2026-12-01T00:00Z');
 const bars=Array.from({length:192},(_,i)=>{const o=730+i*.01,c=o+Math.sin(i*.6)*.2,q=100000;return {t:start+i*step,end:start+(i+1)*step-1,o,c,h:Math.max(o,c)+.2,l:Math.min(o,c)-.2,v:100,q,buy:q*(.5+.2*Math.sin(i*.2)),sell:q*(.5-.2*Math.sin(i*.2))};});
 const spy=analyze(bars,step),rows={SPYUSDT:spy,QQQUSDT:spy,COMPOSITE:spy};
 const args={rows,volumeRows:spy,trend:{rows,volume:spy,rawSpy:bars},symbol:'SPYUSDT',interval:'15m',options:{},now:start+192*step};
 const original=computeStudies(args),trimmed=computeStudies({...args,options:{geometry:false,channels:false}});
 for(const key of ['h1CandleColors','h1H4CandleColors','weekly','pivot'])assert.deepEqual(trimmed[key],original[key],key);
 assert.ok(original.h1CandleColors.length>0);
 assert.deepEqual(trimmed.geometry.events,[]);assert.deepEqual(trimmed.channels.trends,[]);
});

test('Saved setups cannot recreate removed controls and all retained toggle bindings exist',()=>{
 const source=readFileSync(new URL('../app.mjs',import.meta.url),'utf8'),html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 const setup=source.match(/const SETUP_CONTROL_IDS=(\[[^;]+\]);/)[1],ids=vm.runInNewContext(setup);
 const removed=['strength-box-toggle','cvd-spectrum-toggle','h1-oi-markers-toggle','causal-trend-channel','candle-agreement-color','geometry-pivots','strength-oi8-toggle','oi8-phase-reset-toggle','oi8-pivot-toggle'];
 for(const id of removed){assert.ok(!ids.includes(id),id);assert.ok(!html.includes('id="'+id+'"'),id);}
 const binding=source.match(/for\(const id of (\[[^\n]+\])\)\$\(id\).onchange=toggle;/)[1];
 for(const id of vm.runInNewContext(binding))assert.ok(html.includes('id="'+id+'"'),id);
 assert.ok(!source.includes('mountGptPattern'));assert.ok(!source.includes('createStrengthBoxLayer'));
});
