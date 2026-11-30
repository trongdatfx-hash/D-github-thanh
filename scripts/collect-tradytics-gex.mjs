import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {buildTradyticsSnapshot,targetReference,validateTradyticsSnapshot,shouldReplaceTradytics} from '../netflow-stumpy/gex-tradytics.mjs';
const dest=new URL('../netflow-stumpy/data/gex-tradytics.json',import.meta.url);
async function json(url){
  const source=new URL(url).hostname;
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw Error(source+' HTTP '+r.status);
    return await r.json();
  }catch(e){throw Error(/^[-\w.]+ HTTP \d+$/.test(e.message)?e.message:source+' did not return valid JSON.');}
}
async function main(){
  const key=process.env.TRADYTICS_API_KEY?.trim();if(!key)throw Error('Thi?u secret TRADYTICS_API_KEY.');
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [k,v] of Object.entries({symbol:'SPX',greek:'gamma',by:'strike',apiKey:key}))url.searchParams.set(k,v);
  const body=await json(url),time=Date.parse(body?.data?.time);
  if(!Number.isFinite(time))throw Error('Thi?u th?i gian snapshot SPX.');
  let old;try{old=validateTradyticsSnapshot(JSON.parse(await readFile(dest,'utf8')));}catch{}
  if(old&&time<=Date.parse(old.snapshotAt)){console.log('Kh�ng c� snapshot m?i; gi? phi�n '+old.date);return;}
  let reference;
  for(const host of ['https://fapi.binance.com','https://fapi1.binance.com']){
    try{
      const path='/fapi/v1/aggTrades';
      const trades=await json(host+path+'?symbol=SPYUSDT&startTime='+(time-60000)+'&endTime='+time+'&limit=1000');
      reference=targetReference(trades,body.data.time);break;
    }catch{}
  }
  // aggTrades is limited to two days. Closed historical M1 candles remain available.
  if(!reference){
    for(const host of ['https://fapi.binance.com','https://fapi1.binance.com']){
      try{
        const candles=await json(host+'/fapi/v1/klines?symbol=SPYUSDT&interval=1m&startTime='+(time-120000)+'&endTime='+time+'&limit=3');
        reference={...targetReference(candles.map(r=>({T:r[6],p:r[4]})),body.data.time),kind:'m1-close'};break;
      }catch{}
    }
  }
  if(!reference)console.log('Source snapshot collected. SPYUSDT calibration will be resolved by each viewing device; no live-price substitution.');
  const snapshot=buildTradyticsSnapshot(body,reference);validateTradyticsSnapshot(snapshot);
  if(!shouldReplaceTradytics(old,snapshot))return;
  await mkdir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await writeFile(dest,JSON.stringify(snapshot,null,2)+'\n');
  console.log('�? c?p nh?t Tradytics SPX: phi�n '+snapshot.date+', '+snapshot.rows.length+' strike.');
}
main().catch(e=>{console.error('GEX update failed: '+String(e.message).replace(/tdy_[A-Za-z0-9_-]+/g,'[redacted]')+' Previous snapshot preserved.');process.exitCode=1;});
