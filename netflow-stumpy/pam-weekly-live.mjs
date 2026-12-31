// Weekly PAM: positive GEX, independently normalized by symbol, on the SPYUSDT axis.
const finite=Number.isFinite,positive=x=>finite(x)&&x>0,gaussian=x=>Math.exp(-.5*x*x);
function lowerBound(rows,price){let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(rows[mid].price<price)lo=mid+1;else hi=mid;}return lo;}
// Exact local maximum, stop when even the largest remaining gamma cannot beat best.
function nearbyPeak(group,price,width){
  const rows=group.points;let right=lowerBound(rows,price),left=right-1,best=0,point=null;
  while(left>=0||right<rows.length){
    const dl=left>=0?price-rows[left].price:Infinity,dr=right<rows.length?rows[right].price-price:Infinity,useLeft=dl<=dr,d=useLeft?dl:dr,decay=gaussian(d/width);
    if(group.maxDelta*decay<=best)break;
    const p=useLeft?rows[left--]:rows[right++],strength=p.delta*decay;
    if(strength>best){best=strength;point=p;}
  }
  return {strength:best,point};
}
export function weeklyPamTargets(profiles,spot,bandwidth=.01){
  const empty={top:null,bottom:null,value:null,up:0,down:0,usable:false,reason:'CHỜ GEX'};
  if(!positive(spot)||!positive(bandwidth)||!Array.isArray(profiles)||!profiles.length)return empty;
  const h=spot*bandwidth;
  const groups=profiles.map(p=>{
    const all=(p.points??[]).filter(x=>positive(x.price)&&finite(x.delta)).slice().sort((a,b)=>a.price-b.price),points=all.filter(x=>x.delta>0&&Math.abs(x.price-spot)<=5*h);
    const gaps=all.slice(1).map((x,i)=>x.price-all[i].price).filter(v=>v>0).sort((a,b)=>a-b),width=Math.max(.01,(gaps[Math.floor(gaps.length/2)]??h*.2)/2);
    return {symbol:p.symbol,points,width,maxDelta:points.reduce((max,x)=>Math.max(max,x.delta),0)};
  });
  let top=null,bottom=null;
  for(const g of groups)for(const x of g.points){
    const low=x.price-g.width,high=x.price+g.width,side=low>spot?1:high<spot?-1:0;if(!side)continue;
    const peaks=groups.map(k=>({symbol:k.symbol,...nearbyPeak(k,x.price,Math.max(k.width,g.width))}));
    const strength=peaks.reduce((sum,k)=>sum+k.strength,0)/groups.length,score=strength*gaussian((x.price-spot)/h);
    if(score<.02)continue;
    const previous=side>0?top:bottom;
    if(previous&&(previous.score>score||previous.score===score&&Math.abs(previous.price-spot)<=Math.abs(x.price-spot)))continue;
    const candidate={price:x.price,low,high,score,stickers:peaks.filter(k=>k.point&&k.strength>=.02).map(k=>({symbol:k.symbol,strike:k.point.strike,price:k.point.price,net:k.point.net,weight:k.strength}))};
    if(side>0)top=candidate;else bottom=candidate;
  }
  const up=top?.score??0,down=bottom?.score??0,total=up+down,usable=Boolean(top&&bottom&&total>=.04);
  return {top,bottom,up,down,usable,value:usable?100*(up-down)/total:null,reason:usable?'OK':top||bottom?'1 BIÊN':'LỰC YẾU'};
}
// Confirmation only: signed pressure at actual selected positive-GEX strikes.
export function weeklyStickerHedge(targets,ref,profiles){
  const move=ref?.move,available=finite(move),summarize=zone=>(zone?.stickers??[]).filter(x=>finite(x.net)&&x.net>0).map(x=>({...x,pressure:available?-move*x.net:null,live:Boolean(available&&ref.priceLive&&profiles.some(p=>p.symbol===x.symbol&&!p.old))}));
  const top=summarize(targets.top),bottom=summarize(targets.bottom),rows=[...top,...bottom],live=rows.length>0&&rows.every(x=>x.live),direction=!available||!rows.length?'CHỜ':move<0?'MUA':move>0?'BÁN':'H=0';
  return {move:available?move:null,priceUpdatedAt:finite(ref?.updatedAt)?ref.updatedAt:null,top,bottom,live,direction,status:direction==='CHỜ'?'CHỜ M15':(live?'LIVE':'TC')+' · '+direction};
}
