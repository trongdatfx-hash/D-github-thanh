import {drawGex} from './gex-profile.mjs?v=20261220-spy-flow-clock1';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {mountGex0dteCompare} from './gex-0dte-compare-pair.mjs?v=20261220-spy-flow-clock1';

const VISIBLE_KEY='netflow:gex:visible:v1';
const timestamp=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',day:'2-digit',month:'2-digit',hourCycle:'h23'});
const number=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1});

export function deltaFlowBalance(rows){
  let buy=0,sell=0;
  for(const {net} of rows){
    if(net>0)buy+=net;
    else if(net<0)sell-=net;
  }
  if(buy+sell===0)return null;
  const buyPct=Math.round(1000*buy/(buy+sell))/10;
  return {buy:'Buy '+number.format(buyPct)+'%',sell:'Sell '+number.format(100-buyPct)+'%'};
}

function flowOverlay(pair,range){
  const series=pair.spyDeltaFlow;
  if(!series)return null;
  const rows=range?series.rows.filter(row=>Math.abs(row.mapped-series.mappedSpot)<=series.mappedSpot*range/100):series.rows;
  if(!rows.length)return null;
  const split=pair.flowView==='split';
  const fetched=Number.isFinite(pair.fetchedAt)&&pair.fetchedAt>0;
  const time=fetched?pair.fetchedAt:Date.parse(series.snapshotAt);
  const updatedLabel=Number.isFinite(time)?(fetched?'Nạp ':'GD ')+timestamp.format(time):null;
  const peak=rows.reduce((max,row)=>Math.max(max,split?Math.max(Math.abs(row.call),Math.abs(row.put)):Math.abs(row.net)),1);
  return {
    mapping:{ratio:1/series.sourceScale,offset:series.target.price-series.sourceSpot/series.sourceScale},
    profile:{
      label:'SPY Δ '+(pair.flowWindow==='recent'?'15 phút':'cả phiên'),
      updatedLabel,
      view:split?'delta-split':'net',
      balance:deltaFlowBalance(rows),
      bins:rows.map(row=>({strike:row.strike,force:10*Math.abs(row.net)/peak,sign:Math.sign(row.net),
        callDelta:10*row.call/peak,putDelta:10*row.put/peak}))
    }
  };
}

