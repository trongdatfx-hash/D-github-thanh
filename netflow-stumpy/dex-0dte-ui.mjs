import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {cooldown, openProfileDb, profileStore, readApiKey, readUsage, rememberApiKey, request}
  from './gex-0dte-compare-pair.mjs?v=20261222-dex-pair1';
import {DEX_AUTO_LIMIT, DEX_SYMBOLS, claimDexAttempt, dexAutoSession, dexLinePoints,
  dexQuery, dexRequestSession, dexRowsInRange, dexSourceInfo, dexTotals, keepDexSnapshot, readDexSnapshot, smoothDexLine} from './dex-0dte.mjs?v=20261223-dex-strikes1';
import {ny} from './rth-structure.mjs';

const LIVE_KEY = 'netflow:dex0dte:live:v1';
const BACKUP_KEY = 'netflow:dex0dte:saved:v1';
const BUDGET_KEY = 'netflow:dex0dte:auto:v1';
const PREFS_KEY = 'netflow:dex0dte:prefs:v1';
const PAUSE_KEY = 'netflow:dex0dte:pause:v1:';
const BATCH_LOCK = 'netflow:0dte-right-profile:v1:batch';
const RANGES = [1,2,5,0];
const timeFormat = new Intl.DateTimeFormat('vi-VN',{timeZone:'America/New_York',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const SIGN_COLOR = ['#ff6870','#36e3b1'];
const shortDay = day => day ? day.slice(8,10)+'/'+day.slice(5,7) : '';
const netFormat = new Intl.NumberFormat('vi-VN',{signDisplay:'exceptZero',maximumFractionDigits:1});
const compactNet = new Intl.NumberFormat('vi-VN',{signDisplay:'exceptZero',notation:'compact',maximumFractionDigits:1});
const strikeFormat = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const colorFor = value => value===0?'#a7b5c6':SIGN_COLOR[Number(value>0)];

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

function drawDexLine(ctx, {x,half,font,height}, symbol, snapshot, model, priceToY, day) {
  const old = snapshot && (snapshot.delayed || snapshot.date !== day || snapshot.referenceFallback);
  const edge = x-half-2, header=3*font+13;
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

  // Collapse nearby strike guides into one per pixel band while keeping the strongest.
  const guides=new Map();
  for(const point of model?.strikes??[]){
    const y=priceToY(point.price);
    if(!Number.isFinite(y)||y<header||y>=height)continue;
    const bucket=Math.floor(y/4);
    const prior=guides.get(bucket);
    if(!prior||Math.abs(point.net)>Math.abs(prior.net))guides.set(bucket,{...point,y});
  }
  ctx.lineWidth=1;
  for(const mark of guides.values()){
    ctx.globalAlpha=mark.net===0?.16:.30;
    ctx.strokeStyle=colorFor(mark.net);
    ctx.beginPath();
    ctx.moveTo(edge+2,mark.y);
    ctx.lineTo(x+half,mark.y);
    ctx.stroke();
  }
  ctx.globalAlpha=1;

  const segments=new Map();
  const coords=(model?.curve??[]).map(({delta,price})=>({delta,y:priceToY(price)}));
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
      ctx.moveTo(x+a.delta*half,a.y);
      ctx.lineTo(x+b.delta*half,b.y);
    }
    ctx.stroke();
  }

  // Label a few strong strikes with their original SPX or SPY strike prices.
  const labels=[];
  const ranked=[...guides.values()].filter(mark=>mark.net!==0).sort((a,b)=>Math.abs(b.net)-Math.abs(a.net));
  for(const mark of ranked){
    if(labels.length===4)break;
    if(mark.y<header+font || labels.some(y=>Math.abs(y-mark.y)<font+4))continue;
    labels.push(mark.y);
    const text=strikeFormat.format(mark.strike);
    ctx.font=`600 ${font-1}px sans-serif`;
    ctx.textAlign='left';
    ctx.fillStyle='#091526e8';
    ctx.fillRect(edge+2,mark.y-font,ctx.measureText(text).width+7,font+3);
    ctx.fillStyle=colorFor(mark.net);
    ctx.fillText(text,edge+5,mark.y,half*2-10);
  }

  ctx.fillStyle='#091526';
  ctx.fillRect(edge,0,half*2+4,header);
  ctx.textAlign='center';
  ctx.font=`600 ${font}px sans-serif`;
  ctx.fillStyle=old?'#ff9f43':'#e2e8f0';
  ctx.fillText(symbol+' DEX 0DTE',x,font+4,half*2);
  ctx.font=`500 ${font-1}px sans-serif`;
  ctx.fillStyle=old?'#ff9f43':'#afc6dc';
  const label=snapshot?(old?'Phiên ':'')+shortDay(snapshot.date)+' '+timeFormat.format(snapshot.timestamp)+(snapshot.referenceFallback?' ~':' NY'):'Chưa có dữ liệu';
  ctx.fillText(label,x,2*font+7,half*2);
  if(model?.all){
    ctx.fillStyle=colorFor(model.all.net);
    ctx.fillText('Net '+compactNet.format(model.all.net)+' cp EQ',x,3*font+8,half*2);
  }
  ctx.restore();
}

