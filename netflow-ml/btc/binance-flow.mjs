export const BINANCE_BASES=['https://fapi.binance.com','https://fapi1.binance.com','https://fapi2.binance.com','https://fapi3.binance.com'];
let active=0;
export async function binanceRequest(path,signal){
 if(!/^\/(fapi\/v1\/(klines|openInterest)|futures\/data\/openInterestHist)\?/.test(path))throw Error('Unsupported Binance market endpoint');
 let last;
 for(const i of [active,...BINANCE_BASES.map((_,i)=>i).filter(i=>i!==active)]){
  try{const r=await fetch(BINANCE_BASES[i]+path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(4000)].filter(Boolean))});if(!r.ok)throw Error('Binance HTTP '+r.status);const body=await r.json();if(body?.code<0)throw Error(body.msg);active=i;return body;}catch(e){if(signal?.aborted)throw e;last=e;}
 }throw last;
}
export function parseBinanceFlow(raw,step,now){
 const byTime=new Map();
 for(const r of raw){const t=Number(r[0]),q=Number(r[7]),buy=Number(r[10]),end=Number(r[6]);
  if(!Number.isSafeInteger(t)||t%step||t>now||end!==t+step-1||![q,buy].every(Number.isFinite)||q<0||buy<0||buy>q)throw Error('Invalid Binance taker kline');
  const sell=q-buy;byTime.set(t,{t,q,buy,sell,net:buy-sell,nf:q?100*(buy-sell)/q:null,flowSource:'BINANCE_KLINE_TAKER_USDT'});
 }return [...byTime.values()].sort((a,b)=>a.t-b.t);
}
export function attachBinanceFlow(bars,flow){const m=new Map(flow.map(r=>[r.t,r]));return bars.flatMap(b=>m.has(b.t)?[{...b,...m.get(b.t)}]:[]);}
export function binanceOiSamples(rows,step,now){
 if(!Array.isArray(rows))throw Error('Invalid Binance OI history');
 return rows.map(r=>({symbol:r.symbol,timestamp:Number(r.timestamp),sumOpenInterest:Number(r.sumOpenInterest),source:'BINANCE_OI_BOUNDARY'})).filter(r=>r.symbol==='BTCUSDT'&&Number.isSafeInteger(r.timestamp)&&r.timestamp>0&&r.timestamp%step===0&&r.timestamp<=now&&Number.isFinite(r.sumOpenInterest)&&r.sumOpenInterest>0);
}

