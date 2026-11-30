import {createGexMarketSignals} from './gex-market-signals.mjs?v=20261130-gex-events1';
import {isGexRth,createSlGexRefresh} from './gex-sl-refresh.mjs?v=20261130-gex-events1';
import {TRADYTICS_CACHE_KEY,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,requireTradyticsScope,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto8';
export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show,context=()=>({}),getM5=null}){
  let snapshot=null,loading=false,nextCheck=0,message='',rangePct=3;
  const storage=globalThis.localStorage;
  try{const saved=Number(storage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  try{const raw=storage.getItem(TRADYTICS_CACHE_KEY);if(raw)snapshot=requireTradyticsScope(JSON.parse(raw));}catch{}
  const field=document.createElement('fieldset');field.innerHTML='<legend>GEX 5DTE · Tradytics</legend><strong id="gex-last-updated" style="display:block;font-size:13px;line-height:1.5;color:#ffe4a0" aria-live="polite"></strong><label>Phạm vi strike quanh giá SPX snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><button id="gex-tradytics-refresh" type="button">Kiểm tra bản mới</button><small><span style="color:#35e5b1">■ Call</span> · <span style="color:#ff6870">■ Put</span> · Độ dài cột là độ lớn GEX của từng loại quyền chọn; màu không xác định vị thế mua/bán của dealer.</small><small>Lịch New York (6 mốc TLADe + bổ sung 15:00): ASIA 18:01 hôm trước · EUROPE 03:15 · PRE-OPEN 08:00 · RTH OPEN 09:30 · OP. RANGE 10:30 · CHARM KICK 13:00 · CUỐI PHIÊN 15:00. Giờ VN mùa đông: 06:01 · 15:15 · 20:00 · 21:30 · 22:30 · 01:00 · 03:00 hôm sau; mùa hè sớm hơn 1 giờ. Tự bỏ ngày nghỉ Mỹ. Nguồn vẫn là Tradytics, GEX 5DTE; lịch này không sao chép dữ liệu TLADe. GitHub có thể chạy trễ. Web kiểm tra bản chung mỗi 5 phút, giữ ngày nguồn thật nếu chưa có snapshot mới.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · GEX 5DTE: đáo hạn trong 0–5 ngày tính từ phiên nguồn.</small>';
  panel.prepend(field);
  const connection=document.createElement('label');
  connection.textContent='Tự cập nhật RTH: phá SL / M5 vượt Call–Put Wall / giá lệch 0,5%; gộp trong 10 phút · cần mở web và token GitHub (Actions: Read and write, chỉ giữ trong tab này)';
  const credential=document.createElement('input');credential.type='password';credential.autocomplete='off';credential.placeholder='Token cho D-github-thanh';connection.append(credential);field.append(connection);
  const signals=createGexMarketSignals();let marketBusy=false,nextMarketCheck=0;
  const trigger=createSlGexRefresh({now:()=>context().now??Date.now(),token:()=>credential.value,notify:note=>paint(note)});
  globalThis.addEventListener('dvp:sl-break',e=>{void trigger(e.detail);});

  async function checkMarket(){
    if(document.hidden||!(credential.value??'').trim()||context().symbol!=='SPYUSDT'||marketBusy||Date.now()<nextMarketCheck)return;
    marketBusy=true;nextMarketCheck=Date.now()+30000;
    try{
      await trigger();
      const time=context().now??Date.now();
      // M5 data is independent of the chart timeframe and its zoom.
      if(!snapshot||!isGexRth(time))return;
      let candles=getM5?await getM5():null;
      if(!getM5)for(const host of ['https://fapi.binance.com','https://fapi1.binance.com']){
        try{
          const r=await fetch(host+'/fapi/v1/klines?symbol=SPYUSDT&interval=5m&limit=3',{cache:'no-store',signal:AbortSignal.timeout(10000)});
          if(!r.ok)continue;const rows=await r.json();if(Array.isArray(rows)&&rows.length){candles=rows;break;}
        }catch{}
      }
      if(!candles)return;
      const closed=candles.filter(r=>Number(r[6])+1<=time).at(-1);
      const events=signals({snapshot,closed:closed?{c:Number(closed[4]),time:Number(closed[6])+1}:null,price:Number(candles.at(-1)[4]),time});
      // Enqueue the full batch before dispatching, merging simultaneous reasons.
      await trigger(events);
    }finally{marketBusy=false;}
  }
  const button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status'),rangeSelect=document.getElementById('gex-tradytics-range');rangeSelect.value=String(rangePct);
  const displaySnapshot=()=>snapshot?{...snapshot,profile:selectTradyticsProfile(snapshot,rangePct),displayRangePct:rangePct}:null;
  rangeSelect.onchange=()=>{const next=Number(rangeSelect.value);if(![0,1,2,3,5].includes(next))return;rangePct=next;try{storage.setItem(TRADYTICS_RANGE_KEY,String(next));}catch{}paint();onDisplayChange();};
  const lastUpdated=field.querySelector('#gex-last-updated');
  const updatedFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function paintUpdated(){
    const time=Date.parse(snapshot?.snapshotAt);
    lastUpdated.textContent=Number.isFinite(time)?'Cập nhật GEX gần nhất: '+updatedFormat.format(time)+' (giờ Việt Nam)':'Cập nhật GEX gần nhất: Chưa có dữ liệu';
  }
  function paint(note){paintUpdated();if(note!==undefined)message=note;status.textContent=tradyticsStatus(displaySnapshot())+(message?' · '+message:'');}
  async function refresh(force=false){
    if(loading||(!force&&(document.hidden||Date.now()<nextCheck)))return;
    loading=true;nextCheck=Date.now()+300000;button.disabled=true;paint('Đang kiểm tra snapshot…');
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot());
      if(shouldReplaceTradytics(snapshot,next)){snapshot=next;try{const {profile,...persist}=snapshot;storage.setItem(TRADYTICS_CACHE_KEY,JSON.stringify(persist));}catch{}}
      paint('');onChange();
    }catch{paint('Chưa tải được bản mới; giữ snapshot 5DTE đã có.');}
    finally{loading=false;button.disabled=false;}
  }
  button.onclick=()=>{show();onDisplayChange();void refresh(true);};
  paint();void refresh();
  return {selection:()=>({enabled:true,snapshot:displaySnapshot()}),update:({refresh:check=true}={})=>{paint();if(check){void refresh();void checkMarket();}}};
}
