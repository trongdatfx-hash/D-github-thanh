import {analyze,calculateVolumeStrength,STEPS} from './engine.mjs?v=20261204-native4';
export const BTC_STRENGTH_COLORS={positive:'#08e8a9',negative:'#ff4163',neutral:'#68778a'};
export function bodySignColor(value){return !Number.isFinite(value)||value===0?BTC_STRENGTH_COLORS.neutral:value>0?BTC_STRENGTH_COLORS.positive:BTC_STRENGTH_COLORS.negative;}
export function createBodyDisplay(){
 let key='',result={rows:[],candles:[],byTime:new Map()};
 return (bars,step)=>{
  const stamp=step+'|'+bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.session].join(',')).join(';');
  if(stamp===key)return result;
  const input=bars.map(b=>({...b,v:Math.abs(b.c-b.o)}));
  const rows=input.length?analyze(input,step,{strength:calculateVolumeStrength(input,step,{halfLife:2})}):[];
  const byTime=new Map(rows.map(r=>[r.t,r]));
  const candles=bars.map(b=>{const color=bodySignColor(byTime.get(b.t)?.adjusted);return {time:b.t/1000,open:b.o,high:b.h,low:b.l,close:b.c,color,wickColor:color,borderColor:color};});
  key=stamp;return result={rows,candles,byTime};
 };
}
export function candleClock(interval,now){
 const step=STEPS[interval];if(!step||!Number.isFinite(now))return null;
 const closesAt=(Math.floor(now/step)+1)*step,seconds=Math.ceil((closesAt-now)/1000);
 const frame=interval==='1h'?'H1':'M'+interval.slice(0,-1);
 return {closesAt,seconds,label:frame+' '+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')};
}


