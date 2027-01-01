// Raw quote net flow: UTC daily reset; gaps do not fabricate traded volume.
export function cumulativeBtcFlow(bars,step,now){
 const points=[],runs=[];let total=0,previous=null,day=null,run=[],complete=false;
 for(const b of bars??[]){
  if(!Number.isFinite(b.t)||b.t>now)continue;
  const d=Math.floor(b.t/86400000),net=b.net,valid=Number.isFinite(net)&&Number.isFinite(b.q)&&b.q>=0&&Math.abs(net)<=b.q+1e-5;
  if(d!==day||b.t!==previous+step||!valid){if(run.length)runs.push(run);run=[];total=0;complete=b.t%86400000===0;day=d;}
  previous=b.t;
  if(!valid){complete=false;continue;}
  total+=net;const point={t:b.t,time:b.t/1000,value:total/1e6,raw:total,complete,live:b.t+step>now};points.push(point);run.push({time:point.time,value:point.value});
 }
 if(run.length)runs.push(run);return {points,runs};
}
export function btcPaneRatios(saved,count){
 const r=saved?.paneHeightRatios;
 if(saved?.btcFlowLayout==='price-wrm-taker'&&r?.length===3)return count===3?r:[r[0]+r[1],r[2]];
 if(saved?.btcFlowLayout==='price-taker'&&r?.length===2)return count===2?r:[r[0]*.81,r[0]*.19,r[1]];
 if(r?.length===3){const base=[r[0],r[1]+r[2]];return count===2?base:[base[0]*.81,base[0]*.19,base[1]];}
 return count===3?[.61,.14,.25]:[.75,.25];
}
