export const GEX_API_MARKER_KEY='netflow:gex:manual-api-marker:v1';
const stamp=value=>Date.parse(value);
export function validateGexApiMarker(marker){
  if(marker?.version!==1||marker.origin!=='browser-direct'||![marker.calledAt,marker.receivedAt,marker.sourceAt].every(v=>typeof v==='string'&&Number.isFinite(stamp(v)))||stamp(marker.receivedAt)<stamp(marker.calledAt)||stamp(marker.sourceAt)>stamp(marker.receivedAt)+60000)throw Error('Mốc gọi GEX không hợp lệ.');
  return {version:1,origin:'browser-direct',calledAt:marker.calledAt,receivedAt:marker.receivedAt,sourceAt:marker.sourceAt};
}
export function markerFromManualReceipt(receipt){
  if(receipt?.origin!=='browser-direct'||receipt.mode!=='manual'||receipt.groups?.['5dte']?.outcome!=='updated')return null;
  try{return validateGexApiMarker({version:1,origin:'browser-direct',calledAt:receipt.startedAt,receivedAt:receipt.finishedAt,sourceAt:receipt.groups['5dte'].sourceAt});}catch{return null;}
}
export function gexApiMarkerX({marker,bars,step,timeScale}){
  let valid;try{valid=validateGexApiMarker(marker);}catch{return null;}
  if(!Array.isArray(bars)||!bars.length||!Number.isFinite(step)||step<=0)return null;
  const time=stamp(valid.calledAt);
  // Locate the candle containing the call, without moving the call to the source snapshot time.
  let low=0,high=bars.length;
  while(low<high){const mid=(low+high)>>1;if(bars[mid].t<=time)low=mid+1;else high=mid;}
  const index=low-1,bar=bars[index];
  if(!bar||!Number.isFinite(bar.t)||time>=bar.t+step)return null;
  const x=timeScale.timeToCoordinate(bar.t/1000);
  if(!Number.isFinite(x))return null;
  if(time===bar.t)return x;
  const previous=index>0?timeScale.timeToCoordinate(bars[index-1].t/1000):null;
  const next=index+1<bars.length?timeScale.timeToCoordinate(bars[index+1].t/1000):null;
  const spacing=Number.isFinite(next)&&next>x?next-x:Number.isFinite(previous)&&previous<x?x-previous:timeScale.options?.().barSpacing;
  return Number.isFinite(spacing)&&spacing>0?x+(time-bar.t)/step*spacing:null;
}
const labelFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function drawGexApiMarker({context:ctx,mediaSize:{width,height},marker,bars,step,timeScale}){
  const x=gexApiMarkerX({marker,bars,step,timeScale});
  if(!Number.isFinite(x)||x<0||x>width||width<50||height<35)return;
  ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
  ctx.strokeStyle='#ffd56aaa';ctx.lineWidth=1;ctx.setLineDash([4,4]);
  ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke();ctx.setLineDash([]);
  const label='GEX API '+labelFormat.format(new Date(marker.calledAt));
  ctx.font='600 11px sans-serif';ctx.textAlign='left';ctx.textBaseline='middle';
  const box=Math.min(width-8,ctx.measureText(label).width+12),left=Math.max(4,Math.min(width-box-4,x+5)),top=height-24;
  ctx.fillStyle='#101e30ed';ctx.fillRect(left,top,box,19);ctx.fillStyle='#ffd56a';ctx.fillText(label,left+6,top+9.5);
  ctx.restore();
}
