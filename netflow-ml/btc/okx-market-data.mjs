import {sessionAt} from './engine.mjs?v=20261204-native4';
export const INST='BTC-USDT-SWAP',BASE='https://openapi.okx.com';
export async function okxRequest(path,signal){
 if(!path.startsWith('/api/v5/'))throw Error('Unsupported OKX endpoint');
 const r=await fetch(BASE+path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)].filter(Boolean))});
 if(!r.ok)throw Error('OKX HTTP '+r.status);const b=await r.json();if(b.code!=='0'||!Array.isArray(b.data))throw Error('OKX: '+(b.msg||b.code));return b.data;
}
export function parseOkxCandles(raw,step,now){
 const map=new Map();for(const r of raw){
  const [t,o,h,l,c,contracts,v,q]=r.slice(0,8).map(Number),end=t+step-1;
  if(![t,o,h,l,c,contracts,v,q].every(Number.isFinite)||t%step||t>now||l<=0||h<Math.max(o,c)||l>Math.min(o,c)||contracts<0||v<0||q<0)throw Error('Nến OKX không hợp lệ');
  map.set(t,{t,end,o,h,l,c,v,qCandle:q,contracts,confirmed:r[8]==='1',...sessionAt(t)});
 }return [...map.values()].sort((a,b)=>a.t-b.t);
}
export async function tpoMinuteRows(start,end,signal,get=okxRequest){
 const out=[];let cursor=end+1;
 for(let page=0;page<50;page++){
  const rows=await get('/api/v5/market/history-candles?instId='+INST+'&bar=1m&after='+cursor+'&limit=100',signal);if(!rows.length)break;
  out.push(...rows);const oldest=Math.min(...rows.map(r=>Number(r[0])));if(oldest<=start||rows.length<100||oldest>=cursor)break;cursor=oldest;
 }return parseOkxCandles(out,60000,end+1).filter(r=>r.t>=start&&r.t<=end).map(r=>[r.t,r.o,r.h,r.l,r.c,r.v,r.end,r.qCandle]);
}

