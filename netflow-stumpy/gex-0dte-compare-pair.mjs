import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-delta1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {sessionsFor,newYorkTime} from '../scripts/gex-update-schedule.mjs?v=20261214-staged-rth-cadence1';
import {mergeDeltaFlow,deltaFlowSeries,flowSession} from './spy-0dte-delta-flow.mjs?v=20261219-delta1';
import {closeMinute} from './rth-structure.mjs';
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
  catch{onApiResponse?.(null);throw Error('Không kết nối được Tradytics ('+symbol+' GEX).');}
  onApiResponse?.(response);
  if(!response.ok)throw Error('Tradytics '+symbol+' GEX HTTP '+response.status+(response.status===429?' · đã chạm giới hạn API.':'.'));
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
function writeLocal(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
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
export function mountGex0dteCompare(field,{onApiResponse=null,isEnabled=()=>true,isLeftEnabled=()=>true}={}){
  const section=document.createElement('section');section.className='gex-0dte-compare';
  section.innerHTML='<h3>Phổ bên phải</h3><label>Chọn loại phổ <select class="profile-mode"><option value="gex">0DTE GEX · SPX</option><option value="flow">0DTE Δ Flow · SPY</option></select></label><label>Phạm vi <select class="profile-range"><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label><button type="button" class="profile-refresh">Cập nhật phổ đang chọn</button><button type="button" class="profile-save">Lưu phổ đang chọn</button><button type="button" class="profile-restore">Khôi phục phổ đã lưu</button><small class="profile-left-status"></small><small class="profile-status" role="status" aria-live="polite"></small><small class="profile-schedule"></small><small>RTH New York · 21 mốc mỗi phiên thường. Mỗi mốc một lượt cho SPY GEX 5DTE bên trái và một lượt cho chế độ bên phải. Đổi chế độ bên phải sẽ dùng bản lưu tại mốc đó hoặc cập nhật ngay. Cập nhật thủ công tính thêm một lượt.</small><small>Δ Flow = Delta × hợp đồng × 100 × dấu mua/bán, theo từng strike. Bỏ giao dịch mid. Màu xanh là net Delta dương, đỏ là âm. Dữ liệu có thể chậm hoặc chưa đủ khi số giao dịch vượt 1.000 giữa hai lần lấy.</small>';
  const style=document.createElement('style');
  style.textContent='.gex-0dte-compare{padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27;margin:8px 0;white-space:normal}.gex-0dte-compare h3{font-size:14px;margin:0 0 8px}.gex-0dte-compare small{display:block;font-size:11px;line-height:1.45;color:#bac7d5;margin:6px 0}.gex-0dte-compare select,.gex-0dte-compare button{width:100%;min-height:36px;margin:4px 0}.gex-0dte-compare .profile-status{color:#ffe4a0}.gex-0dte-compare .profile-schedule{color:#9be9ff}';
  section.append(style);field.prepend(section);
  const select=section.querySelector('.profile-mode'),button=section.querySelector('.profile-refresh'),status=section.querySelector('.profile-status'),schedule=section.querySelector('.profile-schedule');
  const leftStatus=section.querySelector('.profile-left-status');
  let mode=readLocal(MODE_KEY,'gex');if(!['gex','flow'].includes(mode))mode='gex';
  select.value=mode;
  let cache=readLocal(STATE_KEY,{}),busy=new Set(),attempted=readLocal(STATE_KEY+':attempted',{});
  let range=readLocal(RANGE_KEY,5);if(![0,1,2,5].includes(range))range=5;
  const rangeSelect=section.querySelector('.profile-range');rangeSelect.value=String(range);
  const publish=()=>eventPair({mode,spy5dte:cache.left?.series,spx0dte:cache.gex?.series,spyDeltaFlow:cache.flow?.series},range);
  if(!cache.left){const prior=readLocal(CACHE_KEY,{});if(prior.spy5dte?.rows?.length)cache={...cache,left:{series:prior.spy5dte,slot:null}};}
  leftStatus.textContent=cache.left?.series?'SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt):'SPY GEX 5DTE · chưa có dữ liệu';
  const label=m=>m==='gex'?'SPX 0DTE GEX':'SPY 0DTE Δ Flow';
  function show(){
    const entry=cache[mode];
    status.textContent=label(mode)+(entry?.series?.snapshotAt?' · '+stamp(entry.series.snapshotAt):' · chưa có dữ liệu')+(entry?.raw?.partial?' · còn giao dịch chờ lấy':'');
    button.disabled=busy.has(mode);
    publish();
  }
  async function updateLeft({manual=false}={}){
    const slot=currentSlot(Date.now());
    if(!isLeftEnabled()||busy.has('left')||(!manual&&(!slot||cache.left?.slot===slot||attempted.left===slot)))return;
    if(!manual){attempted={...attempted,left:slot};writeLocal(STATE_KEY+':attempted',attempted);}
    busy.add('left');
    try{
      const key=await loadPublicTradyticsKey(),url=new URL('https://tradytics.com/api/public/v1/options/exposure');
      for(const [n,v] of Object.entries({symbol:'SPY',greek:'gamma',by:'strike',dte:5,apiKey:key}))url.searchParams.set(n,v);
      let series=readSeries(await request(url,fetch,'SPY 5DTE',onApiResponse),'SPY','gamma');
      const target=await fetchTargetReference(series.snapshotAt,fetch);
      series=mapSeries(series,target);
      cache={...cache,left:{slot,series}};writeLocal(STATE_KEY,cache);publish();
      leftStatus.textContent='SPY GEX 5DTE · '+stamp(series.snapshotAt);
    }catch(error){leftStatus.textContent='SPY GEX 5DTE · '+(error?.message??'Chưa cập nhật được.')+' · giữ bản lưu nếu có.';}
    finally{busy.delete('left');}
  }
  async function update({manual=false}={}){
    const selected=mode,now=Date.now(),slot=currentSlot(now);
    if(busy.has(selected)||(!manual&&!isEnabled()))return;
    if(!manual&&(!slot||cache[selected]?.slot===slot||attempted[selected]===slot))return;
    if(!manual){attempted={...attempted,[selected]:slot};writeLocal(STATE_KEY+':attempted',attempted);}
    busy.add(selected);button.disabled=true;status.textContent='Đang cập nhật '+label(selected)+'…';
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
    }catch(error){
      if(mode===selected)status.textContent=label(selected)+' · '+(error?.message??'Không cập nhật được dữ liệu.')+' · giữ bản lưu nếu có.';
    }finally{busy.delete(selected);button.disabled=busy.has(mode);}
  }
  rangeSelect.addEventListener('change',()=>{range=Number(rangeSelect.value);writeLocal(RANGE_KEY,range);publish();});
  section.querySelector('.profile-save').addEventListener('click',()=>{
    if(!cache[mode]?.series){status.textContent='Chưa có phổ để lưu.';return;}
    writeLocal(SAVED_KEY,{mode,entry:cache[mode],left:cache.left});status.textContent='Đã lưu phổ '+label(mode)+' trên thiết bị.';
  });
  section.querySelector('.profile-restore').addEventListener('click',()=>{
    const saved=readLocal(SAVED_KEY,null);
    if(!saved?.entry?.series||!['gex','flow'].includes(saved.mode)){status.textContent='Chưa có bản lưu hợp lệ.';return;}
    mode=saved.mode;select.value=mode;writeLocal(MODE_KEY,mode);
    cache={...cache,...(saved.left?.series?{left:{...saved.left,slot:null}}:{}),[mode]:{...saved.entry,slot:null}};writeLocal(STATE_KEY,cache);if(cache.left?.series)leftStatus.textContent='SPY GEX 5DTE · '+stamp(cache.left.series.snapshotAt);show();
    status.textContent='Đã khôi phục '+label(mode)+' · '+stamp(saved.entry.series.snapshotAt);
  });
  select.addEventListener('change',()=>{mode=select.value;writeLocal(MODE_KEY,mode);show();void update();});
  button.addEventListener('click',()=>{void update({manual:true});void updateLeft({manual:true});});
  function tick(){
    if(document.hidden)return;
    const slot=currentSlot(Date.now());
    schedule.textContent=slot?'Lịch RTH · '+(cache[mode]?.slot===slot?'đã cập nhật mốc hiện tại':'mốc hiện tại')+' · '+label(mode):'Ngoài các mốc cập nhật RTH.';
    void update();void updateLeft();
  }
  show();setInterval(tick,15000);
  document.addEventListener('visibilitychange',tick);
  for(const name of ['pageshow','focus','online'])globalThis.addEventListener?.(name,tick);
  tick();
  return {refresh:()=>void update(),refreshLeft:()=>void updateLeft()};
}
