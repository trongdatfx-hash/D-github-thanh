import {HEDGE_MODES,weeklyHedgeSpectrum,hedgePriceReference,hedgeSummary,drawHedge} from './gex-weekly-hedge.mjs?v=20261231-weekly-hedge-opt1';
import {mountPam} from './pam-ui.mjs?v=20261231-live-label2';
import {spectrumLayout} from './spectrum-layout.mjs?v=20261230-pam4';
import {PAM_AUTO_LIMIT} from './pam-core.mjs?v=20261230-pam5';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {cooldown, openProfileDb, profileStore, readApiKey, readUsage, rememberApiKey, request}
  from './gex-0dte-compare-pair.mjs?v=20261230-pam3';
import {DEX_AUTO_LIMIT, DEX_AUTO_MINUTES, DEX_SYMBOLS, claimDexAttempt, dexAutoSession, dexLinePoints,
  dexRequestSession, dexRowsInRange, dexSourceInfo, dexTotals, keepDexSnapshot, readDexSnapshot, smoothDexLine} from './dex-0dte.mjs?v=20261230-pam3';
import {ny} from './rth-structure.mjs';
import {weeklyExpiry} from './weekly-expiry.mjs?v=20261229-weekly1';
import {AUTO_CHOICES, EXPOSURE_MODES, exposureLabel, exposureUnit, selectedAutoSymbols, exposureQuery, readGammaSnapshot} from './exposure-pair.mjs?v=20261229-weekly1';

const LIVE_KEY = 'netflow:dex0dte:live:v1';
const BACKUP_KEY = 'netflow:dex0dte:saved:v1';
const GEX_LIVE_KEY = 'netflow:gex-weekly-pair:live:v1';
const GEX_BACKUP_KEY = 'netflow:gex-weekly-pair:saved:v1';
const liveKey = mode => mode==='gex'?GEX_LIVE_KEY:LIVE_KEY;
const backupKey = mode => mode==='gex'?GEX_BACKUP_KEY:BACKUP_KEY;
const BUDGET_KEY = 'netflow:dex0dte:auto:v1';
const LAST_CALL_PREFIX = 'netflow:gex-weekly-pair:last-call:v1:';
const lastCallKey = (mode,symbol) => LAST_CALL_PREFIX+mode+':'+symbol;
const PREFS_KEY = 'netflow:gex-weekly-pair:prefs:v1';
const PAUSE_KEY = 'netflow:gex-weekly-pair:pause:v1:';
const BATCH_LOCK = 'netflow:0dte-right-profile:v1:batch';
const RANGES = [1,2,5,0];
const vnTime = {timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'};
const timeFormat = new Intl.DateTimeFormat('vi-VN',vnTime);
const shortDateTimeFormat = new Intl.DateTimeFormat('vi-VN',{...vnTime,
  day:'2-digit',month:'2-digit',second:'2-digit'});
const dateTimeFormat = new Intl.DateTimeFormat('vi-VN',{...vnTime,
  day:'2-digit',month:'2-digit',year:'numeric',second:'2-digit'});
const SIGN_COLOR = ['#ff6870','#36e3b1'];
const netFormat = new Intl.NumberFormat('vi-VN',{signDisplay:'exceptZero',maximumFractionDigits:1});
const compactNet = new Intl.NumberFormat('vi-VN',{signDisplay:'exceptZero',notation:'compact',maximumFractionDigits:1});
const strikeFormat = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const colorFor = value => value===0?'#a7b5c6':SIGN_COLOR[Number(value>0)];

function localAutoSchedule(nyDay){
  // UTC noon and all scheduled calls fall on the same New York day, after any DST change.
  const noon=Date.parse(nyDay+'T12:00:00Z');
  const anchor=ny(noon).minute;
  const local=minute=>timeFormat.format(noon+(minute-anchor)*60000);
  return 'Lịch VN · '+DEX_AUTO_MINUTES.map(local).join(', ')+
    ' · '+DEX_AUTO_MINUTES.length+' mốc/mã · từ '+local(DEX_AUTO_MINUTES.at(-1)+1)+' gọi tay.';
}

function getSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function setSetting(key, value) {
  try { localStorage.setItem(key,JSON.stringify(value)); } catch {}
}

async function credentialId(key) {
  if (!key) return '';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
}

// Claim an individual API attempt atomically across tabs, including retries or failed responses.
async function reserveAuto(session, symbol) {
  const db = await openProfileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('profiles','readwrite');
    const store = tx.objectStore('profiles');
    const get = store.get(BUDGET_KEY);
    let record = null;
    get.onsuccess = () => {
      const current = dexAutoSession(Date.now());
      if (document.hidden || current?.day !== session.day || current?.minute !== session.minute) return;
      record = claimDexAttempt(get.result, session, symbol);
      if (record) store.put(record,BUDGET_KEY);
    };
    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error ?? Error('Không lưu được lượt gọi tự động.'));
  });
}

function safeSnapshot(snapshot, symbol) {
  return snapshot?.symbol === symbol && Number.isFinite(snapshot.timestamp) &&
    Number.isFinite(snapshot.reference) && snapshot.reference > 0 &&
    Number.isFinite(snapshot.spot) && snapshot.spot > 0 && Array.isArray(snapshot.rows) &&
    snapshot.rows.length >= 2 && snapshot.rows.length <= 5000 &&
    typeof snapshot.date === 'string' ? snapshot : null;
}

function restored(record) {
  return Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,safeSnapshot(record?.[symbol],symbol)]));
}

// Heuristic wells on the mapped SPYUSDT axis. Negative gamma is displayed separately.
function gammaField(points, spot, atr) {
  const rows=points.filter(p=>Number.isFinite(p.price)&&Number.isFinite(p.delta)).sort((a,b)=>a.price-b.price);
  if(rows.length<2||!(spot>0)||!(atr>0))return null;
  const gaps=rows.slice(1).map((p,i)=>p.price-rows[i].price).filter(v=>v>0).sort((a,b)=>a-b);
  if(!gaps.length)return null;
  const width=Math.max(gaps[Math.floor((gaps.length-1)/2)]*.7,atr*.8);
  const radius=6*width;
  const nearby=rows.filter(p=>Math.abs(p.price-spot)<=radius+3*width);
  const positive=nearby.filter(p=>p.delta>0);
  const negative=nearby.filter(p=>p.delta<0);
  const curve=[];
  let peak=0,negativePeak=0;
  for(let i=-96;i<=96;i++){
    const price=spot+i*width/16;
    let depth=0;
    for(const p of positive){
      const distance=(price-p.price)/width;
      if(Math.abs(distance)<4)depth+=p.delta*Math.exp(-.5*distance*distance);
    }
    let negativeDepth=0;
    for(const p of negative){
      const distance=(price-p.price)/width;
      if(Math.abs(distance)<4)negativeDepth-=p.delta*Math.exp(-.5*distance*distance);
    }
    negativePeak=Math.max(negativePeak,negativeDepth);
    curve.push({price,depth,negativeDepth});
    peak=Math.max(peak,depth);
  }
  const wells=[];
  for(let i=1;i<curve.length-1;i++){
    const p=curve[i];
    if(p.depth<peak*.05||p.depth<=curve[i-1].depth||p.depth<curve[i+1].depth)continue;
    wells.push({...p,index:i,score:p.depth/(1+((p.price-spot)/width)**2)});
  }
  const below=wells.filter(p=>p.price<=spot).at(-1);
  const above=wells.find(p=>p.price>spot);
  let boundary=null;
  if(below&&above){
    const between=curve.slice(below.index,above.index+1);
    const low=Math.min(...between.map(p=>p.depth));
    boundary=(between.find(p=>p.depth===low).price+between.findLast(p=>p.depth===low).price)/2;
  }
  const candidates=[below,above].filter(Boolean).sort((a,b)=>b.score-a.score);
  return {curve,peak,candidates,boundary,negativePeak,width};
}

