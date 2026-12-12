import {sessionAt} from './engine.mjs?v=20261118-wlr-band-slope';

export function gexAccelerationZones(bars,profile,mapping,{lookback=8,maxZones=3}={}){
 const rows=(bars??[]).filter(b=>[b.t,b.h,b.l,b.c].every(Number.isFinite)).sort((a,b)=>a.t-b.t),zones=[];
 if(rows.length<lookback+15||!profile?.bins?.length||!mapping)return zones;
 const ranges=rows.map((b,i)=>i?Math.max(b.h-b.l,Math.abs(b.h-rows[i-1].c),Math.abs(b.l-rows[i-1].c)):b.h-b.l),atr=rows.map((_,i)=>i<14?null:ranges.slice(i-13,i+1).reduce((s,v)=>s+v,0)/14);
 for(let i=Math.max(14,lookback);i<rows.length;i++){
  const bar=rows[i];if(sessionAt(bar.t).session!=='RTH'||!Number.isFinite(atr[i])||atr[i]<=0)continue;
  const box=rows.slice(i-lookback,i);if(box.some(r=>sessionAt(r.t).day!==sessionAt(bar.t).day))continue;
  const high=Math.max(...box.map(r=>r.h)),low=Math.min(...box.map(r=>r.l));if(high-low>atr[i]*2.5)continue;
  const direction=bar.c>high+atr[i]*.25?1:bar.c<low-atr[i]*.25?-1:0;if(!direction)continue;
  const target=profile.bins.map(b=>({price:b.strike*mapping.ratio+mapping.offset,sign:b.sign})).filter(b=>b.sign===direction&&(direction>0?b.price>bar.c:b.price<bar.c)).sort((a,b)=>direction*(a.price-b.price))[0];
  if(!target)continue;
  zones.push({time:bar.t,direction,high,low,trigger:direction>0?high:low,target:target.price});
 }
 return zones.slice(-maxZones);
}
