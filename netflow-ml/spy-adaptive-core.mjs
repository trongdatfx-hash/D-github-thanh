import {analyze,calculateVolumeStrength,sessionAt} from './engine.mjs?v=20261118-wlr-band-slope';
import {buildWedgeContexts,closedWedgeStates,adjustParametersForWedge} from './spy-adaptive-wedge.mjs?v=20261129-wedge-nn1';

export const ADAPTIVE_VERSION='spy-body-adaptive-mlp-v1';
export const STEP=900000,BASE_ALPHA=1-2**(-.5);
export const EXPERTS=[.15,BASE_ALPHA,.55].flatMap(alpha=>[0,.06,.12].map(threshold=>({alpha,threshold})));
export const FEATURE_NAMES=['base','base_delta','base_delta4','body_atr','return4_atr','upper_wick','lower_wick','range_atr','volume_relative','taker','taker4','efficiency8','volatility_ratio','slope8','night','pre','rth','post','qqq_taker','qqq_return','qqq_present'];
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const squash=x=>Math.tanh(Number.isFinite(x)?x:0);

export function bodyStrengthRows(bars,alphaForBar=null){
 const body=bars.map(b=>({...b,v:Math.abs(b.c-b.o)}));
 return analyze(body,STEP,{strength:calculateVolumeStrength(body,STEP,{halfLife:2,alphaForBar})});
}

// Every window ends at the current candle. No H1 backfill, centered smoothing,
// XAU-sign-dependent clusters, or future OI samples enter this feature schema.
export function buildAdaptiveFeatures(bars,{baseRows=bodyStrengthRows(bars),qqq=[]}={}){
 const base=new Map(baseRows.map(r=>[r.t,r.adjusted])),other=new Map(qqq.map(r=>[r.t,r]));
 let history=[],ranges=[],volumes=[],previous=null;
 return bars.map(b=>{
  if(![b.t,b.o,b.h,b.l,b.c,b.v,b.q,b.net].every(Number.isFinite)||b.v<0||b.q<0||b.h<b.l)throw Error('Invalid XAU adaptive input');
  if(previous!==null&&b.t-previous!==STEP){history=[];ranges=[];volumes=[];}
  const prev=history.at(-1),tr=Math.max(b.h-b.l,prev?Math.abs(b.h-prev.c):0,prev?Math.abs(b.l-prev.c):0);
  // ATR and volume baseline exclude the current candle, including on live updates.
  const atr=mean(ranges.slice(-14)),atrLong=mean(ranges),volumeMean=mean(volumes),value=base.get(b.t);
  const window=[...history.slice(-7),b],path=window.slice(1).reduce((s,r,i)=>s+Math.abs(r.c-window[i].c),0);
  const efficiency=path>0?Math.abs(b.c-window[0].c)/path:0;
  const nf=b.q>0?b.net/b.q:0,last4=[...history.slice(-3),b],q4=last4.reduce((s,r)=>s+r.q,0);
  const flow4=q4>0?last4.reduce((s,r)=>s+r.net,0)/q4:0;
  const range=Math.max(b.h-b.l,1e-9),session=b.session??sessionAt(b.t).session;
  const close4=history.at(-4)?.c??b.c,old=history.at(-4),q=other.get(b.t);
  const xm=(window.length-1)/2,ym=mean(window.map(r=>r.c));let xx=0,xy=0;
  window.forEach((r,i)=>{xx+=(i-xm)**2;xy+=(i-xm)*(r.c-ym);});
  const x=[squash(value),squash(value-base.get(prev?.t)),squash(value-base.get(old?.t)),
   squash((b.c-b.o)/atr),squash((b.c-close4)/atr/2),
   (b.h-Math.max(b.o,b.c))/range,(Math.min(b.o,b.c)-b.l)/range,
   squash(tr/atr-1),squash(Math.log((b.v+1)/(volumeMean+1))),nf,flow4,efficiency,
   squash(atr/atrLong-1),squash(xx>0?xy/xx/atr:0),
   ...['NIGHT','PRE','RTH','POST'].map(s=>Number(session===s)),
   q?.q>0?clamp(q.net/q.q,-1,1):0,q&&q.o>0?squash((q.c/q.o-1)*100):0,q?1:0];
  const ready=history.length>=32&&atr>1e-9&&Number.isFinite(value)&&x.every(Number.isFinite);
  const result={t:b.t,x,ready,atr,base:Number.isFinite(value)?value:null,efficiency,session};
  history.push(b);if(history.length>32)history.shift();ranges.push(tr);if(ranges.length>50)ranges.shift();volumes.push(b.v);if(volumes.length>20)volumes.shift();previous=b.t;
  return result;
 });
}

