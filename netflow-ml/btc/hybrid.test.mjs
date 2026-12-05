import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseBinanceFlow,attachBinanceFlow,binanceOiSamples} from './binance-flow.mjs';
import {oiWidthByBar} from './oi-width.mjs';
import {oiCandleBars} from './oi-candle-bars.mjs';
import {oiBodyContrast,OiBoldCandles} from './oi-bold-candles.mjs';
import {CurrentOiLoader} from './oi-current.mjs';
import {load,oiHistoryRows} from './data.mjs';
const step=900000,t=Math.floor(Date.now()/step)*step;
const k=(at,q=100,buy=70)=>[at,'100','102','99','101','10',at+step-1,String(q),10,'7',String(buy),'0'];
const p=at=>[String(at),'100','102','99','101','100','10','1000','1'];
test('Binance taker uses quote volume exactly once, includes open candle and preserves OKX OHLC',()=>{
 const flow=parseBinanceFlow([k(t)],step,t+1);assert.equal(flow[0].net,40);assert.equal(flow[0].sell,30);
 const b=attachBinanceFlow([{t,o:999,c:1001,v:23}],flow)[0];assert.equal(b.o,999);assert.equal(b.v,23);assert.equal(b.net,40);assert.equal(b.flowSource,'BINANCE_KLINE_TAKER_USDT');
 assert.throws(()=>parseBinanceFlow([k(t,100,101)],step,t+1));assert.throws(()=>parseBinanceFlow([k(t+1)],step,t+1));
});
test('OI end boundary belongs to prior closed candle, no period shift or currency-value contamination',()=>{
 const s=binanceOiSamples([{symbol:'BTCUSDT',timestamp:t,sumOpenInterest:'100',sumOpenInterestValue:'999999'},{symbol:'ETHUSDT',timestamp:t,sumOpenInterest:'999'}],step,t);
 assert.equal(s.length,1);assert.equal(s[0].sumOpenInterest,100);const m=oiWidthByBar(s,step,t);assert.equal(m.get(t-step).oi,100);assert.equal(m.has(t),false);
});
test('current OI requests Binance and rejects stale response',async()=>{
 let now=t+10000,path;const loader=new CurrentOiLoader({now:()=>now,get:async s=>(path=s,{symbol:'BTCUSDT',openInterest:'123',time:now})});await loader.start();assert.match(path,/fapi\/v1\/openInterest/);assert.equal(loader.sample.oi,123);
 now+=20000;loader.get=async()=>({symbol:'BTCUSDT',openInterest:'123',time:now-16000});await loader.start();assert.ok(loader.error);
});
test('OI consensus paints all four original colors after warmup with real aligned flow',()=>{
 const start=t-100*step,samples=[],bars=[],hist=[],flow=[];let oi=10000;
 for(let i=0;i<50;i++){const at=start+i*step;const delta=i%5===0?-20:i%3===0?20:1;oi+=delta;samples.push({timestamp:at+step,sumOpenInterest:oi});const up=i%2===0;bars.push({t:at,end:at+step-1,o:100,h:102,l:98,c:up?101:99});hist.push({t:at,value:up?1:-1});flow.push({t:at,net:up?100:-100});}
 const state=oiCandleBars(bars,hist,flow,oiWidthByBar(samples,step,t),step,t,{history:true,minOiMultiplier:1});assert.ok(state.gateReady>0);assert.ok(state.matched>0);assert.ok(Object.keys(state.groups).length>=3);
 assert.equal(oiBodyContrast('#08e8a9','up-oi-increase').body,'#1243be');assert.equal(oiBodyContrast('#ff4163','down-oi-increase').body,'#9333ea');assert.equal(oiBodyContrast('', 'up-oi-increase').border,null);assert.equal(oiBodyContrast('', 'down-oi-decrease').border,'#ffb020');
 const primitive=new OiBoldCandles(),colors=[];primitive.chart={timeScale:()=>({options:()=>({barSpacing:10}),getVisibleRange:()=>null,timeToCoordinate:()=>10})};primitive.series={priceToCoordinate:x=>x};primitive.setData([{time:t/1000,open:100,close:101,color:'#08e8a9',oiKind:'up-oi-increase',preserveStrengthColor:false}]);primitive.draw({useBitmapCoordinateSpace:fn=>fn({context:{save(){},restore(){},set fillStyle(c){colors.push(c)},fillRect(){}},horizontalPixelRatio:1,verticalPixelRatio:1,bitmapSize:{width:100}})});assert.deepEqual(colors,['#1243be']);
});
test('incremental load uses only Binance taker and retains OKX price; ignores prior OKX-flow cache',async()=>{
 const previous={source:'OKX_PRICE_BINANCE_FLOW',flowSource:'BINANCE',interval:'15m',days:7,serverTime:t-1,BTCUSDT:[{t:t-3*step,end:t-2*step-1,o:100,h:102,l:99,c:101,v:10,net:1,flowSource:'BINANCE_KLINE_TAKER_USDT'},{t:t-2*step,end:t-step-1,o:100,h:102,l:99,c:101,v:10,net:1,flowSource:'BINANCE_KLINE_TAKER_USDT'}]};const calls=[];
 const result=await load('15m',7,{previous,storage:null,get:async path=>(calls.push(path),[k(t-step),k(t)]),getPrice:async path=>(calls.push(path),[p(t-step),p(t)])});assert.equal(result.flowSource,'BINANCE');assert.equal(result.BTCUSDT.at(-1).net,40);assert.ok(calls.every(s=>!s.includes('rubik')&&!s.includes('github')));assert.equal(result.BTCUSDT.at(-1).c,101);
});
test('OI history pagination uses endTime and preserves timestamp',async()=>{const out=await oiHistoryRows('15m',2,null,async path=>{assert.match(path,/futures\/data\/openInterestHist/);return [{symbol:'BTCUSDT',timestamp:t-step,sumOpenInterest:'100'},{symbol:'BTCUSDT',timestamp:t,sumOpenInterest:'101'}]});assert.deepEqual(out.map(r=>r.timestamp),[t-step,t]);});

