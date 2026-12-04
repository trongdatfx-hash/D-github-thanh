import test from 'node:test';import assert from 'node:assert/strict';
import {btcBookGeometry,bookBarRatio,drawBtcBook} from './orderbook-btc-display.mjs';
const book={bids:new Map(Array.from({length:1000},(_,i)=>[50000-i*.1,1+i%7])),asks:new Map(Array.from({length:1000},(_,i)=>[50000.1+i*.1,2+i%9]))};
const cfg={low:40000,high:60000,height:400,priceToY:p=>(60000-p)/50};
test('BTC bins follow observed depth rather than a wide candle chart',()=>{
 const g=btcBookGeometry(book,cfg);
 assert(g.step<=10);assert(g.rows.length>=20);assert(g.magnified);
 assert(g.bottom-g.top>=150);
 for(const side of ['bid','ask'])assert(Math.abs(g.rows.filter(r=>r.side===side).reduce((s,r)=>s+r.quantity,0)-[...book[side==='bid'?'bids':'asks'].values()].reduce((a,b)=>a+b,0))<1e-6);
});
test('turning magnification off keeps exact chart coordinates and manual step',()=>{
 const g=btcBookGeometry(book,{...cfg,zoom:'off',step:25});
 assert(!g.magnified);assert.equal(g.step,25);
 assert.equal(g.yFor(50000),cfg.priceToY(50000));
});
test('small orders become visible while ranking and linear mode are retained',()=>{
 assert.equal(bookBarRatio(1,100),.1);assert.equal(bookBarRatio(1,100,false),.01);
 assert(bookBarRatio(5,100)>bookBarRatio(1,100));assert.equal(bookBarRatio(100,100),1);
});
test('empty visible band gives no fabricated book levels',()=>{
 assert.equal(btcBookGeometry(book,{...cfg,low:100,high:200}),null);
});
test('renderer marks separate scale and never changes source quantities',()=>{
 const before=JSON.stringify([...book.bids]),texts=[],rects=[];
 const ctx=new Proxy({fillText:s=>texts.push(s),fillRect:(...a)=>rects.push(a)}, {get:(o,k)=>k in o?o[k]:()=>{},set:(o,k,v)=>(o[k]=v,true)});
 const g=drawBtcBook({context:ctx,mediaSize:{width:800,height:400},book,options:{step:0,width:.25,zoom:'auto',enhance:true,values:true},...cfg});
 assert(g.count>=20);assert.equal(g.top,32);assert(rects.filter(r=>r[2]>1).every(r=>r[0]+r[2]<=210));assert(texts.some(s=>s.includes('GIÁ RIÊNG')));assert(texts.some(s=>s.includes('BTC')));assert(rects.every(r=>r.every(Number.isFinite)));
 assert.equal(JSON.stringify([...book.bids]),before);
});
