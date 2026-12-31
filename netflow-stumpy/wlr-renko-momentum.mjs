import {weightedPriceBands} from './engine.mjs?v=20261220-chart-perf1';
import {priorBandAtr} from './wlr-band-shape.mjs?v=20261129-body-div1';
import {causalAngleRails} from './wlr-band-angle.mjs?v=20270101-wrm-price-lock1';
import {isUsMarketTradingDay} from './market-calendar.mjs';
export const WRM_THRESHOLD=35;
const M15=900000,MONDAY=Date.UTC(1970,0,5),WEEK=604800000,finite=Number.isFinite;
const week=t=>Math.floor((t-MONDAY)/WEEK);
const clamp=v=>Math.max(-1,Math.min(1,v));
const nyClock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
// Use the source's NY RTH session + holiday filter. Scheduled short sessions
// (Christmas Eve, Friday after Thanksgiving and July 3) stop at 13:00 ET.
export function wrmRth(bar){
  if(bar?.session!=='RTH'||!isUsMarketTradingDay(bar.day))return false;
  const [year,month,day]=bar.day.split('-').map(Number),weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
  const short=(month===12&&day===24)||(month===7&&day===3)||(month===11&&weekday===5&&day>=23&&day<=29);
  if(!short)return true;
  const time=nyClock.formatToParts(bar.t);
  const hour=+time.find(p=>p.type==='hour')?.value;
  return hour<13;
}
export function wrmScore(bar,priorRail,atr,previous3,flowBars){
  if(!priorRail||!finite(atr)||atr<=0||!finite(bar?.c)||!finite(previous3?.c)||flowBars.length!==4)return null;
  const {upper,lower,slope,groupTrend,legs}=priorRail;
  if(![upper,lower,slope,groupTrend].every(finite)||upper<lower)return null;
  const quote=flowBars.reduce((sum,x)=>sum+x.q,0);
  const net=flowBars.reduce((sum,x)=>sum+x.net,0);
  if(!finite(quote)||quote<=0||!finite(net)||flowBars.some(x=>!finite(x.q)||x.q<0||!finite(x.net)||Math.abs(x.net)>x.q+1e-6))return null;
  // Rail is frozen at the PREVIOUS close and projected forward exactly one bar.
  const midpoint=(upper+lower)/2+slope,halfWidth=Math.max((upper-lower)/2,atr*.25);
  const trend=Math.tanh(4*slope/atr);
  const position=clamp((bar.c-midpoint)/halfWidth);
  const excess=Math.tanh((bar.c-previous3.c-3*slope)/(2*atr));
  const flow=Math.tanh((net/quote)/.15);
  const score=100*(.225*trend+.15*groupTrend+.225*position+.15*excess+.25*flow);
  return {t:bar.t,score,trend,groupTrend,position,excess,flow,legs,upper:upper+slope,lower:lower+slope};
}
export function buildWrm(bars,{now,step=M15,brickMode='auto',brickAtr=.5}={}){
  if(step!==M15||!finite(now)||!Array.isArray(bars))return [];
  const closed=bars.filter(b=>finite(b.t)&&b.t+step<=now);
  const bands=weightedPriceBands(closed,step),atr=priorBandAtr(closed,step);
  const rails=causalAngleRails(bands,{step,now,candles:closed,atrByTime:atr,brickMode,brickAtr,stableSpy:true});
  const points=[];
  for(let i=3;i<closed.length;i++){
    const b=closed[i],prev=closed[i-1],slice=closed.slice(i-3,i+1);
    if(!wrmRth(b)||week(b.t)!==week(prev.t)||slice.some((x,j)=>j>0&&x.t-slice[j-1].t!==step))continue;
    const point=wrmScore(b,rails.get(prev.t),atr.get(b.t),closed[i-3],slice);
    if(point)points.push(point);
  }
  return points;
}
// Cache ignores open candle revisions. A changed closed candle or settings
// invalidates results, so data repairs are respected without polling refits.
export function createWrmCache(){
  let previous=[],key='',result=[];
  return {get(bars,options){
    const closed=bars.filter(b=>b.t+M15<=options.now);
    const next=[options.step,options.brickMode,options.brickAtr].join('|');
    const same=key===next&&closed.length===previous.length&&closed.every((b,i)=>{
      const a=previous[i];return a.t===b.t&&a.o===b.o&&a.h===b.h&&a.l===b.l&&a.c===b.c&&a.q===b.q&&a.net===b.net&&a.day===b.day&&a.session===b.session;
    });
    if(!same){key=next;previous=closed.map(b=>({...b}));result=buildWrm(closed,options);}
    return result;
  }};
}
export function wrmColor(v){
  if(!finite(v)||v===0)return '#68778a';
  return v>0?(v>=WRM_THRESHOLD?'#20c49b':'rgba(32,196,155,.36)'):(v<=-WRM_THRESHOLD?'#d95073':'rgba(217,80,115,.36)');
}
