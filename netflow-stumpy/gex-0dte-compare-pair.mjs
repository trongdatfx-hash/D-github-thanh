
const USAGE_KEY='netflow:tradytics:usage:utc:v1';
function readUsage(){
  const day=new Date().toISOString().slice(0,10);
  let saved;try{saved=JSON.parse(localStorage.getItem(USAGE_KEY)||'null');}catch{}
  return saved?.day===day?saved:{day,attempts:0,accountUsed:null,accountLimit:null};
}
function recordUsage(response){
  const u=readUsage();u.attempts=(Number(u.attempts)||0)+1;
  if(response){
    const a=response.headers.get('X-RateLimit-Limit-Day'),b=response.headers.get('X-RateLimit-Remaining-Day');
    if(a!==null&&b!==null&&Number.isFinite(Number(a))&&Number.isFinite(Number(b))){
      u.accountLimit=Number(a);u.accountUsed=Math.max(0,Number(a)-Number(b));u.observedAt=new Date().toISOString();
    }
  }
  try{localStorage.setItem(USAGE_KEY,JSON.stringify(u));}catch{}
}
import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-delta1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {sessionsFor,newYorkTime} from '../scripts/gex-update-schedule.mjs?v=20261214-staged-rth-cadence1';
import {mergeDeltaFlow,deltaFlowSeries,flowSession} from './spy-0dte-delta-flow.mjs?v=20261219-delta1';
import {closeMinute} from './rth-structure.mjs';
import {fetchPairSnapshot} from './gex-pair-data.mjs?v=20261219-spy5dte2';
const CACHE_KEY='netflow:gex:spx0dte-spy5dte-pair:v3';
const AUTO_SLOT_KEY=CACHE_KEY+':auto-slot:v1';
const SAVED_PAIR_KEY=CACHE_KEY+':saved-copy:v1';
const finite=value=>Number.isFinite(Number(value));
function findRows(body){
  const data=body?.data??body;
  for(const candidate of [data?.rows,data?.strikes,data?.profile,data?.exposure,data]){
    if(!Array.isArray(candidate))continue;
    const rows=candidate.filter(row=>row&&typeof row==='object'&&finite(row.strike??row.strikePrice??row.price));
    if(rows.length)return rows;
  }
  return [];
}
function readSeries(body,symbol,greek){
  const data=body?.data??body;
  if(data?.symbol&&data.symbol!==symbol)throw Error('Tradytics trả sai mã '+symbol+'.');
  if(data?.greek&&data.greek!==greek)throw Error('Tradytics trả sai loại phổ '+greek.toUpperCase()+'.');
  if(data?.unit&&data.unit!=='usd_per_1pct_move')throw Error('GEX '+symbol+' không có đơn vị USD trên mỗi biến động 1%.');
  const rows=findRows(body).map(row=>{
    const strike=Number(row.strike??row.strikePrice??row.price);
    const netValue=row.net??row.netGex??row.netGamma??row.gex??row.total;
    const call=Number(row.call??row.calls??row.callGex??row.callGamma??0);
    const put=Number(row.put??row.puts??row.putGex??row.putGamma??0);
    const net=finite(netValue)?Number(netValue):(call-put);
    return {strike,net,call,put};
  }).filter(row=>Number.isFinite(row.strike)&&row.strike>0&&Number.isFinite(row.net));
  const spotValue=data?.spot??data?.spotPrice??data?.underlyingPrice??data?.underlying?.price??body?.spot??body?.spotPrice;
  const timeValue=data?.time??data?.timestamp??data?.asOf??body?.time??body?.timestamp;
  if(timeValue===null||timeValue===undefined||timeValue==='')throw Error('Thiếu mốc thời gian cho GEX '+symbol+'.');
  const snapshotAt=typeof timeValue==='number'?new Date(timeValue<1e12?timeValue*1000:timeValue).toISOString():new Date(timeValue).toISOString();
  const spot=Number(spotValue);
  if(!rows.length)throw Error('Tradytics không trả về GEX theo strike cho '+symbol+'.');
  if(!Number.isFinite(Date.parse(snapshotAt)))throw Error('Mốc dữ liệu GEX không hợp lệ.');
  return {symbol,greek:'gamma',rows,spot:Number.isFinite(spot)&&spot>0?spot:null,snapshotAt,unit:'usd_per_1pct_move'};
}
async function request(url,fetcher,symbol,onApiResponse){
  let response;
  try{response=await fetcher(url.href,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});}
  catch{recordUsage(null);onApiResponse?.(null);throw Error('Không kết nối được Tradytics ('+symbol+').');}
  recordUsage(response);onApiResponse?.(response);
  if(!response.ok)throw Error('Tradytics '+symbol+' HTTP '+response.status+(response.status===429?' · đã chạm giới hạn API.':'.'));
  try{return await response.json();}catch{throw Error('Tradytics chưa trả về JSON hợp lệ.');}
}
async function fetchSpx0dte(key,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure/0dte');
  url.searchParams.set('symbol','SPX');url.searchParams.set('view','strikes');url.searchParams.set('apiKey',key);
  return readSeries(await request(url,fetcher,'SPX',onApiResponse),'SPX','gamma');
}
function mapSeries(series,target){
  const sourceScale=series.symbol==='SPX'?10:1,sourceSpot=series.spot??(series.symbol==='SPY'?target.price:null);
  if(!Number.isFinite(sourceSpot))throw Error('Thiếu spot SPX để quy đổi strike chia 10.');
  return {...series,target,sourceScale,sourceSpot,sourceSpotFallback:!Number.isFinite(series.spot),mappedSpot:target.price,
    rows:series.rows.map(row=>({...row,mapped:target.price+(row.strike-sourceSpot)/sourceScale})).sort((a,b)=>a.mapped-b.mapped)};
}
function eventPair(pair,rangePct){
  if(typeof CustomEvent==='function')globalThis.dispatchEvent(new CustomEvent('netflow:gex-0dte-pair',{detail:{pair,rangePct}}));
}

