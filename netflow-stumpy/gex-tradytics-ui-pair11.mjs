import {GEX_API_USAGE_KEY,recordApiResponse,apiUsageText} from './gex-api-usage.mjs?v=20261202-auto2';
import {fetchDirectTradytics} from './gex-direct-refresh.mjs?v=20261218-spy-nullspot2';
import {mountGex0dteCompare} from './gex-0dte-compare-pair11.mjs?v=20261219-spx-0dte-pair11';
import {GEX_PLAN_GRACE_MS,gexScheduleState} from './gex-schedule-status.mjs?v=20261214-staged-rth-cadence1';
import {DEX_CACHE_KEY,dexCacheKey,validateDexSnapshot,fetchDexSnapshot,calibrateDexSnapshot} from './dex-tradytics.mjs?v=20261218-spy-nullspot2';
import {GEX_COLLECTION_CACHE_KEY,validateCollectionStatus,fetchCollectionStatus,collectionStatusLines} from './gex-collection-status.mjs?v=20261218-spy-nullspot2';
import {TRADYTICS_GROUP_KEY,TRADYTICS_SOURCE_KEY,tradyticsSource,gexGroupLabel,gexCacheKey,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,requireTradyticsScope,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261218-spy-nullspot2';
import {saveGexDeviceSnapshot,saveDexDeviceSnapshot,loadGexDeviceSnapshot,loadDexDeviceSnapshot} from './gex-device-save.mjs?v=20261218-spy-nullspot2';
export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show,context=()=>({}),getM5=null,pairedOnly=false}){
  let snapshot=null,message='',rangePct=3,group='5dte',sourceLabel='Bản lưu trên thiết bị';
  const storage=globalThis.localStorage;let symbol='SPX';
  try{const setup=JSON.parse(storage.getItem('netflow-rth-lite:chart-setup:v1')||'null');symbol=tradyticsSource(storage.getItem(TRADYTICS_SOURCE_KEY)??setup?.gex?.source);}catch{}
  let displayCache=null,displaySource=null,displayRange=null;
  let dexSnapshot=null,dexBusy=false,nextDexCheck=0,dexMessage='';
  let resumePending=false,gexSaveMessage='',dexSaveMessage='',gexSaveBusy=false,dexSaveBusy=false;
  try{const raw=storage.getItem(dexCacheKey(symbol));if(raw)dexSnapshot=validateDexSnapshot(JSON.parse(raw));}catch{}
  const loading=new Set(),nextChecks=new Map(),snapshots=new Map(),gexId=(name,source=symbol)=>source+':'+name;
  const AUTO_DIRECT_FALLBACK_KEY='netflow:gex:auto-direct-fallback:v1';
  let autoFallbackSlot='';try{autoFallbackSlot=storage.getItem(AUTO_DIRECT_FALLBACK_KEY)??'';}catch{}
  let browserUsage=null;try{browserUsage=JSON.parse(storage.getItem(GEX_API_USAGE_KEY));}catch{}
  let collection=null,collectionError='',statusBusy=false;
  try{const raw=storage.getItem(GEX_COLLECTION_CACHE_KEY);if(raw)collection=validateCollectionStatus(JSON.parse(raw));}catch{}
  try{const saved=Number(storage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  try{
    const setup=JSON.parse(storage.getItem('netflow-rth-lite:chart-setup:v1')||'null');
    const saved=storage.getItem(TRADYTICS_GROUP_KEY)??setup?.gex?.group;
    group='5dte';
  }catch{}
  for(const name of ['5dte'])try{const raw=storage.getItem(gexCacheKey(name,symbol));if(raw)snapshots.set(gexId(name),requireTradyticsScope(JSON.parse(raw),name,symbol));}catch{}
  snapshot=snapshots.get(gexId(group))??null;
  if(snapshot?.viewerOrigin==='direct')sourceLabel='Bản trực tiếp trên thiết bị · chưa đồng bộ GitHub';
  const field=document.createElement('fieldset');field.innerHTML='<legend id="gex-tradytics-legend">GEX · Tradytics</legend><label>Nguồn dữ liệu<select id="gex-tradytics-source"><option value="SPX">SPX · chỉ số</option><option value="SPY">SPY · ETF</option></select></label><label>Nhóm kỳ hạn GEX<select id="gex-tradytics-group"><option value="5dte">5DTE · đáo hạn trong 0–5 ngày</option></select></label><strong id="gex-api-usage" role="status" aria-live="polite" style="display:block;font-size:13px;line-height:1.5"></strong><strong id="gex-last-updated" style="display:block;font-size:13px;line-height:1.5;color:#ffe4a0" aria-live="polite"></strong><strong id="gex-plan-status" role="status" aria-live="polite" style="display:block;font-size:13px;line-height:1.5"></strong><small id="gex-collection-status" role="status" aria-live="polite" style="display:block;white-space:pre-line;padding:8px;border:1px solid #496178;border-radius:5px"></small><label>Phạm vi strike quanh giá nguồn snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><div class="gex-device-save-row" role="group" aria-label="Lưu GEX và DEX trên thiết bị" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px"><div><button id="gex-device-save" type="button" style="width:100%;min-height:44px">LƯU GEX</button><small id="gex-device-save-status" role="status" aria-live="polite"></small></div><div><button id="dex-device-save" type="button" style="width:100%;min-height:44px">LƯU DEX</button><small id="dex-device-save-status" role="status" aria-live="polite"></small></div></div><button id="gex-direct-refresh" type="button">Cập nhật GEX + DEX ngay</button><small id="gex-direct-status" role="status" aria-live="polite"></small><button id="gex-tradytics-refresh" type="button">Nạp dữ liệu đã lưu trên thiết bị</button><small><span style="color:#35e5b1">■ Call</span> · <span style="color:#ff6870">■ Put</span> · Độ dài cột là độ lớn GEX của từng loại quyền chọn; màu không xác định vị thế mua/bán của dealer.</small><small>SPX tự cập nhật GEX + DEX 5DTE theo giờ New York: lần đầu 1 phút sau RTH mở cửa; sau đó 12 lần cách 5 phút, 6 lần cách 10 phút, rồi 3 lần cách 20 phút và dừng. SPY ETF được gọi trực tiếp khi chọn nguồn hoặc nhấn cập nhật, không chạy lịch nền để giữ hạn mức API. Hiện mùa đông mở RTH 21:30 VN; mùa hè mở 20:30 VN. Tự đổi DST, bỏ ngày nghỉ và dừng khi đóng cửa sớm. 21 mốc / 42 lượt API mỗi phiên. Nếu sau mốc lịch không có GEX/DEX mới, khi trang đang mở sẽ tự gọi nút cập nhật thêm tối đa 1 lần/mốc; nếu chưa thấy kết quả lịch, chờ tối đa 10 phút. Mỗi lần dùng 2 lượt API và chỉ tự gọi khi bộ đếm xác nhận còn ít nhất 2 lượt; hạn mức dùng chung 50 lượt/ngày. Ngoài RTH giữ bản gần nhất. Đóng web thì chỉ còn lịch GitHub, có thể chạy trễ. Dữ liệu lưu trên thiết bị này; máy khác cần lưu riêng. Tải bản chung chỉ đổi dữ liệu đang xem, không ghi đè bản lưu cục bộ.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · 5DTE: 0–5 ngày từ phiên nguồn. GEX và DEX dùng chung nhóm 5DTE.</small>';
  mountGex0dteCompare(field,pairedOnly?{}:{onApiResponse:response=>{browserUsage=recordApiResponse(browserUsage,response);try{storage.setItem(GEX_API_USAGE_KEY,JSON.stringify(browserUsage));}catch{}paintCollection();}});
  panel.prepend(field);
  if(pairedOnly){
    const legend=field.querySelector('#gex-tradytics-legend'),comparison=field.querySelector('.gex-0dte-compare');
    field.replaceChildren(legend,comparison);legend.textContent='Nguồn chính · SPX 0DTE + SPY 5DTE';
    return {selection:()=>({enabled:true,group:'0dte+5dte',symbol:'SPX',snapshot:null,planStatus:null}),update:()=>{},saveSetup:()=>({source:'TRADYTICS',symbol:'SPX',group:'0dte+5dte'})};
  }
  const dexStatus=document.createElement('small');dexStatus.id='dex-tradytics-status';field.append(dexStatus);
  async function refreshDex(force=false,shared=false){
    if(symbol!=='SPX'||group!=='5dte'||dexBusy||(!force&&(document.hidden||Date.now()<nextDexCheck)))return;
    dexBusy=true;nextDexCheck=Date.now()+60000;
    try{
      const next=await calibrateDexSnapshot(await fetchDexSnapshot(fetch,symbol));
      if(shared||!dexSnapshot||Date.parse(next.snapshotAt)>Date.parse(dexSnapshot.snapshotAt)){
        dexSnapshot=next;dexSaveMessage='';
      }
      dexMessage='';onDisplayChange();
    }catch{nextDexCheck=Date.now()+15000;dexMessage='Chưa tải được DEX mới; giữ bản đã lưu.';}
    finally{dexBusy=false;paint();}
  }
  function paintDex(){
    if(group!=='5dte'){dexStatus.textContent='DEX: chọn 5DTE để xem phổ Delta.';return;}
    const dexCollection=collection?{...collection,...Object.fromEntries(['lastAttempt','lastScheduled','lastConditional','lastManual'].map(k=>[k,collection[k]?.groups?.dex5dte?collection[k]:undefined]))}:null;
    const receipt=symbol==='SPX'?collectionStatusLines(dexCollection,'dex5dte').filter(line=>!line.includes('chưa ghi nhận')).join('\n'):'';
    const info=dexSnapshot?'DEX '+dexSnapshot.symbol+' 5DTE · '+updatedFormat.format(new Date(dexSnapshot.snapshotAt))+' (VN) · Net '+new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0}).format(dexSnapshot.total)+' shares':'DEX 5DTE: đang chờ dữ liệu.';
    dexStatus.textContent=[info,'Xanh lam: Net Delta dương · Cam: âm. Cột DEX chuẩn hóa riêng với GEX; không phải CVD.',receipt,dexMessage].filter(Boolean).join('\n');
  }
  const button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status'),rangeSelect=document.getElementById('gex-tradytics-range');rangeSelect.value=String(rangePct);
  const displaySnapshot=()=>{
    if(snapshot!==displaySource||rangePct!==displayRange){displaySource=snapshot;displayRange=rangePct;displayCache=snapshot?{...snapshot,profile:selectTradyticsProfile(snapshot,rangePct),displayRangePct:rangePct}:null;}
    return displayCache;
  };
  rangeSelect.onchange=()=>{const next=Number(rangeSelect.value);if(![0,1,2,3,5].includes(next))return;rangePct=next;try{storage.setItem(TRADYTICS_RANGE_KEY,String(next));}catch{}paint();onDisplayChange();};
  const sourceSelect=field.querySelector('#gex-tradytics-source');sourceSelect.value=symbol;
  const groupSelect=field.querySelector('#gex-tradytics-group');groupSelect.value=group;
  sourceSelect.onchange=async()=>{const nextSource=tradyticsSource(sourceSelect.value);if(nextSource===symbol)return;symbol=nextSource;try{storage.setItem(TRADYTICS_SOURCE_KEY,symbol);}catch{}snapshot=snapshots.get(gexId(group,symbol))??null;try{const raw=storage.getItem(dexCacheKey(symbol));dexSnapshot=raw?validateDexSnapshot(JSON.parse(raw)):null;}catch{dexSnapshot=null;}const [savedGex,savedDex]=await Promise.all([loadGexDeviceSnapshot(storage,globalThis.indexedDB,symbol),loadDexDeviceSnapshot(storage,globalThis.indexedDB,symbol)]);if(savedGex){snapshots.set(gexId('5dte',symbol),savedGex);snapshot=savedGex;}if(savedDex)dexSnapshot=savedDex;sourceLabel=snapshot?'Bản lưu trên thiết bị · '+symbol:'Tradytics · '+symbol;message=symbol==='SPY'?'SPY ETF · cập nhật trực tiếp theo yêu cầu, không dùng lịch nền SPX.':'Đang nạp snapshot SPX đã xuất bản.';paint();onDisplayChange();if(symbol==='SPX')void refresh(true);else void runDirectRefresh();};
  groupSelect.onchange=()=>{
    if(groupSelect.value!=='5dte')return;
    group=groupSelect.value;snapshot=snapshots.get(gexId(group))??null;message='';
    try{storage.setItem(TRADYTICS_GROUP_KEY,group);}catch{}
    button.disabled=loading.has(group);paint();onDisplayChange();void refresh(true);
  };
  const lastUpdated=field.querySelector('#gex-last-updated'),collectionNode=field.querySelector('#gex-collection-status');
  async function refreshCollection(){
    if(statusBusy)return;statusBusy=true;
    try{
      const next=await fetchCollectionStatus();
      const localManual=collection?.lastManual?.origin==='browser-direct'?collection.lastManual:null;
      const localScheduled=collection?.lastScheduled?.origin==='browser-auto'?collection.lastScheduled:null;
      if(!collection||Date.parse(next.updatedAt)>=Date.parse(collection.updatedAt))collection=next;
      if(collection&&next.apiUsage)collection={...collection,apiUsage:next.apiUsage};
      if(localManual&&(!collection.lastManual||Date.parse(localManual.finishedAt)>Date.parse(collection.lastManual.finishedAt)))collection={...collection,lastManual:localManual};
      if(localScheduled&&(!collection.lastScheduled||Date.parse(localScheduled.finishedAt)>Date.parse(collection.lastScheduled.finishedAt)))collection={...collection,lastScheduled:localScheduled};
      collectionError='';try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
    }catch{collectionError='⚠ Chưa tải được trạng thái mới'+(collection?' · đang hiện kết quả đã lưu.':'.');}
    finally{statusBusy=false;paint();}
  }
  function paintCollection(){
    const usage=apiUsageText(collection?.apiUsage,browserUsage);const node=field.querySelector('#gex-api-usage');node.textContent=usage.text;node.title=usage.detail;
    collectionNode.textContent=symbol==='SPX'?[...collectionStatusLines(collection,group),...(collectionError?[collectionError]:[])].join('\n'):'Lịch GitHub hiện thu thập SPX; SPY được gọi trực tiếp khi đổi nguồn hoặc nhấn cập nhật.';
  }
  const updatedFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const planNode=field.querySelector('#gex-plan-status');
  function planStatus(){if(symbol==='SPY')return {text:'SPY ETF · cập nhật bằng API khi chọn nguồn hoặc bấm Cập nhật GEX + DEX; lịch nền vẫn dành cho SPX.',detail:'Không tự gọi SPY theo lịch để tránh vượt hạn mức API.',color:'#9be9ff'};return gexScheduleState({now:context().now??Date.now(),collection,snapshot,group,statusError:Boolean(collectionError)});}
  function paintPlan(){const plan=planStatus();planNode.textContent=plan.text;planNode.title=plan.detail;if(planNode.style)planNode.style.color=plan.color;}
  function paintUpdated(){
    const time=Date.parse(snapshot?.snapshotAt);
    lastUpdated.textContent=Number.isFinite(time)?'Cập nhật GEX gần nhất: '+updatedFormat.format(time)+' (giờ Việt Nam)':'Cập nhật GEX gần nhất: Chưa có dữ liệu';
  }
  const gexSaveButton=field.querySelector('#gex-device-save'),gexSaveStatus=field.querySelector('#gex-device-save-status');
  const dexSaveButton=field.querySelector('#dex-device-save'),dexSaveStatus=field.querySelector('#dex-device-save-status');
  function paintSaveStatus(){gexSaveButton.disabled=!snapshot||gexSaveBusy;dexSaveButton.disabled=!dexSnapshot||dexSaveBusy;gexSaveStatus.textContent=gexSaveMessage;dexSaveStatus.textContent=dexSaveMessage;}
  gexSaveButton.onclick=async()=>{if(gexSaveBusy)return;gexSaveBusy=true;gexSaveMessage='Đang lưu GEX…';paintSaveStatus();try{const result=await saveGexDeviceSnapshot(storage,snapshot);gexSaveMessage=result.ok?'Đã lưu GEX trên thiết bị này.':result.message;}catch{gexSaveMessage='Không lưu được GEX trên thiết bị này.';}finally{gexSaveBusy=false;paintSaveStatus();}};
  dexSaveButton.onclick=async()=>{if(dexSaveBusy)return;dexSaveBusy=true;dexSaveMessage='Đang lưu DEX…';paintSaveStatus();try{const result=await saveDexDeviceSnapshot(storage,dexSnapshot);dexSaveMessage=result.ok?'Đã lưu DEX trên thiết bị này.':result.message;}catch{dexSaveMessage='Không lưu được DEX trên thiết bị này.';}finally{dexSaveBusy=false;paintSaveStatus();}};
  function paint(note){field.querySelector('#gex-tradytics-legend').textContent='GEX '+gexGroupLabel(group)+' · Tradytics '+symbol;paintUpdated();paintPlan();paintCollection();paintDex();paintSaveStatus();if(note!==undefined)message=note;status.textContent=(snapshot?tradyticsStatus(displaySnapshot()):'Đang chờ snapshot Tradytics '+symbol+' '+gexGroupLabel(group)+'.')+' · '+sourceLabel+(message?' · '+message:'');}
  async function refresh(force=false,shared=false){
    if(symbol==='SPY'){paint('SPY ETF được cập nhật bằng nút Cập nhật GEX + DEX.');return;}
    const dexCheck=refreshDex(force,shared);
    const requested=group;
    if(loading.has(requested)||(!force&&(document.hidden||Date.now()<(nextChecks.get(requested)??0))))return;
    loading.add(requested);nextChecks.set(requested,Date.now()+60000);button.disabled=true;paint('Đang kiểm tra snapshot…');
    const collectionCheck=refreshCollection();
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot(fetch,requested,symbol));
      const current=snapshots.get(gexId(requested));
      // Once published, use the same calibration on every device, including
      // a PC that already obtained this source timestamp directly.
      if(shared||!current||shouldReplaceTradytics(current,next)){
        snapshots.set(gexId(requested),{...next,viewerOrigin:'shared'});sourceLabel='Bản chung GitHub · '+next.revision;gexSaveMessage='';
      }
      if(group===requested){snapshot=snapshots.get(gexId(requested))??null;paint(shared?'Đã nạp bản chung; các thiết bị dùng cùng snapshot.':'');onDisplayChange();}
    }catch{nextChecks.set(requested,Date.now()+15000);if(group===requested)paint('Chưa tải được bản mới; giữ snapshot '+gexGroupLabel(group)+' đã có.');}
    finally{await Promise.allSettled([collectionCheck,dexCheck]);loading.delete(requested);button.disabled=loading.has(group);if(resumePending&&!document.hidden){resumePending=false;void checkExposure(true);}}
  }
  let deviceLoadBusy=false;
  button.onclick=async()=>{
    if(deviceLoadBusy)return;
    deviceLoadBusy=true;button.disabled=true;show();paint('Đang đọc GEX/DEX đã lưu trên thiết bị…');
    try{
      const [savedGex,savedDex]=await Promise.all([
        loadGexDeviceSnapshot(storage,globalThis.indexedDB,symbol),
        loadDexDeviceSnapshot(storage,globalThis.indexedDB,symbol)
      ]);
      const restored=[];
      if(savedGex){
        snapshots.set(gexId('5dte'),savedGex);
        if(group==='5dte')snapshot=savedGex;
        restored.push('GEX');
      }
      if(savedDex){dexSnapshot=savedDex;restored.push('DEX');}
      if(restored.length){
        sourceLabel='Bản lưu trên thiết bị';
        if(restored.includes('GEX'))gexSaveMessage='';
        if(restored.includes('DEX'))dexSaveMessage='';
        paint('Đã nạp '+restored.join(' + ')+' từ bộ nhớ thiết bị; không gọi API và không tải bản GitHub.');
        onDisplayChange();
      }else{
        paint('Thiết bị này chưa có bản lưu GEX hoặc DEX. Hãy lưu dữ liệu trước bằng nút LƯU GEX / LƯU DEX.');
      }
    }catch(error){
      paint('Không đọc được dữ liệu GEX/DEX đã lưu trên thiết bị: '+(error?.message??'lỗi bộ nhớ trình duyệt'));
    }finally{
      deviceLoadBusy=false;button.disabled=loading.has(group);
    }
  };
  const directButton=field.querySelector('#gex-direct-refresh'),directStatus=field.querySelector('#gex-direct-status');
  let directBusy=false,lastDirectAttempt=-Infinity;
  async function runDirectRefresh({automatic=false,slotKey=null}={}){
    show();onDisplayChange();
    if(directBusy)return;
    if(Date.now()-lastDirectAttempt<30000){directStatus.textContent='Vừa gọi API; chờ 30 giây trước lần tiếp theo.';return;}
    directBusy=true;directButton.disabled=true;lastDirectAttempt=Date.now();
    const startedAt=new Date().toISOString();
    directStatus.textContent=automatic?'Đang tự cập nhật dự phòng GEX + DEX 5DTE…':'Đang gọi Tradytics lấy GEX + DEX 5DTE…';
    try{
      const currentGex=snapshots.get(gexId('5dte',symbol))??null,currentDexForSource=dexSnapshot?.symbol===symbol?dexSnapshot:null;
      const groups=await fetchDirectTradytics({symbol,currentGex,currentDex:currentDexForSource,onApiResponse:response=>{browserUsage=recordApiResponse(browserUsage,response);try{storage.setItem(GEX_API_USAGE_KEY,JSON.stringify(browserUsage));}catch{}paintCollection();}});
      const gex=groups['5dte'],dex=groups.dex5dte;
      const savedNow=[];
      if(gex.outcome==='updated'&&(!currentGex?.mapping||shouldReplaceTradytics(currentGex,gex.snapshot))){
        snapshot={...gex.snapshot,viewerOrigin:'direct'};sourceLabel='Bản trực tiếp trên thiết bị · '+symbol;snapshots.set(gexId('5dte',symbol),snapshot);
        const saved=await saveGexDeviceSnapshot(storage,snapshot);gexSaveMessage=saved.ok?'Đã lưu GEX trên thiết bị này.':saved.message;savedNow.push(saved.ok?'Đã lưu GEX trên thiết bị':saved.message);
      }
      if(dex.outcome==='updated'&&(!currentDexForSource?.mapping||Date.parse(dex.snapshot.snapshotAt)>Date.parse(currentDexForSource.snapshotAt))){
        dexSnapshot=dex.snapshot;
        const saved=await saveDexDeviceSnapshot(storage,dexSnapshot);dexSaveMessage=saved.ok?'Đã lưu DEX trên thiết bị này.':saved.message;savedNow.push(saved.ok?'Đã lưu DEX trên thiết bị':saved.message);
      }
      const finishedAt=new Date().toISOString();
      const receiptGroups=Object.fromEntries(Object.entries(groups).map(([name,{snapshot:ignored,...result}])=>[name,{...result,apiCalled:true,checkedAt:finishedAt}]));
      const outcomes=Object.values(groups).map(g=>g.outcome);
      const outcome=outcomes.includes('error')?'error':outcomes.includes('updated')?'updated':'unchanged';
      const receipt={mode:'manual',slot:'manual',origin:'browser-direct',startedAt,finishedAt,outcome,groups:receiptGroups};
      collection=validateCollectionStatus({version:1,...(collection??{}),updatedAt:finishedAt,lastAttempt:receipt,lastManual:receipt});
      try{storage.setItem(GEX_COLLECTION_CACHE_KEY,JSON.stringify(collection));}catch{}
      const label=(name,result)=>name+' '+symbol+': '+({updated:'đã cập nhật',unchanged:'nguồn chưa có bản mới',error:result.error??'lỗi lấy dữ liệu'}[result.outcome]??result.outcome)+(result.sourceAt?' · nguồn '+updatedFormat.format(new Date(result.sourceAt))+' (VN)':'');
      directStatus.textContent=[automatic?'Tự cập nhật dự phòng cho mốc '+slotKey: null,label('GEX',gex),label('DEX',dex),...savedNow].filter(Boolean).join('\n');
      onChange();paint('');
    }catch(error){
      directStatus.textContent=error?.message?.startsWith('Chưa tải được cấu hình')?error.message:'Chưa gọi được API Tradytics; giữ dữ liệu đã có.';
    }finally{directBusy=false;directButton.disabled=false;}
  };
  directButton.onclick=()=>runDirectRefresh();
  function remainingApiCalls(){
    const day=new Date().toISOString().slice(0,10);
    const providers=[collection?.apiUsage,browserUsage].filter(item=>item?.day===day).map(item=>item.provider).filter(provider=>provider?.day===day&&Number.isInteger(provider.remaining));
    if(!providers.length)return null;
    return Math.min(...providers.map(provider=>provider.remaining));
  }
  async function maybeAutoDirectRefresh(){
    if(symbol!=='SPX'||document.hidden||group!=='5dte'||directBusy||loading.size||dexBusy||statusBusy||Date.now()-lastDirectAttempt<30000)return;
    const plan=planStatus(),{slotKey,dueAt}=plan;
    if(!slotKey||!Number.isFinite(dueAt)||autoFallbackSlot===slotKey)return;
    const now=Date.now(),scheduled=collection?.lastScheduled;
    const matching=scheduled?.slotKey===slotKey&&Number.isFinite(Date.parse(scheduled.finishedAt))&&Date.parse(scheduled.finishedAt)<=now+60000;
    const gexResult=matching?scheduled.groups?.['5dte']:null,dexResult=matching?scheduled.groups?.dex5dte:null;
    const at=(value)=>Date.parse(value);
    const freshForSlot=(value)=>Number.isFinite(at(value))&&at(value)>=dueAt-5*60000&&at(value)<=now+60000;
    const gexFresh=matching&&gexResult?.outcome==='updated'
      ?freshForSlot(snapshot?.snapshotAt)&&at(snapshot?.snapshotAt)>=at(gexResult.sourceAt)
      :freshForSlot(snapshot?.snapshotAt);
    const dexFresh=matching&&dexResult?.outcome==='updated'
      ?freshForSlot(dexSnapshot?.snapshotAt)&&at(dexSnapshot?.snapshotAt)>=at(dexResult.sourceAt)
      :freshForSlot(dexSnapshot?.snapshotAt);
    if(gexFresh&&dexFresh)return;
    const graceElapsed=now>=dueAt+GEX_PLAN_GRACE_MS||plan.state==='overdue';
    if(!matching&&!graceElapsed)return;
    const remaining=remainingApiCalls();
    if(remaining===null){
      directStatus.textContent='Chưa tự gọi dự phòng: chưa xác nhận được hạn mức Tradytics.';
      return;
    }
    if(remaining<2){
      autoFallbackSlot=slotKey;try{storage.setItem(AUTO_DIRECT_FALLBACK_KEY,slotKey);}catch{}
      directStatus.textContent='Không tự gọi dự phòng cho mốc '+slotKey+' · hạn mức còn dưới 2 lượt API.';
      return;
    }
    autoFallbackSlot=slotKey;try{storage.setItem(AUTO_DIRECT_FALLBACK_KEY,slotKey);}catch{}
    await runDirectRefresh({automatic:true,slotKey});
  }
  async function checkExposure(force=false){
    if(document.hidden)return;
    // Read the shared receipt/snapshot first. Starting both operations together
    // could pay for a slot whose server result is already being downloaded.
    await refresh(force);
    await maybeAutoDirectRefresh();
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
  paint();if(symbol==='SPX')void refresh();
  // Restore device snapshots only when they are at least as current as the
  // published snapshot; IndexedDB is not constrained by localStorage's quota.
  void Promise.all([loadGexDeviceSnapshot(storage,globalThis.indexedDB,symbol),loadDexDeviceSnapshot(storage,globalThis.indexedDB,symbol)]).then(([savedGex,savedDex])=>{
    let restored=false;
    if(savedGex&&shouldReplaceTradytics(snapshots.get('5dte'),savedGex)){snapshots.set(gexId('5dte'),savedGex);if(group==='5dte')snapshot=savedGex;sourceLabel='Bản lưu trên thiết bị';gexSaveMessage='';restored=true;}
    if(savedDex&&(!dexSnapshot||Date.parse(savedDex.snapshotAt)>Date.parse(dexSnapshot.snapshotAt))){dexSnapshot=savedDex;dexSaveMessage='';restored=true;}
    if(restored){paint();onDisplayChange();}
  });
  return {selection:()=>({enabled:true,group,symbol,snapshot:displaySnapshot(),dex:group==='5dte'&&dexSnapshot?.symbol===symbol?dexSnapshot:null,rangePct,planStatus:planStatus()}),update:({refresh:check=true}={})=>{paint();if(check){void refresh();}}};
}

