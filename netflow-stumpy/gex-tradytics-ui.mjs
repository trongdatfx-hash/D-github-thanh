import {TRADYTICS_CACHE_KEY,TRADYTICS_ENABLED_KEY,TRADYTICS_RANGE_KEY,selectTradyticsProfile,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,requireTradyticsScope,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto7';

export function mountTradyticsGex({panel,onChange,onDisplayChange=onChange,show}){
  let enabled=true,snapshot=null,loading=false,nextCheck=0,first=true,message='',rangePct=3;
  try{const saved=Number(globalThis.localStorage.getItem(TRADYTICS_RANGE_KEY)??3);if([0,1,2,3,5].includes(saved))rangePct=saved;}catch{}
  const storage=globalThis.localStorage;
  try{enabled=storage.getItem(TRADYTICS_ENABLED_KEY)!=='false';const raw=storage.getItem(TRADYTICS_CACHE_KEY);if(raw)snapshot=requireTradyticsScope(JSON.parse(raw));}catch{}
  const field=document.createElement('fieldset');field.innerHTML='<legend>GEX tự động · Tradytics · 5DTE</legend><label class="gex-switch"><input id="gex-tradytics-auto" type="checkbox">Dùng GEX Tradytics tự động</label><label>Phạm vi strike quanh giá SPX snapshot<select id="gex-tradytics-range"><option value="1">±1% · gần giá</option><option value="2">±2%</option><option value="3">±3% · mặc định</option><option value="5">±5%</option><option value="0">Toàn bộ strike</option></select></label><button id="gex-tradytics-refresh" type="button">Nạp snapshot mới nhất</button><small>6 mốc New York theo lịch TLADe: ASIA 18:01 hôm trước · EUROPE 03:15 · PRE-OPEN 08:00 · RTH OPEN 09:30 · OP. RANGE 10:30 · CHARM KICK 13:00. Giờ VN mùa đông: 06:01 · 15:15 · 20:00 · 21:30 · 22:30 · 01:00 hôm sau; mùa hè sớm hơn 1 giờ. Tự bỏ ngày nghỉ Mỹ. Nguồn vẫn là Tradytics, GEX 5DTE; lịch này không sao chép dữ liệu TLADe. GitHub có thể chạy trễ. Web kiểm tra bản chung mỗi 5 phút, giữ ngày nguồn thật nếu chưa có snapshot mới.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · GEX 5DTE: gộp quyền chọn đáo hạn trong 0–5 ngày tính từ phiên nguồn; ZG tính trên cùng nhóm này.</small>';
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
