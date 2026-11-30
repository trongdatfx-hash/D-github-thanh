import {TRADYTICS_CACHE_KEY,TRADYTICS_ENABLED_KEY,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,validateTradyticsSnapshot,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto5';

export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show}){
  let enabled=true,snapshot=null,loading=false,nextCheck=0,first=true,message='',rangePct=3;
  try{const saved=Number(globalThis.localStorage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  const storage=globalThis.localStorage;
  try{enabled=storage.getItem(TRADYTICS_ENABLED_KEY)!=='false';const raw=storage.getItem(TRADYTICS_CACHE_KEY);if(raw)snapshot=validateTradyticsSnapshot(JSON.parse(raw));}catch{}
  const field=document.createElement('fieldset');field.innerHTML='<legend>GEX tự động · Tradytics</legend><label class="gex-switch"><input id="gex-tradytics-auto" type="checkbox">Dùng GEX Tradytics tự động</label><label>Phạm vi strike quanh giá SPX snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><button id="gex-tradytics-refresh" type="button">Nạp snapshot mới nhất</button><small>Lấy GEX sau phiên Mỹ khoảng 06:35 VN và thêm lúc 09:45 New York (sau RTH mở 15 phút), tự đổi giờ mùa hè và bỏ ngày nghỉ. Giờ VN: 20:45 mùa hè / 21:45 mùa đông. GitHub có thể chạy trễ. Web kiểm tra bản mới mỗi 5 phút; giữ đúng ngày nguồn nếu chưa có snapshot RTH mới.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · Phổ tất cả kỳ hạn của snapshot; không phải riêng 0DTE.</small>';
  panel.prepend(field);
  const checkbox=document.getElementById('gex-tradytics-auto'),button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status');
  const rangeSelect=document.getElementById('gex-tradytics-range');rangeSelect.value=String(rangePct);
  const displaySnapshot=()=>snapshot?{...snapshot,profile:selectTradyticsProfile(snapshot,rangePct),displayRangePct:rangePct}:null;
  rangeSelect.onchange=()=>{const next=Number(rangeSelect.value);if(![0,1,2,3,5].includes(next))return;rangePct=next;try{storage.setItem(TRADYTICS_RANGE_KEY,String(next));}catch{}paint();onDisplayChange();};
  function paint(note){if(note!==undefined)message=note;checkbox.checked=enabled;status.textContent=(enabled?'':'Đang dùng GEX nhập tay. ')+tradyticsStatus(displaySnapshot())+(message?' · '+message:'');}
  function setEnabled(value){enabled=Boolean(value);try{storage.setItem(TRADYTICS_ENABLED_KEY,String(enabled));}catch{}paint();onChange();if(enabled)void refresh(true);}
  async function refresh(force=false){
    if(loading||(!force&&(!enabled||document.hidden||Date.now()<nextCheck)))return;
    loading=true;nextCheck=Date.now()+300000;button.disabled=true;paint('Đang kiểm tra snapshot…');
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot());
      if(shouldReplaceTradytics(snapshot,next)){
        snapshot=next;try{const {profile,...persist}=snapshot;storage.setItem(TRADYTICS_CACHE_KEY,JSON.stringify(persist));}catch{}
      }
      if(first&&enabled){let pref=null;try{pref=storage.getItem(TRADYTICS_ENABLED_KEY);}catch{}if(pref===null){show();try{storage.setItem(TRADYTICS_ENABLED_KEY,'true');}catch{}}}
      first=false;paint('');onChange();
    }catch{paint('Chưa tải được bản mới; giữ snapshot đã có.');}
    finally{loading=false;button.disabled=false;}
  }
  checkbox.onchange=()=>{if(checkbox.checked)show();setEnabled(checkbox.checked);};
  button.onclick=()=>{show();enabled=true;try{storage.setItem(TRADYTICS_ENABLED_KEY,'true');}catch{}paint();onChange();void refresh(true);};
  paint();void refresh();
  return {selection:()=>({enabled,snapshot:displaySnapshot()}),setEnabled,update:({refresh:check=true}={})=>{paint();if(check)void refresh();}};
}
