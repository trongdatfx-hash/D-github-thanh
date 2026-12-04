// BTC display units only. Trading signals and raw OI/Greeks are unchanged.
export const BTC_PANE_RATIOS=Object.freeze([.62,.26,.12]);
export function btcPaneRatios(setup){
 const r=setup?.paneHeightRatios;
 if(!Array.isArray(r)||r.length!==3||r.some(v=>!Number.isFinite(v)||v<=0))return [...BTC_PANE_RATIOS];
 const sum=r.reduce((a,b)=>a+b,0),normalized=r.map(v=>v/sum);
 const oldDefault=[.67,.26,.07].every((v,i)=>Math.abs(v-normalized[i])<.012);
 return !setup?.btcDisplayVersion&&oldDefault?[...BTC_PANE_RATIOS]:normalized;
}
function niceStep(value){
 const power=10**Math.floor(Math.log10(value)),fraction=value/power;
 return [1,2,2.5,5,10].find(n=>n>=fraction)*power;
}
export function btcSpectrumScale(bars,{now=Date.now(),step=900000}={}){
 const closed=(bars??[]).filter(b=>Number.isFinite(b.t)&&Number.isFinite(b.c)&&b.c>0&&Number.isFinite(b.h)&&Number.isFinite(b.l)&&b.h>=b.l&&b.l>0&&(Number.isFinite(b.end)?b.end:b.t+step-1)<now).slice(-97);
 if(!closed.length)return {ready:false,binStep:25,range:2500,potentialRangePct:5};
 const spot=closed.at(-1).c,ranges=[];
 for(let i=1;i<closed.length;i++){
  const b=closed[i],previous=closed[i-1];if(b.t-previous.t!==step)continue;
  const tr=Math.max(b.h-b.l,Math.abs(b.h-previous.c),Math.abs(b.l-previous.c));if(tr>0)ranges.push(tr);
 }
 ranges.sort((a,b)=>a-b);
 const median=ranges.length?ranges[Math.floor(ranges.length/2)]:spot*.002;
 const volatility=Math.min(spot*.03,median);
 const rawRange=Math.min(spot*.15,Math.max(spot*.02,volatility*8));
 const binStep=niceStep(Math.max(spot*.00025,volatility*.2,rawRange/64));
 const range=Math.ceil(rawRange/binStep)*binStep;
 return {ready:true,spot,medianTrueRange:median,binStep,range,potentialRangePct:Math.ceil(Math.max(5,Math.min(15,range/spot*100))*2)/2};
}
