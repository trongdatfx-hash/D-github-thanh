import {TRADYTICS_CACHE_KEY,TRADYTICS_ENABLED_KEY,fetchTradyticsSnapshot,calibrateTradyticsSnapshot,validateTradyticsSnapshot,shouldReplaceTradytics,tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto2';

export function mountTradyticsGex({panel,onChange,show}){
  let enabled=true,snapshot=null,loading=false,nextCheck=0,first=true,message='';
  const storage=globalThis.localStorage;
  try{enabled=storage.getItem(TRADYTICS_ENABLED_KEY)!=='false';const raw=storage.getItem(TRADYTICS_CACHE_KEY);if(raw)snapshot=validateTradyticsSnapshot(JSON.parse(raw));}catch{}
  const field=document.createElement('fieldset');field.innerHTML='<legend>GEX t? �?ng � Tradytics</legend><label class="gex-switch"><input id="gex-tradytics-auto" type="checkbox">D�ng GEX Tradytics t? �?ng</label><button id="gex-tradytics-refresh" type="button">N?p snapshot m?i nh?t</button><small>M�y ch? l?y SPX GEX 1 l?n/ng�y l�c kho?ng 06:35 gi? Vi?t Nam, sau phi�n M? (th? Ba�th? B?y). Web ki?m tra b?n m?i m?i 5 ph�t khi �ang m?. Kh�ng c?n nh?p API key tr�n �i?n tho?i.</small><span id="gex-tradytics-status" role="status"></span><small><a href="https://tradytics.com" target="_blank" rel="noopener">Ngu?n: Tradytics</a> � Ph? t?t c? k? h?n c?a snapshot; kh�ng ph?i ri�ng 0DTE.</small>';
  panel.prepend(field);
  const checkbox=document.getElementById('gex-tradytics-auto'),button=document.getElementById('gex-tradytics-refresh'),status=document.getElementById('gex-tradytics-status');
  function paint(note){if(note!==undefined)message=note;checkbox.checked=enabled;status.textContent=(enabled?'':'�ang d�ng GEX nh?p tay. ')+tradyticsStatus(snapshot)+(message?' � '+message:'');}
  function setEnabled(value){enabled=Boolean(value);try{storage.setItem(TRADYTICS_ENABLED_KEY,String(enabled));}catch{}paint();onChange();if(enabled)void refresh(true);}
  async function refresh(force=false){
    if(loading||(!force&&(!enabled||document.hidden||Date.now()<nextCheck)))return;
    loading=true;nextCheck=Date.now()+300000;button.disabled=true;paint('�ang ki?m tra snapshot�');
    try{
      const next=await calibrateTradyticsSnapshot(await fetchTradyticsSnapshot());
      if(shouldReplaceTradytics(snapshot,next)){
        snapshot=next;try{const {profile,...persist}=snapshot;storage.setItem(TRADYTICS_CACHE_KEY,JSON.stringify(persist));}catch{}
      }
      if(first&&enabled){let pref=null;try{pref=storage.getItem(TRADYTICS_ENABLED_KEY);}catch{}if(pref===null){show();try{storage.setItem(TRADYTICS_ENABLED_KEY,'true');}catch{}}}
      first=false;paint('');onChange();
    }catch{paint('Ch�a t?i ��?c b?n m?i; gi? snapshot �? c�.');}
    finally{loading=false;button.disabled=false;}
  }
  checkbox.onchange=()=>{if(checkbox.checked)show();setEnabled(checkbox.checked);};
  button.onclick=()=>{show();enabled=true;try{storage.setItem(TRADYTICS_ENABLED_KEY,'true');}catch{}paint();onChange();void refresh(true);};
  paint();void refresh();
  return {selection:()=>({enabled,snapshot}),setEnabled,update:()=>{paint();void refresh();}};
}
