import fs from 'node:fs';
import {weightedPriceBands} from '../engine.mjs';
import {shapeWlrBands,priorBandAtr} from '../wlr-band-shape.mjs';
const dataset=JSON.parse(fs.readFileSync(new URL('./spy-adaptive/dataset.json',import.meta.url),'utf8'));
const step=900000,bars=dataset.bars,bands=weightedPriceBands(bars,step),atrByTime=priorBandAtr(bars,step);
const report={symbol:'SPYUSDT',timeframe:'M15',sampleBars:bars.length,from:new Date(bars[0].t).toISOString(),to:new Date(bars.at(-1).t).toISOString(),displayOnly:true,modes:{}};
for(const mode of ['segments','zigzag']){
  const start=performance.now(),result=shapeWlrBands(bands,{step,atrByTime,mode}),elapsed=performance.now()-start;
  let sum=0,max=0,count=0;const lag=[];
  for(let i=0;i<bands.length;i++)for(const field of ['upper','lower']){
    const raw=bands[i][field],value=result.rows[i][field]??result.rows[i][field==='upper'?'previewUpper':'previewLower'],atr=atrByTime.get(bands[i].t);
    if(Number.isFinite(raw)&&Number.isFinite(value)&&atr>0){const e=Math.abs(raw-value)/atr;sum+=e;max=Math.max(max,e);count++;}
  }
  for(const s of result.segments)lag.push((s.confirmedAt-s.to)/step);
  lag.sort((a,b)=>a-b);
  report.modes[mode]={lockedSegments:result.segments.length,meanDeviationATR:sum/count,maxDeviationATR:max,medianConfirmationLagBars:lag[Math.floor(lag.length/2)],p90ConfirmationLagBars:lag[Math.floor(lag.length*.9)],calculationMs:elapsed};
}
fs.writeFileSync(new URL('./wlr-band-shape-evaluation.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