// Weekly targets use actual mapped positive-GEX strikes, normalized independently per symbol.
// Candidate neighborhoods are combined across SPX and SPY; no API call or PAM snapshot needed.
function weeklyPamTargets(profiles,spot){
  if(!(spot>0)||!profiles.length)return {top:null,bottom:null};
  const h=spot*.01;
  const groups=profiles.map(p=>{
    const points=p.points.filter(x=>Number.isFinite(x.price)&&x.delta>0&&Math.abs(x.price-spot)<=5*h).sort((a,b)=>a.price-b.price);
    const all=p.points.map(x=>x.price).filter(Number.isFinite).sort((a,b)=>a-b);
    const gaps=all.slice(1).map((x,i)=>x-all[i]).filter(x=>x>0).sort((a,b)=>a-b);
    const width=Math.max(.01,(gaps[Math.floor(gaps.length/2)]??h*.2)/2);
    return {points,width};
  });
  const candidates=groups.flatMap(g=>g.points.map(x=>{
    const strength=groups.reduce((sum,k)=>sum+k.points.reduce((max,p)=>Math.max(max,p.delta*Math.exp(-.5*((p.price-x.price)/Math.max(k.width,g.width))**2)),0),0)/groups.length;
    const score=strength*Math.exp(-.5*((x.price-spot)/h)**2);
    return {price:x.price,low:x.price-g.width,high:x.price+g.width,score};
  })).filter(x=>x.score>=.02);
  const best=side=>candidates.filter(x=>side>0?x.low>spot:x.high<spot).sort((a,b)=>b.score-a.score||Math.abs(a.price-spot)-Math.abs(b.price-spot))[0]??null;
  return {top:best(1),bottom:best(-1)};
}