export function validateAdaptiveModel(model){
 const finite=a=>Array.isArray(a)&&a.every(Number.isFinite);
 const n=FEATURE_NAMES.length,k=EXPERTS.length;
 if(model?.version!==ADAPTIVE_VERSION||JSON.stringify(model.features)!==JSON.stringify(FEATURE_NAMES)||!Number.isFinite(model.trainThrough)||!Number.isFinite(model.selectionThrough)||model.selectionThrough<model.trainThrough)throw Error('Adaptive model schema mismatch');
 const hidden=model.b1?.length;
 if(!hidden||hidden>64||!finite(model.mean)||model.mean.length!==n||!finite(model.scale)||model.scale.length!==n||model.scale.some(x=>x<=0)||!finite(model.b1)||!finite(model.b2)||model.b2.length!==k||!Array.isArray(model.w1)||model.w1.length!==n||model.w1.some(r=>!finite(r)||r.length!==hidden)||!Array.isArray(model.w2)||model.w2.length!==hidden||model.w2.some(r=>!finite(r)||r.length!==k))throw Error('Invalid adaptive model weights');
 return model;
}

// Training and inference use the same tanh MLP and bounded expert mixture.
export function inferAdaptiveParameters(x,model){
 if(x.length!==FEATURE_NAMES.length||!x.every(Number.isFinite))throw Error('Invalid adaptive features');
 const z=x.map((v,i)=>clamp((v-model.mean[i])/model.scale[i],-5,5));
 const hidden=model.b1.map((b,j)=>Math.tanh(b+z.reduce((s,v,i)=>s+v*model.w1[i][j],0)));
 const logits=model.b2.map((b,k)=>b+hidden.reduce((s,v,j)=>s+v*model.w2[j][k],0)),max=Math.max(...logits);
 const exp=logits.map(v=>Math.exp(v-max)),sum=exp.reduce((a,b)=>a+b,0),weights=exp.map(v=>v/sum);
 return {alpha:weights.reduce((s,w,i)=>s+w*EXPERTS[i].alpha,0),threshold:weights.reduce((s,w,i)=>s+w*EXPERTS[i].threshold,0)};
}
export function ruleParameters(feature){return {alpha:.15+.4*feature.efficiency,threshold:.12*(1-feature.efficiency)};}
export function applyNeutralThreshold(value,threshold){return Number.isFinite(value)?Math.sign(value)*Math.max(0,Math.abs(value)-threshold):null;}

export function adaptiveBodyStrength(bars,{model=null,qqq=[],baseRows=null,mode='neural',enforceCutoff=true,wedgeOptions=null,wedgeStates=null,now=(bars.at(-1)?.t??0)+STEP}={}){
 if(mode==='neural')validateAdaptiveModel(model);
 const features=buildAdaptiveFeatures(bars,{baseRows:baseRows??bodyStrengthRows(bars),qqq});
 const contexts=wedgeOptions&&mode==='neural'?buildWedgeContexts(bars,{states:wedgeStates??closedWedgeStates(bars,{now}),breakoutBars:wedgeOptions.breakoutBars??4}):null;
 const parameters=new Map(features.map((f,i)=>{
  const base=!f.ready?{alpha:BASE_ALPHA,threshold:0}:mode==='rule'?ruleParameters(f):inferAdaptiveParameters(f.x,model);
  return [f.t,f.ready&&contexts?adjustParametersForWedge(base,contexts[i],bars[i],wedgeOptions):base];
 }));
 const strengths=bodyStrengthRows(bars,({t})=>parameters.get(t).alpha);
 return strengths.map((row,i)=>{
  const f=features[i],p=parameters.get(row.t),eligible=!enforceCutoff||mode!=='neural'||row.t>model.selectionThrough;
  return {t:row.t,alpha:p.alpha,threshold:p.threshold,...(contexts?{wedgeMode:p.wedgeMode??'warmup',wedgeKnownAt:p.wedgeKnownAt??null,wedgeCompression:p.wedgeCompression??0}:{}),ready:f.ready&&eligible&&Number.isFinite(row.adjusted),
   value:f.ready&&eligible?applyNeutralThreshold(row.adjusted,p.threshold):null};
 });
}
