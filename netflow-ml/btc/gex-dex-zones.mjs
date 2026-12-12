const finite=n=>typeof n==='number'&&Number.isFinite(n);
const brokenLevels=new Map();
function median(values){const a=values.filter(v=>finite(v)&&v>0).sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:null;}

export function btcGexDexZones({profile,dex,spot,referenceSpot=spot,bars=[],step,now=Date.now(),maxPerSide=3}={}){
 if(!profile?.bins?.length||!finite(spot)||spot<=0)return [];
 const bins=profile.bins.filter(b=>finite(b.strike)&&finite(b.force)),gexMagnitude=b=>Math.max(Math.abs(b.force),Math.abs(b.callForce??0)+Math.abs(b.putForce??0));
 const nearby=bins.filter(b=>Math.abs(b.strike/spot-1)<=.045);if(!nearby.length)return [];
 const peak=Math.max(0,...nearby.map(gexMagnitude));if(!peak)return [];
 const dexRows=new Map((dex?.rows??[]).filter(r=>finite(r.strike)&&finite(r.net)).map(r=>[r.strike,r]));
 const dexPeak=Math.max(0,...[...dexRows.values()].filter(r=>Math.abs(r.strike/spot-1)<=.045).map(r=>Math.abs(r.net)));
 const prices=nearby.map(b=>b.strike).sort((a,b)=>a-b),gaps=[];for(let i=1;i<prices.length;i++)if(prices[i]>prices[i-1])gaps.push(prices[i]-prices[i-1]);
 const strikeGap=median(gaps)??spot*.001;
 const ranges=bars.filter(b=>[b.h,b.l,b.c].every(finite)).slice(-15).map((b,i,a)=>i?Math.max(b.h-b.l,Math.abs(b.h-a[i-1].c),Math.abs(b.l-a[i-1].c)):b.h-b.l);
 const atr=ranges.length>=5?ranges.reduce((s,v)=>s+v,0)/ranges.length:spot*.004;
 const spacing=Math.max(strikeGap*1.5,atr*.22,spot*.001),halfWidth=Math.max(strikeGap*.65,atr*.12,spot*.00035);
 const candidates=nearby.map(b=>{const gm=gexMagnitude(b)/peak,d=dexRows.get(b.strike),dm=dexPeak&&d?Math.abs(d.net)/dexPeak:0;return {key:String(b.strike),strike:b.strike,center:b.strike,low:b.strike-halfWidth,high:b.strike+halfWidth,gex:gm,dex:dm,score:dexPeak>0 ? .72*gm+.28*dm : gm,kind:b.strike<referenceSpot?'support':'resistance'};})
  .filter(z=>z.gex>=.18).sort((a,b)=>b.score-a.score);
 const selected=[];for(const z of candidates){if(selected.some(q=>Math.abs(q.center-z.center)<spacing)||selected.filter(q=>q.kind===z.kind).length>=maxPerSide)continue;selected.push(z);}
 const closed=bars.filter(b=>[b.t,b.c].every(finite)&&(!finite(step)||b.t+step<=now)),last=closed.at(-1),live=bars.at(-1)?.c??spot,buffer=Math.max(atr*.04,strikeGap*.15,spot*.00015),watchBuffer=Math.max(atr*.28,strikeGap*.4,spot*.0005);
 return selected.map(z=>{let state=brokenLevels.get(z.key)??false;const breach=z.kind==='support'?last?.c<z.low-buffer:last?.c>z.high+buffer;if(breach){state=true;brokenLevels.set(z.key,true);}else if(state&&closed.slice(-2).length===2&&closed.slice(-2).every(b=>b.c>=z.low&&b.c<=z.high)){state=false;brokenLevels.set(z.key,false);}const near=live>=z.low-watchBuffer&&live<=z.high+watchBuffer,probing=z.kind==='support'?live<z.low-buffer:live>z.high+buffer;return {...z,status:state?'broken':near||probing?'watch':'active',direction:z.kind==='support'?'down':'up'};}).sort((a,b)=>a.center-b.center);
}

export function drawBtcGexDexZones({context:ctx,mediaSize:{width,height},zones=[],priceToY}){
 if(!zones.length||width<80||height<=0)return;ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();ctx.font='600 10px sans-serif';ctx.textBaseline='middle';
 for(const z of zones){const a=priceToY(z.high),b=priceToY(z.low);if(!finite(a)||!finite(b))continue;const top=Math.max(0,Math.min(a,b)),bottom=Math.min(height,Math.max(a,b));if(bottom<0||top>height)continue;const strength=Math.max(0,Math.min(1,z.score)),len=width*(.13+.27*strength),x=width-len-8,h=Math.max(5,bottom-top),color=z.status==='broken'?(z.direction==='down'?'#ff5263':'#36e6ad'):z.status==='watch'?'#ffd166':z.kind==='support'?'#38d9c0':'#ff917c';ctx.globalAlpha=z.status==='broken' ? .3 : z.status==='watch' ? .24 : .11+.12*strength;ctx.fillStyle=color;ctx.fillRect(x,top,len,h);ctx.globalAlpha=z.status==='broken' ? .92 : z.status==='watch' ? .78 : .3+.35*strength;ctx.strokeStyle=color;ctx.lineWidth=z.status==='broken'?1.6:1;ctx.setLineDash(z.status==='watch'?[4,3]:[]);ctx.strokeRect(x,top,len,h);ctx.setLineDash([]);const text=(z.status==='broken'?(z.kind==='support'?'HT ĐÃ PHÁ ↓':'KC ĐÃ PHÁ ↑'):z.status==='watch'?(z.kind==='support'?'HT · CHẠM':'KC · CHẠM'):(z.kind==='support'?'HT':'KC'))+' · '+Math.round(strength*100)+'%';ctx.globalAlpha=.96;ctx.fillStyle=color;ctx.textAlign='right';ctx.fillText(text,width-10,Math.max(7,Math.min(height-7,(top+bottom)/2)));}
 ctx.restore();
}