function drawField(ctx,field,x,half,header,height,toY,font,showCurve){
  const left=x-half+2, span=half-2;
  ctx.save();
  ctx.beginPath();ctx.rect(x-half,header,half*2,height-header);ctx.clip();
  const scale=Math.max(field.peak,field.negativePeak);
  if(showCurve&&scale>0){
    ctx.lineWidth=1.7;
    ctx.setLineDash([5,3]);
    for(const [key,direction,color] of [['depth',-1,'#36e3b1'],['negativeDepth',1,'#ff7955']]){
      ctx.strokeStyle=color;
      ctx.beginPath();
      let active=false;
      for(const p of field.curve){
        const y=toY(p.price);
        const magnitude=p[key]/scale;
        if(!Number.isFinite(y)||magnitude<.005){active=false;continue;}
        const px=x+direction*span*magnitude;
        if(active)ctx.lineTo(px,y);
        else ctx.moveTo(px,y);
        active=true;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if(field.boundary!==null){
    const y=toY(field.boundary);
    if(Number.isFinite(y)){
      ctx.strokeStyle='#ebbc65';ctx.setLineDash([3,3]);ctx.beginPath();
      ctx.moveTo(left,y);ctx.lineTo(x+half,y);ctx.stroke();ctx.setLineDash([]);
    }
  }
  let lastY=-Infinity;
  for(const [i,p] of field.candidates.entries()){
    const y=toY(p.price);
    if(!Number.isFinite(y)||y<header||y>height)continue;
    const color=i?'#9bb8d3':'#55edcd';
    ctx.fillStyle=i?'#90caff14':'#55edcd26';
    const band=Math.abs(toY(p.price+.2*field.width)-y);
    const h=Math.min(10,Math.max(2,band||2));
    // Compare the two wells within this symbol, keeping a visible minimum.
    const strength=p.score/field.candidates[0].score;
    const length=(half*2-4)*(.12+.88*strength);
    ctx.fillRect(left,y-h,length,2*h);
    ctx.fillStyle=color;ctx.fillRect(left,y-1,length,i?1:2);
    ctx.fillRect(left+length-2,y-h,2,2*h);
    if(Math.abs(y-lastY)<font+5||half<40)continue;
    const ty=y<header+font+6?y+font+3:y-4;
    if(ty>height)continue;
    ctx.font='600 '+font+'px sans-serif';ctx.textAlign='right';
    ctx.fillStyle='#091526';ctx.fillRect(x+half-5*font,ty-font,5*font,font+3);
    ctx.fillStyle=color;ctx.fillText(p.price.toFixed(2),x+half-2,ty,5*font-3);
    lastY=y;
  }
  ctx.restore();
}

function drawDexLine(ctx, {x,half,font,height,showCurve,showSolid}, symbol, snapshot, lastCall, model, priceToY, day, mode) {
  const old = snapshot && (snapshot.delayed || snapshot.date !== day || snapshot.referenceFallback);
  const barScale = -half;
  const edge = x-half-2, header=4*font+14+(model?.field?font+4:0);
  ctx.save();
  ctx.beginPath();
  ctx.rect(edge,0,half*2+4,height);
  ctx.clip();
  ctx.fillStyle='rgba(8,18,32,.34)';
  ctx.fillRect(edge,0,half*2+4,height);
  ctx.strokeStyle='#7088a266';
  ctx.lineWidth=1;
  ctx.setLineDash([3,4]);
  ctx.beginPath();
  ctx.moveTo(x,header);
  ctx.lineTo(x,height);
  ctx.stroke();
  ctx.setLineDash([]);

  // Group overlapping strikes on zoom and keep the largest absolute exposure.
  const bars=new Map();
  const thickness=font<=10?4:5;
  for(const point of model?.strikes??[]){
    if(!point.delta)continue;
    const y=priceToY(point.price);
    if(!Number.isFinite(y)||y<header||y>=height)continue;
    const bucket=Math.floor(y/(thickness+1));
    const prior=bars.get(bucket);
    if(!prior||Math.abs(point.delta)>Math.abs(prior.delta))bars.set(bucket,{delta:point.delta,y});
  }
  ctx.globalAlpha=.55;
  for(const {delta,y} of bars.values()){
    const end=x+delta*barScale;
    ctx.fillStyle=colorFor(delta);
    ctx.fillRect(Math.min(x,end),y-thickness/2,Math.abs(end-x),thickness);
  }
  ctx.globalAlpha=1;

  const segments=new Map();
  const coords=(showSolid?model?.curve??[]:[]).map(({delta,price})=>({delta,y:priceToY(price)}));
  function leg(a,b,sign){
    if(!segments.has(sign))segments.set(sign,[]);
    segments.get(sign).push([a,b]);
  }
  for(let i=1;i<coords.length;i++){
    const a=coords[i-1],b=coords[i];
    if(!Number.isFinite(a.y)||!Number.isFinite(b.y) ||
        Math.min(a.y,b.y)>height || Math.max(a.y,b.y)<header)continue;
    if(a.delta*b.delta<0){
      const fraction=-a.delta/(b.delta-a.delta);
      const mid={delta:0,y:a.y+fraction*(b.y-a.y)};
      leg(a,mid,Math.sign(a.delta));
      leg(mid,b,Math.sign(b.delta));
    }else{
      leg(a,b,Math.sign(a.delta+b.delta));
    }
  }
  ctx.lineWidth=1.8;
  ctx.lineJoin='round';
  for(const [sign,pieces] of segments){
    ctx.strokeStyle=colorFor(sign);
    ctx.beginPath();
    for(const [a,b] of pieces){
      ctx.moveTo(x+a.delta*barScale,a.y);
      ctx.lineTo(x+b.delta*barScale,b.y);
    }
    ctx.stroke();
  }

  ctx.fillStyle='#091526';
  ctx.fillRect(edge,0,half*2+4,header);
  ctx.textAlign='center';
  ctx.font=`600 ${font}px sans-serif`;
  ctx.fillStyle=old?'#ff9f43':'#e2e8f0';
  ctx.fillText(symbol+' '+exposureLabel(mode),x,font+4,half*2);
  ctx.font=`500 ${font-1}px sans-serif`;
  ctx.fillStyle=old?'#ff9f43':'#afc6dc';
  const label=snapshot?'Snapshot '+shortDateTimeFormat.format(snapshot.timestamp)+' VN':'Snapshot · chưa có';
  ctx.fillText(label,x,2*font+7,half*2);
  ctx.fillStyle='#afc6dc';
  const called=lastCall?'API '+shortDateTimeFormat.format(lastCall.at)+' VN':'API · chưa ghi';
  ctx.fillText(called,x,3*font+8,half*2);
  if(model?.all){
    ctx.fillStyle=colorFor(model.all.net);
    ctx.fillText('Net '+compactNet.format(model.all.net)+ ' '+exposureUnit(mode),x,4*font+9,half*2);
  }
  if(model?.field){
    const f=model.field, best=f.candidates[0];
    const hint=best?(Math.abs(best.price-f.spot)<.1*f.width?'≈ ':best.price>f.spot?'↑ ':'↓ ')+best.price.toFixed(2):'Chưa có vùng hút';
    ctx.fillStyle=old?'#ffb45b':best?'#55edcd':'#afc6dc';
    ctx.fillText((old?'Cũ · ':'')+hint,x,5*font+12,half*2);
    drawField(ctx,f,x,half,header,height,priceToY,font,showCurve);
  }
  ctx.restore();
}

export function mountGex({chart,price,context,chartSetup=null}) {
  const label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">GEX tuần SPX / SPY';
  const alignment=document.getElementById('alignment')?.closest('label');
  if(alignment)alignment.after(label);else document.querySelector('.toggles').append(label);
  const toggle=label.querySelector('input');
  const savedSetup=chartSetup?.gex;
  const preferences=getSetting(PREFS_KEY,{});
  const usePrefs=!savedSetup || (preferences.updatedAt??0)>(chartSetup?.savedAt??0);
  toggle.checked=usePrefs ? preferences.enabled??savedSetup?.enabled??true : savedSetup.enabled??true;
  let range=usePrefs ? preferences.range??savedSetup?.range : savedSetup.range;
  if(!RANGES.includes(range)) range=5;
  let mode=usePrefs?preferences.mode??savedSetup?.mode:savedSetup?.mode;
  mode='gex';
  // New default for existing installations once; explicit choices saved after this revision remain respected.
  const viewPrefs=usePrefs?preferences:savedSetup;
  let profileView=viewPrefs?.profileViewVersion===2?viewPrefs.profileView:'hedge';
  if(!HEDGE_MODES.includes(profileView))profileView='hedge';
  const viewLabel=()=>profileView==='hedge'?'Hedge Pressure tuần':profileView==='sensitivity'?'Gamma Sens tuần':'GEX tuần';
  let autoChoice=preferences.autoChoice??'both';
  if(!AUTO_CHOICES.includes(autoChoice))autoChoice='both';

  const settings=document.createElement('details');
  settings.id='gex-settings';
  settings.open=Boolean(savedSetup?.panelOpen);
  settings.innerHTML=`<summary>GEX tuần · SPX / SPY</summary><section class="dex-panel">
    <label>Chế độ GEX tuần<select data-mode id="weekly-profile-mode"><option value="hedge">Hedge Pressure · M15 LIVE</option><option value="gex">GEX tuần gốc</option><option value="sensitivity">Gamma Sensitivity · ±0,1%</option></select></label>
    <small data-hedge-help hidden></small><small data-hedge-status id="weekly-hedge-status" role="status" style="white-space:pre-line" hidden></small>
    <label class="dex-toggle"><input type="checkbox" data-show> Hiện hai phổ line</label>
    <label>Phạm vi quanh giá nguồn<select data-range><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label>
    <small class="dex-help">Trái SPX · phải SPY, cùng ngày đáo hạn thứ Sáu (ngày nghỉ chuyển về phiên hợp lệ trước đó). Hai phổ có thang độ rộng riêng.</small>
    <div class="dex-times"><small data-symbol="SPX" role="status"></small><small data-snapshot="SPX"></small><small data-last-call="SPX"></small></div><p data-net="SPX"></p>
    <details data-strikes="SPX"><summary>Strike SPX</summary><div class="dex-strikes"></div></details>
    <div class="dex-times"><small data-symbol="SPY" role="status"></small><small data-snapshot="SPY"></small><small data-last-call="SPY"></small></div><p data-net="SPY"></p>
    <details data-strikes="SPY"><summary>Strike SPY</summary><div class="dex-strikes"></div></details>
    <button class="profile-save" type="button">Lưu hai phổ</button>
    <button class="profile-restore" type="button">Khôi phục phổ đã lưu</button>
    <small data-store role="status"></small>
    <label>Khóa API Tradytics<input data-key type="password" autocomplete="off" spellcheck="false"></label>
    <label class="dex-toggle"><input type="checkbox" data-remember> Lưu khóa mã hóa trên thiết bị</label>
    <label>Gọi tự động cho phổ đang chọn<select data-auto><option value="both">SPX + SPY (tối đa 16 lượt)</option><option value="SPX">Chỉ SPX (tối đa 8 lượt)</option><option value="SPY">Chỉ SPY (tối đa 8 lượt)</option><option value="off">Tắt tự động</option></select></label>
    <button data-fetch type="button" style="display:none" disabled>DEX đã tắt</button>
    <button data-fetch-gex type="button">Gọi GEX tuần ngay · SPX + SPY</button>
    <small data-usage role="status"></small><small data-schedule></small>
  </section>`;
  const style=document.createElement('style');
  style.textContent=`
    #gex-settings summary{cursor:pointer;white-space:nowrap;font-size:12px}
    #gex-settings[data-stale]>summary,#gex-settings small[data-stale]{color:#ff9f43}
    .dex-panel{position:fixed;z-index:210;top:78px;right:8px;box-sizing:border-box;width:min(405px,calc(100vw - 16px));max-height:calc(100dvh - 88px);overflow:auto;display:grid;gap:8px;padding:12px;color:#e2e8f0;background:#101e30;border:1px solid #4a657f;border-radius:9px;box-shadow:0 8px 26px #0008;white-space:normal}
    .dex-panel label{display:grid;gap:4px;font-size:12px}
    .dex-panel label.dex-toggle{display:flex;align-items:center;gap:7px}
    .dex-panel input:not([type=checkbox]),.dex-panel select{box-sizing:border-box;width:100%;color:inherit;background:#17283c;border:1px solid #496178;border-radius:5px;padding:7px}
    .dex-panel button{min-height:34px}
    .dex-panel small{font-size:11px;line-height:1.45;color:#b6c8dd}
    .dex-times{display:grid;gap:2px}
    .dex-panel [data-usage]{font-weight:600;color:#9de4f4}
    .dex-panel p[data-net]{margin:0;font-size:12px;font-weight:600}
    .dex-strikes{max-height:200px;overflow:auto}
    .dex-strikes table{width:100%;border-collapse:collapse;text-align:right;font-size:11px}
    .dex-strikes th,.dex-strikes td{padding:4px 6px;border-bottom:1px solid #293c55}
    .dex-strikes th{position:sticky;top:0;background:#101e30}
    @media(max-width:600px){.dex-panel{top:66px;max-height:calc(100dvh - 76px)}.dex-panel select,.dex-panel input:not([type=checkbox]){font-size:16px}}
  `;
  settings.append(style);
  document.querySelector('.chart-actions').append(settings);
  const find=selector=>settings.querySelector(selector);
  const summary=find('summary'), show=find('[data-show]'), select=find('[data-range]'), keyInput=find('[data-key]');
  const remember=find('[data-remember]'), fetchButton=find('[data-fetch]'), gexButton=find('[data-fetch-gex]'), saveButton=find('.profile-save');
  const modeSelect=find('[data-mode]'), autoSelect=find('[data-auto]'),hedgeHelp=find('[data-hedge-help]'),hedgeReadout=find('[data-hedge-status]');
  const restoreButton=find('.profile-restore'), storeStatus=find('[data-store]'), usage=find('[data-usage]'), schedule=find('[data-schedule]');
  const status=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-symbol="${symbol}"]`)]));
  const snapshotTimes=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-snapshot="${symbol}"]`)]));
  const apiTimes=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-last-call="${symbol}"]`)]));
  const lastCalls=Object.fromEntries(EXPOSURE_MODES.map(kind=>[kind,Object.fromEntries(
    DEX_SYMBOLS.map(symbol=>[symbol,getSetting(lastCallKey(kind,symbol),null)]))]));
  const totals=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-net="${symbol}"]`)]));
  const strikeDetails=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-strikes="${symbol}"]`)]));
  const messages={dex:{},gex:{}};
  const datasets={dex:{},gex:{}};
  let lines={},hedgeData={},renderedExpiry=null, savedKey='', savedId='', busy=false, lastSlot='', budget=null, restoring=false, initialized=false;
  const pausedInMemory=new Map();
  let scheduleDay='', scheduleText='', pamLayer=null;

  const solidSwitch=document.createElement('label');
  solidSwitch.className='dex-toggle';
  solidSwitch.innerHTML='<input type="checkbox"> Hiện đường phổ GEX nét liền';
  const solidToggle=solidSwitch.querySelector('input');
  solidToggle.checked=(usePrefs?preferences.gexSolid??savedSetup?.gexSolid:savedSetup?.gexSolid)??true;
  solidToggle.addEventListener('change',()=>{setPrefs();primitive.redraw();});
  const fieldSwitch=document.createElement('label');
  fieldSwitch.className='dex-toggle';
  fieldSwitch.innerHTML='<input type="checkbox"> Trường thế năng GEX tuần';
  const fieldToggle=fieldSwitch.querySelector('input');
  fieldToggle.checked=(usePrefs?preferences.fieldEnabled??savedSetup?.fieldEnabled:savedSetup?.fieldEnabled)??true;
  const curveSwitch=document.createElement('label');
  curveSwitch.className='dex-toggle';
  curveSwitch.innerHTML='<input type="checkbox"> Hiện đường thế năng nét đứt';
  const curveToggle=curveSwitch.querySelector('input');
  curveToggle.checked=(usePrefs?preferences.fieldCurve??savedSetup?.fieldCurve:savedSetup?.fieldCurve)??true;
  curveToggle.addEventListener('change',()=>{setPrefs();primitive.redraw();});
  const legend=document.createElement('small');
  legend.textContent='Tâm hút ước tính theo GEX dương và ATR(14) của khung đang mở. Thanh càng dài, lực hút ước tính càng mạnh trong từng phổ. Xanh ngọc: tâm mạnh hơn · xanh nhạt: tâm thứ hai · vàng đứt: ranh giới · nét đứt xanh sang trái: GEX dương · đỏ cam sang phải: GEX âm. Nhãn Cũ dùng dữ liệu trễ hoặc quy đổi xấp xỉ.';
  show.closest('label').after(solidSwitch,fieldSwitch,curveSwitch,legend);
  fieldToggle.addEventListener('change',()=>{setPrefs();repaint();});

  function updateFields(state){
    if(mode!=='gex'||!fieldToggle.checked||!state.live)return;
    const bars=state.bars??[], spot=bars.at(-1)?.c;
    if(!Number.isFinite(spot)||bars.length<15){
      for(const model of Object.values(lines))model.field=null;
      return;
    }
    let sum=0;
    for(let i=bars.length-15;i<bars.length-1;i++){
      const b=bars[i],prev=bars[i-1]?.c??b.o;
      sum+=Math.max(b.h,prev)-Math.min(b.l,prev);
    }
    const atr=sum/14;
    for(const symbol of DEX_SYMBOLS){
      const model=lines[symbol];
      if(!model?.strikes.length)continue;
      if(model.field?.atr===atr&&Math.abs(model.field.spot-spot)<.005)continue;
      const field=gammaField(model.strikes,spot,atr);
      model.field=field?{...field,spot,atr}:null;
    }
  }

  function layoutFor(width,state,pamEnabled=pamLayer?.profileEnabled()??true){
    const anchor=mode==='gex'&&Number.isFinite(state.anchor)?chart.timeScale().timeToCoordinate(state.anchor/1000):null;
    return spectrumLayout(width,anchor,{weekly:toggle.checked,pam:pamEnabled});
  }
  const primitive=new SpectrumPrimitive(({context:ctx,mediaSize})=>{
    if(!toggle.checked||mediaSize.width<185)return;
    const state=context();
    if(state.symbol!=='SPYUSDT')return;
    if(state.live&&profileView==='gex'&&fieldToggle.checked)updateFields(state);
    else for(const model of Object.values(lines))model.field=null;
    const {width,height}=mediaSize;
    const layout=layoutFor(width,state);
    const {mobile,half,centers}=layout;
    const day=ny(Date.now()).day,expiry=profileView==='gex'?expectedExpiry():null;
    const measure=value=>price.priceToCoordinate(value);
    for(const [i,symbol] of DEX_SYMBOLS.entries()){
      const x=centers[i];
      if(profileView!=='gex'){
        const data=hedgeData[symbol]??{symbol,mode:profileView,ref:{status:'CHỜ GEX',live:false},rows:[],peak:null,max:0};
        drawHedge({context:ctx,mediaSize,layout:{x,half,font:mobile?10:12,rowPixels:mobile?4:5,mobile},data,priceToY:measure});
      }else {const snapshot=mappedSnapshot(symbol,expiry);drawDexLine(ctx,{x,half,font:mobile?10:12,height,showCurve:curveToggle.checked,showSolid:solidToggle.checked},symbol,snapshot,lastCalls[mode][symbol],snapshot&&renderedExpiry===expiry?lines[symbol]:null,measure,day,mode);}
    }
  });
  price.attachPrimitive(primitive);

  function expectedExpiry(now=Date.now()){return weeklyExpiry(dexRequestSession(now).day);}
  function mappedSnapshot(symbol,expiry=expectedExpiry()){
    const snapshot=datasets[mode][symbol], spy=datasets[mode].SPY;
    if(mode==='gex'&&snapshot?.expiry!==expiry)return null;
    if(mode==='gex'&&symbol==='SPX'&&snapshot&&spy&&snapshot.date===spy.date&&snapshot.expiry===spy.expiry&&!spy.referenceFallback){
      return {...snapshot,reference:spy.reference};
    }
    return snapshot;
  }

  function syncWeeklyHedge(){
    const active=profileView!=='gex';hedgeHelp.hidden=hedgeReadout.hidden=!active;
    if(!active){hedgeData={};return;}
    const state=context(),now=state.now??Date.now();
    setText(hedgeHelp,profileView==='hedge'?'H = −GEX tuần × % thân nến M15 SPYUSDT LIVE trong RTH. Xanh mua, đỏ bán. GEX cũ chỉ là tham chiếu, không phải lệnh dealer thực tế. Viền vàng MAX = strike có |H| lớn nhất trong phạm vi chọn, không phải strike gần giá. Hai biên PAM vẫn dùng GEX gốc.':'H↑ = −0,1 × GEX tuần; H↓ = +0,1 × GEX tuần. Không cần nến giá. Xanh mua, đỏ bán. Viền vàng: strike có |H| lớn nhất. Hai biên PAM vẫn dùng GEX gốc.');
    if(!toggle.checked||state.symbol!=='SPYUSDT'){hedgeData={};setText(hedgeReadout,'ĐÃ TẮT PHỔ hoặc chart không phải SPYUSDT');return;}
    const expiry=expectedExpiry(now),snapshots=DEX_SYMBOLS.map(symbol=>[symbol,mappedSnapshot(symbol,expiry)]);
    if(!snapshots.some(([,snapshot])=>snapshot)){hedgeData={};setText(hedgeReadout,'SPX: CHỜ GEX\nSPY: CHỜ GEX');return;}
    const hedgeState=profileView==='hedge'?{...state,hedgePriceRef:hedgePriceReference(state,now)}:state;
    hedgeData=Object.fromEntries(snapshots.map(([symbol,snapshot])=>[symbol,weeklyHedgeSpectrum(snapshot,hedgeState,range,profileView,now)]));
    setText(hedgeReadout,DEX_SYMBOLS.map(symbol=>symbol+': '+hedgeSummary(hedgeData[symbol])).join('\n'));
  }
  let weeklyTargetCache=null;
  function getWeeklyTargets(state){
    const spot=state.bars?.at(-1)?.c,day=ny(Date.now()).day,expiry=weeklyExpiry(dexRequestSession(Date.now()).day);
    if(!state.live||state.symbol!=='SPYUSDT'||!(spot>0))return {top:null,bottom:null,source:'',old:false};
    const spy=datasets.gex.SPY,profiles=[];
    for(const symbol of DEX_SYMBOLS){
      let s=datasets.gex[symbol];
      if(!s||s.expiry!==expiry||s.timestamp>Date.now()+60000)continue;
      if(symbol==='SPX'&&spy&&s.date===spy.date&&s.expiry===spy.expiry&&!spy.referenceFallback)s={...s,reference:spy.reference};
      profiles.push({symbol,s,old:s.date!==day||s.delayed||s.referenceFallback});
    }
    const key=[Math.round(spot*100),day,expiry,...profiles.flatMap(p=>[p.symbol,p.s.timestamp,p.s.reference,p.old])].join('|');
    if(weeklyTargetCache?.key===key)return weeklyTargetCache.value;
    const result=weeklyPamTargets(profiles.map(p=>({points:dexLinePoints(p.s,0)})),spot);
    const value={...result,source:profiles.map(p=>p.symbol).join('+'),old:profiles.some(p=>p.old),expiry,stamp:profiles.map(p=>p.symbol+' '+dateTimeFormat.format(p.s.timestamp)).join(' · ')};
    weeklyTargetCache={key,value};return value;
  }

  function repaint(){
    renderedExpiry=expectedExpiry();
    const original=profileView==='gex';
    solidSwitch.style.display=original?'flex':'none';
    fieldSwitch.hidden=legend.hidden=!original;
    fieldSwitch.style.display=original?'flex':'none';
    curveSwitch.style.display=original&&fieldToggle.checked?'flex':'none';
    legend.style.display=original&&fieldToggle.checked?'block':'none';
    syncWeeklyHedge();
    lines=Object.fromEntries(DEX_SYMBOLS.map(symbol=>{
      const snapshot=mappedSnapshot(symbol,renderedExpiry);
      const strikes=dexLinePoints(snapshot,range);
      const rows=dexRowsInRange(snapshot,range);
      return [symbol,{strikes,curve:original?smoothDexLine(strikes):[],rows,all:dexTotals(snapshot?.rows??[]),local:dexTotals(rows)}];
    }));
    for(const symbol of DEX_SYMBOLS){
      const model=lines[symbol], node=totals[symbol];
      if(!model.all){
        node.textContent='Net '+exposureLabel(mode)+' · chưa có dữ liệu';
        node.style.color='#a7b5c6';
      }else{
        const {net,call,put}=model.all;
        const total='Net '+exposureLabel(mode)+' '+netFormat.format(net)+' '+exposureUnit(mode);
        const local=range?' · vùng '+(model.local?netFormat.format(model.local.net):'—'):'';
        const split=call===null?'':' · Call '+netFormat.format(call)+' · Put '+netFormat.format(put);
        node.textContent=total+local+split;
        node.style.color=colorFor(net);
      }
      if(strikeDetails[symbol].open)renderStrikes(symbol);
    }
    primitive.redraw();pamLayer?.update();
  }

  function renderStrikes(symbol){
    const detail=strikeDetails[symbol], box=detail.querySelector('.dex-strikes');
    const rows=lines[symbol]?.rows??[];
    box.replaceChildren();
    if(!rows.length){box.textContent='Chưa có strike trong phạm vi.';return;}
    const table=document.createElement('table');
    const head=table.createTHead().insertRow();
    for(const name of ['Strike '+symbol,'Giá SPYUSDT','Net '+exposureLabel(mode)+' ('+exposureUnit(mode)+')']){
      const th=document.createElement('th');
      th.textContent=name;
      head.append(th);
    }
    const body=table.createTBody();
    const snapshot=mappedSnapshot(symbol);
    const ratio=snapshot.reference/snapshot.spot;
    for(const row of rows){
      const entry=body.insertRow();
      entry.insertCell().textContent=strikeFormat.format(row.strike);
      entry.insertCell().textContent=strikeFormat.format(row.strike*ratio);
      const net=entry.insertCell();
      net.textContent=netFormat.format(row.net);
      net.style.color=colorFor(row.net);
    }
    box.append(table);
  }
  for(const symbol of DEX_SYMBOLS)strikeDetails[symbol].addEventListener('toggle',()=>{
    if(strikeDetails[symbol].open)renderStrikes(symbol);
  });

  function setPrefs(){
    setSetting(PREFS_KEY,{enabled:toggle.checked,range,mode,profileView,profileViewVersion:2,autoChoice,fieldEnabled:fieldToggle.checked,fieldCurve:curveToggle.checked,gexSolid:solidToggle.checked,updatedAt:Date.now()});
  }
  function visible(value){
    show.checked=toggle.checked=value;
    setPrefs();
    present();
    repaint();pamLayer?.update();
  }
  show.checked=toggle.checked;
  select.value=String(range);
  modeSelect.value=profileView;autoSelect.value=autoChoice;
  function setMode(value){
    if(!EXPOSURE_MODES.includes(value))return;
    mode=value;setPrefs();present();repaint();
  }
  modeSelect.addEventListener('change',()=>{if(!HEDGE_MODES.includes(modeSelect.value))return;profileView=modeSelect.value;setPrefs();present();repaint();});
  autoSelect.addEventListener('change',()=>{autoChoice=autoSelect.value;setPrefs();present();});
  globalThis.addEventListener('storage',event=>{
    if(event.key?.startsWith(LAST_CALL_PREFIX)){
      const [kind,symbol]=event.key.slice(LAST_CALL_PREFIX.length).split(':');
      if(EXPOSURE_MODES.includes(kind)&&DEX_SYMBOLS.includes(symbol)){
        lastCalls[kind][symbol]=getSetting(event.key,null);
        if(kind===mode){present();primitive.redraw();}
      }
      return;
    }
    if(event.key!==PREFS_KEY)return;
    const latest=getSetting(PREFS_KEY,{}).autoChoice;
    if(AUTO_CHOICES.includes(latest)){autoChoice=latest;autoSelect.value=latest;present();}
  });
  show.addEventListener('change',()=>visible(show.checked));
  toggle.addEventListener('change',()=>visible(toggle.checked));
  select.addEventListener('change',()=>{
    range=Number(select.value);
    setPrefs();
    repaint();
  });
  function pauseKey(id,symbol,kind){return PAUSE_KEY+id+':'+symbol+(kind==='dex'?':dex':'');}
  function paused(id,symbol,kind){
    if(!id)return null;
    const key=pauseKey(id,symbol,kind);
    const state=getSetting(key,pausedInMemory.get(key)??null);
    return state?.day===ny(Date.now()).day?state:null;
  }
  function setPause(id,symbol,kind,state){
    if(!id)return;
    const key=pauseKey(id,symbol,kind);
    if(state)state={...state,day:ny(Date.now()).day};
    pausedInMemory.set(key,state);
    setSetting(key,state);
  }
  function setText(node,text){
    if(node.textContent!==text)node.textContent=text;
  }
  function accountInfo(){
    const u=readUsage();
    const attempts=budget?.day===ny(Date.now()).day ? budget.claims.length : 0;
    const account=u.accountUsed==null?'':' · Tài khoản '+u.accountUsed+'/'+u.accountLimit;
    setText(usage,'GEX tự động '+attempts+'/'+DEX_AUTO_LIMIT+' · Toàn hệ thống tự động tối đa '+(pamLayer?.autoEnabled()?PAM_AUTO_LIMIT:DEX_AUTO_LIMIT)+' · Thiết bị '+u.attempts+'/50'+account);
  }
  function present(){
    const now=Date.now(),day=ny(now).day,expiry=expectedExpiry(now);
    let stale=false, available=0,stored=0;
    for(const symbol of DEX_SYMBOLS){
      const snapshot=datasets[mode][symbol], pause=paused(savedId,symbol,mode);
      if(snapshot)stored++;
      if(snapshot?.expiry===expiry)available++;
      const prior=Boolean(snapshot && (snapshot.date!==day||snapshot.expiry!==expiry||snapshot.delayed||snapshot.referenceFallback||(profileView!=='gex'&&now-snapshot.timestamp>30*60000)));
      const waiting=prior||Boolean(pause)||!snapshot||Boolean(messages[mode][symbol]?.error);
      stale ||= waiting;
      status[symbol].toggleAttribute('data-stale',waiting);
      const info=snapshot?' · đáo hạn '+snapshot.expiry+' · phiên '+snapshot.date+(snapshot.spotFallback?' · trục strike SPY 1:1':'')+(snapshot.referenceFallback?' · quy đổi xấp xỉ (thiếu giá SPYUSDT lịch sử)':''):
        '';
      const called=lastCalls[mode][symbol];
      setText(snapshotTimes[symbol],'Giờ snapshot · '+(snapshot?dateTimeFormat.format(snapshot.timestamp)+' giờ VN':'chưa có dữ liệu'));
      setText(apiTimes[symbol],'Giờ gọi API cuối · '+(called?dateTimeFormat.format(called.at)+' giờ VN · '+(called.auto?'tự động':'gọi tay'):'chưa ghi trên thiết bị'));
      setText(status[symbol],symbol+info+(prior?' · dữ liệu trễ/cũ':'')+
        (pause?' · '+pause.reason+' · tự động dừng':messages[mode][symbol]?.text?' · '+messages[mode][symbol].text:''));
    }
    settings.toggleAttribute('data-stale',toggle.checked&&stale);
    setText(summary,viewLabel()+' · '+expiry+' · '+(!toggle.checked?'TẮT':available===0?'CHỜ DATA':stale?'KIỂM TRA PHIÊN':'BẬT'));
    if(scheduleDay!==day){scheduleDay=day;scheduleText=localAutoSchedule(day);}
    const autoSymbols=selectedAutoSymbols(autoChoice);
    const allPaused=autoSymbols.length>0&&Boolean(savedId)&&autoSymbols.every(symbol=>paused(savedId,symbol,mode));
    setText(schedule,!autoSymbols.length?'Tự động đang tắt.':!savedKey?'Lưu khóa API trên thiết bị để gọi theo lịch.':allPaused?
      'Tự động đã dừng hôm nay do nguồn trễ hoặc lỗi quyền.':
      exposureLabel(mode)+' · '+autoSymbols.join(' + ')+' · '+scheduleText);
    gexButton.disabled=!initialized||busy||restoring||Boolean(pamLayer?.isBusy());
    saveButton.textContent='Lưu hai phổ '+exposureLabel(mode);
    restoreButton.textContent='Khôi phục phổ '+exposureLabel(mode)+' đã lưu';
    fetchButton.disabled=!initialized||busy||restoring;
    saveButton.disabled=!initialized||restoring||!stored;
    restoreButton.disabled=!initialized||busy||restoring;
    accountInfo();
  }

  async function loadKey(){
    try{
      savedKey=await readApiKey();
      savedId=await credentialId(savedKey);
      remember.checked=Boolean(savedKey);
      keyInput.placeholder=savedKey?'Để trống để dùng khóa đã lưu':'Dán khóa API Tradytics';
    }catch{
      setText(storeStatus,'Không đọc được khóa đã lưu trên thiết bị.');
    }
  }
  remember.addEventListener('change',async()=>{
    if(remember.checked||!savedKey)return;
    try{
      await profileStore('netflow:0dte-right-profile:v1:encrypted-key',null);
      savedKey='';savedId='';
      keyInput.placeholder='Dán khóa API Tradytics';
      present();
    }catch{
      remember.checked=true;
      setText(storeStatus,'Chưa xóa được khóa đã lưu.');
    }
  });
  const ready=Promise.all([
    loadKey(),
    profileStore(LIVE_KEY).then(record=>{ datasets.dex=restored(record); }).catch(()=>{}),
    profileStore(GEX_LIVE_KEY).then(record=>{ datasets.gex=restored(record); }).catch(()=>{}),
    profileStore(BUDGET_KEY).then(record=>{ budget=record; }).catch(()=>{})
  ]).then(()=>{initialized=true;present();repaint();});
  present();

  saveButton.addEventListener('click',async()=>{
    try{
      await profileStore(backupKey(mode),datasets[mode]);
      setText(storeStatus,'Đã lưu hai phổ trên thiết bị.');
    }catch{
      setText(storeStatus,'Chưa lưu được bản phổ trên thiết bị.');
    }
  });
  restoreButton.addEventListener('click',async()=>{
    if(restoring||busy)return;
    restoring=true;
    present();
    try{
      const restoringMode=mode;
      const backup=restored(await profileStore(backupKey(restoringMode)));
      if(!DEX_SYMBOLS.some(symbol=>backup[symbol])){
        setText(storeStatus,'Chưa có bản phổ đã lưu.');
        return;
      }
      datasets[restoringMode]=backup;
      await profileStore(liveKey(restoringMode),backup);
      setText(storeStatus,'Đã khôi phục phổ '+exposureLabel(restoringMode)+' đã lưu.');
      repaint();
    }catch{
      setText(storeStatus,'Chưa khôi phục được phổ.');
    }finally{
      restoring=false;
      present();
    }
  });

  function mayRequest(automatic){
    const {accountLimit,accountUsed,attempts}=readUsage();
    const cap=automatic?(pamLayer?.autoEnabled()?PAM_AUTO_LIMIT:DEX_AUTO_LIMIT):50;
    if(Date.now()<cooldown()||attempts>=cap)return false;
    if(accountLimit>0 && accountUsed >= Math.min(cap,accountLimit))return false;
    return true;
  }

  async function run(kind,session=null){
    if(busy||restoring||pamLayer?.isBusy()||!EXPOSURE_MODES.includes(kind)||(session&&kind!==mode))return;
    busy=true;
    present();
    const typed=session?'':keyInput.value.trim();
    let accepted=false;
    try{
      await ready;
      const key=typed||savedKey;
      if(!key){
        if(!session)setText(storeStatus,'Dán khóa API Tradytics để gọi '+exposureLabel(kind)+'.');
        return;
      }
      const id=typed&&typed!==savedKey?await credentialId(key):savedId;
      const fetchPair=async()=>{
        const today=dexRequestSession(Date.now());
        const responses=[];
        function showFailure(symbol,error){
          if(error?.status===401||error?.status===403)setPause(id,symbol,kind,{reason:'HTTP '+error.status});
          messages[kind][symbol]={text:error?.message??'Không lấy được '+exposureLabel(kind)+'.',error:true};
          present();
        }
        // Send each Tradytics request before waiting for chart-price lookups.
        for(const symbol of (session?selectedAutoSymbols(autoChoice):DEX_SYMBOLS)){
          if(session&&(kind!==mode||!selectedAutoSymbols(autoChoice).includes(symbol)||paused(id,symbol,kind)))continue;
          if(!mayRequest(Boolean(session))){
            if(!session)setText(storeStatus,'Đang chờ hạn mức Tradytics hoặc thời gian thử lại.');
            break;
          }
          try{
            const params=exposureQuery(kind,symbol,today);
            if(session){
              const record=await reserveAuto(session,symbol);
              if(!record)continue;
              budget=record;
            }
            const body=await request('options/exposure',params,key,symbol+' '+exposureLabel(kind),response=>{
              accepted ||= Boolean(response?.ok);
              accountInfo();
            },()=>{
              const called={at:Date.now(),auto:Boolean(session)};
              lastCalls[kind][symbol]=called;
              setSetting(lastCallKey(kind,symbol),called);
              if(kind===mode){present();primitive.redraw();}
            });
            responses.push({symbol,body,expiry:params.expiry});
          }catch(error){
            showFailure(symbol,error);
          }
        }
        for(const {symbol,body,expiry} of responses){
          try{
            const source=dexSourceInfo(body);
            if(source.delayed&&(source.freePrevious||(source.date&&source.date<today.day))){
              setPause(id,symbol,kind,{reason:source.date?'Nguồn trễ · phiên '+source.date:'Nguồn chỉ có phiên trước'});
            }

            const latest=kind==='gex'?readGammaSnapshot(body,symbol,expiry):readDexSnapshot(body,symbol,today);
            if(today.live&&!latest.delayed&&latest.date===today.day)setPause(id,symbol,kind,null);
            const prior=datasets[kind][symbol];
            if(prior&&(latest.date<prior.date||(latest.date===prior.date&&keepDexSnapshot(prior,latest)===prior&&!prior.referenceFallback))){
              messages[kind][symbol]={text:'chưa có snapshot mới'};
              continue;
            }
            let reference,referenceFallback=false;
            try{
              reference=await fetchTargetReference(new Date(latest.timestamp).toISOString());
            }catch(error){
              if(latest.date===ny(Date.now()).day||!latest.spot)throw error;
              reference={price:symbol==='SPX'?latest.spot/10:latest.spot};
              referenceFallback=true;
            }
            datasets[kind]={...datasets[kind],[symbol]:{...latest,spot:latest.spot??reference.price,spotFallback:!latest.spot,reference:reference.price,referenceFallback}};
            messages[kind][symbol]={text:'đã cập nhật'};
            await profileStore(liveKey(kind),datasets[kind]).catch(()=>setText(storeStatus,'Dữ liệu mới đang hiển thị, chưa ghi được vào thiết bị.'));
            repaint();
          }catch(error){
            showFailure(symbol,error);
          }finally{
            present();
          }
        }
      };
      const locks=globalThis.navigator?.locks;
      if(locks)await locks.request(BATCH_LOCK,{ifAvailable:true},lock=>{if(lock)return fetchPair();if(!session)setText(storeStatus,'Tab khác đang gọi API. Vui lòng thử lại.');});
      else await fetchPair();
    }finally{
      if(typed&&accepted&&remember.checked&&typed!==savedKey){
        try{
          await rememberApiKey(typed);
          await loadKey();
          if(keyInput.value.trim()===typed)keyInput.value='';
        }catch{setText(storeStatus,'Chưa lưu được khóa mã hóa.');}
      }
      busy=false;
      present();
    }
  }
  // DEX is disabled; all automatic and manual calls use gamma for the selected expiry.
  gexButton.addEventListener('click',()=>{setMode('gex');void run('gex').catch(()=>setText(storeStatus,'Chưa hoàn tất yêu cầu GEX.'));});
  pamLayer=mountPam({chart,price,context,chartSetup,settings,layoutFor,getWeeklyTargets,onLayoutChange:()=>primitive.redraw(),openProfileDb,profileStore,request,readUsage,cooldown,fetchTargetReference,batchLock:BATCH_LOCK,
    getKey:async manual=>{
      await ready;
      const typed=manual?keyInput.value.trim():'';
      return {key:typed||savedKey,typed};
    },
    afterAccepted:async ({typed})=>{
      if(typed&&remember.checked&&typed!==savedKey){
        await rememberApiKey(typed);await loadKey();
        if(keyInput.value.trim()===typed)keyInput.value='';
      }
    },
    onUsage:()=>{accountInfo();present();},
    canRun:()=>initialized&&!busy&&!restoring
  });
  let displayedDay=ny(Date.now()).day;
  function ensureExpiry(){if(renderedExpiry!==expectedExpiry()){repaint();return true;}return false;}
  function tick(){
    if(document.hidden)return;
    const day=ny(Date.now()).day;
    if(day!==displayedDay){displayedDay=day;primitive.redraw();}
    present();if(!ensureExpiry()){syncWeeklyHedge();if(profileView!=='gex')primitive.redraw();}
    pamLayer?.tick();pamLayer?.update();
    if(document.hidden||busy||restoring||pamLayer?.isBusy()||!savedKey||!mayRequest(true)||
        !selectedAutoSymbols(autoChoice).some(symbol=>!paused(savedId,symbol,mode)))return;
    const session=dexAutoSession(Date.now());
    if(!session)return;
    const slot=session.day+':'+session.minute;
    if(slot===lastSlot)return;
    lastSlot=slot;
    void run(mode,session).catch(()=>setText(storeStatus,'Lượt theo lịch chưa hoàn tất.'));
  }
  void ready.then(tick);
  setInterval(tick,5000);
  document.addEventListener('visibilitychange',tick);
  return {update:()=>{if(!ensureExpiry()){syncWeeklyHedge();primitive.redraw();pamLayer?.update();}},needsHedgeM15:()=>toggle.checked&&profileView==='hedge'&&DEX_SYMBOLS.some(symbol=>Boolean(mappedSnapshot(symbol))),refreshHedge:()=>{if(profileView==='hedge'&&!ensureExpiry()){syncWeeklyHedge();primitive.redraw();}},async saveSetup(){
    await ready;
    return {version:14,pam:pamLayer?.saveSetup(),source:'TRADYTICS',group:'exposure-pair',enabled:toggle.checked,range,mode,profileView,profileViewVersion:2,autoChoice,fieldEnabled:fieldToggle.checked,fieldCurve:curveToggle.checked,gexSolid:solidToggle.checked,panelOpen:settings.open};
  }};
}


