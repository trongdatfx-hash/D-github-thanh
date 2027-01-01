// SPY M15 RTH: causal absorption proxy, not order-book confirmation.
// Prior 20 contiguous closed M15 bars; P80 of prior 120 eligible RTH observations.
export function nfAbsorption(bars,now,step=900000) {
  const result=new Map(), history=[];
  if(step!==900000||!Array.isArray(bars)||!Number.isFinite(now))return result;
  for(let i=20;i<bars.length;i++){
    const b=bars[i];
    if(b.session!=='RTH'||!(b.end<now)||!(b.q>0)||!(bars[i-20].t===b.t-20*step))continue;
    const prior=bars.slice(i-20,i);
    if(!prior.every((r,j)=>r.t===b.t-(20-j)*step&&r.end<b.t&&Number.isFinite(r.q)&&r.q>=0&&Number.isFinite(r.h-r.l)&&r.h>=r.l))continue;
    const meanQ=prior.reduce((s,r)=>s+r.q,0)/20,meanRange=prior.reduce((s,r)=>s+r.h-r.l,0)/20;
    const net=2*b.buy-b.q;
    if(!(meanQ>0&&meanRange>0)||!Number.isFinite(net)||Math.abs(net)>b.q+1e-8||![b.o,b.h,b.l,b.c].every(Number.isFinite))continue;
    const x=net/meanQ,y=(b.c-b.o)/meanRange,closeLoc=b.h>b.l?(2*b.c-b.h-b.l)/(b.h-b.l):0;
    const threshold=history.length===120?[...history].sort((a,b)=>a-b)[Math.floor(119*.8)]:null;
    const sign=Math.sign(x);
    if(threshold!==null&&threshold>=0&&sign!==0&&Math.abs(x)>=threshold&&sign*y<=.15&&sign*closeLoc<=-.25){
      result.set(b.t,{time:b.t/1000,value:-net,direction:-sign,net,x,y,threshold,closeLoc,color:sign<0?'#29dff5':'#ffb84d'});
    }
    history.push(Math.abs(x));if(history.length>120)history.shift();
  }
  return result;
}
