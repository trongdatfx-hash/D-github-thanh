import {TRADYTICS_CACHE_KEY,TRADYTICS_ENABLED_KEY,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,validateTradyticsSnapshot,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto3';

export function mountTradyticsGex({panel,onChange,show}){
  let enabled=true,snapshot=null,loading=false,nextCheck=0,first=true,message='';
  const storage=globalThis.localStorage;
  try{enabled=storage.getItem(TRADYTICS_ENABLED_KEY)!=='false';const raw=storage.getItem(TRADYTICS_CACHE_KEY);if(raw)snapshot=validateTradyticsSnapshot(JSON.parse(raw));}catch{}
  const field=document.createElement('fieldset');field.innerHTML='<legend>GEX tự động · Tradytics</legend><label class="gex-switch"><input id="gex-tradytics-auto" type="checkbox">Dùng GEX Tradytics tự động</label><button id="gex-tradytics-refresh" type="button">Nạp snapshot mới nhất</button><small>Máy chủ lấy SPX GEX 1 lần/ngày lúc khoảng 06:35 giờ Việt Nam, sau phiên Mỹ (thứ Ba–thứ Bảy). Web kiểm tra bản mới mỗi 5 phút khi đang mở. Không cần nhập API key trên điện thoại.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Nguồn: Tradytics</a> · Phổ tất cả kỳ hạn của snapshot; không phải riêng 0DTE.</small>';
  panel.prepend(field);
  const checkbox=document.getElementById('gex-tradytics-auto'),button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status');
  function paint(note){if(note!==undefined)message=note;checkbox.checked=enabled;status.textContent=(enabled?'':'Đang dùng GEX nhập tay. ')+tradyticsStatus(snapshot)+(message?' · '+message:'');}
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
  return {selection:()=>({enabled,snapshot}),setEnabled,update:()=>{paint();void refresh();}};
}
