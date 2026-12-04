import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {adaptiveBodyStrength,STEP} from '../../spy-adaptive-core.mjs';
import {SPY_ADAPTIVE_MODEL as model} from '../../spy-adaptive-model.mjs';
const dir=new URL('./',import.meta.url),data=JSON.parse(fs.readFileSync(new URL('dataset.json',dir),'utf8'));
const neural=adaptiveBodyStrength(data.bars,{qqq:data.qqq,model});
const rule=adaptiveBodyStrength(data.bars,{qqq:data.qqq,mode:'rule'});
function metrics(values,from,to){
 let squaredError=0,n=0,active=0,correct=0,flips=0,whipsaws=0,previous=0,previousT=null,lastFlip=null;
 for(let i=0;i<data.rows.length;i++){
  const r=data.rows[i],v=values[i];
  if(!r.fit||r.t<from||r.targetThrough>=to||!Number.isFinite(v)){previous=0;previousT=null;lastFlip=null;continue;}
  if(previousT!==null&&r.t-previousT!==STEP){previous=0;lastFlip=null;}
  n++;squaredError+=(Math.max(-1,Math.min(1,v))-r.target)**2;
  const direction=Math.sign(v);if(direction&&r.target){active++;correct+=Number(direction===r.target);}
  if(direction&&previous&&direction!==previous){
   flips++;if(lastFlip!==null&&r.t-lastFlip<=4*STEP)whipsaws++;lastFlip=r.t;
  }
  if(direction)previous=direction;previousT=r.t;
 }
 return {samples:n,directionSamples:active,directionAccuracy:active?correct/active:null,directionCoverage:n?active/n:0,mse:n?squaredError/n:null,flips,quickReturnFlipsWithin4Bars:whipsaws};
}
const periods=[['2026-10',Date.UTC(2026,9,1),Date.UTC(2026,10,1)],['2026-11 (through 12 Nov)',Date.UTC(2026,10,1),Date.UTC(2026,10,13)],['holdout',Date.UTC(2026,9,1),Date.UTC(2026,10,13)]];
const report={version:1,createdAt:'2026-11-29',modelTraining:model.training,trainThrough:new Date(model.trainThrough).toISOString(),selectionThrough:new Date(model.selectionThrough).toISOString(),
 archiveThrough:new Date(data.bars.at(-1).end).toISOString(),
 limitations:['Closed M15 only; no intrabar replay','No OI historical features','No fees, execution, or P&L simulation','Adaptive is an experiment, not a validated trading replacement','Direction accuracy excludes neutral labels and neutral outputs; assess coverage too'],
 periods:periods.map(([period,from,to])=>({period,fixed:metrics(data.rows.map(r=>r.base),from,to),rule:metrics(rule.map(r=>r.value),from,to),neural:metrics(neural.map(r=>r.value),from,to)}))};
fs.writeFileSync(new URL('evaluation.json',dir),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
