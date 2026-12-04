import {isGexRth} from './gex-sl-refresh.mjs?v=20261130-gex-events1';
// Heuristic visual context, never a probability or an observed dealer hedge.
export function curvePointAtPrice(points,mapping,price){
 if(!points?.length||!Number.isFinite(price)||!(mapping?.ratio>0))return null;
 const strike=(price-mapping.offset)/mapping.ratio;
 if(strike<points[0].strike||strike>points.at(-1).strike)return null;
 let lo=0,hi=points.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(points[mid].strike<=strike)lo=mid;else hi=mid;}
 const a=points[lo],b=points[hi],f=b.strike===a.strike?0:(strike-a.strike)/(b.strike-a.strike);
 return {strike,price,value:a.value+(b.value-a.value)*f};
}
export function gexDynamicMarks({profile,mapping,price,m5=[],now,snapshotAt,spyV,takerNf,signalAt,previousStrike=null}){
 const points=profile?.potential?.points;
 const current=curvePointAtPrice(points,mapping,price);
 if(!current)return {current:null,target:null,reason:'Chờ giá live và line GEX'};
 const closed=m5.filter(r=>Number.isFinite(r.time)&&Number.isFinite(r.c)&&r.c>0&&r.time<=now&&isGexRth(r.time-1)).sort((a,b)=>a.time-b.time).slice(-3);
 const fresh=closed.length===3&&now-closed[2].time<=330000&&closed[1].time-closed[0].time===300000&&closed[2].time-closed[1].time===300000;
 if(!fresh)return {current,target:null,reason:'Chờ đủ 3 nến M5 đóng mới'};
 const move=Math.sign(closed[2].c-closed[0].c);
 const candidates=[];
 for(let i=1;i<points.length-1;i++){
  const p=points[i];
  if(p.value>=-.1||p.value>points[i-1].value||p.value>=points[i+1].value)continue;
  const targetPrice=p.strike*mapping.ratio+mapping.offset,distance=Math.abs(targetPrice-price);
  if(!Number.isFinite(targetPrice)||distance>price*.01)continue;
  const direction=Math.sign(targetPrice-price);
  if(move&&direction&&move!==direction)continue;
  const strength=Math.min(1,-p.value),score=strength/(1+distance/(price*.0025));
  candidates.push({...p,price:targetPrice,strength,score,direction});
 }
 candidates.sort((a,b)=>b.score-a.score||Math.abs(a.price-price)-Math.abs(b.price-price));
 let target=candidates[0];
 const prior=candidates.find(c=>c.strike===previousStrike);
 if(prior&&target&&prior.score>=target.score*.8)target=prior;
 if(!target)return {current,target:null,reason:'Chưa có vùng GEX dương phù hợp gần giá'};
 const distances=closed.map(r=>Math.abs(target.price-r.c));
 const approach=distances[0]>distances[1]&&distances[1]>distances[2]&&closed.every(r=>Math.sign(target.price-r.c)===target.direction);
 const sourceTime=Date.parse(snapshotAt),sourceFresh=Number.isFinite(sourceTime)&&now>=sourceTime&&now-sourceTime<=3600000;
 const flowFresh=Number.isFinite(signalAt)&&now>=signalAt&&now-signalAt<=1200000;
 const confirmed=Boolean(approach&&target.direction&&sourceFresh&&flowFresh&&Number.isFinite(spyV)&&Number.isFinite(takerNf)&&Math.sign(spyV)===target.direction&&Math.sign(takerNf)===target.direction);
 target={...target,confirmed,approach,alpha:confirmed?1:approach?.65:.35,radius:4+target.strength*3};
 return {current,target,reason:(confirmed?'Đang tiến về vùng GEX ':approach?'Đang tiếp cận, chờ đồng thuận: ':'Vùng GEX tham chiếu: ')+target.price.toFixed(2)+(!sourceFresh?' · chờ GEX mới':!flowFresh?' · chờ xác nhận M15':'')};
}
export function createGexM5Feed({fetcher=fetch,now=Date.now}={}){
 let cached=[],next=0,pending=null;
 return async ()=>{
  if(pending)return pending;
  if(now()<next)return cached;
  next=now()+30000;
  pending=(async()=>{
   for(const host of ['https://fapi.binance.com','https://fapi1.binance.com']){
    try{
     const r=await fetcher(host+'/fapi/v1/klines?symbol=EURUSDT&interval=5m&limit=5',{cache:'no-store',signal:AbortSignal.timeout(10000)});
     if(!r.ok)continue;
     const rows=await r.json();
     if(!Array.isArray(rows)||!rows.length||!rows.every(r=>Array.isArray(r)&&[r[0],r[4],r[6]].every(v=>Number.isFinite(Number(v)))&&Number(r[4])>0))continue;
     cached=rows;break;
    }catch{}
   }
   return cached;
  })();
  try{return await pending;}finally{pending=null;}
 };
}
