import {isUsMarketTradingDay} from './market-calendar.mjs';
import {DEX_AUTO_LIMIT} from './dex-0dte.mjs?v=20261230-pam3';
export const PAM_DAILY_LIMIT=50;
export const PAM_PARTS=Object.freeze(['dark','gamma','flow']);
export const PAM_LIVE_SLOTS=Object.freeze([576,606,636,666]); // 09:36,10:06,10:36,11:06 ET
export const PAM_AUTO_LIMIT=DEX_AUTO_LIMIT+PAM_PARTS.length+PAM_LIVE_SLOTS.length;
export const PAM_LIVE_MAX_AGE=45*60000;
export const PAM_VERSION=1;
const finite=Number.isFinite;
const dayRE=/^\d{4}-\d{2}-\d{2}$/;
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function pamNY(now){
  const p=Object.fromEntries(clock.formatToParts(now).map(x=>[x.type,x.value]));
  return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
function moveDay(day,delta){
  for(let i=1;i<=14;i++){
    const next=new Date(Date.parse(day+'T12:00:00Z')+delta*i*86400000).toISOString().slice(0,10);
    if(isUsMarketTradingDay(next))return next;
  }
  throw Error('Không xác định được phiên NYSE.');
}
export function pamPlan(now=Date.now(),closeMinute=()=>960){
  const {day,minute}=pamNY(now),market=isUsMarketTradingDay(day),close=closeMinute(day);
  const target=market&&minute<close?day:moveDay(day,1);
  return {target,source:moveDay(target,-1),auto:market&&minute>=480&&minute<close,localDay:day};
}
export function pamRth(now=Date.now(),closeMinute=()=>960){
  const {day,minute}=pamNY(now);
  return isUsMarketTradingDay(day)&&minute>=570&&minute<closeMinute(day);
}
export function pamLiveSlot(now=Date.now(),closeMinute=()=>960){
  if(!pamRth(now,closeMinute))return null;
  const {minute}=pamNY(now);
  return PAM_LIVE_SLOTS.find(slot=>minute>=slot&&minute<slot+4)??null;
}
export function pamLiveQuery(){
  return {path:'options/exposure',params:{symbol:'SPY',greek:'gamma',by:'strike',dte:5,limit:1000}};
}
export function pamQueries(source){
  if(!dayRE.test(source)||!isUsMarketTradingDay(source))throw Error('Ngày nguồn PAM không hợp lệ.');
  return {
    dark:{path:'darkpool/levels',params:{symbol:'SPY',date:source,window:5,limit:200}},
    gamma:{path:'options/exposure',params:{symbol:'SPY',date:source,greek:'gamma',by:'strike',dte:5,limit:1000}},
    flow:{path:'options/flow/timeline',params:{symbol:'SPY',date:source,dte:5,interval:'15m',limit:100}}
  };
}
export function pamAllowed(usage,automatic,now,cooldown=0){
  const cap=automatic?PAM_AUTO_LIMIT:PAM_DAILY_LIMIT;
  if(now<cooldown||Number(usage?.attempts||0)>=cap)return false;
  if(finite(usage?.accountUsed)&&usage.accountUsed>=Math.min(cap,usage.accountLimit>0?usage.accountLimit:cap))return false;
  return true;
}
function list(value){
  if(Array.isArray(value))return value;
  if(Array.isArray(value?.columns)&&Array.isArray(value?.rows)){
    return value.rows.map(row=>Array.isArray(row)?Object.fromEntries(value.columns.map((key,i)=>[key,row[i]])):row);
  }
  return [];
}
const num=x=>typeof x==='number'&&finite(x)?x:NaN;
const positive=x=>finite(x)&&x>0;
function full(body,data){
  if(body?.next_cursor||data?.next_cursor)throw Error('Dữ liệu PAM còn trang; không tự gọi thêm API.');
}
export function parseDark(body,source,now=Date.now()){
  const data=body?.data,meta=body?.meta??{};
  full(body,data);
  if(meta.symbol&&meta.symbol!=='SPY'||!dayRE.test(meta.to??'')||meta.to!==source)throw Error('Dark Pool sai phiên nguồn.');
  const bins=list(data).map(r=>({price:num(r.price),low:num(r.low),high:num(r.high),volume:num(r.notional_usd),distance:num(r.distance_pct)})).sort((a,b)=>a.low-b.low);
  if(!bins.length||bins.length>200||bins.some((b,i)=>!positive(b.low)||!positive(b.high)||!positive(b.price)||!positive(b.volume)||b.high<=b.low||b.price<b.low||b.price>b.high||(i>0&&bins[i-1].high>b.low+1e-6)))throw Error('Vùng Dark Pool không hợp lệ.');
  const spots=bins.filter(b=>finite(b.distance)&&Math.abs(b.distance)<90).map(b=>b.price/(1+b.distance/100)).filter(positive).sort((a,b)=>a-b);
  const spot=spots.length?spots[Math.floor(spots.length/2)]:null;
  return {date:source,from:meta.from??null,spot,fetchedAt:now,bins:bins.map(({distance,...b})=>b)};
}
export function parseGamma(body,source,now=Date.now(),close=960,{intraday=false}={}){
  const d=body?.data??{};
  full(body,d);
  if(d.symbol!=='SPY'||d.greek!=='gamma'||d.unit!=='usd_per_1pct_move'||d.date!==source||(d.dte!=null&&d.dte!==5))throw Error('GEX không phải SPY 5DTE đúng phiên.');
  const time=Date.parse(d.time),lastExpiry=new Date(Date.parse(source+'T12:00:00Z')+5*86400000).toISOString().slice(0,10);
  if(!finite(time)||time>now+60000||pamNY(time).day!==source)throw Error('Giờ nguồn GEX không đúng phiên.');
  const minute=pamNY(time).minute;
  if(intraday){
    if(time>now||minute<570||minute>=close||now-time>PAM_LIVE_MAX_AGE)throw Error('GEX 5DTE chưa đủ mới (cần snapshot RTH trong 45 phút).');
  }else if(minute<close-15)throw Error('Giờ nguồn GEX chưa phải snapshot cuối phiên.');
  const rows=list(d.rows).map(r=>({strike:num(r.strike),net:num(r.net),expiry:r.expiry})).sort((a,b)=>a.strike-b.strike);
  if(!rows.length||rows.length>1000||rows.some((r,i)=>!positive(r.strike)||!finite(r.net)||(i>0&&r.strike===rows[i-1].strike)||(r.expiry!=null&&(r.expiry<source||r.expiry>lastExpiry))))throw Error('Strike GEX thiếu, trùng hoặc sai phạm vi 5DTE.');
  const sum=rows.reduce((v,r)=>v+r.net,0),gross=rows.reduce((v,r)=>v+Math.abs(r.net),0);
  if(!finite(d.total)||Math.abs(sum-d.total)>Math.max(100,gross*.0001))throw Error('Tổng phổ GEX không khớp; giữ dữ liệu cũ.');
  return {date:source,time,spot:positive(d.spot)?d.spot:null,total:d.total,rows:rows.map(({expiry,...r})=>r)};
}
export function parseFlow(body,source,close=960){
  const d=body?.data,meta=body?.meta??{};full(body,d);
  if(meta.symbol&&meta.symbol!=='SPY'||meta.to&&meta.to!==source||meta.from&&meta.from!==source)throw Error('Net Delta Flow sai phiên.');
  const rows=list(d).map(r=>({t:Date.parse(r.time),date:r.date,value:num(r.net_delta_usd)}));
  if(!rows.length||rows.some(r=>!finite(r.t)||!finite(r.value)||r.date!==source||pamNY(r.t).day!==source))throw Error('Net Delta Flow không đúng phiên/đơn vị.');
  const bins=rows.filter(r=>{const m=pamNY(r.t).minute;return m>=570&&m<close;}).sort((a,b)=>a.t-b.t);
  const required=(close-570)/15;
  const valid=bins.length===required&&bins.every((r,i)=>pamNY(r.t).minute===570+15*i&&(i===0||r.t-bins[i-1].t===900000));
  if(!valid)throw Error('Net Delta M15 RTH chưa đủ '+required+' nến, không giả lập nến thiếu.');
  let cumulative=0;
  const flow=bins.map(({t,value})=>({t,value,cumulative:cumulative+=value}));
  return {date:source,rows:flow,total:cumulative,last4:flow.slice(-4).reduce((s,r)=>s+r.value,0)};
}
export function parsePamPart(kind,body,source,now,close){
  if(kind==='dark')return parseDark(body,source,now);
  if(kind==='gamma')return parseGamma(body,source,now,close);
  if(kind==='flow')return parseFlow(body,source,close);
  throw Error('Nguồn PAM không hợp lệ.');
}
export function pamZones(dark,gamma){
  const zones=dark.bins.map(b=>({...b,gamma:gamma.rows.reduce((sum,r)=>sum+(r.strike>=b.low&&r.strike<b.high?r.net:0),0)}));
  const maxD=Math.max(0,...zones.map(z=>z.volume)),maxG=Math.max(0,...zones.map(z=>z.gamma));
  return zones.map(z=>({...z,mass:maxD>0&&maxG>0?Math.sqrt(z.volume/maxD*Math.max(z.gamma,0)/maxG):0}));
}
export function assemblePam(plan,parts,reference,now=Date.now()){
  if(!PAM_PARTS.every(k=>parts?.[k]?.date===plan.source))throw Error('Cần đủ ba nguồn cùng phiên.');
  const spot=parts.gamma.spot??parts.dark.spot;
  if(!positive(spot))throw Error('Không có giá SPY tham chiếu từ GEX hoặc Dark Pool.');
  const target=positive(reference?.price)?reference.price:spot;
  return {version:PAM_VERSION,target:plan.target,source:plan.source,availableAt:now,gammaAt:parts.gamma.time,darkFetchedAt:finite(parts.dark.fetchedAt)?parts.dark.fetchedAt:null,
    spot,reference:target,offset:target-spot,referenceFallback:!positive(reference?.price)||!positive(parts.gamma.spot),
    zones:pamZones(parts.dark,parts.gamma),flow:parts.flow,gammaTotal:parts.gamma.total};
}
// Recompute strike overlap from the fixed Dark Pool bins and the fresh GEX.
export function assembleLivePam(base,gamma,reference,now=Date.now()){
  if(!validPam(base)||gamma?.date!==base.target||!finite(gamma.time)||gamma.time<=base.gammaAt||gamma.time>now||pamNY(gamma.time).day!==base.target||!Array.isArray(gamma.rows)||!gamma.rows.length)throw Error('GEX intraday không mới hơn PAM hiện tại.');
  const orig=base.sourceParts?.dark;
  const dark=orig?.date===base.source?orig:{date:base.source,from:null,spot:null,fetchedAt:base.darkFetchedAt??null,bins:base.zones.map(({price,low,high,volume})=>({price,low,high,volume}))};
  // Free does not return ETF spot: maintain the previous coordinate mapping,
  // rather than subtracting yesterday's ETF price from today's perpetual price.
  const mapped=positive(gamma.spot)&&positive(reference?.price);
  const spot=mapped?gamma.spot:base.spot,targetPrice=mapped?reference.price:base.reference;
  return {...base,availableAt:now,gammaDate:gamma.date,gammaAt:gamma.time,spot,reference:targetPrice,offset:targetPrice-spot,
    referenceFallback:!mapped,zones:pamZones(dark,gamma),gammaTotal:gamma.total,sourceParts:{dark,gamma,flow:base.flow}};
}
export function validPam(snapshot){
  return snapshot?.version===PAM_VERSION&&dayRE.test(snapshot.target??'')&&dayRE.test(snapshot.source??'')&&snapshot.source<snapshot.target&&(snapshot.gammaDate==null||snapshot.gammaDate===snapshot.source||snapshot.gammaDate===snapshot.target&&finite(snapshot.gammaAt)&&pamNY(snapshot.gammaAt).day===snapshot.target)&&finite(snapshot.availableAt)&&finite(snapshot.gammaAt)&&positive(snapshot.spot)&&positive(snapshot.reference)&&finite(snapshot.offset)&&Array.isArray(snapshot.zones)&&snapshot.zones.length>0&&snapshot.zones.every(z=>positive(z.low)&&z.high>z.low&&z.price>=z.low&&z.price<=z.high&&positive(z.volume)&&finite(z.gamma)&&finite(z.mass)&&z.mass>=0)&&snapshot.flow?.date===snapshot.source&&Array.isArray(snapshot.flow.rows)&&snapshot.flow.rows.length>0&&snapshot.flow.rows.every(r=>finite(r.t)&&finite(r.value)&&finite(r.cumulative))&&finite(snapshot.flow.total)&&finite(snapshot.flow.last4);
}
export function pamScore(snapshot,targetPrice,bandwidth=.005){
  if(!validPam(snapshot)||!positive(targetPrice)||!positive(bandwidth))return null;
  const spot=targetPrice-snapshot.offset;
  if(!positive(spot))return null;
  const h=spot*bandwidth;
  const scores=snapshot.zones.map(z=>{
    const side=spot<z.low?1:spot>z.high?-1:0;
    const distance=Math.max(z.low-spot,spot-z.high,0);
    return {...z,side,distance,score:z.mass*Math.exp(-.5*(distance/h)**2)};
  });
  const ups=scores.filter(z=>z.side===1&&z.score>0).sort((a,b)=>b.score-a.score);
  const downs=scores.filter(z=>z.side===-1&&z.score>0).sort((a,b)=>b.score-a.score);
  const up=ups.reduce((s,z)=>s+z.score,0),down=downs.reduce((s,z)=>s+z.score,0);
  const total=up+down;
  // Very remote or zero positive-GEX profiles cannot claim a meaningful direction.
  const inRange=spot>=scores[0].low-2*h&&spot<=scores.at(-1).high+2*h;
  const usable=inRange&&total>=.02;
  const value=usable?100*(up-down)/total:null;
  return {spot,value,up,down,usable,top:usable?ups[0]??null:null,bottom:usable?downs[0]??null:null,scores};
}
export function pamState(score,flow){
  if(!score?.usable||!flow)return {label:'CHỜ DATA',color:'#a7b5c6'};
  const side=score.value>20?1:score.value< -20?-1:0,dir=Math.sign(flow.total);
  if(!side)return {label:'CÂN BẰNG',color:'#a7b5c6'};
  if(!dir)return {label:'CHƯA XÁC NHẬN',color:'#e7b35a'};
  if(side!==dir)return {label:'XUNG ĐỘT · NDF phiên trước',color:'#e7b35a'};
  if(Math.sign(flow.last4)&&Math.sign(flow.last4)!==dir)return {label:'ĐỒNG THUẬN PHIÊN · đà cuối trái chiều',color:'#e7b35a'};
  return {label:side>0?'ĐỒNG THUẬN LÊN · NDF phiên trước':'ĐỒNG THUẬN XUỐNG · NDF phiên trước',color:side>0?'#36e3b1':'#ff6870'};
}
export function paneData(archive,bars,step,now){
  if(!(step>0))return {pam:[],flow:[],cumulative:[]};
  const records=(archive??[]).filter(validPam).sort((a,b)=>a.availableAt-b.availableAt);
  const byTarget=new Map(),bySource=new Map(records.map(s=>[s.source,s]));
  for(const s of records){if(!byTarget.has(s.target))byTarget.set(s.target,[]);byTarget.get(s.target).push(s);}
  const f=new Map();
  for(const s of bySource.values())for(const r of s.flow.rows){
    const t=Math.floor(r.t/step)*step;
    if(!f.has(t))f.set(t,{value:0,cumulative:r.cumulative});
    const bucket=f.get(t);bucket.value+=r.value;bucket.cumulative=r.cumulative;
  }
  const pam=[],flow=[],cumulative=[];
  for(const b of (bars??[]).slice(-10000)){
    if(!finite(b.t)||!positive(b.c))continue;
    const time=b.t/1000,asOf=Math.min(b.t+step,now),s=byTarget.get(pamNY(b.t).day)?.findLast(s=>s.availableAt<=asOf);
    const result=s&&b.t<=now?pamScore(s,b.c):null;
    pam.push(result?.usable?{time,value:result.value}:{time});
    const p=f.get(b.t);
    flow.push(p?{time,value:p.value/1e9,color:p.value>=0?'#36e3b1':'#ff6870'}:{time});
    cumulative.push(p?{time,value:p.cumulative/1e9}:{time});
  }
  return {pam,flow,cumulative};
}