export function mountGex({price,context,chartSetup=null}){
  const label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">SPY Δ Flow';
  const anchorLabel=document.getElementById('alignment')?.closest('label');
  if(anchorLabel)anchorLabel.after(label);else document.querySelector('.toggles').append(label);
  const toggle=label.querySelector('input'),settings=document.createElement('details');
  settings.id='gex-settings';
  settings.innerHTML='<summary>SPY Δ Flow 0DTE</summary><div class="gex-panel"><small>Buy/Sell ước lượng từ phần Δ ròng dương và âm theo strike trong cửa sổ và phạm vi đang chọn.</small></div>';
  const style=document.createElement('style');
  style.textContent='#gex-settings summary{cursor:pointer;white-space:nowrap;font-size:12px}#gex-settings .gex-panel{position:fixed;top:78px;right:8px;z-index:210;box-sizing:border-box;width:min(430px,calc(100vw - 16px));max-height:calc(100dvh - 92px);overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:12px;background:#101e30;color:#e2e8f0;border:1px solid #4a657f;border-radius:9px;box-shadow:0 8px 26px #0008;white-space:normal}#gex-settings label:not(.gex-switch){display:flex;flex-direction:column;gap:4px;font-size:12px}#gex-settings .gex-switch{display:flex;gap:7px;align-items:center;min-height:32px}#gex-settings select{box-sizing:border-box;width:100%;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px;padding:7px;font-size:14px}#gex-settings small,#gex-tradytics-status{font-size:11px;line-height:1.5;white-space:normal;color:#b6c8dd}#gex-settings fieldset{min-width:0;margin:0;padding:9px;border:1px solid #3c536b;display:flex;flex-direction:column;gap:9px}#gex-settings legend{font-size:12px;color:#ffe4a0}#gex-settings button{min-height:36px;white-space:normal}@media(max-width:600px){#gex-settings .gex-panel{top:66px;max-height:calc(100dvh - 80px)}#gex-settings select{font-size:16px}}';
  settings.append(style);
  const actions=document.querySelector('.chart-actions');
  const sessionButton=document.createElement('button');
  sessionButton.id='spy-delta-session-toggle';
  sessionButton.type='button';
  sessionButton.title='Bật hoặc tắt phổ SPY Δ Flow 0DTE cả phiên ở bên phải';
  sessionButton.disabled=true;
  actions.append(sessionButton,settings);
  const savedGex=chartSetup?.gex?.version>=11?chartSetup.gex:null;
  toggle.checked=savedGex?.enabled??chartSetup?.controls?.['gex-spectrum-toggle']??true;
  try{
    const saved=localStorage.getItem(VISIBLE_KEY);
    const preference=JSON.parse(saved);
    if(typeof preference?.enabled==='boolean'&&(!savedGex||preference.changedAt>(chartSetup?.savedAt??0)))toggle.checked=preference.enabled;
    else if(!savedGex&&typeof preference==='boolean')toggle.checked=preference;
  }catch{}
  if(typeof savedGex?.panelOpen==='boolean')settings.open=savedGex.panelOpen;
  let overlay=null,flowWindow=savedGex?.profile?.windowMode??'session';
  const primitive=new SpectrumPrimitive(scope=>{
    const state=context();
    if(!toggle.checked||!overlay||state.symbol!=='SPYUSDT'||!Number.isFinite(state.anchor))return;
    const width=scope.mediaSize.width,mobile=width<600,half=Math.min(width*.22,mobile?58:92);
    const x=width-half-8;
    drawGex({...scope,...overlay,layout:{x,half,mobile,rowPixels:mobile?3:2,font:mobile?10:12},anchor:x,
      priceToY:value=>price.priceToCoordinate(value)});
  });
  price.attachPrimitive(primitive);

  function sessionVisible(){return toggle.checked&&flowWindow==='session';}
  function update(){
    const visible=sessionVisible();
    const buttonText='Δ cả phiên · '+(visible?'BẬT':'TẮT');
    if(sessionButton.textContent!==buttonText){
      sessionButton.textContent=buttonText;
      sessionButton.setAttribute('aria-pressed',String(visible));
    }
    settings.querySelector('summary').textContent='SPY Δ Flow · '+(toggle.checked?'BẬT':'TẮT');
    primitive.redraw();
  }
  function setVisible(value){
    toggle.checked=value;
    try{localStorage.setItem(VISIBLE_KEY,JSON.stringify({enabled:value,changedAt:Date.now()}));}catch{}
    update();
  }
  toggle.addEventListener('change',()=>setVisible(toggle.checked));
  globalThis.addEventListener('netflow:gex-0dte-pair',event=>{
    const detail=event.detail;
    if(!detail?.pair)return;
    const range=Number(detail.rangePct);
    flowWindow=detail.pair.flowWindow;
    overlay=flowOverlay(detail.pair,[0,1,2,5].includes(range)?range:5);
    update();
  });
  const panel=mountGex0dteCompare(settings.querySelector('.gex-panel'),{
    savedSetup:savedGex?.profile,setupTime:chartSetup?.savedAt??0,restoreVisibility:!savedGex,enableProfile:()=>setVisible(true)
  });
  panel.then(controller=>{
    sessionButton.disabled=false;
    sessionButton.addEventListener('click',()=>{
      if(sessionVisible())setVisible(false);
      else{
        if(flowWindow!=='session')controller.showSession();
        setVisible(true);
      }
    });
  }).catch(()=>{});
  update();
  return {update,async saveSetup(){
    return {version:11,source:'TRADYTICS',symbol:'SPY',group:'spy0dte-flow',enabled:toggle.checked,
      panelOpen:settings.open,profile:(await panel).captureSetup()};
  }};
}
