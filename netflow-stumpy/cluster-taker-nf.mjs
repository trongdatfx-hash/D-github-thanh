// Display-only accumulation: raw Taker NF remains unchanged for studies.
// Accumulate only source flow that agrees with the selected chart candle body.
export function clusterTakerNf(bars,flowByTime,spyVByTime,step,now,priceByTime=new Map()){
  if(!(step>0)||!Number.isFinite(now))return [];
  let total=0,phase=0,pricePhase=0,lastTime=null;
  return bars.map(bar=>{
    const point={time:bar.t/1000};
    const net=flowByTime.get(bar.t)?.net,spyV=spyVByTime.get(bar.t)?.adjusted,price=priceByTime.get(bar.t);
    const sign=Number.isFinite(spyV)?Math.sign(spyV):0;
    const priceDirection=price&&Number.isFinite(price.o)&&Number.isFinite(price.c)?Math.sign(price.c-price.o):0;
    if(!Number.isFinite(bar.end)||bar.t>now||!Number.isFinite(net)||!sign||!priceDirection){
      total=0;phase=0;pricePhase=0;lastTime=null;return point;
    }
    if(sign!==phase||priceDirection!==pricePhase||lastTime!==bar.t-step)total=0;
    if(Math.sign(net)===priceDirection)total+=net;
    phase=sign;pricePhase=priceDirection;lastTime=bar.t;
    return {...point,value:total,direction:priceDirection,color:total>0?'#08e8a9':total<0?'#ff4163':'#68778a'};
  });
}
