import {requestManualGex} from './gex-manual-refresh.mjs?v=20261201-manual1';
import {DEX_CACHE_KEY,validateDexSnapshot,fetchDexSnapshot,calibrateDexSnapshot} from './dex-tradytics.mjs?v=20261201-dex1';
import {GEX_COLLECTION_CACHE_KEY,validateCollectionStatus,fetchCollectionStatus,collectionStatusLines} from './gex-collection-status.mjs?v=20261201-rth15';
import {createGexMarketSignals} from './gex-market-signals.mjs?v=20261130-gex-events1';
import {isGexRth,createSlGexRefresh} from './gex-sl-refresh.mjs?v=20261130-gex-events1';
import {TRADYTICS_CACHE_KEY,TRADYTICS_GROUP_KEY,gexGroupLabel,gexCacheKey,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,requireTradyticsScope,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-eow1';
export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show,context=()=>({}),getM5=null}){
  let snapshot=null,message='',rangePct=3,group='5dte';
  let dexSnapshot=null,dexBusy=false,nextDexCheck=0,dexMessage='';
  try{const raw=globalThis.localStorage.getItem(DEX_CACHE_KEY);if(raw)dexSnapshot=validateDexSnapshot(JSON.parse(raw));}catch{}
  const loading=new Set(),nextChecks=new Map(),snapshots=new Map();
  const storage=globalThis.localStorage;
  let collection=null,collectionError='',statusBusy=false;
  try{const raw=storage.getItem(GEX_COLLECTION_CACHE_KEY);if(raw)collection=validateCollectionStatus(JSON.parse(raw));}catch{}
  try{const saved=Number(storage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  try{
    const setup=JSON.parse(storage.getItem('netflow-rth-lite:chart-setup:v1')||'null');
    const saved=storage.getItem(TRADYTICS_GROUP_KEY)??setup?.gex?.group;
    group='5dte';
  }catch{}
  for(const name of ['5dte'])try{const raw=storage.getItem(gexCacheKey(name));if(raw)snapshots.set(name,requireTradyticsScope(JSON.parse(raw),name));}catch{}
  snapshot=snapshots.get(group)??null;
  const field=document.createElement('fieldset');field.innerHTML='<legend id="gex-tradytics-legend">GEX · Tradytics</legend><label>Nhóm kỳ hạn GEX<select id="gex-tradytics-group"><option value="5dte">5DTE · đáo hạn trong 0–5 ngày</option></select></label><strong id="gex-last-updated" style="display:block;font-size:13px;line-height:1.5;color:#ffe4a0" aria-live="polite"></strong><small id="gex-collection-status" role="status" aria-live="polite" style="display:block;white-space:pre-line;padding:8px;border:1px solid #496178;border-radius:5px"></small><label>Phạm vi strike quanh giá SPX snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><button id="gex-manual-api" type="button">Gọi API GEX + DEX ngay</button><small id="gex-manual-api-status" role="status" aria-live="polite"></small><button id="gex-tradytics-refresh" type="button">Tải lại dữ liệu đã lưu</button><small><span style="color:#35e5b1">■ Call</span> · <span style="color:#ff6870">■ Put</span> · Độ dài cột là độ lớn GEX của từng loại quyền chọn; màu không xác định vị thế mua/bán của dealer.</small><small>GEX + DEX 5DTE: mỗi 15 phút từ RTH mở cửa đến 23:30 giờ Việt Nam (mùa đông 21:30–23:30; mùa hè 20:30–23:30). Giữ các mốc ASIA 18:01 ET hôm trước, EUROPE 03:15, PRE-OPEN 08:00, CHARM 13:00 và CUỐI PHIÊN 15:00 ET. Kiểm tra lịch mỗi 5 phút; không gọi lại mốc đã thu thập. GitHub có thể chạy trễ. Web lấy bản chung mỗi 5 phút. Đã dừng thu thập EOW.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · 5DTE: 0–5 ngày từ phiên nguồn. GEX và DEX dùng chung nhóm 5DTE.</small>';
  panel.prepend(field);
  const dexStatus=document.createElement('small');dexStatus.id='dex-tradytics-status';field.append(dexStatus);
  async function refreshDex(force=false){
    if(group!=='5dte'||dexBusy||(!force&&(document.hidden||Date.now()<nextDexCheck)))return;
    dexBusy=true;nextDexCheck=Date.now()+300000;
    try{
      const next=await calibrateDexSnapshot(await fetchDexSnapshot());
      if(!dexSnapshot?.mapping||Date.parse(next.snapshotAt)>Date.parse(dexSnapshot.snapshotAt)){
        dexSnapshot=next;try{storage.setItem(DEX_CACHE_KEY,JSON.stringify(next));}catch{}
      }
      dexMessage='';onDisplayChange();
    }catch{dexMessage='Chưa tải được DEX mới; giữ bản đã lưu.';}
    finally{dexBusy=false;paint();}
  }
  function paintDex(){
    if(group!=='5dte'){dexStatus.textContent='DEX: chọn 5DTE để xem phổ Delta.';return;}
    const dexCollection=collection?{...collection,...Object.fromEntries(['lastAttempt','lastScheduled','lastConditional','lastManual'].map(k=>[k,collection[k]?.groups?.dex5dte?collection[k]:undefined]))}:null;
    const receipt=collectionStatusLines(dexCollection,'dex5dte').filter(line=>!line.includes('chưa ghi nhận')).join('\n');
    const info=dexSnapshot?'DEX 5DTE · '+updatedFormat.format(new Date(dexSnapshot.snapshotAt))+' (VN) · Net '+new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0}).format(dexSnapshot.total)+' shares':'DEX 5DTE: đang chờ dữ liệu.';
    dexStatus.textContent=[info,'Xanh lam: Net Delta dương · Cam: âm. Cột DEX chuẩn hóa riêng với GEX; không phải CVD.',receipt,dexMessage].filter(Boolean).join('\n');
  }
  const connection=document.createElement('label');
  connection.textContent='Kết nối GitHub để gọi API thủ công / tự cập nhật RTH (Actions: Read and write; token chỉ giữ trong tab này)';
  const credential=document.createElement('input');credential.type='password';credential.autocomplete='off';credential.placeholder='Token cho D-github-thanh';credential.oninput=()=>paint();connection.append(credential);field.append(connection);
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
  const groupSelect=field.querySelector('#gex-tradytics-group');groupSelect.value=group;
  groupSelect.onchange=()=>{
    if(groupSelect.value!=='5dte')return;
    group=groupSelect.value;snapshot=snapshots.get(group)??null;message='';
    try{storage.setItem(TRADYTICS_GROUP_KEY,group);}catch{}
    button.disabled=loading.has(group);paint();onDisplayChange();void refresh(true);
  };
  const lastUpdated=field.querySelector('#gex-last-updated'),collectionNode=field.querySelector('#gex-collection-status');
  async function refreshCollection(){
    if(statusBusy)return;statusBusy=true;
    try{
      const next=await fetchCollectionStatus();
      if(!collection||Date.parse(next.updatedAt)>=Date.parse(collection.updatedAt))collection=next;
      collectionError='';try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
    }catch{collectionError='⚠ Chưa tải được trạng thái mới'+(collection?' · đang hiện kết quả đã lưu.':'.');}
    finally{statusBusy=false;paint();}
  }
  function paintCollection(){
    collectionNode.textContent=[...collectionStatusLines(collection,group),...(collectionError?[collectionError]:[]),!(credential.value??'').trim()?'Điều kiện trong tab này: chưa kết nối GitHub.':isGexRth(context().now??Date.now())?'Điều kiện trong tab này: đã nhập token · chờ tín hiệu RTH.':'Điều kiện trong tab này: ngoài RTH.'].join('\n');
  }
  const updatedFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function paintUpdated(){
    const time=Date.parse(snapshot?.snapshotAt);
    lastUpdated.textContent=Number.isFinite(time)?'Cập nhật GEX gần nhất: '+updatedFormat.format(time)+' (giờ Việt Nam)':'Cập nhật GEX gần nhất: Chưa có dữ liệu';
  }
  function paint(note){field.querySelector('#gex-tradytics-legend').textContent='GEX '+gexGroupLabel(group)+' · Tradytics';paintUpdated();paintCollection();paintDex();if(note!==undefined)message=note;status.textContent=(snapshot?tradyticsStatus(displaySnapshot()):'Đang chờ snapshot Tradytics '+gexGroupLabel(group)+'.')+(message?' · '+message:'');}
  async function refresh(force=false){
    void refreshDex(force);
    const requested=group;
    if(loading.has(requested)||(!force&&(document.hidden||Date.now()<(nextChecks.get(requested)??0))))return;
    loading.add(requested);nextChecks.set(requested,Date.now()+300000);button.disabled=true;paint('Đang kiểm tra snapshot…');
    const collectionCheck=refreshCollection();
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot(fetch,requested));
      if(shouldReplaceTradytics(snapshots.get(requested),next)){
        snapshots.set(requested,next);
        try{const {profile,...persist}=next;storage.setItem(gexCacheKey(requested),JSON.stringify(persist));}catch{}
      }
      if(group===requested){snapshot=snapshots.get(requested)??null;paint('');onChange();}
    }catch{if(group===requested)paint('Chưa tải được bản mới; giữ snapshot '+gexGroupLabel(group)+' đã có.');}
    finally{await collectionCheck;loading.delete(requested);button.disabled=loading.has(group);}
  }
  button.onclick=()=>{show();onDisplayChange();void refresh(true);};
  const manualButton=field.querySelector('#gex-manual-api'),manualStatus=field.querySelector('#gex-manual-api-status');
  let manualBusy=false,lastManualRequest=-Infinity;
  manualButton.onclick=async()=>{
    show();onDisplayChange();
    if(manualBusy)return;
    if(!(credential.value??'').trim()){
      manualStatus.textContent='Nhập token GitHub bên dưới (Actions: Read and write) để yêu cầu hệ thống gọi Tradytics. Khóa Tradytics giữ tại GitHub.';
      credential.focus?.();return;
    }
    if(Date.now()-lastManualRequest<30000){manualStatus.textContent='Vừa gửi yêu cầu; chờ ít nhất 30 giây trước lần tiếp theo.';return;}
    manualBusy=true;manualButton.disabled=true;lastManualRequest=Date.now();
    const messages={
      sending:'Đang gửi yêu cầu gọi API Tradytics…',
      queued:'GitHub đã nhận yêu cầu · đang chờ lấy GEX + DEX. Có thể mất vài phút; chưa xác nhận có dữ liệu mới.',
      updated:'Đã lấy được GEX mới · đang tải về biểu đồ.',
      unchanged:'Đã gọi API thành công · Tradytics chưa có GEX mới hơn.',
      waiting:'Đã gọi API · đang chờ snapshot hợp lệ của phiên hiện tại.',
      error:'Lấy dữ liệu thất bại hoặc chỉ thành công một phần · giữ các bản hợp lệ đã có.',
      timeout:'Chưa xác nhận kết quả sau 5 phút. Tác vụ có thể còn chạy; dùng “Tải lại dữ liệu đã lưu” để kiểm tra.',
      'network-error':'Chưa gửi được yêu cầu · kiểm tra kết nối mạng.',
      'missing-token':'Cần nhập token GitHub để gọi API.',
      'dispatch-error':'GitHub từ chối yêu cầu.'
    };
    try{
      const result=await requestManualGex({
        token:credential.value,
        readStatus:key=>fetchCollectionStatus((url,options)=>fetch(url,{...options,headers:{...options?.headers,...(new URL(url,location.href).hostname==='api.github.com'?{Authorization:'Bearer '+key}:{})}})),
        onState:(state,detail)=>{manualStatus.textContent=(messages[state]??'Đang kiểm tra kết quả…')+(state==='dispatch-error'?' HTTP '+detail+' · kiểm tra token và quyền Actions.':'');}
      });
      if(result.receipt){
        collection=validateCollectionStatus({version:1,...(collection??{}),updatedAt:result.receipt.finishedAt,lastManual:result.receipt});
        try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
        await refresh(true);
        const source=result.receipt.groups?.['5dte']?.sourceAt;
        if(source)manualStatus.textContent+=' Giờ nguồn GEX: '+updatedFormat.format(new Date(source))+' (VN).';
        const dexOutcome=result.receipt.groups?.dex5dte?.outcome;
        if(dexOutcome)manualStatus.textContent+=' DEX: '+({updated:'đã cập nhật',unchanged:'chưa có bản mới',waiting:'đang chờ',error:'lỗi lấy dữ liệu'}[dexOutcome]??dexOutcome)+'.';
      }
    }finally{manualBusy=false;manualButton.disabled=false;paint();}
  };
  paint();void refresh();
  return {selection:()=>({enabled:true,group,snapshot:displaySnapshot(),dex:group==='5dte'?dexSnapshot:null,rangePct}),update:({refresh:check=true}={})=>{paint();if(check){void refresh();void checkMarket();}}};
}

