import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-spx-0dte-pair1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-spx-0dte-pair1';

const CACHE_KEY='netflow:gex:0dte-pair:v2';
const finite=value=>Number.isFinite(Number(value));
function findRows(body){
  const data=body?.data??body;
  const candidates=[data?.rows,data?.strikes,data?.profile,data?.exposure,data];
  for(const candidate of candidates){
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
  if(greek==='delta'&&data?.unit&&data.unit!=='shares')throw Error('DEX SPY 0DTE không có đơn vị shares.');
  const rows=findRows(body).map(row=>{
    const strike=Number(row.strike??row.strikePrice??row.price);
    const netValue=row.net??row.netGex??row.netGamma??row.netDelta??row.deltaExposure??row.gex??row.dex??row.total;
    const call=Number(row.call??row.calls??row.callGex??row.callGamma??row.callDelta??0);
    const put=Number(row.put??row.puts??row.putGex??row.putGamma??row.putDelta??0);
    const net=finite(netValue)?Number(netValue):(call-put);
    return {strike,net,call,put};
  }).filter(row=>Number.isFinite(row.strike)&&row.strike>0&&Number.isFinite(row.net));
  const spotValue=data?.spot??data?.spotPrice??data?.underlyingPrice??data?.underlying?.price??body?.spot??body?.spotPrice;
  const timeValue=data?.time??data?.timestamp??data?.asOf??body?.time??body?.timestamp;
  if(timeValue===null||timeValue===undefined||timeValue==='')throw Error('Thiếu mốc thời gian cho phổ '+greek.toUpperCase()+'.');
  const snapshotAt=typeof timeValue==='number'?new Date(timeValue<1e12?timeValue*1000:timeValue).toISOString():new Date(timeValue).toISOString();
  const spot=Number(spotValue);
  if(!rows.length)throw Error('Tradytics không trả về phổ '+greek.toUpperCase()+' theo strike cho '+symbol+'.');
  if(!Number.isFinite(Date.parse(snapshotAt)))throw Error('Mốc dữ liệu '+greek.toUpperCase()+' không hợp lệ.');
  return {symbol,greek,rows,spot:Number.isFinite(spot)&&spot>0?spot:null,snapshotAt,unit:greek==='gamma'?'usd_per_1pct_move':'shares'};
}
async function request(url,fetcher,symbol,greek,onApiResponse){
  let response;
  try{response=await fetcher(url.href,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});}
  catch{onApiResponse?.(null);throw Error('Không kết nối được Tradytics ('+symbol+' '+greek.toUpperCase()+').');}
  onApiResponse?.(response);
  if(!response.ok)throw Error('Tradytics '+symbol+' '+greek.toUpperCase()+' HTTP '+response.status+(response.status===429?' · đã chạm giới hạn API.':'.'));
  try{return await response.json();}catch{throw Error('Tradytics chưa trả về JSON hợp lệ.');}
}
async function fetchSpxGamma(key,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure/0dte');
  url.searchParams.set('symbol','SPX');url.searchParams.set('view','strikes');url.searchParams.set('apiKey',key);
  return readSeries(await request(url,fetcher,'SPX','gamma',onApiResponse),'SPX','gamma');
}
async function fetchSpyDelta(key,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [name,value] of Object.entries({symbol:'SPY',greek:'delta',by:'strike',dte:0,apiKey:key}))url.searchParams.set(name,value);
  return readSeries(await request(url,fetcher,'SPY','delta',onApiResponse),'SPY','delta');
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
  if(!series||!Number.isFinite(series.spot))return 'Chế độ SPX: chờ dữ liệu spot.';
  let rows=series.rows.filter(row=>Math.abs(row.strike/series.spot-1)<=0.005);
  if(!rows.length)rows=series.rows.slice().sort((a,b)=>Math.abs(a.strike-series.spot)-Math.abs(b.strike-series.spot)).slice(0,3);
  const net=rows.reduce((sum,row)=>sum+row.net,0),gross=rows.reduce((sum,row)=>sum+Math.abs(row.net),0);
  const label=gross===0||Math.abs(net)<=gross*.1?'trung tính':net>0?'gamma dương':'gamma âm';
  const amount=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(Math.abs(net));
  return 'Chế độ chính · SPX 0DTE: '+label+' gần ATM (±0,5%) · net '+(net<0?'âm ':'dương ')+amount+' USD';
}
export function mountGex0dteCompare(field,{onApiResponse=null}={}){
  const section=document.createElement('section');section.className='gex-0dte-compare';
  section.innerHTML='<div class="gex-0dte-heading"><h3>Phổ GEX SPX + DEX SPY · 0DTE</h3><label>Phạm vi<select class="gex-0dte-range"><option value="1">±1% · sát giá</option><option value="2">±2%</option><option value="5">±5% · cấu trúc</option><option value="0">Toàn bộ</option></select></label></div><p>Hai phổ dọc trên cùng pane giá: SPX GEX làm tín hiệu chính, SPY DEX làm phổ phụ. SPX chia strike cho 10; cả hai căn theo SPYUSDT tại thời điểm nguồn.</p><button type="button" class="gex-0dte-refresh">Cập nhật GEX SPX + DEX SPY 0DTE</button><small class="gex-0dte-status" role="status" aria-live="polite">Cập nhật thủ công · chưa có phổ tải trên thiết bị này.</small><strong class="gex-0dte-regime" role="status" aria-live="polite"></strong><small class="gex-0dte-sources">Bật “Phổ GEX” và “Phổ DEX SPY 0DTE” để hiện hai profile dọc theo trục giá trong chart.</small><small>Chiều rộng mỗi profile được chuẩn hóa riêng, không so sánh độ lớn GEX với DEX và không cộng hai phổ. SPY DEX dùng Delta exposure đơn vị shares; SPX GEX dùng gamma exposure.</small>';
  const style=document.createElement('style');
  style.textContent='.gex-0dte-compare{margin:10px 0 14px;padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27}.gex-0dte-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.gex-0dte-compare h3{margin:0 0 5px;font-size:14px}.gex-0dte-heading label{display:flex;align-items:center;gap:4px;font-size:10px}.gex-0dte-range{max-width:110px;padding:4px;font-size:11px}.gex-0dte-compare p,.gex-0dte-compare small{display:block;margin:5px 0 9px;color:#bac7d5;font-size:11px;line-height:1.45}.gex-0dte-refresh{width:100%;min-height:38px}.gex-0dte-status{display:block;min-height:18px;margin:5px 0 8px;white-space:pre-line;color:#ffe4a0}.gex-0dte-regime{display:block;margin:4px 0 8px;color:#a7f3d0;font-size:12px;line-height:1.5}';
  section.append(style);field.insertBefore(section,field.children[1]??null);
  const button=section.querySelector('.gex-0dte-refresh'),status=section.querySelector('.gex-0dte-status'),regime=section.querySelector('.gex-0dte-regime'),rangeSelect=section.querySelector('.gex-0dte-range');
  let rangePct=5;try{const raw=globalThis.localStorage.getItem(CACHE_KEY+':range');if(raw!==null){const saved=Number(raw);if([0,1,2,5].includes(saved))rangePct=saved;}}catch{}
  rangeSelect.value=String(rangePct);
  let pair={};try{pair=JSON.parse(globalThis.localStorage.getItem(CACHE_KEY)||'{}');}catch{}
  regime.textContent=regimeText(pair.gex);
  if(pair.gex||pair.dex){const stamps=[pair.gex?.snapshotAt,pair.dex?.snapshotAt].filter(Boolean).map(value=>new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}));status.textContent='Đã nạp phổ đã lưu trên thiết bị'+(stamps.length?' · '+stamps.join(' / ')+' (giờ VN)':'')+'. Bấm cập nhật để lấy dữ liệu mới.';eventPair(pair,rangePct);}
  rangeSelect.addEventListener('change',()=>{const next=Number(rangeSelect.value);if(![0,1,2,5].includes(next))return;rangePct=next;try{globalThis.localStorage.setItem(CACHE_KEY+':range',String(next));}catch{}eventPair(pair,rangePct);});
  async function update(){
    if(button.disabled)return;
    button.disabled=true;status.textContent='Đang gọi Tradytics: SPX GEX 0DTE + SPY DEX 0DTE (2 lượt API)…';
    try{
      const key=await loadPublicTradyticsKey();
      const results=await Promise.allSettled([fetchSpxGamma(key,fetch,onApiResponse),fetchSpyDelta(key,fetch,onApiResponse)]);
      const next={...pair},messages=[];
      for(let i=0;i<results.length;i++){
        const keyName=i===0?'gex':'dex',result=results[i];
        if(result.status!=='fulfilled'){messages.push((i===0?'SPX GEX: ':'SPY DEX: ')+result.reason.message);continue;}
        try{const target=await fetchTargetReference(result.value.snapshotAt,fetch);next[keyName]=mapSeries(result.value,target);messages.push((i===0?'SPX GEX':'SPY DEX')+' đã cập nhật');}
        catch(error){messages.push((i===0?'SPX GEX: ':'SPY DEX: ')+error.message);}
      }
      pair=next;regime.textContent=regimeText(pair.gex);eventPair(pair,rangePct);
      try{globalThis.localStorage.setItem(CACHE_KEY,JSON.stringify(pair));}catch{}
      const a=Date.parse(pair.gex?.snapshotAt),b=Date.parse(pair.dex?.snapshotAt);
      if(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)>120000)messages.push('Nguồn SPX/SPY lệch hơn 2 phút; kiểm tra mốc trước khi đối chiếu.');
      status.textContent=messages.join(' · ')||'Chưa nhận được phổ mới.';
    }catch(error){status.textContent=error?.message??'Không cập nhật được phổ GEX/DEX 0DTE.';}
    finally{button.disabled=false;}
  }
  button.addEventListener('click',()=>void update());
}
