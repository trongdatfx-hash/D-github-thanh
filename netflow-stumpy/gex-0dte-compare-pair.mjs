import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-spx-0dte-pair5';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-spx-0dte-pair5';
import {sessionsFor,newYorkTime} from '../scripts/gex-update-schedule.mjs?v=20261214-staged-rth-cadence1';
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
async function fetchSpy5dte(key,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [name,value] of Object.entries({symbol:'SPY',greek:'gamma',by:'strike',dte:5,apiKey:key}))url.searchParams.set(name,value);
  return readSeries(await request(url,fetcher,'SPY',onApiResponse),'SPY','gamma');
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
function regimeText(series){
  if(!series||!Number.isFinite(series.spot))return 'Chế độ chính · SPX 0DTE: chờ spot.';
  let rows=series.rows.filter(row=>Math.abs(row.strike/series.spot-1)<=0.005);
  if(!rows.length)rows=series.rows.slice().sort((a,b)=>Math.abs(a.strike-series.spot)-Math.abs(b.strike-series.spot)).slice(0,3);
  const net=rows.reduce((sum,row)=>sum+row.net,0),gross=rows.reduce((sum,row)=>sum+Math.abs(row.net),0);
  const label=gross===0||Math.abs(net)<=gross*.1?'trung tính':net>0?'gamma dương':'gamma âm';
  const amount=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(Math.abs(net));
  return 'Tín hiệu chính · SPX GEX 0DTE: '+label+' gần ATM (±0,5%) · net '+(net<0?'âm ':'dương ')+amount+' USD/1%';
}
function stamp(value){return value?new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'chưa có';}
export function mountGex0dteCompare(field,{onApiResponse=null}={}){
  const section=document.createElement('section');section.className='gex-0dte-compare';
  section.innerHTML='<div class="gex-0dte-heading"><h3>GEX trái: SPX 0DTE · GEX phải: SPY 5DTE</h3><label>Phạm vi<select class="gex-0dte-range"><option value="1">±1% · sát giá</option><option value="2">±2%</option><option value="5">±5% · cấu trúc</option><option value="0">Toàn bộ</option></select></label></div><p>Hai phổ GEX nằm hai bên cùng trục giá SPYUSDT. SPX 0DTE chia strike cho 10 rồi neo theo spot cùng thời điểm; SPY 5DTE dùng strike USD và cũng neo vào SPYUSDT.</p><button type="button" class="gex-0dte-refresh">Cập nhật hai phổ GEX · SPX 0DTE + SPY 5DTE</button><div class="gex-0dte-storage-actions"><button type="button" class="gex-0dte-save">Lưu data GEX trên thiết bị</button><button type="button" class="gex-0dte-restore">Khôi phục data GEX đã lưu</button></div><small class="gex-0dte-saved-status" role="status" aria-live="polite"></small><small class="gex-0dte-status" role="status" aria-live="polite">Đang chờ phổ GEX.</small><small class="gex-auto-schedule" role="status" aria-live="polite"></small><strong class="gex-0dte-regime" role="status" aria-live="polite"></strong><small class="gex-0dte-sources">Bên trái là tín hiệu SPX 0DTE; bên phải là cấu trúc SPY 5DTE. Từng strike được giữ nguyên sau quy đổi.</small><small>Độ rộng được chuẩn hóa riêng trong mỗi phổ để so hình dạng; không cộng hai nguồn và không dùng độ rộng để so quy mô tuyệt đối. Cả hai đều là gamma exposure USD trên mỗi biến động 1%.</small>';
  const style=document.createElement('style');
  style.textContent='.gex-0dte-compare{margin:10px 0 14px;padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27}.gex-0dte-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.gex-0dte-compare h3{margin:0 0 5px;font-size:14px}.gex-0dte-heading label{display:flex;align-items:center;gap:4px;font-size:10px}.gex-0dte-range{max-width:110px;padding:4px;font-size:11px}.gex-0dte-compare p,.gex-0dte-compare small{display:block;margin:5px 0 9px;color:#bac7d5;font-size:11px;line-height:1.45}.gex-0dte-refresh{width:100%;min-height:38px}.gex-0dte-storage-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:7px 0}.gex-0dte-storage-actions button{min-height:36px;padding:6px;font-size:11px}.gex-0dte-saved-status{display:block;min-height:16px;margin:3px 0 6px;color:#b6c8dd;font-size:10px;line-height:1.4}.gex-0dte-status{display:block;min-height:18px;margin:5px 0 8px;white-space:pre-line;color:#ffe4a0}.gex-auto-schedule{display:block;margin:4px 0 8px;color:#9be9ff;font-size:11px;line-height:1.45}.gex-0dte-regime{display:block;margin:4px 0 8px;color:#a7f3d0;font-size:12px;line-height:1.5}';
  section.append(style);field.insertBefore(section,field.children[1]??null);
  const button=section.querySelector('.gex-0dte-refresh'),saveButton=section.querySelector('.gex-0dte-save'),restoreButton=section.querySelector('.gex-0dte-restore'),savedStatus=section.querySelector('.gex-0dte-saved-status'),status=section.querySelector('.gex-0dte-status'),autoStatus=section.querySelector('.gex-auto-schedule'),regime=section.querySelector('.gex-0dte-regime'),rangeSelect=section.querySelector('.gex-0dte-range');
  let rangePct=5;try{const raw=globalThis.localStorage.getItem(CACHE_KEY+':range');if(raw!==null){const saved=Number(raw);if([0,1,2,5].includes(saved))rangePct=saved;}}catch{}
  rangeSelect.value=String(rangePct);
  let pair={};try{pair=JSON.parse(globalThis.localStorage.getItem(CACHE_KEY)||'{}');}catch{}
  regime.textContent=regimeText(pair.spx0dte);
  const savedPairDescription=()=>{
    try{
      const saved=JSON.parse(globalThis.localStorage.getItem(SAVED_PAIR_KEY)||'null');
      const valid=saved?.version===1&&saved.pair&&(saved.pair.spx0dte?.rows?.length||saved.pair.spy5dte?.rows?.length);
      restoreButton.disabled=!valid;
      savedStatus.textContent=valid?'Bản lưu trên thiết bị · '+stamp(saved.savedAt):'Chưa có bản GEX lưu trên thiết bị.';
    }catch{restoreButton.disabled=true;savedStatus.textContent='Chưa có bản GEX lưu trên thiết bị.';}
    saveButton.disabled=!(pair.spx0dte?.rows?.length||pair.spy5dte?.rows?.length);
  };
  savedPairDescription();
  if(pair.spx0dte||pair.spy5dte){const stamps=[pair.spx0dte?.snapshotAt,pair.spy5dte?.snapshotAt].filter(Boolean);status.textContent='Đã nạp dữ liệu lưu trên thiết bị · SPX 0DTE '+stamp(stamps[0])+' · SPY 5DTE '+stamp(stamps[1])+'.';eventPair(pair,rangePct);}
  rangeSelect.addEventListener('change',()=>{const next=Number(rangeSelect.value);if(![0,1,2,5].includes(next))return;rangePct=next;try{globalThis.localStorage.setItem(CACHE_KEY+':range',String(next));}catch{}eventPair(pair,rangePct);});
  saveButton.addEventListener('click',()=>{
    if(!(pair.spx0dte?.rows?.length||pair.spy5dte?.rows?.length)){savedStatus.textContent='Chưa có phổ GEX để lưu.';return;}
    try{
      const payload={version:1,savedAt:new Date().toISOString(),pair};
      globalThis.localStorage.setItem(SAVED_PAIR_KEY,JSON.stringify(payload));
      savedStatus.textContent='Đã lưu bản GEX trên thiết bị · '+stamp(payload.savedAt);
      restoreButton.disabled=false;
    }catch{savedStatus.textContent='Không lưu được trên thiết bị này · bộ nhớ trình duyệt có thể đã đầy.';}
  });
  restoreButton.addEventListener('click',()=>{
    try{
      const saved=JSON.parse(globalThis.localStorage.getItem(SAVED_PAIR_KEY)||'null'),restored=saved?.pair;
      if(saved?.version!==1||!(restored?.spx0dte?.rows?.length||restored?.spy5dte?.rows?.length))throw Error('Không tìm thấy bản GEX hợp lệ đã lưu.');
      pair=restored;
      globalThis.localStorage.setItem(CACHE_KEY,JSON.stringify(pair));
      regime.textContent=regimeText(pair.spx0dte);eventPair(pair,rangePct);
      status.textContent='Đã khôi phục data GEX đã lưu · không gọi API.';
      savedStatus.textContent='Bản lưu trên thiết bị · '+stamp(saved.savedAt);
      saveButton.disabled=false;
    }catch(error){savedStatus.textContent=error?.message??'Không khôi phục được data GEX đã lưu.';}
  });
  async function update({automatic=false,slotKey=null}={}){
    if(button.disabled)return;
    if(automatic&&slotKey){try{globalThis.localStorage.setItem(AUTO_SLOT_KEY,slotKey);}catch{}}

    button.disabled=true;status.textContent=(automatic?'Tự động theo lịch: ':'Đang gọi Tradytics: ')+'SPX GEX 0DTE + SPY GEX 5DTE (2 lượt API)…';
    try{
      const apiKey=await loadPublicTradyticsKey();
      const results=await Promise.allSettled([fetchSpx0dte(apiKey,fetch,onApiResponse),fetchSpy5dte(apiKey,fetch,onApiResponse)]);
      const next={...pair},messages=[];
      for(let i=0;i<results.length;i++){
        const name=i===0?'spx0dte':'spy5dte',result=results[i];
        if(result.status!=='fulfilled'){messages.push((i===0?'SPX 0DTE: ':'SPY 5DTE: ')+result.reason.message);continue;}
        try{const target=await fetchTargetReference(result.value.snapshotAt,fetch);next[name]=mapSeries(result.value,target);messages.push((i===0?'SPX 0DTE':'SPY 5DTE')+' đã cập nhật · '+stamp(result.value.snapshotAt));}
        catch(error){messages.push((i===0?'SPX 0DTE: ':'SPY 5DTE: ')+error.message);}
      }
      pair=next;regime.textContent=regimeText(pair.spx0dte);eventPair(pair,rangePct);
      try{globalThis.localStorage.setItem(CACHE_KEY,JSON.stringify(pair));}catch{}
      savedPairDescription();
      const a=Date.parse(pair.spx0dte?.snapshotAt),b=Date.parse(pair.spy5dte?.snapshotAt);
      if(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)>120000)messages.push('SPX/SPY lệch hơn 2 phút; đối chiếu theo thời điểm riêng của từng nguồn.');
      status.textContent=messages.join(' · ')||'Chưa nhận được phổ GEX mới.';
    }catch(error){status.textContent=error?.message??'Không cập nhật được hai phổ GEX.';}
    finally{button.disabled=false;}
  }
    button.addEventListener('click',()=>void update());
  function scheduleTick(){
    if(document.hidden)return;
    const now=Date.now(),ny=newYorkTime(now),sessions=sessionsFor(now),dueIndex=sessions.findLastIndex(slot=>slot.minute<=ny.minute);
    if(dueIndex<0){autoStatus.textContent=sessions.length?'Lịch tự động: chờ RTH mở cửa + 1 phút.':'Lịch tự động: ngoài ngày giao dịch Mỹ.';return;}
    const slot=sessions[dueIndex],slotKey=ny.day+'/'+slot.id;
    let completed='';try{completed=globalThis.localStorage.getItem(AUTO_SLOT_KEY)||'';}catch{}
    if(dueIndex===sessions.length-1&&completed===slotKey){autoStatus.textContent='Lịch RTH hoàn tất: đủ '+sessions.length+' mốc · đã dừng.';return;}
    const next=sessions[dueIndex+1];autoStatus.textContent='Lịch RTH: '+(dueIndex+1)+'/'+sessions.length+' · '+slot.label+' · '+(completed===slotKey?'đã lấy dữ liệu':button.disabled?'đang cập nhật':'đến hạn')+(next?' · tiếp theo '+next.label:' · mốc cuối');
    if(completed!==slotKey&&!button.disabled)void update({automatic:true,slotKey});
  }
  const autoTimer=setInterval(scheduleTick,15000);autoTimer?.unref?.();
  document.addEventListener?.('visibilitychange',scheduleTick);
  for(const event of ['pageshow','focus','online'])globalThis.addEventListener?.(event,scheduleTick);
  scheduleTick();
}
