import {drawDexPotential} from './dex-potential.mjs?v=20261202-dex-potential1';
import {targetReference} from './gex-tradytics.mjs?v=20261130-gex-eow1';
import {gexMapping} from './gex-calibration.mjs?v=20261126-gex3';
export const DEX_CACHE_KEY='netflow:dex:tradytics:5dte:v1';
const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function buildDexSnapshot(body,reference=null,now=Date.now()){
  const d=body?.data,time=Date.parse(d?.time);
  if(d?.symbol!=='SPX'||d.greek!=='delta'||d.unit!=='shares'||!finite(d.spot)||d.spot<=0||!finite(d.total)||!Number.isFinite(time)||time>now+60000||!/^\d{4}-\d{2}-\d{2}$/.test(d.date??'')||!Array.isArray(d.rows)||!d.rows.length||d.rows.length>5000||d.next_cursor)throw Error('DEX 5DTE không đầy đủ hoặc sai đơn vị shares.');
  const seen=new Set(),rows=d.rows.map(r=>{
    if(!finite(r.strike)||r.strike<=0||seen.has(r.strike)||![r.call,r.put,r.net].every(finite)||Math.abs(r.call+r.put-r.net)>Math.max(.01,(Math.abs(r.call)+Math.abs(r.put))*1e-4))throw Error('Strike DEX không hợp lệ.');
    seen.add(r.strike);return {strike:r.strike,call:r.call,put:r.put,net:r.net};
  }).sort((a,b)=>a.strike-b.strike);
  const sum=rows.reduce((s,r)=>s+r.net,0),gross=rows.reduce((s,r)=>s+Math.abs(r.net),0);
  if(Math.abs(sum-d.total)>Math.max(.01,gross*1e-4))throw Error('Tổng DEX không khớp các strike.');
  if(reference&&(!finite(reference.price)||reference.price<=0||!finite(reference.time)||reference.time>time||time-reference.time>60000))throw Error('Thiếu giá hiệu chỉnh tại snapshot DEX.');
  return {version:1,source:'TRADYTICS',symbol:'SPX',targetSymbol:'SPYUSDT',greek:'delta',unit:'shares',dte:5,group:'5dte',date:d.date,snapshotAt:new Date(time).toISOString(),collectedAt:new Date(now).toISOString(),spot:d.spot,total:d.total,model:String(d.model??''),rows,mapping:reference?{mode:'PAIR_SHIFT',source:d.spot,target:reference.price,scale:10,referenceTime:time}:null,targetReferenceAt:reference?new Date(reference.time).toISOString():null,targetReferenceKind:reference?(reference.kind??'trade'):null,revision:'dex:5dte:'+new Date(time).toISOString()+':'+rows.length+':'+d.total};
}
export function validateDexSnapshot(s){
  if(s?.version!==1||s.source!=='TRADYTICS'||s.targetSymbol!=='SPYUSDT'||s.greek!=='delta'||s.dte!==5||s.group!=='5dte')throw Error('Chỉ dùng DEX 5DTE.');
  const rebuilt=buildDexSnapshot({data:{...s,time:s.snapshotAt}},s.mapping?{price:s.mapping.target,time:Date.parse(s.targetReferenceAt),kind:s.targetReferenceKind}:null,Date.parse(s.collectedAt));
  if(s.mapping&&(s.mapping.source!==s.spot||s.mapping.scale!==10||s.mapping.mode!=='PAIR_SHIFT'||s.mapping.referenceTime!==Date.parse(s.snapshotAt)))throw Error('Hiệu chỉnh DEX không hợp lệ.');
  return {...rebuilt,mapping:rebuilt.mapping?gexMapping(rebuilt.mapping):null};
}
export async function calibrateDexSnapshot(s,fetcher=fetch){
  if(s.mapping)return s;
  const time=Date.parse(s.snapshotAt);
  for(const host of ['https://fapi.binance.com','https://fapi1.binance.com'])try{
    const r=await fetcher(host+'/fapi/v1/klines?symbol=SPYUSDT&interval=1m&startTime='+(time-120000)+'&endTime='+time+'&limit=3',{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!r.ok)continue;
    const rows=await r.json(),reference={...targetReference(rows.map(r=>({T:r[6],p:r[4]})),s.snapshotAt),kind:'m1-close'};
    return validateDexSnapshot(buildDexSnapshot({data:{...s,time:s.snapshotAt}},reference,Date.parse(s.collectedAt)));
  }catch{}
  throw Error('Chờ giá SPYUSDT tại snapshot DEX.');
}
export async function fetchDexSnapshot(fetcher=fetch){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  const options={cache:'no-store',signal:controller.signal,headers:{Accept:'application/vnd.github.raw+json'}};
  try{
    try{
      const r=await fetcher('https://api.github.com/repos/trongdatfx-hash/D-github-thanh/contents/netflow-stumpy/data/dex-tradytics.json?ref=main',options);
      if(!r.ok)throw Error('GitHub HTTP '+r.status);
      let body=await r.json();
      if(typeof body.content==='string')body=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
      return validateDexSnapshot(body);
    }catch{
      const r=await fetcher(new URL('./data/dex-tradytics.json',import.meta.url).href+'?t='+Date.now(),options);
      if(!r.ok)throw Error('Chưa tải được DEX 5DTE.');
      return validateDexSnapshot(await r.json());
    }
  }finally{clearTimeout(timer);}
}
export function selectDexRows(s,range=3){return s.rows.filter(r=>!Number(range)||Math.abs(r.strike/s.spot-1)<=Number(range)/100);}
export function exposureLayouts(width,anchor,both=false){
  if(!both)return null;
  const mobile=width<600,half=Math.min(width*.105,mobile?38:66),gap=12,total=half*4+gap;
  const start=Math.max(8,Math.min(width-total-8,anchor+12));
  const layout=x=>({x,half,mobile,rowPixels:mobile?3:2,font:mobile?10:12});
  return {gex:layout(start+half),dex:layout(start+half*3+gap)};
}
export function drawDex({context:ctx,mediaSize:{width,height},snapshot,range=3,layout,priceToY,lineProfile=false}){
  if(!snapshot?.mapping||!layout||width<40||height<=0)return;
  const {x,half,font,rowPixels}=layout,rows=selectDexRows(snapshot,range),peak=Math.max(0,...rows.map(r=>Math.abs(r.net))),visible=new Map();
  for(const r of rows){
    const y=priceToY(r.strike*snapshot.mapping.ratio+snapshot.mapping.offset);
    if(!Number.isFinite(y)||y<0||y>height||!r.net)continue;
    const key=Math.floor(y/rowPixels)+':'+Math.sign(r.net),old=visible.get(key);
    if(!old||Math.abs(r.net)>Math.abs(old.net))visible.set(key,{...r,y});
  }
  ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
  const ys=[...visible.values()].map(r=>r.y),top=ys.length?Math.max(0,Math.min(...ys)-10):font*3+10,bottom=ys.length?Math.min(height,Math.max(...ys)+10):height;
  ctx.fillStyle='rgba(5,14,27,.22)';ctx.fillRect(x-half-3,top,half*2+6,Math.max(0,bottom-top));
  ctx.strokeStyle='#67d4ee80';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();
  for(const r of visible.values()){
    const length=Math.max(1.5,Math.abs(r.net)/peak*half);
    ctx.fillStyle=r.net>0?'#41c9edcc':'#ffb454cc';
    ctx.fillRect(r.net>0?x-length:x,r.y-1.5,length,3);
  }
  if(lineProfile)drawDexPotential({context:ctx,snapshot,layout,priceToY});
  const titleY=Math.max(font+2,top-3);
  ctx.fillStyle='rgba(8,18,32,.93)';ctx.fillRect(x-half-3,titleY-font-2,half*2+6,font*(lineProfile?3:2)+12);
  ctx.font='600 '+font+'px sans-serif';ctx.textAlign='center';ctx.fillStyle='#9be9ff';ctx.fillText('DEX 5DTE',x,titleY);
  ctx.fillStyle='#41c9ed';ctx.fillText('Net +',x-half*.5,titleY+font+4);
  ctx.fillStyle='#ffb454';ctx.fillText('Net −',x+half*.5,titleY+font+4);
  if(lineProfile){ctx.fillStyle='#c8edfa';ctx.fillText('UΔ · thế năng',x,titleY+font*2+8);}
  ctx.restore();
}
