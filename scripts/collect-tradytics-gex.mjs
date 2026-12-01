import {buildDexSnapshot,validateDexSnapshot} from '../netflow-stumpy/dex-tradytics.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {recordCollection} from '../netflow-stumpy/gex-collection-status.mjs';
import {TRADYTICS_DTE,eowDte,buildTradyticsSnapshot,targetReference,validateTradyticsSnapshot,shouldReplaceTradytics,normalizeExposure} from '../netflow-stumpy/gex-tradytics.mjs';
import {collectionSlot,scheduledCollection,newYorkTime,isCurrentRthSnapshot,requiresCurrentRth,GEX_SESSIONS} from './gex-update-schedule.mjs';
export async function runGexCollection({now=Date.now(),env=process.env,fetcher=fetch,read=readFile,write=writeFile,ensureDir=mkdir}={}){
  const startedAt=new Date(now).toISOString();
  const statusDest=new URL('../netflow-stumpy/data/gex-collection-status.json',import.meta.url);
  let previous;try{previous=JSON.parse(await read(statusDest,'utf8'));}catch{}
  const scheduled=env.GEX_SCHEDULE?scheduledCollection(now,previous):null;
  const slBreak=['sl-break','market-event'].includes(env.GEX_TRIGGER);
  const slot=slBreak?env.GEX_TRIGGER:(scheduled?.slot??collectionSlot(now,'manual'));
  const mode=slBreak?'condition':env.GEX_SCHEDULE?'schedule':'manual';
  const report={startedAt,finishedAt:startedAt,mode,slot,outcome:'unchanged',groups:{},...(scheduled?.slotKey?{slotKey:scheduled.slotKey}:{})};
async function json(url){
  const source=new URL(url).hostname;
  try{
    const r=await fetcher(url,{signal:AbortSignal.timeout(30000)});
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
  const body=await json(url),normalized=normalizeExposure(body),time=Date.parse(normalized.snapshotAt);
  report.groups[group]={outcome:'unchanged',apiCalled:true,checkedAt:new Date().toISOString(),sourceAt:normalized.snapshotAt,sourceDate:normalized.date};
  if(sourceDay&&body?.data?.date!==sourceDay)throw Error('EOW source date does not match requested session.');
  if(!Number.isFinite(time))throw Error('Thiếu thời gian snapshot SPX.');
  if(currentRth&&!isCurrentRthSnapshot({snapshotAt:new Date(time).toISOString()},now)){console.log('Provider has not published a current RTH snapshot. Previous source timestamp and profile preserved.');report.groups[group].outcome='waiting';return;}
  let old;try{old=validateTradyticsSnapshot(JSON.parse(await read(dest,'utf8')));}catch{}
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
  await ensureDir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await write(dest,JSON.stringify(snapshot,null,2)+'\n');
  report.groups[group].outcome='updated';
  console.log('Đã cập nhật Tradytics SPX '+group+': phiên '+snapshot.date+', '+snapshot.rows.length+' strike.');
  return body.data.date;
}
async function collectDex({key,sourceDay}){
  const dest=new URL('../netflow-stumpy/data/dex-tradytics.json',import.meta.url);
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [k,v] of Object.entries({symbol:'SPX',greek:'delta',by:'strike',dte:5,apiKey:key}))url.searchParams.set(k,v);
  if(sourceDay||slBreak||requiresCurrentRth(slot))url.searchParams.set('date',sourceDay??newYorkTime(now).day);
  console.log('Collection slot: '+slot+'; source: Tradytics SPX DEX 5DTE.');
  const body=await json(url),snapshot=buildDexSnapshot(body,null,now);
  report.groups.dex5dte={outcome:'unchanged',apiCalled:true,checkedAt:new Date().toISOString(),sourceAt:snapshot.snapshotAt,sourceDate:snapshot.date};
  if(sourceDay&&snapshot.date!==sourceDay)throw Error('DEX source session mismatch.');
  if((slBreak||requiresCurrentRth(slot))&&!isCurrentRthSnapshot(snapshot,now)){report.groups.dex5dte.outcome='waiting';return;}
  let old;try{old=validateDexSnapshot(JSON.parse(await read(dest,'utf8')));}catch{}
  if(old&&Date.parse(old.snapshotAt)>=Date.parse(snapshot.snapshotAt))return;
  await ensureDir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await write(dest,JSON.stringify({...snapshot,collectionSlot:slot},null,2)+'\n');
  report.groups.dex5dte.outcome='updated';
  console.log('Đã cập nhật Tradytics SPX DEX 5DTE: phiên '+snapshot.date+', '+snapshot.rows.length+' strike.');
}
  const publicError=e=>{
    const code=/HTTP (\d{3})/.exec(String(e?.message));
    return code?'HTTP '+code[1]:/secret/.test(String(e?.message))?'Thiếu khóa API':'Không lấy được dữ liệu hợp lệ';
  };
  try{
    if((slBreak&&!isCurrentRthSnapshot({snapshotAt:startedAt},now))||slot==='skip'){
      report.outcome='skipped';
      console.log('Outside the collection window; no API call.');
    }else{
      const key=env.TRADYTICS_API_KEY?.trim();if(!key)throw Error('Thiếu secret TRADYTICS_API_KEY.');
      let sourceDay;
      try{sourceDay=await collectGroup({now,slot,slBreak,key,group:'5dte'});}
      catch(e){report.groups['5dte']={outcome:'error',apiCalled:true,error:publicError(e)};console.error('5DTE collection failed; previous snapshot preserved.');}
      if(sourceDay||report.groups['5dte']?.outcome==='error'){
        try{await collectGroup({now,slot,slBreak,key,group:'eow',sourceDay:sourceDay??newYorkTime(now).day});}
        catch(e){report.groups.eow={outcome:'error',apiCalled:true,error:publicError(e)};console.error('EOW collection failed; previous snapshot preserved.');}
      }else{
        report.groups.eow={outcome:'waiting',apiCalled:false};
      }
      try{await collectDex({key,sourceDay});}
      catch(e){report.groups.dex5dte={outcome:'error',apiCalled:true,error:publicError(e)};console.error('DEX 5DTE collection failed; previous snapshot preserved.');}
      const outcomes=Object.values(report.groups).map(g=>g.outcome);
      report.outcome=['error','updated','waiting','unchanged'].find(o=>outcomes.includes(o))??'waiting';
    }
  }catch(e){
    report.outcome='error';
    for(const group of ['5dte','eow','dex5dte'])report.groups[group]??={outcome:'error',apiCalled:false,error:publicError(e)};
  }
  report.finishedAt=new Date(Math.max(now,Date.now())).toISOString();
  // Idle heartbeats must not create a commit/Pages deployment every 15 minutes.
  // Keep the last real scheduled receipt visible until another slot is due.
  if(mode==='schedule'&&slot==='skip')return report;
  const dest=statusDest;
  await ensureDir(new URL('../netflow-stumpy/data/',import.meta.url),{recursive:true});
  await write(dest,JSON.stringify(recordCollection(previous,report),null,2)+'\n');
  return report;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  runGexCollection().then(r=>{if(r.outcome==='error')process.exitCode=1;}).catch(()=>{console.error('Không ghi được trạng thái thu thập GEX.');process.exitCode=1;});
}