function stamp(value){return value?new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'chưa có';}
const STATE_KEY='netflow:0dte-right-profile:v1';
const MODE_KEY=STATE_KEY+':mode';
const RANGE_KEY=STATE_KEY+':range';
const SAVED_KEY=STATE_KEY+':saved';
function readLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
// Keep large profiles in IndexedDB; small preferences remain in localStorage.
let profileMemory, profileWrites=Promise.resolve(), profileDb;
function openProfileDb(){
  if(!profileDb)profileDb=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('IndexedDB unavailable'));return;}
    const req=indexedDB.open('netflow-profiles',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('profiles');
    req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();profileDb=null;};resolve(db);};
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('Database blocked'));
  }).catch(error=>{profileDb=null;throw error;});
  return profileDb;
}
async function profileStore(key,value){
  const db=await openProfileDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('profiles',value===undefined?'readonly':'readwrite');
    const req=value===undefined?tx.objectStore('profiles').get(key):tx.objectStore('profiles').put(value,key);
    tx.oncomplete=()=>resolve(value===undefined?req.result:value);
    tx.onerror=()=>reject(tx.error||req.error);
    tx.onabort=()=>reject(tx.error||Error('Storage aborted'));
  });
}
async function loadProfile(key){
  try{const value=await profileStore(key);if(value!==undefined)return value;}catch{}
  return readLocal(key,null);
}
async function saveProfile(key,value){
  try{
    await profileStore(key,value);
    try{localStorage.removeItem(key);}catch{}
  }catch{
    localStorage.setItem(key,JSON.stringify(value));
  }
}
function writeLocal(key,value){
  if(key===STATE_KEY){
    profileMemory=value;
    profileWrites=profileWrites.catch(()=>{}).then(()=>saveProfile(key,value)).catch(()=>{});
    return;
  }
  try{localStorage.setItem(key,JSON.stringify(value));}catch{}
}
function currentSlot(now){
  const ny=newYorkTime(now),sessions=sessionsFor(now);
  if(ny.minute>=closeMinute(ny.day))return null;
  const slot=sessions.findLast(s=>s.minute<=ny.minute);
  return slot?ny.day+'/'+slot.id:null;
}
async function fetchFlow(key,previous,day,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/flow');
  for(const [name,value] of Object.entries({symbol:'SPY',dte:0,since:previous?.day===day?previous.cursor:0,limit:1000,apiKey:key}))url.searchParams.set(name,value);
  const body=await request(url,fetch,'SPY Δ Flow',onApiResponse);
  return mergeDeltaFlow(previous,body,day);
}
export async function mountGex0dteCompare(field,{onApiResponse=null,isEnabled=()=>true,isLeftEnabled=()=>true}={}){
  const section=document.createElement('section');section.className='gex-0dte-compare';
  section.innerHTML='<h3>Phổ bên phải</h3><label>Chọn loại phổ <select class="profile-mode"><option value="gex">0DTE GEX · SPX</option><option value="flow">0DTE Δ Flow · SPY</option></select></label><label>Phạm vi <select class="profile-range"><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label><button type="button" class="profile-save">Lưu phổ trái và phải</button><button type="button" class="profile-restore">Khôi phục phổ đã lưu</button><small class="profile-retry-status" role="status" aria-live="polite"></small><small class="profile-left-status"></small><small class="profile-status" role="status" aria-live="polite"></small><small class="profile-schedule"></small><small>RTH New York · 21 mốc mỗi phiên thường. Mỗi mốc một lượt cho SPY GEX 5DTE bên trái và một lượt cho chế độ bên phải. Đổi chế độ chỉ hiển thị bản đã lưu. Δ Flow dùng tối đa 40 lượt API mỗi ngày trên thiết bị.</small><small>Δ Flow = Delta × hợp đồng × 100 × dấu mua/bán, theo từng strike. Bỏ giao dịch mid. Màu xanh là net Delta dương, đỏ là âm. Dữ liệu có thể chậm hoặc chưa đủ khi số giao dịch vượt 1.000 giữa hai lần lấy.</small>';
  const style=document.createElement('style');
  style.textContent='.gex-0dte-compare{padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27;margin:8px 0;white-space:normal}.gex-0dte-compare h3{font-size:14px;margin:0 0 8px}.gex-0dte-compare small{display:block;font-size:11px;line-height:1.45;color:#bac7d5;margin:6px 0}.gex-0dte-compare select,.gex-0dte-compare button{width:100%;min-height:36px;margin:4px 0}.gex-0dte-compare .profile-status{color:#ffe4a0}.gex-0dte-compare .profile-schedule{color:#9be9ff}';
  section.append(style);field.prepend(section);
  const usageLabel=document.createElement('small');
  usageLabel.className='profile-usage';usageLabel.setAttribute('role','status');
  section.querySelector('.profile-schedule').before(usageLabel);
  function showUsage(){
    const u=readUsage();
    usageLabel.textContent=u.accountUsed===null
      ?'Hôm nay UTC · '+u.attempts+' lượt thử trên trình duyệt này · chưa đọc được tổng tài khoản.'
      :'Tài khoản hôm nay UTC · '+u.accountUsed+'/'+u.accountLimit+' lượt (theo phản hồi gần nhất) · trình duyệt này '+u.attempts+' lượt thử.';
  }
  const select=section.querySelector('.profile-mode'),status=section.querySelector('.profile-status'),schedule=section.querySelector('.profile-schedule');
  const leftStatus=section.querySelector('.profile-left-status'),retryStatus=section.querySelector('.profile-retry-status');
  let mode=readLocal(MODE_KEY,'gex');if(!['gex','flow'].includes(mode))mode='gex';
  select.value=mode;
  let cache=(await loadProfile(STATE_KEY))??{},busy=new Set(),attempted=readLocal(STATE_KEY+':attempted',{});
  let range=readLocal(RANGE_KEY,5);if(![0,1,2,5].includes(range))range=5;
  const rangeSelect=section.querySelector('.profile-range');rangeSelect.value=String(range);
  const publish=()=>eventPair({mode,spy5dte:cache.left?.series,spx0dte:cache.gex?.series,spyDeltaFlow:cache.flow?.series},range);
  if(cache.left?.series?.symbol!=='SPY')delete cache.left;
  leftStatus.textContent=cache.left?.series?'SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt):'SPY GEX 5DTE · chưa có dữ liệu';
  const label=m=>m==='gex'?'SPX 0DTE GEX':'SPY 0DTE Δ Flow';
  function show(){
    const entry=cache[mode];
    status.textContent=label(mode)+(entry?.series?.snapshotAt?' · '+stamp(entry.series.snapshotAt):' · chưa có dữ liệu')+(entry?.raw?.partial?' · còn giao dịch chờ lấy':'');
    publish();
  }
  async function updateLeft({force=false}={}){
    const slot=currentSlot(Date.now());
    if(!isLeftEnabled()||busy.has('left')||(!force&&(!slot||cache.left?.slot===slot||attempted.left===slot)))return null;
    attempted={...attempted,left:slot};writeLocal(STATE_KEY+':attempted',attempted);
    busy.add('left');
    try{
      const key=await loadPublicTradyticsKey(),url=new URL('https://tradytics.com/api/public/v1/options/exposure');
      for(const [n,v] of Object.entries({symbol:'SPY',greek:'gamma',by:'strike',dte:5,apiKey:key}))url.searchParams.set(n,v);
      let series=readSeries(await request(url,fetch,'SPY 5DTE',onApiResponse),'SPY','gamma');
      const target=await fetchTargetReference(series.snapshotAt,fetch);
      series=mapSeries(series,target);
      cache={...cache,left:{slot,series}};writeLocal(STATE_KEY,cache);publish();
      leftStatus.textContent='SPY GEX 5DTE · '+stamp(series.snapshotAt);
      return true;
    }catch(error){leftStatus.textContent='SPY GEX 5DTE · '+(error?.message??'Chưa cập nhật được.')+' · giữ bản lưu nếu có.';return false;}
    finally{busy.delete('left');}
  }
  async function update({force=false,selected=mode}={}){
    const now=Date.now(),slot=currentSlot(now);
    if(busy.has(selected)||!isEnabled()||(!force&&(!slot||cache[selected]?.slot===slot||attempted[selected]===slot)))return null;
    attempted={...attempted,[selected]:slot};writeLocal(STATE_KEY+':attempted',attempted);
    busy.add(selected);status.textContent='Đang cập nhật '+label(selected)+'…';
    try{
      const key=await loadPublicTradyticsKey();
      let series,raw;
      if(selected==='gex'){
        const url=new URL('https://tradytics.com/api/public/v1/options/exposure/0dte');
        for(const [n,v] of Object.entries({symbol:'SPX',view:'strikes',apiKey:key}))url.searchParams.set(n,v);
        series=readSeries(await request(url,fetch,'SPX',onApiResponse),'SPX','gamma');
      }else{
        const day=flowSession(now).day;
        raw=await fetchFlow(key,cache.flow?.raw,day,onApiResponse);
        series=deltaFlowSeries(raw);
      }
      if(series.snapshotAt&&series.rows.length){
        const target=await fetchTargetReference(series.snapshotAt,fetch);
        series=mapSeries(series,target);
      }else if(selected==='gex')throw Error('Không có phổ GEX hợp lệ.');
      else series=null;
      cache={...cache,[selected]:{slot,series,raw}};
      writeLocal(STATE_KEY,cache);
      if(mode===selected)show();else publish();
      if(mode===selected&&raw?.partial)status.textContent+=' · còn giao dịch chờ lấy ở lần sau';
      return Boolean(series?.rows?.length&&series?.snapshotAt);
    }catch(error){
      if(mode===selected)status.textContent=label(selected)+' · '+(error?.message??'Không cập nhật được dữ liệu.')+' · giữ bản lưu nếu có.';
      return false;
    }finally{busy.delete(selected);}
  }
  rangeSelect.addEventListener('change',()=>{range=Number(rangeSelect.value);writeLocal(RANGE_KEY,range);publish();});
  let restoredHold=false;
  section.querySelector('.profile-save').addEventListener('click',async()=>{
    if(!cache.left?.series&&!cache[mode]?.series){status.textContent='Chưa có phổ để lưu.';return;}
    try{
      await saveProfile(SAVED_KEY,{version:2,mode,range,entries:{left:cache.left,gex:cache.gex,flow:cache.flow},savedAt:new Date().toISOString()});
      status.textContent='Đã lưu phổ trái và các phổ phải hiện có trên thiết bị.';
    }catch{status.textContent='Không lưu được trên thiết bị. Kiểm tra quyền lưu trữ hoặc dung lượng trình duyệt.';}
  });
  section.querySelector('.profile-restore').addEventListener('click',async()=>{
    const saved=await loadProfile(SAVED_KEY);
    if(!saved||!['gex','flow'].includes(saved.mode)){status.textContent='Chưa có bản lưu hợp lệ.';return;}
    const entries=saved.entries??{left:saved.left,[saved.mode]:saved.entry};
    if(!entries.left?.series&&!entries[saved.mode]?.series){status.textContent='Bản lưu thiếu dữ liệu phổ.';return;}
    restoredHold=true;mode=saved.mode;select.value=mode;writeLocal(MODE_KEY,mode);
    cache=Object.fromEntries(Object.entries(entries).filter(([k,v])=>['left','gex','flow'].includes(k)&&v?.series).map(([k,v])=>[k,{...v,slot:null}]));
    if([0,1,2,5].includes(saved.range)){range=saved.range;rangeSelect.value=String(range);writeLocal(RANGE_KEY,range);}
    writeLocal(STATE_KEY,cache);leftStatus.textContent=cache.left?.series?'SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt):'SPY GEX 5DTE · chưa có dữ liệu';
    show();status.textContent='Đã khôi phục phổ đã lưu. Tạm giữ bản khôi phục đến khi gọi dữ liệu mới.';
  });
  select.addEventListener('change',()=>{mode=select.value;writeLocal(MODE_KEY,mode);show();});

  // Manual requests use the key entered for this click only.
  const keyPanel=document.createElement('div');
  keyPanel.innerHTML='<label>Khóa API Tradytics<input class="manual-api-key" type="password" autocomplete="off" placeholder="Dán khóa API"></label><label>Phổ cần gọi<select class="manual-api-scope"><option value="0">SPX GEX 0DTE</option><option value="5">SPY GEX 5DTE</option><option value="flow">SPY Δ Flow 0DTE</option></select></label><button type="button" class="manual-api-call">Gọi dữ liệu ngay</button><small class="manual-api-status" role="status"></small>';
  section.querySelector('.profile-retry-status').before(keyPanel);
  const keyInput=keyPanel.querySelector('.manual-api-key'),scopeInput=keyPanel.querySelector('.manual-api-scope');
  const callButton=keyPanel.querySelector('.manual-api-call'),callStatus=keyPanel.querySelector('.manual-api-status');
  callButton.onclick=async()=>{
    const key=keyInput.value.trim(),flow=scopeInput.value==='flow',dte=flow?0:Number(scopeInput.value),symbol=flow||dte===5?'SPY':'SPX';
    if(!key){callStatus.textContent='Dán khóa API Tradytics trước.';return;}
    restoredHold=false;callButton.disabled=true;callStatus.textContent='Đang gọi '+symbol+' GEX…';
    try{
      if(flow){
        let day=flowSession(Date.now()).day;
        const date=new Date(day+'T12:00:00Z');
        while([0,6].includes(date.getUTCDay()))date.setUTCDate(date.getUTCDate()-1);
        day=date.toISOString().slice(0,10);
        const orders=[];let cursor=null;
        for(let page=0;page<3;page++){
          const url=new URL('https://tradytics.com/api/public/v1/options/flow');
          for(const [k,v] of Object.entries({symbol:'SPY',dte:0,date:day,limit:1000,apiKey:key}))url.searchParams.set(k,String(v));
          if(cursor)url.searchParams.set('cursor',cursor);
          const body=await request(url,fetch,'SPY Δ Flow',null);
          if(!Array.isArray(body.data))throw Error('Định dạng SPY Δ Flow không hợp lệ.');
          orders.push(...body.data);cursor=body.next_cursor;
          if(!cursor)break;
        }
        const raw=mergeDeltaFlow(null,{data:orders},day);
        raw.partial=Boolean(cursor);
        let series=deltaFlowSeries(raw);
        if(!series.snapshotAt||!series.rows.length)throw Error('Chưa có giao dịch SPY 0DTE đủ điều kiện cho phiên '+day+'.');
        const target=await fetchTargetReference(series.snapshotAt,fetch);
        series=mapSeries(series,target);
        cache={...cache,flow:{series,raw,slot:null}};
        mode='flow';select.value=mode;writeLocal(MODE_KEY,mode);writeLocal(STATE_KEY,cache);show();
        callStatus.textContent='Đã nạp SPY Δ Flow 0DTE · '+stamp(series.snapshotAt)+(raw.partial?' · còn dữ liệu ở lượt sau':'');
        return;
      }
      const rows=[];let cursor=null,first=null;
      for(let page=0;page<50;page++){
        const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
        for(const [k,v] of Object.entries({symbol,greek:'gamma',by:'strike',dte,apiKey:key}))url.searchParams.set(k,String(v));
        if(cursor)url.searchParams.set('cursor',cursor);
        const data=await request(url,fetch,symbol,null);
        const d=data?.data;
        if(!d||d.symbol!==symbol||d.greek!=='gamma'||d.unit!=='usd_per_1pct_move')throw Error('Nguồn trả sai loại GEX.');
        if(!first)first=d;
        if(d.time!==first.time)throw Error('Các trang có thời gian khác nhau.');
        const part=Array.isArray(d.rows)?d.rows:d.rows?.rows;
        if(!Array.isArray(part))throw Error('Thiếu strike.');
        rows.push(...part.map(r=>Array.isArray(r)?{strike:r[0],call:r[2],put:r[3],net:r[4]}:r));
        cursor=d.next_cursor;if(!cursor)break;
      }
      if(cursor||!first)throw Error('Dữ liệu chưa đầy đủ.');
      const series=readSeries({data:{...first,rows}},symbol,'gamma');
      let target;
      try{target=await fetchTargetReference(series.snapshotAt,fetch);}
      catch{if(!series.spot)throw Error('Thiếu giá tham chiếu.');target={price:series.spot/(symbol==='SPX'?10:1),time:Date.parse(series.snapshotAt)};}
      const mapped=mapSeries(series,target);
      cache={...cache,[dte===5?'left':'gex']:{series:mapped,slot:null}};
      if(dte===0){mode='gex';select.value=mode;writeLocal(MODE_KEY,mode);}
      writeLocal(STATE_KEY,cache);publish();show();
      leftStatus.textContent=cache.left?.series?'SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt):'SPY GEX 5DTE · chưa có dữ liệu';
      callStatus.textContent='Đã nạp '+symbol+' GEX '+dte+'DTE · '+stamp(series.snapshotAt);
    }catch(error){callStatus.textContent=(error?.message??'Không lấy được GEX.')+' Giữ phổ hiện có.';}
    finally{callButton.disabled=false;}
  };

  const BATCH_KEY=STATE_KEY+':last-batch',DONE_KEY=STATE_KEY+':last-request-done';
  const BUDGET_KEY=STATE_KEY+':daily-budget',AUTO_KEY=STATE_KEY+':last-auto-slot';
  const LIMIT=40,GAP_MS=30000,BATCH_MS=60000;
  // New York minutes. The first 12 slots are five minutes apart, the next 8 ten minutes apart.
  const minutes=[...Array.from({length:12},(_,i)=>571+i*5),...Array.from({length:8},(_,i)=>636+i*10)];
  let batchRunning=false,lastBatch=readLocal(BATCH_KEY,0),lastDone=readLocal(DONE_KEY,0);
  let budget=readLocal(BUDGET_KEY,{day:'',count:0}),lastAuto=readLocal(AUTO_KEY,'');
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  function dailyBudget(now){
    const day=newYorkTime(now).day,stored=readLocal(BUDGET_KEY,budget);
    if(stored?.day===day)budget={day,count:Math.max(budget.day===day?Number(budget.count)||0:0,Number(stored.count)||0)};
    else if(budget.day!==day)budget={day,count:0};
    return budget;
  }
  function canCall(now){
    const ny=newYorkTime(now);
    return sessionsFor(now).length>0&&ny.minute>=571&&ny.minute<closeMinute(ny.day);
  }
  function dueSlot(now){
    const ny=newYorkTime(now);
    if(!sessionsFor(now).length||ny.minute>=closeMinute(ny.day)||!minutes.includes(ny.minute))return '';
    return ny.day+'/'+ny.minute;
  }
  function nextAllowed(){
    lastBatch=Math.max(lastBatch,Number(readLocal(BATCH_KEY,0))||0);
    lastDone=Math.max(lastDone,Number(readLocal(DONE_KEY,0))||0);
    return Math.max(lastBatch+BATCH_MS,lastDone+GAP_MS);
  }
  function reserve(){
    const b=dailyBudget(Date.now());
    if(b.count>=LIMIT)return false;
    budget={day:b.day,count:b.count+1};writeLocal(BUDGET_KEY,budget);return true;
  }
  async function runProfiles({manual=false,slot=''}={}){
    if(batchRunning||busy.size||!canCall(Date.now())||Date.now()<nextAllowed()||dailyBudget(Date.now()).count>=LIMIT)return;
    if(!isLeftEnabled()&&!isEnabled())return;
    batchRunning=true;
    const selected=mode;
    async function run(){
      const now=Date.now();
      if(!canCall(now)||now<nextAllowed()||dailyBudget(now).count>=LIMIT||(!manual&&(!slot||dueSlot(now)!==slot)))return;
      lastAuto=readLocal(AUTO_KEY,lastAuto);
      if(!manual&&lastAuto===slot)return;
      if(!manual){lastAuto=slot;writeLocal(AUTO_KEY,slot);}
      lastBatch=now;writeLocal(BATCH_KEY,now);
      retryStatus.textContent='Đang gọi '+(manual?'thủ công':'theo lịch')+'…';
      const results=[];
      async function requestOne(enabled,fn){
        const wait=Math.max(0,lastDone+GAP_MS-Date.now());
        if(wait)await sleep(wait);
        if(!canCall(Date.now())||!enabled()||!reserve())return;
        try{results.push(await fn());}
        finally{lastDone=Date.now();writeLocal(DONE_KEY,lastDone);}
      }
      if(isEnabled()&&mode===selected&&selected==='flow')await requestOne(()=>isEnabled()&&mode===selected,()=>update({force:true,selected}));
      retryStatus.textContent=results.includes(false)?'Có phổ chưa nhận được dữ liệu · chờ lịch tiếp theo.':'Đã hoàn tất lượt gọi · xem thời điểm dữ liệu từng phổ.';
    }
    try{
      if(globalThis.navigator?.locks?.request){
        await navigator.locks.request(STATE_KEY+':batch',{ifAvailable:true},lock=>lock?run():undefined);
      }else await run();
    }finally{batchRunning=false;tick();}
  }
  let publishedBusy=false,nextPublished=0;
  async function refreshPublished(force=false){
    if(publishedBusy||(!force&&(document.hidden||Date.now()<nextPublished)))return;
    publishedBusy=true;nextPublished=Date.now()+60000;
    try{
      const results=await Promise.allSettled([5,0].map(dte=>fetchPairSnapshot(dte)));
      results.forEach((result,i)=>{
        if(result.status!=='fulfilled')return;
        const s=result.value,key=i===0?'left':'gex';
        if(cache[key]?.series&&Date.parse(cache[key].series.snapshotAt)>=Date.parse(s.snapshotAt))return;
        const series=mapSeries(s,{price:s.spot/(s.symbol==='SPX'?10:1),time:Date.parse(s.snapshotAt)});
        cache={...cache,[key]:{series,slot:null}};
      });
      writeLocal(STATE_KEY,cache);
      leftStatus.textContent=cache.left?.series?'SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt):'SPY GEX 5DTE · chưa có dữ liệu';
      show();
      if(force)retryStatus.textContent=results.some(r=>r.status==='rejected')
        ?'Chưa tải đủ bản GEX công khai · giữ dữ liệu hiện có.':'Đã kiểm tra bản GEX công khai mới nhất.';
    }finally{publishedBusy=false;}
  }

  function tick(){
    const now=Date.now(),allowed=nextAllowed(),remaining=Math.max(0,Math.ceil((allowed-now)/1000)),used=dailyBudget(now).count;


    showUsage();
    schedule.textContent='GEX tự tải bản công khai mỗi phút. Δ Flow dùng tối đa 40 lượt API/ngày trên thiết bị. Đã dùng '+used+' lượt.';
    if(restoredHold)return;
    void refreshPublished();
    if(document.hidden||batchRunning||now<allowed||used>=LIMIT)return;
    const slot=dueSlot(now);
    if(slot&&mode==='flow')void runProfiles({slot});
  }

  show();setInterval(tick,1000);
  document.addEventListener('visibilitychange',tick);
  for(const name of ['pageshow','focus','online'])globalThis.addEventListener?.(name,tick);
  tick();
}
