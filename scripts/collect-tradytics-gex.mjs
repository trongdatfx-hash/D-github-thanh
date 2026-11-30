import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {TRADYTICS_DTE,buildTradyticsSnapshot,targetReference,validateTradyticsSnapshot,shouldReplaceTradytics} from '../netflow-stumpy/gex-tradytics.mjs';
import {collectionSlot,newYorkTime,isCurrentRthSnapshot,requiresCurrentRth,GEX_SESSIONS} from './gex-update-schedule.mjs';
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
  const now=Date.now(),slBreak=['sl-break','market-event'].includes(process.env.GEX_TRIGGER),slot=slBreak?process.env.GEX_TRIGGER:collectionSlot(now,process.env.GEX_SCHEDULE||'manual');
  if(slBreak&&!isCurrentRthSnapshot({snapshotAt:new Date(now).toISOString()},now)){console.log('SL trigger outside RTH; no API call.');return;}
  if(slot==='skip'){console.log('Outside the New York RTH collection window or market holiday; no API call.');return;}
  const key=process.env.TRADYTICS_API_KEY?.trim();if(!key)throw Error('Thiếu secret TRADYTICS_API_KEY.');
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [k,v] of Object.entries({symbol:'SPX',greek:'gamma',by:'strike',dte:TRADYTICS_DTE,apiKey:key}))url.searchParams.set(k,v);
  const currentRth=slBreak||requiresCurrentRth(slot);
  console.log('Collection slot: '+slot+'; source: Tradytics SPX within '+TRADYTICS_DTE+' days to expiry.');
  if(currentRth)url.searchParams.set('date',newYorkTime(now).day);
  const body=await json(url),time=Date.parse(body?.data?.time);
  if(!Number.isFinite(time))throw Error('Thiếu thời gian snapshot SPX.');
  if(currentRth&&!isCurrentRthSnapshot({snapshotAt:new Date(time).toISOString()},now)){console.log('Provider has not published a current RTH snapshot. Previous source timestamp and profile preserved.');return;}
  let old;try{old=validateTradyticsSnapshot(JSON.parse(await readFile(dest,'utf8')));}catch{}
  if(!shouldReplaceTradytics(old,{snapshotAt:new Date(time).toISOString(),dte:TRADYTICS_DTE})){console.log('Không có snapshot mới; giữ phiên '+old.date);return;}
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
  const snapshot={...buildTradyticsSnapshot(body,reference,now,{dte:TRADYTICS_DTE}),collectionSlot:slot,collectionLabel:GEX_SESSIONS.find(s=>s.id===slot)?.label??'MANUAL'};validateTradyticsSnapshot(snapshot);
  if(!shouldReplaceTradytics(old,snapshot))return;
  await mkdir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await writeFile(dest,JSON.stringify(snapshot,null,2)+'\n');
  console.log('Đã cập nhật Tradytics SPX: phiên '+snapshot.date+', '+snapshot.rows.length+' strike.');
}
main().catch(e=>{console.error('GEX update failed: '+String(e.message).replace(/tdy_[A-Za-z0-9_-]+/g,'[redacted]')+' Previous snapshot preserved.');process.exitCode=1;});
