import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {TRADYTICS_DTE,eowDte,buildTradyticsSnapshot,targetReference,validateTradyticsSnapshot,shouldReplaceTradytics} from '../netflow-stumpy/gex-tradytics.mjs';
import {collectionSlot,newYorkTime,isCurrentRthSnapshot,requiresCurrentRth,GEX_SESSIONS} from './gex-update-schedule.mjs';
async function json(url){
  const source=new URL(url).hostname;
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw Error(source+' HTTP '+r.status);
    return await r.json();
  }catch(e){throw Error(/^[-\w.]+ HTTP \d+$/.test(e.message)?e.message:source+' did not return valid JSON.');}
}
async function collectGroup({now,slot,slBreak,key,group,sourceDay=null}){
  const dest=new URL('../netflow-stumpy/data/'+(group==='eow'?'gex-tradytics-eow.json':'gex-tradytics.json'),import.meta.url);
  const dte=group==='eow'?eowDte(sourceDay):TRADYTICS_DTE;
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [k,v] of Object.entries({symbol:'SPX',greek:'gamma',by:'strike',dte,apiKey:key}))url.searchParams.set(k,v);
  const currentRth=slBreak||requiresCurrentRth(slot);
  console.log('Collection slot: '+slot+'; source: Tradytics SPX within '+dte+' days to expiry.');
  if(sourceDay||currentRth)url.searchParams.set('date',sourceDay??newYorkTime(now).day);
  const body=await json(url),time=Date.parse(body?.data?.time);
  if(sourceDay&&body?.data?.date!==sourceDay)throw Error('EOW source date does not match requested session.');
  if(!Number.isFinite(time))throw Error('Thiếu thời gian snapshot SPX.');
  if(currentRth&&!isCurrentRthSnapshot({snapshotAt:new Date(time).toISOString()},now)){console.log('Provider has not published a current RTH snapshot. Previous source timestamp and profile preserved.');return;}
  let old;try{old=validateTradyticsSnapshot(JSON.parse(await readFile(dest,'utf8')));}catch{}
  if(!shouldReplaceTradytics(old,{snapshotAt:new Date(time).toISOString(),dte,group})){console.log(group+': Không có snapshot mới; giữ phiên '+old.date);return body.data.date;}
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
  const snapshot={...buildTradyticsSnapshot(body,reference,now,{dte,group}),collectionSlot:slot,collectionLabel:GEX_SESSIONS.find(s=>s.id===slot)?.label??'MANUAL'};validateTradyticsSnapshot(snapshot);
  if(!shouldReplaceTradytics(old,snapshot))return body.data.date;
  await mkdir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await writeFile(dest,JSON.stringify(snapshot,null,2)+'\n');
  console.log('Đã cập nhật Tradytics SPX '+group+': phiên '+snapshot.date+', '+snapshot.rows.length+' strike.');
  return body.data.date;
}
async function main(){
  const now=Date.now(),slBreak=['sl-break','market-event'].includes(process.env.GEX_TRIGGER),slot=slBreak?process.env.GEX_TRIGGER:collectionSlot(now,process.env.GEX_SCHEDULE||'manual');
  if(slBreak&&!isCurrentRthSnapshot({snapshotAt:new Date(now).toISOString()},now)){console.log('SL trigger outside RTH; no API call.');return;}
  if(slot==='skip'){console.log('Outside the New York RTH collection window or market holiday; no API call.');return;}
  const key=process.env.TRADYTICS_API_KEY?.trim();if(!key)throw Error('Thiếu secret TRADYTICS_API_KEY.');
  // Keep the existing 5DTE collection first; publish each group independently.
  let sourceDay,failed=false;
  try{sourceDay=await collectGroup({now,slot,slBreak,key,group:'5dte'});}catch(e){failed=true;console.error('5DTE collection failed; previous snapshot preserved.');}
  // Use the actual provider session, including pre-open snapshots from the prior day.
  // If 5DTE failed, the current session is requested explicitly for EOW.
  if(sourceDay||failed){
    try{await collectGroup({now,slot,slBreak,key,group:'eow',sourceDay:sourceDay??newYorkTime(now).day});}
    catch(e){failed=true;console.error('EOW collection failed; previous snapshot preserved: '+String(e.message).replace(/tdy_[A-Za-z0-9_-]+/g,'[redacted]'));}
  }
  if(failed)process.exitCode=1;
}
main().catch(e=>{console.error('GEX update failed: '+String(e.message).replace(/tdy_[A-Za-z0-9_-]+/g,'[redacted]')+' Previous snapshot preserved.');process.exitCode=1;});