export function mountGex({price,context,chartSetup=null}) {
  const label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">DEX 0DTE';
  const alignment=document.getElementById('alignment')?.closest('label');
  if(alignment)alignment.after(label);else document.querySelector('.toggles').append(label);
  const toggle=label.querySelector('input');
  const savedSetup=chartSetup?.gex;
  const preferences=getSetting(PREFS_KEY,{});
  const usePrefs=!savedSetup || (preferences.updatedAt??0)>(chartSetup?.savedAt??0);
  toggle.checked=usePrefs ? preferences.enabled??savedSetup?.enabled??true : savedSetup.enabled??true;
  let range=usePrefs ? preferences.range??savedSetup?.range : savedSetup.range;
  if(!RANGES.includes(range)) range=5;

  const settings=document.createElement('details');
  settings.id='gex-settings';
  settings.open=Boolean(savedSetup?.panelOpen);
  settings.innerHTML=`<summary>DEX 0DTE</summary><section class="dex-panel">
    <label class="dex-toggle"><input type="checkbox" data-show> Hiện hai phổ line</label>
    <label>Phạm vi quanh giá nguồn<select data-range><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label>
    <small class="dex-help">Trái SPX · phải SPY. Delta ròng của dealer theo strike. Mỗi phổ có thang độ rộng riêng.</small>
    <small data-symbol="SPX" role="status"></small><p data-net="SPX"></p>
    <details data-strikes="SPX"><summary>Strike SPX</summary><div class="dex-strikes"></div></details>
    <small data-symbol="SPY" role="status"></small><p data-net="SPY"></p>
    <details data-strikes="SPY"><summary>Strike SPY</summary><div class="dex-strikes"></div></details>
    <button class="profile-save" type="button">Lưu hai phổ DEX</button>
    <button class="profile-restore" type="button">Khôi phục phổ DEX đã lưu</button>
    <small data-store role="status"></small>
    <label>Khóa API Tradytics<input data-key type="password" autocomplete="off" spellcheck="false"></label>
    <label class="dex-toggle"><input type="checkbox" data-remember> Lưu khóa mã hóa trên thiết bị</label>
    <button data-fetch type="button">Gọi DEX ngay</button>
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
  const remember=find('[data-remember]'), fetchButton=find('[data-fetch]'), saveButton=find('.profile-save');
  const restoreButton=find('.profile-restore'), storeStatus=find('[data-store]'), usage=find('[data-usage]'), schedule=find('[data-schedule]');
  const status=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-symbol="${symbol}"]`)]));
  const totals=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-net="${symbol}"]`)]));
  const strikeDetails=Object.fromEntries(DEX_SYMBOLS.map(symbol=>[symbol,find(`[data-strikes="${symbol}"]`)]));
  const messages={};
  let snapshots={}, lines={}, savedKey='', savedId='', busy=false, lastSlot='', budget=null, restoring=false, initialized=false;
  const pausedInMemory=new Map();

  const primitive=new SpectrumPrimitive(({context:ctx,mediaSize})=>{
    if(!toggle.checked||context().symbol!=='SPYUSDT'||mediaSize.width<185)return;
    const {width,height}=mediaSize;
    const mobile=width<650, half=Math.min((width-28)/4,mobile?57:86), right=width-half-10;
    const day=ny(Date.now()).day;
    const measure=value=>price.priceToCoordinate(value);
    for(const [i,symbol] of DEX_SYMBOLS.entries()){
      const x=i===0?right-2*half-9:right;
      drawDexLine(ctx,{x,half,font:mobile?10:12,height},symbol,snapshots[symbol],lines[symbol],measure,day);
    }
  });
  price.attachPrimitive(primitive);

  function repaint(){
    lines=Object.fromEntries(DEX_SYMBOLS.map(symbol=>{
      const snapshot=snapshots[symbol];
      const strikes=dexLinePoints(snapshot,range);
      const rows=dexRowsInRange(snapshot,range);
      return [symbol,{strikes,curve:smoothDexLine(strikes),rows,all:dexTotals(snapshot?.rows??[]),local:dexTotals(rows)}];
    }));
    for(const symbol of DEX_SYMBOLS){
      const model=lines[symbol], node=totals[symbol];
      if(!model.all){
        node.textContent='Net DEX · chưa có dữ liệu';
        node.style.color='#a7b5c6';
      }else{
        const {net,call,put}=model.all;
        const total='Net DEX '+netFormat.format(net)+' cp tương đương';
        const local=range?' · vùng '+(model.local?netFormat.format(model.local.net):'—'):'';
        const split=call===null?'':' · Call '+netFormat.format(call)+' · Put '+netFormat.format(put);
        node.textContent=total+local+split;
        node.style.color=colorFor(net);
      }
      if(strikeDetails[symbol].open)renderStrikes(symbol);
    }
    primitive.redraw();
  }

  function renderStrikes(symbol){
    const detail=strikeDetails[symbol], box=detail.querySelector('.dex-strikes');
    const rows=lines[symbol]?.rows??[];
    box.replaceChildren();
    if(!rows.length){box.textContent='Chưa có strike trong phạm vi.';return;}
    const table=document.createElement('table');
    const head=table.createTHead().insertRow();
    for(const name of ['Strike '+symbol,'Giá SPYUSDT','Net DEX (cp EQ)']){
      const th=document.createElement('th');
      th.textContent=name;
      head.append(th);
    }
    const body=table.createTBody();
    const ratio=snapshots[symbol].reference/snapshots[symbol].spot;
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
    setSetting(PREFS_KEY,{enabled:toggle.checked,range,updatedAt:Date.now()});
  }
  function visible(value){
    show.checked=toggle.checked=value;
    setPrefs();
    present();
    repaint();
  }
  show.checked=toggle.checked;
  select.value=String(range);
  show.addEventListener('change',()=>visible(show.checked));
  toggle.addEventListener('change',()=>visible(toggle.checked));
  select.addEventListener('change',()=>{
    range=Number(select.value);
    setPrefs();
    repaint();
  });
  function pauseKey(id,symbol){return PAUSE_KEY+id+':'+symbol;}
  function paused(id,symbol){
    if(!id)return null;
    const key=pauseKey(id,symbol);
    return getSetting(key,pausedInMemory.get(key)??null);
  }
  function setPause(id,symbol,state){
    if(!id)return;
    const key=pauseKey(id,symbol);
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
    setText(usage,'Tự động '+attempts+'/'+DEX_AUTO_LIMIT+' · Thiết bị '+u.attempts+'/50'+account);
  }
  function present(){
    const day=ny(Date.now()).day;
    let stale=false, available=0;
    for(const symbol of DEX_SYMBOLS){
      const snapshot=snapshots[symbol], pause=paused(savedId,symbol);
      if(snapshot)available++;
      const prior=Boolean(snapshot && (snapshot.date!==day||snapshot.delayed||snapshot.referenceFallback));
      const waiting=prior||Boolean(pause)||!snapshot||Boolean(messages[symbol]?.error);
      stale ||= waiting;
      status[symbol].toggleAttribute('data-stale',waiting);
      const info=snapshot?'phiên '+snapshot.date+' · '+timeFormat.format(snapshot.timestamp)+' NY'+(snapshot.spotFallback?' · trục strike SPY 1:1':'')+(snapshot.referenceFallback?' · quy đổi xấp xỉ (thiếu giá SPYUSDT lịch sử)':''):
        'chưa có snapshot';
      setText(status[symbol],symbol+' · '+info+(prior?' · dữ liệu trễ/cũ':'')+
        (pause?' · '+pause.reason+' · tự động dừng':messages[symbol]?.text?' · '+messages[symbol].text:''));
    }
    settings.toggleAttribute('data-stale',toggle.checked&&stale);
    setText(summary,'DEX 0DTE · '+(!toggle.checked?'TẮT':available===0?'CHỜ DATA':stale?'KIỂM TRA PHIÊN':'BẬT'));
    const allPaused=Boolean(savedId)&&DEX_SYMBOLS.every(symbol=>paused(savedId,symbol));
    setText(schedule, allPaused?'Tự động đã dừng cho cả hai mã. Gọi tay để kiểm tra lại quyền dữ liệu.'
      : 'New York · 09:31–10:27 mỗi 4 phút · 10:31, 10:39, 10:47, 10:56, 11:06 · từ 11:15 gọi tay.');
    fetchButton.disabled=!initialized||busy||restoring;
    saveButton.disabled=!initialized||restoring||!available;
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
    profileStore(LIVE_KEY).then(record=>{ snapshots=restored(record); }).catch(()=>{}),
    profileStore(BUDGET_KEY).then(record=>{ budget=record; }).catch(()=>{})
  ]).then(()=>{initialized=true;present();repaint();});
  present();

  saveButton.addEventListener('click',async()=>{
    try{
      await profileStore(BACKUP_KEY,snapshots);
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
      const backup=restored(await profileStore(BACKUP_KEY));
      if(!DEX_SYMBOLS.some(symbol=>backup[symbol])){
        setText(storeStatus,'Chưa có bản DEX đã lưu.');
        return;
      }
      snapshots=backup;
      await profileStore(LIVE_KEY,snapshots);
      setText(storeStatus,'Đã khôi phục phổ DEX đã lưu.');
      repaint();
    }catch{
      setText(storeStatus,'Chưa khôi phục được phổ DEX.');
    }finally{
      restoring=false;
      present();
    }
  });

  function mayRequest(automatic){
    const {accountLimit,accountUsed,attempts}=readUsage();
    if(Date.now()<cooldown()||attempts>=50)return false;
    if(accountLimit>0 && accountUsed >= (automatic ? Math.min(DEX_AUTO_LIMIT,accountLimit) : accountLimit))return false;
    return true;
  }

  async function run(session=null){
    if(busy||restoring)return;
    busy=true;
    present();
    const typed=session?'':keyInput.value.trim();
    let accepted=false;
    try{
      await ready;
      const key=typed||savedKey;
      if(!key){
        if(!session)setText(storeStatus,'Dán khóa API Tradytics để gọi DEX.');
        return;
      }
      const id=typed&&typed!==savedKey?await credentialId(key):savedId;
      const fetchPair=async()=>{
        const today=dexRequestSession(Date.now());
        for(const symbol of DEX_SYMBOLS){
          if(session&&paused(id,symbol))continue;
          if(!mayRequest(Boolean(session))){
            if(!session)setText(storeStatus,'Đang chờ hạn mức Tradytics hoặc thời gian thử lại.');
            break;
          }
          try{
            const params=dexQuery(symbol,today);
            if(session){
              const record=await reserveAuto(session,symbol);
              if(!record)continue;
              budget=record;
            }
            const body=await request('options/exposure',params,key,symbol+' DEX 0DTE',response=>{
              accepted ||= Boolean(response?.ok);
              accountInfo();
            });
            const source=dexSourceInfo(body);
            if(source.delayed&&(source.freePrevious||(source.date&&source.date<today.day))){
              setPause(id,symbol,{reason:source.date?'Nguồn trễ · phiên '+source.date:'Nguồn chỉ có phiên trước'});
            }

            const latest=readDexSnapshot(body,symbol,today);
            if(today.live&&!latest.delayed)setPause(id,symbol,null);
            const prior=snapshots[symbol];
            if(prior?.date===latest.date&&keepDexSnapshot(prior,latest)===prior&&!prior.referenceFallback){
              messages[symbol]={text:'chưa có snapshot mới'};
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
            snapshots={...snapshots,[symbol]:{...latest,spot:latest.spot??reference.price,spotFallback:!latest.spot,reference:reference.price,referenceFallback}};
            messages[symbol]={text:'đã cập nhật'};
            await profileStore(LIVE_KEY,snapshots).catch(()=>setText(storeStatus,'Dữ liệu mới đang hiển thị, chưa ghi được vào thiết bị.'));
            repaint();
          }catch(error){
            if(error?.status===401||error?.status===403)setPause(id,symbol,{reason:'HTTP '+error.status});
            messages[symbol]={text:error?.message??'Không lấy được DEX.',error:true};
          }finally{
            present();
          }
        }
      };
      const locks=globalThis.navigator?.locks;
      if(locks)await locks.request(BATCH_LOCK,{ifAvailable:true},lock=>lock?fetchPair():undefined);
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
  fetchButton.addEventListener('click',()=>{void run().catch(()=>setText(storeStatus,'Chưa hoàn tất yêu cầu DEX.'));});
  let displayedDay=ny(Date.now()).day;
  function tick(){
    const day=ny(Date.now()).day;
    if(day!==displayedDay){displayedDay=day;primitive.redraw();}
    present();
    if(document.hidden||busy||restoring||!savedKey||!mayRequest(true)||
        DEX_SYMBOLS.every(symbol=>paused(savedId,symbol)))return;
    const session=dexAutoSession(Date.now());
    if(!session)return;
    const slot=session.day+':'+session.minute;
    if(slot===lastSlot)return;
    lastSlot=slot;
    void run(session).catch(()=>setText(storeStatus,'Lượt DEX theo lịch chưa hoàn tất.'));
  }
  void ready.then(tick);
  setInterval(tick,5000);
  document.addEventListener('visibilitychange',tick);
  return {update:()=>primitive.redraw(),async saveSetup(){
    await ready;
    return {version:12,source:'TRADYTICS',group:'dex0dte-pair',enabled:toggle.checked,range,panelOpen:settings.open};
  }};
}

