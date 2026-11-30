import {mountTradyticsGex} from './gex-tradytics-ui.mjs?v=20261130-gex-events2';
import {drawGex} from './gex-profile.mjs?v=20261130-gex-sign1';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
const VISIBLE_KEY='netflow:gex:visible:v1';
const LINE_KEY='netflow:gex:line:v1';
export function mountGex({chart,price,context}){
  const label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">Phổ GEX';
  document.getElementById('cvd-spectrum-toggle').closest('label').after(label);
  const toggle=label.querySelector('input'),settings=document.createElement('details');settings.id='gex-settings';
  settings.innerHTML='<summary>GEX 5DTE</summary><div class="gex-panel"><label class="gex-switch"><input id="gex-panel-toggle" type="checkbox">Hiện phổ GEX 5DTE</label><label class="gex-switch"><input id="gex-line-toggle" type="checkbox">Thế năng tổng hợp GEX · 5DTE</label><small>Đường U tổng hợp Net GEX của mọi strike: xanh = Net GEX dương, đỏ = âm, xám = gần 0 (1% biên độ cực đại). Màu theo Net GEX đã làm trơn, không phải Call/Put. U là thế năng tương đối; không dùng điểm U=0 thay cho Zero Gamma.</small></div>';
  const style=document.createElement('style');
  style.textContent='#gex-settings summary{cursor:pointer;white-space:nowrap;font-size:12px}#gex-settings .gex-panel{position:fixed;top:78px;right:8px;z-index:210;box-sizing:border-box;width:min(430px,calc(100vw - 16px));max-height:calc(100dvh - 92px);overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:12px;background:#101e30;color:#e2e8f0;border:1px solid #4a657f;border-radius:9px;box-shadow:0 8px 26px #0008;white-space:normal}#gex-settings label:not(.gex-switch){display:flex;flex-direction:column;gap:4px;font-size:12px}#gex-settings .gex-switch{display:flex;gap:7px;align-items:center;min-height:32px}#gex-settings select{box-sizing:border-box;width:100%;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px;padding:7px;font-size:14px}#gex-settings small,#gex-tradytics-status{font-size:11px;line-height:1.5;white-space:normal;color:#b6c8dd}#gex-settings fieldset{min-width:0;margin:0;padding:9px;border:1px solid #3c536b;display:flex;flex-direction:column;gap:9px}#gex-settings legend{font-size:12px;color:#ffe4a0}#gex-settings button{min-height:36px;white-space:normal}@media(max-width:600px){#gex-settings .gex-panel{top:66px;max-height:calc(100dvh - 80px)}#gex-settings select{font-size:16px}}';
  settings.append(style);document.querySelector('.chart-actions').append(settings);
  const panelToggle=document.getElementById('gex-panel-toggle');
  const lineToggle=document.getElementById('gex-line-toggle');
  toggle.checked=true;
  try{
    const saved=globalThis.localStorage.getItem(VISIBLE_KEY);
    const setup=JSON.parse(globalThis.localStorage.getItem('netflow-rth-lite:chart-setup:v1')||'null');
    toggle.checked=saved!==null&&saved!==undefined?saved!=='false':setup?.controls?.['gex-spectrum-toggle']??setup?.gex?.enabled??true;
    const savedLine=globalThis.localStorage.getItem(LINE_KEY);
    lineToggle.checked=savedLine!==null&&savedLine!==undefined?savedLine==='true':Boolean(setup?.gex?.lineEnabled);
  }catch{}
  let autoLayer=null;
  const primitive=new SpectrumPrimitive(scope=>{
    const state=context(),snapshot=autoLayer?.selection().snapshot;
    if(!toggle.checked||!snapshot?.mapping||state.symbol!=='SPYUSDT'||!Number.isFinite(state.anchor))return;
    drawGex({...scope,profile:snapshot.profile,mapping:snapshot.mapping,lineProfile:lineToggle.checked,anchor:chart.timeScale().timeToCoordinate(state.anchor/1000),priceToY:v=>price.priceToCoordinate(v)});
  });price.attachPrimitive(primitive);
  function update({refresh=true}={}){
    autoLayer?.update({refresh});panelToggle.checked=toggle.checked;
    settings.querySelector('summary').textContent='GEX 5DTE · '+(toggle.checked?'BẬT':'TẮT');
    primitive.redraw();
  }
  function saveSetup(){
    try{globalThis.localStorage.setItem(VISIBLE_KEY,String(toggle.checked));globalThis.localStorage.setItem(LINE_KEY,String(lineToggle.checked));}catch{throw Error('Không lưu được lựa chọn hiển thị GEX.');}
    return {version:3,source:'TRADYTICS',dte:5,enabled:toggle.checked,lineEnabled:lineToggle.checked};
  }
  toggle.addEventListener('change',()=>{update({refresh:false});try{saveSetup();}catch{}});
  panelToggle.addEventListener('change',()=>{toggle.checked=panelToggle.checked;update({refresh:false});try{saveSetup();}catch{}});
  lineToggle.addEventListener('change',()=>{update({refresh:false});try{saveSetup();}catch{}});
  autoLayer=mountTradyticsGex({context,panel:settings.querySelector('.gex-panel'),onChange:update,onDisplayChange:()=>update({refresh:false}),show:()=>{toggle.checked=true;}});
  update();return {update,saveSetup};
}



