// OKX GEX is USD per 1% BTC move; signed Call/Put convention is a proxy, not dealer inventory.
export const HEDGE_MODES=['hedge','sensitivity','gex'];
export const HEDGE_STEP=900000;
export function btcHedgeReference(bars,now,receivedAt,live){
 const b=bars?.at(-1),valid=b&&b.t===Math.floor(now/HEDGE_STEP)*HEDGE_STEP&&b.o>0&&b.c>0;
 const fresh=valid&&live&&Number.isFinite(receivedAt)&&receivedAt>=b.t&&receivedAt<=now+5000&&now-receivedAt<=15000;
 return {spot:valid?b.c:null,move:valid?100*(b.c/b.o-1):null,live:Boolean(fresh),at:valid?receivedAt:null};
}
export function btcHedgeSpectrum(snapshot,spot,rangePct,mode,move){
 if(!snapshot?.rows||!Number.isFinite(spot)||spot<=0||!HEDGE_MODES.includes(mode))return null;
 const factor=mode==='sensitivity'?.1:mode==='hedge'&&Number.isFinite(move)?move:null;
 const rows=snapshot.rows.filter(r=>Number.isFinite(r.net)&&r.strike>0&&Math.abs(r.strike/spot-1)<=rangePct/100).map(r=>({...r,pressure:factor===null?null:-r.net*factor,up:-.1*r.net,down:.1*r.net}));
 const peak=rows.reduce((m,r)=>Number.isFinite(r.pressure)&&Math.abs(r.pressure)>Math.abs(m?.pressure??0)?r:m,null);
 return {rows,peak,move,mode};
}
const clock=t=>Number.isFinite(t)&&t>0?new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}):'—';
const dollars=x=>Number.isFinite(x)?(Math.abs(x)>=1e6?(x/1e6).toFixed(2)+'M':Math.abs(x)>=1e3?(x/1e3).toFixed(1)+'K':x.toFixed(0))+'$':'—';
export function drawBtcHedge({context:ctx,mediaSize:{width,height},layout,priceToY,model,ref,snapshot,fresh,label}){
 if(!layout||!model)return;
 const {x,half,font,rowPixels=3}=layout,header=font*6+15,visible=new Map(),sens=model.mode==='sensitivity';
 const rows=model.rows.flatMap(r=>sens?[{...r,pressure:r.up},{...r,pressure:r.down}]:[r]);
 for(const r of rows){if(!Number.isFinite(r.pressure)||r.pressure===0)continue;const y=priceToY(r.strike);if(!Number.isFinite(y)||y<header||y>=height)continue;const key=Math.floor(y/rowPixels)+':'+Math.sign(r.pressure);const old=visible.get(key);if(!old||Math.abs(r.pressure)>Math.abs(old.pressure))visible.set(key,{...r,y});}
 const peak=Math.max(1,...rows.map(r=>Math.abs(r.pressure??0)));
 ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
 ctx.fillStyle='rgba(8,18,32,.88)';ctx.fillRect(x-half-3,0,half*2+6,Math.min(header,height));
 ctx.textAlign='center';ctx.font='600 '+font+'px sans-serif';
 const lines=[label+' · '+(sens?'GAMMA SENS':'HEDGE'),fresh&&(sens||ref.live)?'LIVE ƯỚC TÍNH':'ƯỚC TÍNH · '+(fresh?'GIÁ CŨ':'GEX CŨ'),'GEX '+clock(snapshot.snapshotAt),sens?'±0,1%':'Δ M15 '+(Number.isFinite(ref.move)?ref.move.toFixed(3)+'%':'CHỜ'),sens?'← mua / bán →':'Giá '+clock(ref.at),'MAX K '+(model.peak?model.peak.strike.toLocaleString('en-US')+' · '+dollars(Math.abs(model.peak.pressure)):'—')];
 lines.forEach((line,i)=>{ctx.fillStyle=i===5?'#f6c85f':i===1?(fresh&&(sens||ref.live)?'#35e5b1':'#ffb454'):'#d8e8f5';ctx.fillText(line,x,Math.min(height, font+2+i*(font+1)),half*2+4);});
 ctx.strokeStyle='#b9cee080';ctx.beginPath();ctx.moveTo(x,header);ctx.lineTo(x,height);ctx.stroke();
 for(const {pressure,y} of visible.values()){const mag=Math.abs(pressure)/peak,len=Math.max(1,mag*half);ctx.fillStyle=pressure>0?'rgba(43,229,177,.85)':'rgba(255,104,112,.85)';ctx.fillRect(pressure>0?x-len:x,y-2,len,4);}
 if(model.peak){const y=priceToY(model.peak.strike);if(Number.isFinite(y)&&y>header&&y<height){ctx.fillStyle='#f6c85f';ctx.fillRect(x-2,y-3,4,6);}}
 ctx.restore();
}
