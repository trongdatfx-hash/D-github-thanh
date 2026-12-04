import {GEX_AUTO_KEY,GEX_AUTO_SLOT_KEY,browserRefreshDue,claimBrowserSlot} from './gex-auto-refresh.mjs?v=20261204-gex-mobile1';
import {GEX_API_USAGE_KEY,recordApiResponse,apiUsageText} from './gex-api-usage.mjs?v=20261202-auto2';
import {fetchDirectTradytics} from './gex-direct-refresh.mjs?v=20261204-gex-mobile1';
import {gexScheduleState} from './gex-schedule-status.mjs?v=20261202-auto2';
import {DEX_CACHE_KEY,validateDexSnapshot,fetchDexSnapshot,calibrateDexSnapshot} from './dex-tradytics.mjs?v=20261203-gex-sync1';
import {GEX_COLLECTION_CACHE_KEY,validateCollectionStatus,fetchCollectionStatus,collectionStatusLines} from './gex-collection-status.mjs?v=20261203-gex-sync1';
import {TRADYTICS_CACHE_KEY,TRADYTICS_GROUP_KEY,gexGroupLabel,gexCacheKey,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,requireTradyticsScope,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261203-gex-sync1';
export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show,context=()=>({}),getM5=null}){
  let snapshot=null,message='',rangePct=3,group='5dte',sourceLabel='Bản lưu trên thiết bị';
  let displayCache=null,displaySource=null,displayRange=null;
  let dexSnapshot=null,dexBusy=false,nextDexCheck=0,dexMessage='';
  let resumePending=false;
  try{const raw=globalThis.localStorage.getItem(DEX_CACHE_KEY);if(raw)dexSnapshot=validateDexSnapshot(JSON.parse(raw));}catch{}
  const loading=new Set(),nextChecks=new Map(),snapshots=new Map();
  const storage=globalThis.localStorage;
  let browserUsage=null;try{browserUsage=JSON.parse(storage.getItem(GEX_API_USAGE_KEY));}catch{}
  let collection=null,collectionError='',statusBusy=false,statusReady=false;
  try{const raw=storage.getItem(GEX_COLLECTION_CACHE_KEY);if(raw)collection=validateCollectionStatus(JSON.parse(raw));}catch{}
  try{const saved=Number(storage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  try{
    const setup=JSON.parse(storage.getItem('netflow-rth-lite:chart-setup:v1')||'null');
    const saved=storage.getItem(TRADYTICS_GROUP_KEY)??setup?.gex?.group;
    group='5dte';
  }catch{}
  for(const name of ['5dte'])try{const raw=storage.getItem(gexCacheKey(name));if(raw)snapshots.set(name,requireTradyticsScope(JSON.parse(raw),name));}catch{}
  snapshot=snapshots.get(group)??null;
  if(snapshot?.viewerOrigin==='direct')sourceLabel='Bản trực tiếp trên thiết bị · chưa đồng bộ GitHub';
  const field=document.createElement('fieldset');field.innerHTML='<legend id="gex-tradytics-legend">GEX · Tradytics</legend><label>Nhóm kỳ hạn GEX<select id="gex-tradytics-group"><option value="5dte">5DTE · đáo hạn trong 0–5 ngày</option></select></label><strong id="gex-api-usage" role="status" aria-live="polite" style="display:block;font-size:13px;line-height:1.5"></strong><strong id="gex-last-updated" style="display:block;font-size:13px;line-height:1.5;color:#ffe4a0" aria-live="polite"></strong><strong id="gex-plan-status" role="status" aria-live="polite" style="display:block;font-size:13px;line-height:1.5"></strong><small id="gex-collection-status" role="status" aria-live="polite" style="display:block;white-space:pre-line;padding:8px;border:1px solid #496178;border-radius:5px"></small><label>Phạm vi strike quanh giá SPX snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><label><input id="gex-auto-refresh" type="checkbox">Tự cập nhật dự phòng khi mở web (PC / điện thoại)</label><small id="gex-auto-status" role="status"></small><button id="gex-direct-refresh" type="button">Cập nhật GEX + DEX ngay</button><small id="gex-direct-status" role="status" aria-live="polite"></small><button id="gex-tradytics-refresh" type="button">Tải lại dữ liệu đã lưu</button><small><span style="color:#35e5b1">■ Call</span> · <span style="color:#ff6870">■ Put</span> · Độ dài cột là độ lớn GEX của từng loại quyền chọn; màu không xác định vị thế mua/bán của dealer.</small><small>GEX + DEX 5DTE theo giờ New York: 09:30–10:30 mỗi 5 phút; 11:00–15:30 mỗi 30 phút. Hiện mùa đông mở RTH 21:30 VN (giờ đầu 21:30–22:30); mùa hè mở 20:30 VN. Tự đổi DST, bỏ ngày nghỉ và dừng khi đóng cửa sớm. Tối đa 23 mốc / 46 lượt API mỗi phiên đủ; mỗi lần cập nhật GEX + DEX dùng 2 lượt. Ngoài RTH giữ bản gần nhất. GitHub kiểm tra mỗi 5 phút và có thể chạy trễ. Web tải bản đã lưu không tốn API Tradytics. Dự phòng hoạt động trên PC và điện thoại đang mở: gọi trực tiếp sau mốc 2 phút nếu chưa thấy máy chủ thực hiện. Các thiết bị dùng chung hạn mức; mỗi thiết bị dự phòng có thể dùng thêm 2 lượt ở mốc máy chủ bị trễ. Khi mở lại tab, web tự tải bản chung trước, không tốn API Tradytics. Đóng web thì chỉ còn lịch GitHub, có thể chạy trễ.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · 5DTE: 0–5 ngày từ phiên nguồn. GEX và DEX dùng chung nhóm 5DTE.</small>';
  panel.prepend(field);
  const dexStatus=document.createElement('small');dexStatus.id='dex-tradytics-status';field.append(dexStatus);
  async function refreshDex(force=false,shared=false){
    if(group!=='5dte'||dexBusy||(!force&&(document.hidden||Date.now()<nextDexCheck)))return;
    dexBusy=true;nextDexCheck=Date.now()+60000;
    try{
      const next=await calibrateDexSnapshot(await fetchDexSnapshot());
      if(shared||!dexSnapshot?.mapping||Date.parse(next.snapshotAt)>Date.parse(dexSnapshot.snapshotAt)){
        dexSnapshot=next;try{storage.setItem(DEX_CACHE_KEY,JSON.stringify(next));}catch{}
      }
      dexMessage='';onDisplayChange();
    }catch{nextDexCheck=Date.now()+15000;dexMessage='Chưa tải được DEX mới; giữ bản đã lưu.';}
    finally{dexBusy=false;paint();}
  }
  function paintDex(){
    if(group!=='5dte'){dexStatus.textContent='DEX: chọn 5DTE để xem phổ Delta.';return;}
    const dexCollection=collection?{...collection,...Object.fromEntries(['lastAttempt','lastScheduled','lastConditional','lastManual'].map(k=>[k,collection[k]?.groups?.dex5dte?collection[k]:undefined]))}:null;
    const receipt=collectionStatusLines(dexCollection,'dex5dte').filter(line=>!line.includes('chưa ghi nhận')).join('\n');
    const info=dexSnapshot?'DEX 5DTE · '+updatedFormat.format(new Date(dexSnapshot.snapshotAt))+' (VN) · Net '+new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0}).format(dexSnapshot.total)+' shares':'DEX 5DTE: đang chờ dữ liệu.';
    dexStatus.textContent=[info,'Xanh lam: Net Delta dương · Cam: âm. Cột DEX chuẩn hóa riêng với GEX; không phải CVD.',receipt,dexMessage].filter(Boolean).join('\n');
  }
  const button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status'),rangeSelect=document.getElementById('gex-tradytics-range');rangeSelect.value=String(rangePct);
  const displaySnapshot=()=>{
    if(snapshot!==displaySource||rangePct!==displayRange){displaySource=snapshot;displayRange=rangePct;displayCache=snapshot?{...snapshot,profile:selectTradyticsProfile(snapshot,rangePct),displayRangePct:rangePct}:null;}
    return displayCache;
  };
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
      const next=await fetchCollectionStatus();statusReady=true;
      const localManual=collection?.lastManual?.origin==='browser-direct'?collection.lastManual:null;
      const localScheduled=collection?.lastScheduled?.origin==='browser-auto'?collection.lastScheduled:null;
      if(!collection||Date.parse(next.updatedAt)>=Date.parse(collection.updatedAt))collection=next;
      if(collection&&next.apiUsage)collection={...collection,apiUsage:next.apiUsage};
      if(localManual&&(!collection.lastManual||Date.parse(localManual.finishedAt)>Date.parse(collection.lastManual.finishedAt)))collection={...collection,lastManual:localManual};
      if(localScheduled&&(!collection.lastScheduled||Date.parse(localScheduled.finishedAt)>Date.parse(collection.lastScheduled.finishedAt)))collection={...collection,lastScheduled:localScheduled};
      collectionError='';try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
    }catch{statusReady=true;collectionError='⚠ Chưa tải được trạng thái mới'+(collection?' · đang hiện kết quả đã lưu.':'.');}
    finally{statusBusy=false;paint();}
  }
  function paintCollection(){
    const usage=apiUsageText(collection?.apiUsage,browserUsage);const node=field.querySelector('#gex-api-usage');node.textContent=usage.text;node.title=usage.detail;
    collectionNode.textContent=[...collectionStatusLines(collection,group),...(collectionError?[collectionError]:[])].join('\n');
  }
  const updatedFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const planNode=field.querySelector('#gex-plan-status');
  function planStatus(){return gexScheduleState({now:context().now??Date.now(),collection,snapshot,group,statusError:Boolean(collectionError)});}
  function paintPlan(){const plan=planStatus();planNode.textContent=plan.text;planNode.title=plan.detail;if(planNode.style)planNode.style.color=plan.color;}
  function paintUpdated(){
    const time=Date.parse(snapshot?.snapshotAt);
    lastUpdated.textContent=Number.isFinite(time)?'Cập nhật GEX gần nhất: '+updatedFormat.format(time)+' (giờ Việt Nam)':'Cập nhật GEX gần nhất: Chưa có dữ liệu';
  }
  function paint(note){field.querySelector('#gex-tradytics-legend').textContent='GEX '+gexGroupLabel(group)+' · Tradytics';paintUpdated();paintPlan();paintCollection();paintDex();if(note!==undefined)message=note;status.textContent=(snapshot?tradyticsStatus(displaySnapshot()):'Đang chờ snapshot Tradytics '+gexGroupLabel(group)+'.')+' · '+sourceLabel+(message?' · '+message:'');}
  async function refresh(force=false,shared=false){
    const dexCheck=refreshDex(force,shared);
    const requested=group;
    if(loading.has(requested)||(!force&&(document.hidden||Date.now()<(nextChecks.get(requested)??0))))return;
    loading.add(requested);nextChecks.set(requested,Date.now()+60000);button.disabled=true;paint('Đang kiểm tra snapshot…');
    const collectionCheck=refreshCollection();
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot(fetch,requested));
      const current=snapshots.get(requested);
      // Once published, use the same calibration on every device, including
      // a PC that already obtained this source timestamp directly.
      if(shared||shouldReplaceTradytics(current,next)||!current?.mapping||(current.viewerOrigin==='direct'&&current.snapshotAt===next.snapshotAt)){
        snapshots.set(requested,{...next,viewerOrigin:'shared'});sourceLabel='Bản chung GitHub · '+next.revision;
        try{const {profile,...persist}=snapshots.get(requested);storage.setItem(gexCacheKey(requested),JSON.stringify(persist));}catch{}
      }
      if(group===requested){snapshot=snapshots.get(requested)??null;paint(shared?'Đã nạp bản chung; các thiết bị dùng cùng snapshot.':'');onDisplayChange();}
    }catch{nextChecks.set(requested,Date.now()+15000);if(group===requested)paint('Chưa tải được bản mới; giữ snapshot '+gexGroupLabel(group)+' đã có.');}
    finally{await Promise.allSettled([collectionCheck,dexCheck]);loading.delete(requested);button.disabled=loading.has(group);if(resumePending&&!document.hidden){resumePending=false;void checkExposure(true);}}
  }
  button.onclick=()=>{show();onDisplayChange();void refresh(true,true);};
  const directButton=field.querySelector('#gex-direct-refresh'),directStatus=field.querySelector('#gex-direct-status');
  let directBusy=false,lastDirectAttempt=-Infinity;
  async function runDirectRefresh(autoSlot=null){
    if(!autoSlot){show();onDisplayChange();}
    if(directBusy)return;
    if(Date.now()-lastDirectAttempt<30000){directStatus.textContent='Vừa gọi API; chờ 30 giây trước lần tiếp theo.';return;}
    directBusy=true;directButton.disabled=true;lastDirectAttempt=Date.now();
    const startedAt=new Date().toISOString();
    directStatus.textContent='Đang gọi Tradytics lấy GEX + DEX 5DTE…';
    try{
      const groups=await fetchDirectTradytics({currentGex:snapshot,currentDex:dexSnapshot,onApiResponse:response=>{browserUsage=recordApiResponse(browserUsage,response);try{storage.setItem(GEX_API_USAGE_KEY,JSON.stringify(browserUsage));}catch{}paintCollection();}});
      const gex=groups['5dte'],dex=groups.dex5dte;
      if(gex.outcome==='updated'&&(!snapshot?.mapping||shouldReplaceTradytics(snapshot,gex.snapshot))){
        snapshot={...gex.snapshot,viewerOrigin:'direct'};sourceLabel='Bản trực tiếp trên thiết bị · chưa đồng bộ GitHub';snapshots.set('5dte',snapshot);
        try{const {profile,...persist}=snapshot;storage.setItem(gexCacheKey('5dte'),JSON.stringify(persist));}catch{}
      }
      if(dex.outcome==='updated'&&(!dexSnapshot?.mapping||Date.parse(dex.snapshot.snapshotAt)>Date.parse(dexSnapshot.snapshotAt))){
        dexSnapshot=dex.snapshot;dexMessage='';try{storage.setItem(DEX_CACHE_KEY,JSON.stringify(dexSnapshot));}catch{}
      }
      const finishedAt=new Date().toISOString();
      const receiptGroups=Object.fromEntries(Object.entries(groups).map(([name,{snapshot:ignored,...result}])=>[name,{...result,apiCalled:true,checkedAt:finishedAt}]));
      const outcomes=Object.values(groups).map(g=>g.outcome);
      const outcome=outcomes.includes('error')?'error':outcomes.includes('updated')?'updated':'unchanged';
      const receipt={mode:autoSlot?'schedule':'manual',slot:autoSlot?.slot??'manual',...(autoSlot?{slotKey:autoSlot.slotKey}:{}),origin:autoSlot?'browser-auto':'browser-direct',startedAt,finishedAt,outcome,groups:receiptGroups};
      collection=validateCollectionStatus({version:1,...(collection??{}),updatedAt:finishedAt,lastAttempt:receipt,[autoSlot?'lastScheduled':'lastManual']:receipt});
      try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
      const label=(name,result)=>name+': '+({updated:'đã cập nhật',unchanged:'nguồn chưa có bản mới',error:result.error??'lỗi lấy dữ liệu'}[result.outcome]??result.outcome)+(result.sourceAt?' · nguồn '+updatedFormat.format(new Date(result.sourceAt))+' (VN)':'');
      directStatus.textContent=[label('GEX',gex),label('DEX',dex)].join('\n');
      if(autoSlot)collectionError='';onChange();paint('');
    }catch(error){
      directStatus.textContent=error?.message?.startsWith('Chưa tải được cấu hình')?error.message:'Chưa gọi được API Tradytics; giữ dữ liệu đã có.';
    }finally{directBusy=false;directButton.disabled=false;}
  };
  directButton.onclick=()=>runDirectRefresh();
  const autoToggle=field.querySelector('#gex-auto-refresh'),autoStatus=field.querySelector('#gex-auto-status');
  try{const saved=storage.getItem(GEX_AUTO_KEY);autoToggle.checked=saved!=='false';}catch{autoToggle.checked=false;}
  autoToggle.onchange=()=>{try{storage.setItem(GEX_AUTO_KEY,String(autoToggle.checked));}catch{}void autoRefresh();};
  async function autoRefresh(){
    if(!autoToggle.checked){autoStatus.textContent='Dự phòng web: TẮT.';return;}
    if(!globalThis.navigator?.locks?.request){autoStatus.textContent='Dự phòng web: trình duyệt chưa hỗ trợ khóa giữa các tab; vẫn dùng nút thủ công.';return;}
    if(document.hidden||directBusy||statusBusy||loading.size)return;
    let lastSlot;try{lastSlot=storage.getItem(GEX_AUTO_SLOT_KEY);const raw=storage.getItem(GEX_API_USAGE_KEY);if(raw)browserUsage=JSON.parse(raw);}catch{return;}
    const due=browserRefreshDue({now:context().now??Date.now(),collection,lastSlot,usage:[collection?.apiUsage,browserUsage],ready:statusReady});
    if(!due){autoStatus.textContent='Dự phòng web: đang theo dõi lịch RTH; không gọi thêm khi mốc đã được kiểm tra hoặc hạn mức còn dưới 2.';return;}
    await claimBrowserSlot(storage,due.slotKey,async()=>{
      if(directBusy)return;
      autoStatus.textContent='Đang tự cập nhật '+due.label+' vì chưa ghi nhận tác vụ máy chủ.';
      await runDirectRefresh(due);
      autoStatus.textContent='Đã tự kiểm tra '+due.label+' trên web; xem kết quả GEX / DEX bên dưới.';
    });
  }
  async function checkExposure(force=false){
    if(document.hidden)return;
    // Read the shared receipt/snapshot first. Starting both operations together
    // could pay for a slot whose server result is already being downloaded.
    await refresh(force);
    await autoRefresh();
  }
  function resumeExposure(){
    if(document.hidden)return;
    if(loading.size||dexBusy||statusBusy){resumePending=true;return;}
    void checkExposure(true);
  }
  // Mobile browsers pause intervals while locked, backgrounded, or in bfcache.
  document.addEventListener?.('visibilitychange',resumeExposure);
  for(const event of ['pageshow','focus','online'])globalThis.addEventListener?.(event,resumeExposure);
  const autoTimer=setInterval(()=>{void checkExposure();},15000);autoTimer?.unref?.();
  paint();void refresh();
  return {selection:()=>({enabled:true,group,snapshot:displaySnapshot(),dex:group==='5dte'?dexSnapshot:null,rangePct,planStatus:planStatus()}),update:({refresh:check=true}={})=>{paint();if(check){void refresh();}}};
}

