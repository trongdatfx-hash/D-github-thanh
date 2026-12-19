import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {fromTradytics, fromTradytics0dte, validatePairSnapshot} from '../netflow-stumpy/gex-pair-data.mjs';
import {isUsMarketTradingDay} from '../netflow-stumpy/market-calendar.mjs';
import {closeMinute} from '../netflow-stumpy/rth-structure.mjs';

const folder = new URL('../netflow-stumpy/data/', import.meta.url);
export function collectionSlot(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  const day = parts.year+'-'+parts.month+'-'+parts.day;
  const minute = Number(parts.hour)*60+Number(parts.minute);
  if (!isUsMarketTradingDay(day) || minute < 571 || minute >= closeMinute(day)) return null;
  // Same cadence as the earlier collector: 12 five-minute, 6 ten-minute,
  // then 3 twenty-minute slots. A delayed run uses the latest due slot.
  const slots = [...Array.from({length:12},(_,i)=>571+i*5),
    ...Array.from({length:6},(_,i)=>636+i*10),
    ...Array.from({length:3},(_,i)=>706+i*20)];
  const slot = slots.filter(n=>n<=minute).at(-1);
  if (minute >= 766) return null;
  return day+'/'+slot;
}
export async function collect({now=Date.now(), key=process.env.TRADYTICS_API_KEY,
  fetcher=fetch, manual=false, read=readFile, write=writeFile, ensure=mkdir}={}) {
  const slot = manual ? null : collectionSlot(now);
  if (!manual && !slot) return {skipped:true};
  const receiptUrl = new URL('gex-spx-update-status.json', folder);
  let previous = {};
  try { previous = JSON.parse(await read(receiptUrl,'utf8')); } catch {}
  if (slot && previous.slot === slot && previous.complete) return {skipped:true};
  if (!key?.trim()) throw Error('Thiếu TRADYTICS_API_KEY trong GitHub Actions.');
  await ensure(folder,{recursive:true});
  const results = {};
  for (const dte of [5,0]) {
    const dest = new URL(dte===5?'gex-spy-5dte.json':'gex-spx-0dte.json',folder);
    try {
      const url = new URL('https://tradytics.com/api/public/v1/options/exposure'+(dte===0?'/0dte':''));
      const params=dte===0?{symbol:'SPX',view:'strikes',apiKey:key.trim()}
        :{symbol:'SPY',greek:'gamma',by:'strike',dte,apiKey:key.trim()};
      for (const [k,v] of Object.entries(params))
        url.searchParams.set(k,String(v));
      if (slot&&dte!==0) url.searchParams.set('date',slot.slice(0,10));
      const response = await fetcher(url.href,{signal:AbortSignal.timeout(30000)});
      if (!response.ok) throw Error('HTTP '+response.status);
      const body=await response.json();
      const next = dte===0?fromTradytics0dte(body,now):fromTradytics(body,dte,now);
      if (slot && next.date !== slot.slice(0,10)) throw Error('Nguồn chưa có phiên hiện tại.');
      let old;
      try { old=validatePairSnapshot(JSON.parse(await read(dest,'utf8')),dte); } catch {}
      if (old && Date.parse(old.snapshotAt)>=Date.parse(next.snapshotAt)) {
        results[dte] = {state:'unchanged',snapshotAt:old.snapshotAt};
        continue;
      }
      await write(dest,JSON.stringify(next,null,2)+'\n');
      results[dte] = {state:'updated',snapshotAt:next.snapshotAt};
    } catch (error) {
      // Avoid printing request URLs or provider responses.
      const message = /^HTTP \d{3}$/.test(error.message) ? error.message : 'Không nhận được phổ hợp lệ của phiên.';
      results[dte] = {state:'error',message};
    }
  }
  const report = {slot,checkedAt:new Date(now).toISOString(),results,
    complete:Object.values(results).every(r=>r.state!=='error')};
  await write(receiptUrl,JSON.stringify(report,null,2)+'\n');
  return report;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  collect({manual:process.env.GEX_MANUAL==='true'}).then(r=>{
    console.log(JSON.stringify(r));
    if (r.complete===false) process.exitCode=1;
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
