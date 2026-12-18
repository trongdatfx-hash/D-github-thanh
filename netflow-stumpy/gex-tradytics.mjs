import {fetchPublishedExposure} from './exposure-published.mjs?v=20261203-gex-sync1';
import {parseGex} from './gex-profile.mjs?v=20261126-gex3';
import {gexMapping,projectGexStrike} from './gex-calibration.mjs?v=20261126-gex3';
import {gexPotentialCurve} from './gex-potential.mjs?v=20261130-gex-auto8';
const potentialCache=new WeakMap();
function potentialFor(s){
  let cached=potentialCache.get(s.rows);
  if(!cached||cached.spot!==s.spot){cached={spot:s.spot,curve:gexPotentialCurve(s.rows,s.spot)};potentialCache.set(s.rows,cached);}
  return cached.curve;
}

export const TRADYTICS_DTE=5;
export const TRADYTICS_CACHE_KEY='netflow:gex:tradytics:5dte:v1';
export const TRADYTICS_ENABLED_KEY='netflow:gex:tradytics:enabled';
export const TRADYTICS_GROUP_KEY='netflow:gex:tradytics:group';
export const TRADYTICS_SOURCE_KEY='netflow:gex:tradytics:source';
export function tradyticsSource(value){return value==='SPY'?'SPY':'SPX';}
export function gexGroup(s){return s?.group==='eow'?'eow':'5dte';}
export function gexGroupLabel(group){return group==='eow'?'EOW':'5DTE';}
export function gexCacheKey(group,symbol='SPX'){const source=tradyticsSource(symbol);return source==='SPY'?'netflow:gex:tradytics:spy:5dte:v1':group==='eow'?'netflow:gex:tradytics:eow:v1':TRADYTICS_CACHE_KEY;}
export function eowDte(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day??''))throw Error('Thiếu ngày phiên nguồn cho EOW.');
  const weekday=new Date(day+'T12:00:00Z').getUTCDay();
  if(weekday<1||weekday>5)throw Error('EOW cần ngày phiên giao dịch từ thứ Hai đến thứ Sáu.');
  return 5-weekday;
}
export const TRADYTICS_RANGE_KEY='netflow:gex:tradytics:range';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
export function normalizeExposure(body,symbol='SPX',spotFallback=null){
  const expected=tradyticsSource(symbol),d=body?.data,t=Date.parse(d?.time),spot=finite(d?.spot)&&d.spot>0?d.spot:expected==='SPY'&&finite(spotFallback)&&spotFallback>0?spotFallback:null;
  if(d?.symbol!==expected||d.greek!=='gamma'||d.unit!=='usd_per_1pct_move'||!finite(spot)||spot<=0||!Number.isFinite(t)||!/^\d{4}-\d{2}-\d{2}$/.test(d.date??'')||!finite(d.total)||!Array.isArray(d.rows)||!d.rows.length||d.next_cursor)throw Error('Snapshot '+expected+' GEX không đầy đủ hoặc sai đơn vị.');
  if(d.rows.length>5000)throw Error('Quá nhiều strike trong snapshot.');
  const seen=new Set();
  const rows=d.rows.map(r=>{
    if(!finite(r.strike)||r.strike<=0||!finite(r.net)||!finite(r.call)||!finite(r.put)||seen.has(r.strike))throw Error('Strike GEX trùng hoặc không hợp lệ.');
    seen.add(r.strike);return {strike:r.strike,call:r.call,put:r.put,net:r.net};
  }).sort((a,b)=>a.strike-b.strike);
  const sum=rows.reduce((s,r)=>s+r.net,0),gross=rows.reduce((s,r)=>s+Math.abs(r.net),0);
  if(Math.abs(sum-d.total)>Math.max(100,gross*0.0001))throw Error('Tổng GEX không khớp các strike; giữ snapshot cũ.');
  return {date:d.date,snapshotAt:new Date(t).toISOString(),spot,total:d.total,unit:d.unit,model:String(d.model??''),levels:{call_wall:finite(d.levels?.call_wall)?d.levels.call_wall:null,put_wall:finite(d.levels?.put_wall)?d.levels.put_wall:null,flip:finite(d.levels?.flip)&&d.levels.flip>0?d.levels.flip:null},rows};
}
export function targetReference(trades,sourceTime){
  const time=Date.parse(sourceTime);
  if(!Array.isArray(trades)||trades.length>=1000)throw Error('Không xác định được giao dịch SPYUSDT cuối tại mốc SPX.');
  const last=trades.filter(r=>finite(r.T)&&r.T<=time&&r.T>=time-60000&&Number(r.p)>0&&Number.isFinite(Number(r.p))).sort((a,b)=>a.T-b.T).at(-1);
  if(!last)throw Error('Thiếu giá SPYUSDT trong 60 giây trước snapshot; giữ bản cũ.');
  return {price:Number(last.p),time:last.T};
}
export function buildTradyticsSnapshot(body,reference=null,now=Date.now(),{dte=null,group=null,symbol=null}={}){
  if(dte!==null&&(!Number.isInteger(dte)||dte<0||dte>365))throw Error('Kỳ hạn GEX không hợp lệ.');
  const expected=tradyticsSource(symbol??body?.data?.symbol),d=normalizeExposure(body,expected,reference?.price),time=Date.parse(d.snapshotAt);
  if(group!==null&&!['5dte','eow'].includes(group))throw Error('Nhóm GEX không hợp lệ.');
  if(group==='eow'&&dte!==eowDte(d.date))throw Error('Kỳ hạn EOW không khớp tuần của phiên nguồn.');
  if(group==='5dte'&&dte!==5)throw Error('Kỳ hạn 5DTE không hợp lệ.');
  if(!Number.isFinite(now)||time>now+60000||(reference&&(!finite(reference.price)||reference.price<=0||!finite(reference.time)||reference.time>time||time-reference.time>60000)))throw Error('Mốc giá hiệu chỉnh không hợp lệ.');
  const peak=Math.max(...d.rows.map(r=>Math.abs(r.net)));
  const text=(d.levels.flip===null?'':`L:${d.levels.flip},ZG,ZERO GAMMA|`)+ 'P:'+d.rows.map(r=>`${r.strike},${peak?Number((Math.abs(r.net)/peak*10).toPrecision(8)):0},${Math.sign(r.net)}`).join(';');
  const mapping=reference?(expected==='SPX'?{mode:'PAIR_SHIFT',source:d.spot,target:reference.price,scale:10,referenceTime:time}:{mode:'PAIR_RATIO',source:d.spot,target:reference.price,scale:1,referenceTime:time}):null;
  return {version:1,source:'TRADYTICS',symbol:expected,targetSymbol:'SPYUSDT',...d,dte,...(group?{group}:{}),text,mapping,targetReferenceKind:reference?(reference.kind==='m1-close'?'m1-close':'trade'):null,targetReferenceAt:reference?new Date(reference.time).toISOString():null,collectedAt:new Date(now).toISOString(),revision:expected+':'+(group?group+':':'')+d.snapshotAt+':'+(dte===null?'ALL':'DTE'+dte)+':'+d.rows.length+':'+d.total};
}
export function validateTradyticsSnapshot(s){
  const symbol=tradyticsSource(s?.symbol);
  if(s?.version!==1||s.source!=='TRADYTICS'||s.symbol!==symbol||s.targetSymbol!=='SPYUSDT')throw Error('Bản GEX tự động không hợp lệ.');
  const rebuilt=buildTradyticsSnapshot({data:{...s,time:s.snapshotAt,greek:'gamma'}},s.mapping?{price:s.mapping.target,time:Date.parse(s.targetReferenceAt),kind:s.targetReferenceKind}:null,Date.parse(s.collectedAt),{dte:s.dte??null,group:s.group??null,symbol});
  const validMapping=s.mapping&&(s.mapping.source===s.spot&&s.mapping.referenceTime===Date.parse(s.snapshotAt)&&(symbol==='SPX'?s.mapping.scale===10&&s.mapping.mode==='PAIR_SHIFT':s.mapping.scale===1&&s.mapping.mode==='PAIR_RATIO'));
  if(rebuilt.text!==s.text||(s.mapping&&!validMapping))throw Error('Phổ GEX hoặc hiệu chỉnh sai.');
  return {...s,profile:parseGex(s.text),mapping:s.mapping?gexMapping(s.mapping):null};
}
export async function fetchTargetReference(sourceTime,fetcher=fetch){
  const time=Date.parse(sourceTime);
  for(const host of ['https://fapi.binance.com','https://fapi1.binance.com'])try{
    const r=await fetcher(host+'/fapi/v1/klines?symbol=SPYUSDT&interval=1m&startTime='+(time-120000)+'&endTime='+time+'&limit=3',{signal:AbortSignal.timeout(15000),cache:'no-store'});
    if(!r.ok)continue;
    const rows=await r.json();
    return {...targetReference(rows.map(r=>({T:r[6],p:r[4]})),sourceTime),kind:'m1-close'};
  }catch{}
  throw Error('Chưa lấy được close SPYUSDT trước mốc nguồn; giữ phổ trước đó.');
}
export async function calibrateTradyticsSnapshot(s,fetcher=fetch){
  if(s.mapping)return s;
  const time=Date.parse(s.snapshotAt);
  for(const host of ['https://fapi.binance.com','https://fapi1.binance.com']){
    try{
      const r=await fetcher(host+'/fapi/v1/klines?symbol=SPYUSDT&interval=1m&startTime='+(time-120000)+'&endTime='+time+'&limit=3',{signal:AbortSignal.timeout(15000),cache:'no-store'});
      if(!r.ok)continue;
      const rows=await r.json(),reference={...targetReference(rows.map(r=>({T:r[6],p:r[4]})),s.snapshotAt),kind:'m1-close'};
      return validateTradyticsSnapshot({...s,...buildTradyticsSnapshot({data:{...s,time:s.snapshotAt,greek:'gamma'}},reference,Date.parse(s.collectedAt),{dte:s.dte??null,group:s.group??null,symbol:s.symbol})});
    }catch{}
  }
  throw Error('Chưa lấy được close SPYUSDT trước mốc GEX; giữ phổ trước đó.');
}
export function shouldReplaceTradytics(current,next){return !current||gexGroup(current)!==gexGroup(next)||(current.dte??null)!==(next.dte??null)||Date.parse(next.snapshotAt)>Date.parse(current.snapshotAt);}
export function requireTradyticsScope(s,group='5dte',symbol=null){
  const valid=validateTradyticsSnapshot(s);
  if(!['5dte','eow'].includes(group)||gexGroup(valid)!==group||(symbol&&valid.symbol!==tradyticsSource(symbol))||(group==='5dte'?valid.dte!==TRADYTICS_DTE:valid.dte!==eowDte(valid.date)))throw Error('Đang chờ snapshot GEX '+tradyticsSource(symbol??valid.symbol)+' '+gexGroupLabel(group)+'; không dùng nhóm khác thay thế.');
  return valid;
}
// The provider's repriced gamma root belongs to the full expiry scope and run.
// Never infer it from sign changes or cumulative sums of displayed strike bars.
export function tradyticsZeroGamma(s){
  const source=s?.levels?.flip;
  return {source:finite(source)&&source>0?source:null,target:finite(source)&&source>0&&s.mapping?projectGexStrike(source,gexMapping(s.mapping)):null};
}
export function selectTradyticsProfile(s,rangePct=3){
  if(!s)return null;
  const range=[0,1,2,3,5].includes(Number(rangePct))?Number(rangePct):3;
  const rows=s.rows.filter(r=>range===0||Math.abs(r.strike/s.spot-1)<=range/100);
  const peak=Math.max(0,...rows.map(r=>Math.abs(r.net)));
  const sidePeak=Math.max(0,...rows.flatMap(r=>[Math.abs(r.call),Math.abs(r.put)]));
  return {spread:0,zeroGamma:tradyticsZeroGamma(s).source,label:s.group==='eow'?'GEX EOW':s.dte===5?'GEX 5DTE':'GEX',view:'call-put',potential:potentialFor(s),bins:rows.map(r=>({strike:r.strike,force:peak?Math.abs(r.net)/peak*10:0,sign:Math.sign(r.net),callForce:sidePeak?Math.abs(r.call)/sidePeak*10:0,putForce:sidePeak?Math.abs(r.put)/sidePeak*10:0}))};
}
export function tradyticsStatus(s,now=Date.now()){
  if(!s)return 'Đang chờ snapshot Tradytics 5DTE (đáo hạn trong 0–5 ngày).';
  const stamp=new Date(s.snapshotAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
  const old=now-Date.parse(s.snapshotAt)>4*86400000;
  if(!s.mapping)return `Tradytics · ${s.symbol} · phiên ${s.date} · ${s.rows.length} strike · Đang chờ giá SPYUSDT để hiệu chỉnh; chưa vẽ phổ tự động.`;
  const range=s.displayRangePct??3,shown=(s.profile??selectTradyticsProfile(s,range)).bins.length;
  const scope=s.group==='eow'?`EOW (đến thứ Sáu, 0–${s.dte} ngày)`:s.dte===null||s.dte===undefined?'tất cả kỳ hạn':`${s.dte}DTE (0–${s.dte} ngày)`;
  const zg=tradyticsZeroGamma(s),zero=zg.source===null?`ZG ${scope}: nguồn không trả về mức flip.`:`ZG ${scope}: ${s.symbol} ${zg.source.toFixed(2)} → SPYUSDT ${zg.target.toFixed(2)}; không đổi theo % hiển thị.`;
  return `Tradytics · ${s.symbol} · phiên ${s.date} · ${shown}/${s.rows.length} strike ${range?'(±'+range+'% quanh giá '+s.symbol+' snapshot)':'(toàn bộ)'} · ${stamp} VN${old?' · DỮ LIỆU CŨ':''}. ${zero} Giá SPYUSDT ${s.targetReferenceKind==='m1-close'?'close M1':'giao dịch cuối'} trước mốc ${s.symbol} ${Math.round((Date.parse(s.snapshotAt)-Date.parse(s.targetReferenceAt))/1000)} giây; neo cố định. GEX là ước tính vị thế dealer.`;
}
export async function fetchTradyticsSnapshot(fetcher=fetch,group='5dte',symbol='SPX'){
  const source=tradyticsSource(symbol),file=source==='SPX'?(group==='eow'?'gex-tradytics-eow.json':'gex-tradytics.json'):'gex-tradytics-spy.json';
  return fetchPublishedExposure(file,s=>requireTradyticsScope(s,group,source),fetcher);
}
