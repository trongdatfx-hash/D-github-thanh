import {detectPriceWedges} from './price-wedge.mjs?v=20261129-wedge-nn1';
const STEP=900000;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const WEDGE_ADAPTIVE_DEFAULTS=Object.freeze({insideSlow:.30,thresholdBoost:.04,breakoutBoost:.60,breakoutBars:4,minFlow:.05});

export function closedWedgeStates(bars,{now=(bars.at(-1)?.t??0)+STEP}={}){
 const states=[];
 detectPriceWedges(bars,{step:STEP,now,onState:state=>states.push(state)});
 return states;
}

// Geometry is expensive relative to MLP inference. A live candle is excluded
// from this cache, but changing any already-closed OHLC bar invalidates it.
export function createClosedWedgeCache(){
 let snapshot=[],states=[];
 return {get(bars,now){
  const closed=bars.filter(b=>b.t+STEP<=now);
  if(closed.length!==snapshot.length||closed.some((b,i)=>{
   const p=snapshot[i];return !p||b.t!==p[0]||b.h!==p[1]||b.l!==p[2]||b.c!==p[3];
  })){
   states=closedWedgeStates(closed,{now});snapshot=closed.map(b=>[b.t,b.h,b.l,b.c]);
  }
  return states;
 }};
}

export function buildWedgeContexts(bars,{states=closedWedgeStates(bars),breakoutBars=4}={}){
 const known=new Map(states.map(s=>[s.knownAt,s]));let previous=null,recentBreak=null;
 return bars.map(bar=>{
  if(previous!==null&&bar.t-previous!==STEP)recentBreak=null;previous=bar.t;
  const state=known.get(bar.t); // Previous closed bar only; never backdate formation.
  if(state?.direction&&(state.status==='break-up'||state.status==='break-down'))recentBreak=state;
  if(recentBreak&&bar.t-recentBreak.knownAt>=breakoutBars*STEP)recentBreak=null;
  const context=state?.status==='inside'?state:recentBreak;
  if(!context)return {t:bar.t,mode:'none',knownAt:null,id:null,compression:0,position:0,direction:0,age:0};
  const age=(bar.t-context.knownAt)/STEP,u=context.upper+context.upperSlope*age,l=context.lower+context.lowerSlope*age,width=u-l;
  if(!(width>0)||!(context.width0>0)||context.knownAt>bar.t)return {t:bar.t,mode:'none',knownAt:null,id:null,compression:0,position:0,direction:0,age:0};
  const position=(bar.c-(u+l)/2)/(width/2),compression=clamp(1-width/context.width0,0,.95);
  return {t:bar.t,mode:context.direction?'breakout':Math.abs(position)<=1?'inside':'probe',knownAt:context.knownAt,id:context.id,
   compression,position:clamp(position,-4,4),direction:context.direction,age};
 });
}

export function adjustParametersForWedge(parameters,context,bar,options={}){
 const config={...WEDGE_ADAPTIVE_DEFAULTS,...options};
 if(![config.insideSlow,config.thresholdBoost,config.breakoutBoost,config.breakoutBars,config.minFlow].every(Number.isFinite)||config.insideSlow<0||config.insideSlow>1||config.thresholdBoost<0||config.thresholdBoost>.12||config.breakoutBoost<0||config.breakoutBoost>1||config.breakoutBars<1||config.breakoutBars>8||config.minFlow<0||config.minFlow>1)throw Error('Invalid wedge adaptive parameters');
 let {alpha,threshold}=parameters,mode=context?.mode??'none';
 if(context?.knownAt>bar.t)throw Error('Future wedge context');
 if(mode==='inside'){
  const strength=clamp((context.compression-.20)/.60,0,1);
  alpha*=1-config.insideSlow*strength;threshold+=config.thresholdBoost*strength;
 }else if(mode==='breakout'){
  const flow=bar.q>0?bar.net/bar.q:0,aligned=Math.sign(flow)===context.direction&&Math.abs(flow)>=config.minFlow&&Math.sign(bar.c-bar.o)===context.direction;
  if(aligned){
   const strength=clamp(1-context.age/config.breakoutBars,0,1);
   alpha+=(.55-alpha)*config.breakoutBoost*strength;
   threshold*=1-.5*config.breakoutBoost*strength;
  }else mode='breakout-wait';
 }
 return {alpha:clamp(alpha,.15,.55),threshold:clamp(threshold,0,.12),wedgeMode:mode,
  wedgeKnownAt:context?.knownAt??null,wedgeId:context?.id??null,wedgeCompression:context?.compression??0};
}
