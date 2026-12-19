import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-spx-0dte-pair1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-spx-0dte-pair1';

const CACHE_KEY='netflow:gex:0dte-pair:v1';
const escapeText=(value)=>String(value??'').replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
const finite=(value)=>Number.isFinite(Number(value));
function findRows(body){
  const candidates=[body?.data?.strikes,body?.data?.profile,body?.data?.rows,body?.data?.exposure,body?.data?.gamma,body?.strikes,body?.profile,body?.rows,body?.exposure,body?.data];
  for(const candidate of candidates){
    if(!Array.isArray(candidate))continue;
    const rows=candidate.filter(row=>row&&typeof row==='object'&&finite(row.strike??row.strikePrice??row.price));
    if(rows.length)return rows;
  }
  return [];
}
function readSeries(body,symbol){
  const data=body?.data??body;
  const rows=findRows(body).map(row=>{
    const strike=Number(row.strike??row.strikePrice??row.price);
    const netValue=row.net??row.netGex??row.netGamma??row.gammaExposure??row.gex??row.total;
    const call=Number(row.call??row.calls??row.callGex??row.callGamma??0);
    const put=Number(row.put??row.puts??row.putGex??row.putGamma??0);
    const net=finite(netValue)?Number(netValue):(call-put);
    return {strike,net,call,put};
  }).filter(row=>Number.isFinite(row.strike)&&Number.isFinite(row.net));
  const spotValue=data?.spot??data?.spotPrice??data?.underlyingPrice??data?.underlying?.price??body?.spot??body?.spotPrice;
  const timeValue=data?.time??data?.timestamp??data?.asOf??body?.time??body?.timestamp;
  const snapshotAt=typeof timeValue==='number'?new Date(timeValue<1e12?timeValue*1000:timeValue).toISOString():new Date(timeValue??Date.now()).toISOString();
  const spot=Number(spotValue);
  if(!rows.length)throw Error('Tradytics không trả về phổ GEX theo strike cho '+symbol+'.');
  if(!Number.isFinite(Date.parse(snapshotAt)))throw Error('Mốc dữ liệu GEX 0DTE không hợp lệ.');
  return {symbol,rows,spot:Number.isFinite(spot)&&spot>0?spot:null,snapshotAt};
}
async function fetch0dte(key,symbol,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure/0dte');
  url.searchParams.set('symbol',symbol);url.searchParams.set('view','strikes');url.searchParams.set('apiKey',key);
  let response;
  try{response=await fetcher(url.href,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});}
  catch{onApiResponse?.(null);throw Error('Không kết nối được Tradytics ('+symbol+'): mạng, CORS hoặc hết thời gian chờ.');}
  onApiResponse?.(response);
  if(!response.ok)throw Error('Tradytics '+symbol+' HTTP '+response.status+(response.status===429?' · đã chạm giới hạn API.':'.'));
  let body;try{body=await response.json();}catch{throw Error('Tradytics '+symbol+' chưa trả về JSON hợp lệ.');}
  return readSeries(body,symbol);
}
function mapProfile(series,target){
  const sourceScale=series.symbol==='SPX'?10:1;
  const sourceSpot=series.spot??(series.symbol==='SPY'?target.price:null);
  if(!Number.isFinite(sourceSpot))throw Error('Thiếu giá SPX tại thời điểm nguồn, không thể căn strike SPX/10.');
  const mappedSpot=target.price;
  return {...series,target,sourceScale,sourceSpot,sourceSpotFallback:!Number.isFinite(series.spot),mappedSpot,rows:series.rows.map(row=>({...row,mapped: mappedSpot+(row.strike-sourceSpot)/sourceScale})).sort((a,b)=>a.mapped-b.mapped)};
}
function timeLabel(value){
  return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value))+' VN';
}
function drawPanel(series,rangePct){
  if(!series)return '<div class="gex-0dte-empty">Chưa có dữ liệu. Bấm nút cập nhật thủ công.</div>';
  const rows=rangePct===0?series.rows:series.rows.filter(row=>Math.abs(row.mapped-series.mappedSpot)<=series.mappedSpot*rangePct/100);
  if(!rows.length)return '<div class="gex-0dte-empty">Không có strike trong phạm vi ±'+rangePct+'%.</div>';
  const width=320,height=188,left=27,right=8,top=22,base=88,barH=55,plotW=width-left-right;
  const max=Math.max(1,...rows.map(row=>Math.abs(row.net)));
  const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
  const compact=(value)=>new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(value);
  const slot=plotW/rows.length,barW=Math.max(.8,slot*.76);
  const bars=rows.map((row,index)=>{
    const h=Math.max(.8,Math.abs(row.net)/max*barH),x=left+index*slot+(slot-barW)/2,y=row.net>=0?base-h:base;
    const color=row.net>=0?'#22c55e':'#f97316';
    return '<rect x="'+x.toFixed(2)+'" y="'+y.toFixed(2)+'" width="'+barW.toFixed(2)+'" height="'+h.toFixed(2)+'" fill="'+color+'"><title>'+escapeText(series.symbol)+' strike '+fmt.format(row.strike)+' → SPYUSDT '+fmt.format(row.mapped)+' · net '+escapeText(row.net)+'</title></rect>';
  }).join('');
  const spotX=left+Math.max(0,Math.min(plotW,(series.mappedSpot-(rows[0].mapped))/(Math.max(1e-9,rows.at(-1).mapped-rows[0].mapped))*plotW));
  const axisValues=[rows[0].mapped,(rows[0].mapped+rows.at(-1).mapped)/2,rows.at(-1).mapped];
  const axis=axisValues.map((value,index)=>'<text x="'+(left+plotW*index/2)+'" y="177" text-anchor="'+(index===0?'start':index===2?'end':'middle')+'" fill="#aebdce" font-size="8">'+fmt.format(value)+'</text>').join('');
  const sourceName=series.symbol==='SPX'?'SPX ÷ 10':'SPY × 1';
  const spotLabel=series.sourceSpotFallback?'Spot API thiếu · neo theo SPYUSDT '+fmt.format(series.sourceSpot):'Spot nguồn '+fmt.format(series.sourceSpot);
  return '<div class="gex-0dte-meta">'+spotLabel+' · '+timeLabel(series.snapshotAt)+'<br>Quy đổi '+sourceName+' · SPYUSDT lúc nguồn '+fmt.format(series.target.price)+'</div>'+
    '<div class="gex-0dte-plot"><svg viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Phổ GEX 0DTE '+series.symbol+' theo strike quy đổi về SPYUSDT"><line x1="'+left+'" y1="'+(base-barH)+'" x2="'+(width-right)+'" y2="'+(base-barH)+'" stroke="#ffffff" stroke-opacity=".1"/><line x1="'+left+'" y1="'+base+'" x2="'+(width-right)+'" y2="'+base+'" stroke="#94a3b8" stroke-opacity=".7"/><line x1="'+left+'" y1="'+(base+barH)+'" x2="'+(width-right)+'" y2="'+(base+barH)+'" stroke="#ffffff" stroke-opacity=".1"/><text x="2" y="'+(base-barH+3)+'" fill="#aebdce" font-size="7">+'+compact(max)+'</text><text x="12" y="'+(base+3)+'" fill="#aebdce" font-size="8">0</text><text x="2" y="'+(base+barH+3)+'" fill="#aebdce" font-size="7">−'+compact(max)+'</text><line x1="'+spotX.toFixed(2)+'" y1="'+top+'" x2="'+spotX.toFixed(2)+'" y2="'+(base+barH)+'" stroke="#cbd5e1" stroke-opacity=".55" stroke-dasharray="2 3"/>'+bars+axis+'</svg></div>'+
    '<div class="gex-0dte-axis">Strike quy đổi SPYUSDT · xanh: dương · cam: âm · dải hiển thị ±'+(rangePct===0?'toàn bộ':rangePct+'%')+'</div>';
}
export function mountGex0dteCompare(field,{onApiResponse=null}={}){
  const section=document.createElement('section');
  section.className='gex-0dte-compare';
  section.innerHTML='<div class="gex-0dte-heading"><h3>GEX 0DTE · SPX chính / SPY đối chiếu</h3><label>Phạm vi<select class="gex-0dte-range"><option value="1">±1% · sát giá</option><option value="2">±2%</option><option value="5" selected>±5% · cấu trúc</option><option value="0">Toàn bộ</option></select></label></div><p class="gex-0dte-note">Hai phổ độc lập, cùng căn theo giá SPYUSDT tại thời điểm nguồn; SPX chia strike cho 10. SPY chỉ đối chiếu, không cộng vào SPX.</p><button type="button" class="gex-0dte-refresh">Cập nhật hai phổ 0DTE</button><small class="gex-0dte-status" role="status" aria-live="polite">Cập nhật thủ công · chưa có phổ tải trên thiết bị này.</small><strong class="gex-0dte-regime" role="status" aria-live="polite"></strong><div class="gex-0dte-grid"><article><strong>SPX · chế độ gamma chính</strong><div class="gex-0dte-spx gex-0dte-profile"></div></article><article><strong>SPY · phổ đối chiếu</strong><div class="gex-0dte-spy gex-0dte-profile"></div></article></div><small class="gex-0dte-foot">Mỗi biểu đồ tự chuẩn hóa chiều dài cột trong phạm vi phổ đó; không so sánh độ lớn tuyệt đối giữa hai ETF/chỉ số. Dữ liệu 0DTE SPY có thể phản ánh flow khác mô hình dealer SPX.</small>';
  const style=document.createElement('style');
  style.textContent='.gex-0dte-compare{margin:10px 0 14px;padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27}.gex-0dte-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.gex-0dte-compare h3{margin:0 0 5px;font-size:15px}.gex-0dte-heading label{display:flex;align-items:center;gap:4px;font-size:10px}.gex-0dte-range{max-width:110px;padding:4px;font-size:11px}.gex-0dte-note,.gex-0dte-foot{display:block;margin:5px 0 9px;color:#bac7d5;font-size:11px;line-height:1.45}.gex-0dte-refresh{width:100%;min-height:38px}.gex-0dte-status{display:block;min-height:18px;margin:5px 0 8px;white-space:pre-line;color:#ffe4a0}.gex-0dte-regime{display:block;margin:4px 0 8px;color:#a7f3d0;font-size:12px;line-height:1.5}.gex-0dte-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.gex-0dte-grid article{min-width:0;padding:7px;border:1px solid #35495e;border-radius:5px;background:#0b121c}.gex-0dte-grid article>strong{font-size:11px}.gex-0dte-profile{max-height:370px;overflow:auto;margin-top:5px}.gex-0dte-meta,.gex-0dte-axis{color:#aebdce;font-size:9px;line-height:1.4}.gex-0dte-plot{width:100%;overflow-x:auto}.gex-0dte-plot svg{display:block;width:100%;min-width:225px;max-width:360px}.gex-0dte-empty{padding:15px 3px;color:#94a3b8;font-size:10px;line-height:1.4}@media(max-width:620px){.gex-0dte-grid{grid-template-columns:1fr}.gex-0dte-profile{max-height:280px}}';
  section.append(style);
  field.insertBefore(section,field.children[1]??null);
  const button=section.querySelector('.gex-0dte-refresh'),status=section.querySelector('.gex-0dte-status');
  const panels={SPX:section.querySelector('.gex-0dte-spx'),SPY:section.querySelector('.gex-0dte-spy')};
  const regime=section.querySelector('.gex-0dte-regime'),rangeSelect=section.querySelector('.gex-0dte-range');
  let rangePct=5;try{const raw=globalThis.localStorage.getItem(CACHE_KEY+':range');if(raw!==null){const saved=Number(raw);if([0,1,2,5].includes(saved))rangePct=saved;}}catch{}rangeSelect.value=String(rangePct);
  let cached={};
  try{cached=JSON.parse(globalThis.localStorage.getItem(CACHE_KEY)||'{}');}catch{}
  function paintProfiles(){for(const symbol of ['SPX','SPY'])panels[symbol].innerHTML=drawPanel(cached[symbol]??null,rangePct);}
  paintProfiles();
  rangeSelect.addEventListener('change',()=>{const next=Number(rangeSelect.value);if(![0,1,2,5].includes(next))return;rangePct=next;try{globalThis.localStorage.setItem(CACHE_KEY+':range',String(next));}catch{}paintProfiles();});
  function paintRegime(){
    const series=cached.SPX,spot=series?.spot;
    if(!series||!Number.isFinite(spot)){regime.textContent='Chế độ gamma SPX: chờ dữ liệu spot SPX.';return;}
    let nearby=series.rows.filter(row=>Math.abs(row.strike/spot-1)<=0.005);
    if(!nearby.length)nearby=series.rows.slice().sort((a,b)=>Math.abs(a.strike-spot)-Math.abs(b.strike-spot)).slice(0,3);
    const net=nearby.reduce((sum,row)=>sum+row.net,0),gross=nearby.reduce((sum,row)=>sum+Math.abs(row.net),0);
    const state=gross===0||Math.abs(net)<=gross*0.1?'trung tính':net>0?'gamma dương':'gamma âm';
    const amount=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(Math.abs(net));
    const sign=net<0?'âm':'dương';
    regime.textContent='Chế độ chính · SPX 0DTE: '+state+' gần ATM (±0,5%) · net GEX '+sign+' '+amount+' USD';
    regime.title='Cộng net GEX các strike trong ±0,5% spot SPX; nếu không có strike trong vùng thì dùng 3 strike gần nhất. SPY không tham gia phép tính chế độ.';
  }
  paintRegime();
  async function update(){
    if(button.disabled)return;
    button.disabled=true;status.textContent='Đang lấy phổ SPX và SPY 0DTE… (2 lượt API)';
    try{
      const key=await loadPublicTradyticsKey();
      const responses=await Promise.allSettled(['SPX','SPY'].map(symbol=>fetch0dte(key,symbol,fetch,onApiResponse)));
      const next={...cached},messages=[];
      for(let i=0;i<responses.length;i++){
        const symbol=i===0?'SPX':'SPY',result=responses[i];
        if(result.status!=='fulfilled'){messages.push(symbol+': '+result.reason.message);continue;}
        try{
          const target=await fetchTargetReference(result.value.snapshotAt,fetch);
          next[symbol]=mapProfile(result.value,target);
          messages.push(symbol+' đã cập nhật');
        }catch(error){messages.push(symbol+': '+error.message);}
      }
      cached=next;paintProfiles();paintRegime();try{globalThis.localStorage.setItem(CACHE_KEY,JSON.stringify(cached));}catch{}
      const a=Date.parse(cached.SPX?.snapshotAt),b=Date.parse(cached.SPY?.snapshotAt);
      if(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)>120000)messages.push('Lưu ý: hai mốc nguồn lệch hơn 2 phút; đối chiếu thời điểm trước khi đọc chung.');
      status.textContent=messages.join(' · ')||'Chưa nhận được phổ mới.';
    }catch(error){status.textContent=error?.message??'Không cập nhật được phổ 0DTE.';}
    finally{button.disabled=false;}
  }
  button.addEventListener('click',()=>void update());
}
