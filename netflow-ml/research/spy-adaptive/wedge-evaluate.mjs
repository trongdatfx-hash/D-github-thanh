import fs from 'node:fs';
import {adaptiveBodyStrength,STEP} from '../../spy-adaptive-core.mjs';
import {closedWedgeStates,buildWedgeContexts} from '../../spy-adaptive-wedge.mjs';
import {SPY_ADAPTIVE_MODEL as model} from '../../spy-adaptive-model.mjs';
const dir=new URL('./',import.meta.url),data=JSON.parse(fs.readFileSync(new URL('dataset.json',dir),'utf8'));
const started=performance.now(),states=closedWedgeStates(data.bars);
console.log(JSON.stringify({geometryMs:performance.now()-started,closedBars:states.length,formed:states.filter(s=>s.status==='inside'&&s.formedTime===s.t).length,breakouts:states.filter(s=>s.direction).length}));
function metrics(rows,from,to){
 let error=0,n=0,active=0,correct=0,flips=0,quick=0,previous=0,previousT=null,lastFlip=null;
 const modes={};let constrained=0;
 for(let i=0;i<data.rows.length;i++){
  const r=data.rows[i],v=rows[i]?.value;
  if(!r.fit||r.t<from||r.targetThrough>=to||!Number.isFinite(v)){previous=0;previousT=null;lastFlip=null;continue;}
  if(previousT!==null&&r.t-previousT!==STEP){previous=0;lastFlip=null;}
  n++;error+=(Math.max(-1,Math.min(1,v))-r.target)**2;
  const d=Math.sign(v);if(d&&r.target){active++;correct+=Number(d===r.target);}
  if(d&&previous&&d!==previous){flips++;if(lastFlip!==null&&r.t-lastFlip<=4*STEP)quick++;lastFlip=r.t;}
  if(d)previous=d;previousT=r.t;
  const mode=rows[i].wedgeMode??'off';modes[mode]=(modes[mode]??0)+1;
  if(mode==='inside'||mode==='breakout')constrained++;
 }
 return {samples:n,mse:n?error/n:null,flips,quickReturnFlipsWithin4Bars:quick,directionAccuracy:active?correct/active:null,directionSamples:active,directionCoverage:n?active/n:0,wedgeModes:modes,contextAdjusted:constrained};
}
const neural=adaptiveBodyStrength(data.bars,{qqq:data.qqq,model,enforceCutoff:false});
const from=Date.UTC(2026,8,1),to=Date.UTC(2026,9,1);
const objective=m=>m.mse+.20*m.quickReturnFlipsWithin4Bars/m.samples;
const baseline=metrics(neural,from,to),candidates=[];
let best=null,bestRows=null;
for(const insideSlow of [.15,.30])for(const thresholdBoost of [.02,.04])for(const breakoutBoost of [0,.35,.65]){
 const config={insideSlow,thresholdBoost,breakoutBoost,breakoutBars:4,minFlow:.05};
 const rows=adaptiveBodyStrength(data.bars,{qqq:data.qqq,model,enforceCutoff:false,wedgeStates:states,wedgeOptions:config});
 const validation=metrics(rows,from,to),score=objective(validation);
 const candidate={config,score,validation};candidates.push(candidate);
 if(!best||score<best.score){best=candidate;bestRows=rows;}
}
// Holdout is inspected only after the parameter choice is complete. This
// historical window was reported in v1; it is a comparison, not fresh evidence.
const periods=[['2026-10',Date.UTC(2026,9,1),Date.UTC(2026,10,1)],['2026-11 through 12 Nov',Date.UTC(2026,10,1),Date.UTC(2026,10,13)],['comparison',Date.UTC(2026,9,1),Date.UTC(2026,10,13)]];
const contexts=buildWedgeContexts(data.bars,{states}),counts={};
for(const c of contexts)counts[c.mode]=(counts[c.mode]??0)+1;
const report={version:'spy-adaptive-wedge-v1',createdAt:'2026-11-29',nnRetrained:false,
 selection:{period:'September 2026',objective:'MSE + 0.20 * quick return flips / samples',baseline:{score:objective(baseline),metrics:baseline},chosen:best,candidates},
 geometry:{formed:states.filter(s=>s.status==='inside'&&s.formedTime===s.t).length,breakouts:states.filter(s=>s.direction).length,contexts:counts},
 periods:periods.map(([period,a,b])=>({period,neural:metrics(neural,a,b),neuralWedge:metrics(bestRows,a,b)})),
 limitations:['Same October-November window as v1, not a new unseen test','No P&L, costs or intrabar replay','Wedge parameters selected on September; neural weights unchanged','Geometry available only from the next candle after confirmation; no backfill']};
fs.writeFileSync(new URL('wedge-evaluation.json',dir),JSON.stringify(report,null,2)+'\n');
fs.writeFileSync(new URL('../../spy-adaptive-wedge-config.mjs',dir),'// Selected on September only. See research/spy-adaptive/wedge-evaluation.json.\nexport const SPY_ADAPTIVE_WEDGE_CONFIG='+JSON.stringify(best.config)+';\n');
console.log(JSON.stringify({baselineValidation:objective(baseline),chosen:best.config,chosenValidation:best.score,geometry:report.geometry,periods:report.periods},null,2));
