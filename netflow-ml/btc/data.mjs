import {STEPS,sessionAt} from './engine.mjs?v=20261204-native4';
export const BASE='https://openapi.okx.com',INST='BTC-USDT-SWAP',SOURCE='OKX';
const KEY='netflow-ml-btc:okx-history:v1',memo=new Map();let info=null,infoAt=0,offset=0,clockAt=0,lastSave=0;
const period=x=>x==='1h'?'1H':x;
const statisticsMemo=new Map(),statisticsPending=new Map();let statisticsBlockedUntil=0,statsSnapshotAt=0;
export function readStatisticsRows(snapshot,path,now=Date.now(),maxAge=1800000){
 const u=new URL(path,BASE),p=u.searchParams.get('period'),end=Number(u.searchParams.get('end')||Infinity),limit=Number(u.searchParams.get('limit')||100);
 if(snapshot?.source!=='OKX'||snapshot.instId!==INST||snapshot.period!==p||!Number.isFinite(snapshot.collectedAt)||now-snapshot.collectedAt>maxAge||snapshot.collectedAt>now+60000)throw Error('Bản thống kê OKX chưa có hoặc quá hạn');
 const rows=path.includes('taker-volume-contract')?snapshot.flow:snapshot.oi;
 if(!Array.isArray(rows)||!rows.length||rows.some(r=>!Array.isArray(r)||r.length<3||!r.slice(0,3).every(v=>Number.isFinite(Number(v)))||Number(r[1])<0||Number(r[2])<0))throw Error('Thống kê OKX không hợp lệ');
 return rows.filter(r=>Number(r[0])<end).sort((a,b)=>Number(b[0])-Number(a[0])).slice(0,limit);
}
let statisticsHead=null,statisticsHeadAt=0,statisticsHeadPending=null;
export async function resolveStatisticsHead({fetcher=globalThis.fetch,storage=globalThis.localStorage,now=Date.now()}={}){
 if(statisticsHead&&now-statisticsHeadAt<120000)return statisticsHead;
 try{const saved=JSON.parse(storage?.getItem('netflow-ml-btc:okx-statistics-head:v1')||'null');if(/^[a-f0-9]{40}$/.test(saved?.sha)&&now-saved.at>=0&&now-saved.at<120000){statisticsHead=saved.sha;statisticsHeadAt=saved.at;return statisticsHead;}}catch{}
 if(!statisticsHeadPending)statisticsHeadPending=(async()=>{try{
  const response=await fetcher('https://api.github.com/repos/trongdatfx-hash/D-github-thanh/git/ref/heads/main',{cache:'no-store',signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw Error('GitHub head HTTP '+response.status);const body=await response.json(),sha=body.object?.sha;
  if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid statistics revision');
  statisticsHead=sha;statisticsHeadAt=now;try{storage?.setItem('netflow-ml-btc:okx-statistics-head:v1',JSON.stringify({sha,at:now}));}catch{}
  return sha;
 }catch{statisticsHead='main';statisticsHeadAt=now;return 'main';}finally{statisticsHeadPending=null;}})();
 return statisticsHeadPending;
}
export async function statisticsSnapshot(p,signal){
 if(!['5m','15m','30m','1H'].includes(p))throw Error('Khung OKX không hỗ trợ');
 const old=statisticsMemo.get(p);if(old&&Date.now()-old.at<60000)return old.data;
 if(!statisticsPending.has(p)){const task=(async()=>{const revision=await resolveStatisticsHead();const url=`https://raw.githubusercontent.com/trongdatfx-hash/D-github-thanh/${revision}/netflow-ml/btc/data/okx-statistics-${p}.json?v=${Math.floor(Date.now()/60000)}`;const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6000)});if(!r.ok)throw Error('Chưa có bản thống kê OKX dùng chung');const data=await r.json();readStatisticsRows(data,`/api/v5/rubik/stat/taker-volume-contract?period=${p}`,Date.now(),86400000);statisticsMemo.set(p,{at:Date.now(),data});return data;})();statisticsPending.set(p,task);void task.finally(()=>statisticsPending.delete(p)).catch(()=>{});}
 const data=await statisticsPending.get(p);signal?.throwIfAborted();return data;
}
async function statisticsFallback(path,signal){const data=await statisticsSnapshot(new URL(path,BASE).searchParams.get('period'),signal);const rows=readStatisticsRows(data,path,Date.now(),86400000);statsSnapshotAt=data.collectedAt;Object.defineProperty(rows,'asOf',{value:data.collectedAt});return rows;}
export async function okxRequest(path,signal){
 if(!path.startsWith('/api/v5/'))throw Error('Chỉ hỗ trợ API OKX');
 const stats=path.startsWith('/api/v5/rubik/stat/');if(stats&&Date.now()<statisticsBlockedUntil)return statisticsFallback(path,signal);
 let r;try{r=await fetch(BASE+path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)].filter(Boolean))});}catch(e){if(signal?.aborted)throw e;if(stats){statisticsBlockedUntil=Date.now()+300000;return statisticsFallback(path,signal);}throw Error(`OKX ${path}: ${e.message}`,{cause:e});}
 if(!r.ok)throw Error('OKX HTTP '+r.status);const body=await r.json();if(body.code!=='0'||!Array.isArray(body.data))throw Error('OKX: '+(body.msg||body.code));return body.data;
}
export const getJSON=okxRequest;
async function cached(path,ttl,signal,get){
 const old=memo.get(path);if(get===okxRequest&&old&&Date.now()-old.at<ttl)return old.rows;
 const rows=await get(path,signal);signal?.throwIfAborted();if(get===okxRequest){memo.set(path,{at:Date.now(),rows});while(memo.size>40)memo.delete(memo.keys().next().value);}return rows;
}
export function validateOkxSwap(rows){
 const c=rows.find(c=>c.instId===INST);if(!c||c.instType!=='SWAP'||c.state!=='live'||c.settleCcy!=='USDT'||c.ctValCcy!=='BTC'||!(Number(c.ctVal)>0)||!(Number(c.ctMult||1)>0))throw Error('OKX chưa xác nhận BTC-USDT-SWAP USDT perpetual');return c;
}
export function parseOkxCandles(raw,step,now){
 const map=new Map();for(const r of raw){
  const [t,o,h,l,c,contracts,v,q]=r.slice(0,8).map(Number),end=t+step-1;
  if(![t,o,h,l,c,contracts,v,q].every(Number.isFinite)||t%step||t>now||l<=0||h<Math.max(o,c)||l>Math.min(o,c)||contracts<0||v<0||q<0)throw Error('Nến OKX không hợp lệ');
  map.set(t,{t,end,o,h,l,c,v,qCandle:q,contracts,confirmed:r[8]==='1',...sessionAt(t)});
 }return [...map.values()].sort((a,b)=>a.t-b.t);
}
export function attachOkxFlow(bars,flow){
 const byTime=new Map();for(const r of flow){const [t,sell,buy]=r.map(Number);if(![t,sell,buy].every(Number.isFinite)||sell<0||buy<0)throw Error('Taker OKX không hợp lệ');byTime.set(t,{sell,buy});}
 return bars.flatMap(b=>{const f=byTime.get(b.t);if(!f)return [];const q=f.buy+f.sell;return [{...b,...f,q,net:f.buy-f.sell,nf:q>0?100*(f.buy-f.sell)/q:null,flowSource:'OKX_CONTRACT_TAKER_USDT'}];});
}
async function candlesSince(interval,start,now,get,signal){
 const step=STEPS[interval]??60000,all=[];let end=now+1;
 for(let page=0;page<50;page++){
  const rows=await get(`/api/v5/market/history-candles?instId=${INST}&bar=${period(interval)}&after=${end}&limit=100`,signal);
  if(!rows.length)break;all.push(...rows);const oldest=Math.min(...rows.map(r=>Number(r[0])));if(oldest<=start||rows.length<100||oldest>=end)break;end=oldest;
 }return parseOkxCandles(all,step,now).filter(r=>r.t>=start);
}
async function flowSince(interval,start,get,signal){
 let end='',all=[];
 for(let page=0;page<15;page++){
  if(page)await new Promise((resolve,reject)=>{const id=setTimeout(resolve,450);signal?.addEventListener('abort',()=>{clearTimeout(id);reject(signal.reason);},{once:true});});
  const path=`/api/v5/rubik/stat/taker-volume-contract?instId=${INST}&period=${period(interval)}&unit=2&limit=100${end?'&end='+end:''}`;
  const rows=await get(path,signal);if(!rows.length)break;all.push(...rows);const oldest=Math.min(...rows.map(r=>Number(r[0])));if(oldest<=start||rows.length<100||end&&oldest>=Number(end))break;end=String(oldest);
 }return all;
}
export function readOkxHistory(interval,days,now=Date.now(),storage=globalThis.localStorage){
 try{const s=JSON.parse(storage?.getItem(KEY)||'null');return s?.source===SOURCE&&s.interval===interval&&s.days===days&&now-s.serverTime<86400000&&Array.isArray(s.BTCUSDT)&&s.BTCUSDT.every(r=>['OKX_CONTRACT_TAKER_USDT','OKX_TRADES_COMPLETE'].includes(r.flowSource))?s:null;}catch{return null;}
}
export async function load(interval,days,{signal,get=okxRequest,previous=null,storage=globalThis.localStorage,onPreview=null,getSnapshot=get===okxRequest?statisticsSnapshot:null}={}){
 const step=STEPS[interval];if(!step||![7,14,30].includes(days))throw Error('Khung/lịch sử không hợp lệ');
 const saved=previous?.source===SOURCE&&previous.interval===interval&&previous.days===days?previous:readOkxHistory(interval,days,Date.now(),storage);
 if(saved?.BTCUSDT?.length&&onPreview)onPreview({...saved,partial:true,historical:true});
 const bundleTask=getSnapshot?getSnapshot(period(interval),signal).catch(()=>null):Promise.resolve(null);
 const clockTask=(async()=>{if(get!==okxRequest||Date.now()-clockAt>30000){const rows=await get('/api/v5/public/time',signal);const time=Number(rows[0]?.ts);if(!Number.isFinite(time))throw Error('Giờ OKX không hợp lệ');offset=time-Date.now();clockAt=Date.now();}return Date.now()+offset;})();
 const contractTask=(async()=>{if(get!==okxRequest||!info||Date.now()-infoAt>900000){info=validateOkxSwap(await get('/api/v5/public/instruments?instType=SWAP&instId='+INST,signal));infoAt=Date.now();}return info;})();
 const [now,contract]=await Promise.all([clockTask,contractTask]);signal?.throwIfAborted();
 const start=Math.floor(Math.max(now-days*86400000,now-1438*step)/step)*step;
 const source=previous?.source===SOURCE&&previous.interval===interval&&previous.days===days?previous:readOkxHistory(interval,days,now,storage);
 const reusable=!!source?.BTCUSDT?.length;
 const bundle=await bundleTask;
 const [latest,tail]=await Promise.all([get(`/api/v5/market/candles?instId=${INST}&bar=${period(interval)}&limit=100`,signal),bundle?Promise.resolve(bundle.flow.slice(0,100)):cached(`/api/v5/rubik/stat/taker-volume-contract?instId=${INST}&period=${period(interval)}&unit=2&limit=100`,10000,signal,get)]);
 if(bundle)statsSnapshotAt=bundle.collectedAt;
 const latestBars=parseOkxCandles(latest,step,now),firstFlow=attachOkxFlow(latestBars,tail);
 const contracts=[{...contract,symbol:'BTCUSDT',contractType:'OKX_PERPETUAL'}];
 if(!reusable&&onPreview&&firstFlow.length)onPreview({source:SOURCE,interval,days,serverTime:now,contracts,partial:true,BTCUSDT:firstFlow});
 let bars=latestBars,flow=tail;
 if(!reusable&&latestBars[0]?.t>start){[bars,flow]=bundle?.candles?.length?[parseOkxCandles(bundle.candles,step,now).filter(r=>r.t>=start),bundle.flow]:await Promise.all([candlesSince(interval,start,now,get,signal),flowSince(interval,start,get,signal)]);const cm=new Map(bars.map(r=>[r.t,r]));for(const r of latestBars)cm.set(r.t,r);bars=[...cm.values()];flow=[...flow,...tail];}
 const fresh=attachOkxFlow(bars,flow),merged=new Map((source?.BTCUSDT??[]).filter(r=>r.t>=start).map(r=>[r.t,r]));for(const r of fresh)merged.set(r.t,r);
 const BTCUSDT=[...merged.values()].sort((a,b)=>a.t-b.t);if(!BTCUSDT.length)throw Error('Chưa có cặp nến + taker OKX');
 signal?.throwIfAborted();
 const result={source:SOURCE,instId:INST,serverTime:now,interval,days,incremental:reusable,contracts,BTCUSDT,statsSnapshotAt,flowAt:Number(tail[0]?.[0]),coverageDays:(now-BTCUSDT[0].t)/86400000};
 if(Date.now()-lastSave>60000){try{storage?.setItem(KEY,JSON.stringify(result));lastSave=Date.now();}catch{}}
 return result;
}
export async function tpoMinuteRows(start,end,signal,get=okxRequest){
 const rows=await candlesSince('1m',start,end+1,get,signal);return rows.filter(r=>r.t<=end).map(r=>[r.t,r.o,r.h,r.l,r.c,r.v,r.end,r.qCandle]);
}
export async function oiHistoryRows(interval,limit,signal,get=okxRequest){
 let end='',out=[];
 for(let page=0;out.length<limit&&page<5;page++){
  const rows=await get(`/api/v5/rubik/stat/contracts/open-interest-history?instId=${INST}&period=${period(interval)}&limit=${Math.min(100,limit-out.length)}${end?'&end='+end:''}`,signal);if(!rows.length)break;
  out.push(...closedOiSamples(rows,interval,Math.min(Date.now()+offset,rows.asOf??Infinity)));
  const oldest=Math.min(...rows.map(r=>Number(r[0])));if(end&&oldest>=Number(end))break;end=String(oldest);
 }return [...new Map(out.map(r=>[r.timestamp,r])).values()].sort((a,b)=>a.timestamp-b.timestamp).slice(-limit);
}






export function closedOiSamples(rows,interval,now){const step=STEPS[interval];if(!step)throw Error('Unsupported OI interval');return rows.filter(r=>Number(r[0])+step<=now).map(r=>({symbol:'BTCUSDT',timestamp:Number(r[0])+step,sumOpenInterest:Number(r[2]),source:'OKX_PERIOD_CLOSE'}));}


