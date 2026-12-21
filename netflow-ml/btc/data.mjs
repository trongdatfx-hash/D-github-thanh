import {STEPS} from './engine.mjs?v=20261220-btc-chart-perf1';
import {okxRequest,parseOkxCandles,INST,tpoMinuteRows} from './okx-market-data.mjs?v=20261205-hybrid1';
import {binanceRequest,parseBinanceFlow,attachBinanceFlow,binanceOiSamples} from './binance-flow.mjs?v=20261205-hybrid1';
export {okxRequest,parseOkxCandles,INST,tpoMinuteRows};
export const getJSON=binanceRequest,SOURCE='OKX_PRICE_BINANCE_FLOW',BASE='https://fapi.binance.com';
const KEY='netflow-ml-btc:okx-price-binance-flow:v1';let lastSave=0;
const period=i=>i==='1h'?'1H':i;
async function limited(items,fn){const out=[];let next=0;await Promise.all(Array.from({length:Math.min(3,items.length)},async()=>{while(next<items.length){const i=next++;out[i]=await fn(items[i]);}}));return out.flat();}
export async function load(interval,days,{signal,get=binanceRequest,getPrice=okxRequest,previous=null,storage=globalThis.localStorage,onPreview=null,minimumHistoryMs=0,warmupStart=null}={}){
 const step=STEPS[interval],now=Date.now();if(!step||![7,14,30].includes(days))throw Error('Invalid timeframe');
 const defaultHistoryMs=Math.min(days*86400000,1438*step);
 const displaySpanMs=warmupStart?days*86400000:Math.min(days*86400000,Math.max(defaultHistoryMs,minimumHistoryMs));
 const displayStart=Math.floor((now-displaySpanMs)/step)*step;
 const start=warmupStart?Math.min(displayStart,warmupStart(now,days,step)):displayStart;
 const historySpanMs=now-start;
 const coversHistory=data=>data?.source===SOURCE&&data.interval===interval&&
   (warmupStart?Number.isFinite(data.historyStart)&&data.historyStart<=start:data.days===days&&(data.historySpanMs??defaultHistoryMs)>=displaySpanMs);
 let saved=coversHistory(previous)?previous:null;
 if(!saved)try{const s=JSON.parse(storage?.getItem(KEY)||'null');if(coversHistory(s)&&now-s.serverTime<86400000&&s.BTCUSDT?.every(r=>r.flowSource==='BINANCE_KLINE_TAKER_USDT'))saved=s;}catch{}
 const retained=(saved?.BTCUSDT??[]).filter(r=>r.t>=start&&r.t+step<=now).slice(0,-1);
 const cursor=retained.length?retained.at(-1).t+step:start,reusable=retained.length>0;
 const resultFor=bars=>({source:SOURCE,flowSource:'BINANCE',oiSource:'BINANCE',priceSource:'OKX',instId:INST,interval,days,historySpanMs,historyStart:start,displayStart,serverTime:now,contracts:[{symbol:'BTCUSDT',contractType:'OKX_PRICE_BINANCE_FLOW'}],BTCUSDT:bars,coverageDays:bars.length?(now-bars[0].t)/86400000:0,incremental:reusable});
 const tailCount=reusable?3:100;
 const [pt,ft]=await Promise.all([getPrice('/api/v5/market/candles?instId='+INST+'&bar='+period(interval)+'&limit='+tailCount,signal),get('/fapi/v1/klines?symbol=BTCUSDT&interval='+interval+'&limit='+tailCount,signal)]);
 let prices=parseOkxCandles(pt,step,now),flows=parseBinanceFlow(ft,step,now);
 const preview=attachBinanceFlow(prices,flows);if(!reusable&&preview.length&&onPreview)onPreview({...resultFor(preview),partial:true});
 if(!reusable||cursor<Math.min(prices[0]?.t??now,flows[0]?.t??now)){
  const priceEnds=[],flowRanges=[],latest=Math.floor(now/step)*step;
  for(let end=latest+step;end>cursor;end-=300*step)priceEnds.push(end);
  for(let from=cursor;from<=now;from+=500*step)flowRanges.push(from);
  const [pr,fr]=await Promise.all([
   limited(priceEnds,end=>getPrice('/api/v5/market/history-candles?instId='+INST+'&bar='+period(interval)+'&after='+end+'&limit=300',signal)),
   limited(flowRanges,from=>get('/fapi/v1/klines?symbol=BTCUSDT&interval='+interval+'&startTime='+from+'&endTime='+Math.min(now,from+500*step-1)+'&limit=500',signal))
  ]);
  const pm=new Map(parseOkxCandles(pr,step,now).map(r=>[r.t,r]));for(const r of prices)pm.set(r.t,r);prices=[...pm.values()];
  const fm=new Map(parseBinanceFlow(fr,step,now).map(r=>[r.t,r]));for(const r of flows)fm.set(r.t,r);flows=[...fm.values()];
 }
 const merged=new Map(retained.map(r=>[r.t,r]));for(const r of attachBinanceFlow(prices,flows))if(r.t>=start)merged.set(r.t,r);
 const bars=[...merged.values()].sort((a,b)=>a.t-b.t);if(!bars.length)throw Error('Chưa ghép được giá OKX với taker Binance');
 signal?.throwIfAborted();const result=resultFor(bars);
 if(Date.now()-lastSave>60000){try{storage?.setItem(KEY,JSON.stringify(result));lastSave=Date.now();}catch{}}return result;
}
export async function oiHistoryRows(interval,limit,signal,get=binanceRequest){
 const step=STEPS[interval];if(!step)throw Error('Invalid OI timeframe');const out=[];let end='';
 for(let page=0;out.length<limit&&page<4;page++){
  const count=Math.min(500,limit-out.length),raw=await get('/futures/data/openInterestHist?symbol=BTCUSDT&period='+interval+'&limit='+count+(end?'&endTime='+end:''),signal);
  const rows=binanceOiSamples(raw,step,Date.now());if(!rows.length)break;out.push(...rows);const first=Math.min(...rows.map(r=>r.timestamp));if(end&&first>=Number(end))break;end=String(first-1);if(raw.length<count)break;
 }return [...new Map(out.map(r=>[r.timestamp,r])).values()].sort((a,b)=>a.timestamp-b.timestamp).slice(-limit);
}

export function validateOkxSwap(rows){
 const c=rows.find(c=>c.instId===INST);if(!c||c.instType!=='SWAP'||c.state!=='live'||c.settleCcy!=='USDT'||c.ctValCcy!=='BTC'||!(Number(c.ctVal)>0)||!(Number(c.ctMult||1)>0))throw Error('OKX chưa xác nhận BTC-USDT-SWAP');return c;
}

