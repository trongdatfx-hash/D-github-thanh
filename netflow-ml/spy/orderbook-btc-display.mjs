import {groupBook} from './orderbook-core.mjs?v=20261204-native4';
const nice=v=>{const p=10**Math.floor(Math.log10(v));return ([1,2,2.5,5,10].find(n=>n*p>=v)??10)*p;};
export function btcBookGeometry(book,{low,high,height,priceToY,step=0,zoom='auto'}){
 const prices=[...book.bids.keys(),...book.asks.keys()].filter(p=>Number.isFinite(p)&&p>0&&(zoom==='auto'||(p>=low&&p<=high)));
 if(!prices.length)return null;
 const min=Math.min(...prices),max=Math.max(...prices),span=max-min;
 step=step>0?step:nice(Math.max(.01,span/36));
 const rows=groupBook(book,step,zoom==='auto'?{}:{min:low,max:high});if(!rows.length)return null;
 const bottomPrice=Math.min(...rows.map(r=>r.low)),topPrice=Math.max(...rows.map(r=>r.high));
 const nativeTop=priceToY(topPrice),nativeBottom=priceToY(bottomPrice);
 const nativeValid=Number.isFinite(nativeTop)&&Number.isFinite(nativeBottom);
 if(!nativeValid&&zoom!=='auto')return null;
 const nativeHeight=nativeValid?Math.abs(nativeTop-nativeBottom):0,outside=!nativeValid||Math.max(nativeTop,nativeBottom)<0||Math.min(nativeTop,nativeBottom)>height,target=Math.min(220,height*.5),magnified=zoom==='auto'&&(outside||nativeHeight<Math.min(100,target*.65))&&target>50;
 const top=magnified?32:Math.min(nativeTop,nativeBottom);
 const plotHeight=magnified?target:nativeHeight;
 const yFor=p=>magnified?top+(topPrice-p)/(topPrice-bottomPrice)*plotHeight:priceToY(p);
 const rowHeight=Math.max(3,Math.min(12,plotHeight/(Math.max(1,(topPrice-bottomPrice)/step))*.86));
 return {rows,step,magnified,top,bottom:top+plotHeight,low:bottomPrice,high:topPrice,yFor,rowHeight,nativeHeight};
}
export function bookBarRatio(quantity,maximum,enhance=true){
 const r=Math.max(0,Math.min(1,quantity/maximum));return enhance?Math.sqrt(r):r;
}
export function drawBtcBook({context:ctx,mediaSize:{width,height},book,options,priceToY,low,high,geometry=null}){
 const g=geometry??btcBookGeometry(book,{low,high,height,priceToY,step:options.step,zoom:options.zoom});
 if(!g)return null;
 const maxWidth=Math.min(width<650?120:260,width*options.width),right=g.magnified?maxWidth+8:width-2,maximum=Math.max(...g.rows.map(r=>r.quantity));
 ctx.save();ctx.beginPath();ctx.rect(right-maxWidth-3,0,maxWidth+3,height);ctx.clip();
 if(g.magnified){ctx.fillStyle='rgba(7,19,32,.88)';ctx.fillRect(right-maxWidth-3,g.top-28,maxWidth+3,g.bottom-g.top+48);}
 const biggest=new Set(['bid','ask'].flatMap(side=>g.rows.filter(r=>r.side===side).sort((a,b)=>b.quantity-a.quantity).slice(0,3))),occupied=[],counts=new Map();
 for(const r of g.rows)counts.set(r.price,(counts.get(r.price)??0)+1);
 let count=0;
 for(const r of g.rows){
  const y=g.yFor(r.price);if(!Number.isFinite(y)||y<0||y>height)continue;
  const ratio=bookBarRatio(r.quantity,maximum,options.enhance),w=Math.max(3,ratio*maxWidth),bid=r.side==='bid',mixed=counts.get(r.price)>1;
  const h=mixed?g.rowHeight/2:g.rowHeight,top=y-g.rowHeight/2+(mixed&&!bid?h:0);
  ctx.fillStyle=bid?'rgba(8,218,157,'+(.55+.4*ratio)+')':'rgba(255,111,66,'+(.55+.4*ratio)+')';
  ctx.fillRect(right-w,top,w,h);ctx.fillStyle=bid?'#88ffd5':'#ffcf9e';ctx.fillRect(right-w,top,1,h);count++;
  if(options.values&&biggest.has(r)&&w>45&&!occupied.some(p=>Math.abs(p-y)<14)){
   ctx.font='600 11px system-ui';ctx.textAlign='right';ctx.textBaseline='middle';ctx.lineWidth=3;ctx.strokeStyle='#081624';
   const text=(r.quantity>=1000?(r.quantity/1000).toFixed(1)+'K':r.quantity.toFixed(r.quantity<10?2:1))+' SPY';
   ctx.strokeText(text,right-3,y);ctx.fillStyle=bid?'#b5ffe5':'#ffe4ce';ctx.fillText(text,right-3,y);occupied.push(y);
  }
 }
 if(g.magnified){
  ctx.textAlign='right';ctx.textBaseline='alphabetic';ctx.font='600 10px system-ui';ctx.fillStyle='#d5e9ff';
  ctx.fillText('OB · GIÁ RIÊNG'+(options.enhance?' · √':''),right-3,g.top-16);
  ctx.fillStyle='#ffcc9c';ctx.fillText(g.high.toFixed(2),right-3,g.top-4);
  ctx.fillStyle='#8fffd3';ctx.fillText(g.low.toFixed(2),right-3,Math.min(height-2,g.bottom+13));
 }else if(options.enhance){
  ctx.font='600 10px system-ui';ctx.textAlign='right';ctx.fillStyle='#c5d9ef';ctx.fillText('OB √',right-3,Math.max(12,g.top-5));
 }
 ctx.restore();return {...g,count};
}

export function createBookGeometryCache(){
 let last=null,result=null;
 return (book,options)=>{
  const key=[book,book?.id,options.low,options.high,options.height,options.step,options.zoom];
  if(last&&key.every((v,i)=>Object.is(v,last[i])))return result;
  last=key;result=btcBookGeometry(book,options);return result;
 };
}
