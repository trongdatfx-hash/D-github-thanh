import {gexDynamicMarks,createGexM5Feed} from './gex-dynamic.mjs?v=20261130-gex-dots1';
import {isGexRth} from './gex-sl-refresh.mjs?v=20261130-gex-events1';
import {mountTradyticsGex} from './gex-tradytics-ui-pair11.mjs?v=20261219-spx-0dte-pair11';
import {drawGex} from './gex-profile.mjs?v=20261201-rth15';
import {gexPotentialCurve} from './gex-potential.mjs?v=20261130-gex-auto8';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {gexAccelerationZones} from './gex-acceleration-zones.mjs?v=20261216-rth-zones2';
import {mountGex0dteCompare} from './gex-0dte-compare-pair11.mjs?v=20261219-spx-0dte-pair11';
import {gexDexZones,drawGexDexZones} from './gex-dex-zones.mjs?v=20261215-gex-dex-break-history2';
const VISIBLE_KEY='netflow:gex:visible:v1';
const DOTS_KEY='netflow:gex:dots:v1';
const LINE_KEY='netflow:gex:paired-potential-line:v1';
const RTH_ZONES_KEY='netflow:gex:rth-zones:v1';
const GEX_DEX_ZONES_KEY='netflow:gex-dex:zones:v1';
export function mountGex({chart,price,context}){
  const label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">Phổ GEX';
  const anchor=document.getElementById('alignment')?.closest('label');
  if(anchor)anchor.after(label);else document.querySelector('.toggles').append(label);
  const toggle=label.querySelector('input'),settings=document.createElement('details');settings.id='gex-settings';
  settings.innerHTML='<summary>GEX SPX 0DTE + SPY 5DTE</summary><div class="gex-panel"><label class="gex-switch"><input id="gex-panel-toggle" type="checkbox">Hiện phổ GEX</label><label class="gex-switch"><input id="gex-dex-zones-toggle" type="checkbox">Vùng HT / KC từ hai phổ GEX</label><label class="gex-switch"><input id="gex-rth-zones-toggle" type="checkbox">Vùng thoát nén RTH → GEX</label><label class="gex-switch"><input id="gex-line-toggle" type="checkbox">Line thế năng GEX trên hai phổ</label><label class="gex-switch"><input id="gex-dots-toggle" type="checkbox">Chấm động trên line GEX</label><small id="gex-dynamic-status" role="status"></small><small>HT/KC được dựng riêng từ SPX 0DTE và SPY 5DTE; mỗi vùng bám strike mạnh của đúng phổ, tối đa 3 vùng mỗi phía. Không cộng SPX với SPY và không dùng DEX. Độ dài biểu thị điểm tương đối, vùng mờ theo khoảng strike và ATR. GEX là ước tính, không phải lệnh chờ thực tế.</small><small>Trạng thái phá lấy theo lịch sử nến đã đóng: đóng vượt mép trên + đệm là phá lên xanh ↑; đóng dưới mép dưới − đệm là phá xuống đỏ ↓. Áp dụng cả HT và KC. Nến live chạm vùng hoặc nến đóng quay lại kiểm tra vùng hiển thị vàng; màu phá cũ không giữ sau khi giá đảo chiều.</small><small>Vùng thoát nén chỉ nhận diện khi cả 8 nến co hẹp và nến phá đều là nến RTH New York liên tục cách nhau 15 phút; nến trước phá còn trong hộp, nến phá đóng vượt biên 0,25 ATR14. Đích là strike GEX cùng dấu gần nhất. Tối đa 3 vùng; các mức chỉ là tham chiếu, không phải xác suất.</small><small>Trắng: giá hiện tại. Vàng rỗng: vùng GEX dương gần giá, trong phạm vi 1%. Vàng đặc: tiến gần qua 3 M5 đóng, SPY V và C Taker NF M15 cùng hướng; GEX không quá 60 phút. Cỡ chấm = độ mạnh tương đối, không phải xác suất.</small><small>Mỗi phổ có một line U = −Net GEX đã làm trơn và chuẩn hóa riêng: xanh, đỏ hoặc xám gần 0. Đây là thế năng tương đối của từng nguồn, không phải Call/Put; không dùng U=0 thay Zero Gamma.</small></div>';
  const spy5Control=document.createElement('label');spy5Control.className='gex-switch';
  spy5Control.innerHTML='<input id="spy-5dte-gex-toggle" type="checkbox">Phổ GEX SPY 5DTE bên phải';
  settings.querySelector('.gex-panel').prepend(spy5Control);
  const spy5Toggle=spy5Control.querySelector('#spy-5dte-gex-toggle');spy5Toggle.checked=true;
  try{spy5Toggle.checked=globalThis.localStorage.getItem('netflow:gex:spy5dte-visible:v1')!=='false';}catch{}
  const style=document.createElement('style');
  style.textContent='#gex-settings summary{cursor:pointer;white-space:nowrap;font-size:12px}#gex-settings .gex-panel{position:fixed;top:78px;right:8px;z-index:210;box-sizing:border-box;width:min(430px,calc(100vw - 16px));max-height:calc(100dvh - 92px);overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:12px;background:#101e30;color:#e2e8f0;border:1px solid #4a657f;border-radius:9px;box-shadow:0 8px 26px #0008;white-space:normal}#gex-settings label:not(.gex-switch){display:flex;flex-direction:column;gap:4px;font-size:12px}#gex-settings .gex-switch{display:flex;gap:7px;align-items:center;min-height:32px}#gex-settings select{box-sizing:border-box;width:100%;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px;padding:7px;font-size:14px}#gex-settings small,#gex-tradytics-status{font-size:11px;line-height:1.5;white-space:normal;color:#b6c8dd}#gex-settings fieldset{min-width:0;margin:0;padding:9px;border:1px solid #3c536b;display:flex;flex-direction:column;gap:9px}#gex-settings legend{font-size:12px;color:#ffe4a0}#gex-settings button{min-height:36px;white-space:normal}@media(max-width:600px){#gex-settings .gex-panel{top:66px;max-height:calc(100dvh - 80px)}#gex-settings select{font-size:16px}}';
  settings.append(style);document.querySelector('.chart-actions').append(settings);
  const panelToggle=document.getElementById('gex-panel-toggle');
  const lineToggle=document.getElementById('gex-line-toggle');
  const dotsToggle=document.getElementById('gex-dots-toggle'),dotStatus=document.getElementById('gex-dynamic-status');dotsToggle.checked=true;
  const rthZonesToggle=document.getElementById('gex-rth-zones-toggle');rthZonesToggle.checked=true;
  try{rthZonesToggle.checked=globalThis.localStorage.getItem(RTH_ZONES_KEY)!=='false';}catch{}
  const srZonesToggle=document.getElementById('gex-dex-zones-toggle');srZonesToggle.checked=true;
  try{srZonesToggle.checked=globalThis.localStorage.getItem(GEX_DEX_ZONES_KEY)!=='false';}catch{}
  const getM5=createGexM5Feed();let m5Rows=[],dotFeedBusy=false,nextDotCheck=0;const dynamicState=new Map();
  toggle.checked=true;
  try{
    const saved=globalThis.localStorage.getItem(VISIBLE_KEY);
    const setup=JSON.parse(globalThis.localStorage.getItem('netflow-rth-lite:chart-setup:v1')||'null');
    toggle.checked=saved!==null&&saved!==undefined?saved!=='false':setup?.controls?.['gex-spectrum-toggle']??setup?.gex?.enabled??true;
    const savedDots=globalThis.localStorage.getItem(DOTS_KEY);
    dotsToggle.checked=savedDots!==null&&savedDots!==undefined?savedDots!=='false':setup?.gex?.dotsEnabled??true;
    const savedLine=globalThis.localStorage.getItem(LINE_KEY);
    lineToggle.checked=savedLine!==null&&savedLine!==undefined?savedLine==='true':setup?.gex?.pairedPotentialLinesEnabled??true;
  }catch{}
  let autoLayer=null;
  function dynamic(state,snapshot){
    if(!dotsToggle.checked||!lineToggle.checked||state.symbol!=='SPYUSDT')return null;
    const time=state.now??Date.now(),bar=state.bars?.at(-1);
    if(!bar||!Number.isFinite(bar.c)||!Number.isFinite(state.step))return null;
    const key=snapshot?.symbol??'GEX',prior=dynamicState.get(key),previousStrike=prior?.revision===snapshot?.revision?prior.previousStrike:null;
    const marks=gexDynamicMarks({profile:snapshot?.profile,mapping:snapshot?.mapping,price:bar.c,m5:m5Rows.map(r=>({time:Number(r[6])+1,c:Number(r[4])})),now:time,snapshotAt:snapshot?.snapshotAt,spyV:state.spyV,takerNf:state.takerNf,signalAt:state.signalAt,previousStrike});
    dynamicState.set(key,{revision:snapshot?.revision,previousStrike:marks.target?.strike??null});dotStatus.textContent=marks.reason;return marks;
  }
  async function refreshDots(){
    const state=context(),time=state.now??Date.now();
    if(document.hidden||!toggle.checked||!lineToggle.checked||!dotsToggle.checked||state.symbol!=='SPYUSDT'||state.live===false||!isGexRth(time)||dotFeedBusy||Date.now()<nextDotCheck)return;
    dotFeedBusy=true;nextDotCheck=Date.now()+30000;
    try{m5Rows=await getM5();primitive.redraw();}finally{dotFeedBusy=false;}
  }
  let zeroDtePair=null,zeroDteRange=5;
  const overlayMapping=series=>({
    mode:series.symbol==='SPX'?'PAIR_SHIFT':'PAIR_RATIO',
    source:series.sourceSpot,target:series.target.price,scale:series.sourceScale,
    referenceTime:Date.parse(series.snapshotAt),ratio:1/series.sourceScale,
    offset:series.target.price-series.sourceSpot/series.sourceScale
  });
  function overlayGex(series,rangePct,label){
    if(!series)return null;
    const rows=rangePct===0?series.rows:series.rows.filter(row=>Math.abs(row.mapped-series.mappedSpot)<=series.mappedSpot*rangePct/100);
    if(!rows.length)return null;
    const peak=Math.max(1,...rows.map(row=>Math.abs(row.net)));
    const potential=gexPotentialCurve(series.rows,series.sourceSpot,{rangePct:7});
    return {mapping:overlayMapping(series),snapshotAt:series.snapshotAt,symbol:series.symbol,revision:series.snapshotAt+':'+series.rows.length,profile:{label,bins:rows.map(row=>({strike:row.strike,force:10*Math.abs(row.net)/peak,sign:Math.sign(row.net)})),potential}};
  }
  function pairedGexLayouts(width,anchor){
    const mobile=width<600,half=Math.min(width*(mobile?.16:.15),mobile?46:92),gap=Math.max(10,half*.2),total=half*4+gap;
    const start=Math.max(8,Math.min(width-total-8,anchor+12));
    const layout=x=>({x,half,mobile,rowPixels:mobile?3:2,font:mobile?10:12});
    return {left:layout(start+half),right:layout(start+half*3+gap)};
  }
  const primitive=new SpectrumPrimitive(scope=>{
    const state=context();
    if(state.symbol!=='SPYUSDT'||!Number.isFinite(state.anchor))return;
    const anchor=chart.timeScale().timeToCoordinate(state.anchor/1000);
    if(!Number.isFinite(anchor))return;
    const left=toggle.checked?overlayGex(zeroDtePair?.spx0dte,zeroDteRange,'SPX GEX 0DTE'):null;
    const right=spy5Toggle.checked?overlayGex(zeroDtePair?.spy5dte,zeroDteRange,'SPY GEX 5DTE'):null;
    const layouts=pairedGexLayouts(scope.mediaSize.width,anchor);
    const priceToY=v=>price.priceToCoordinate(v),lineProfile=lineToggle.checked;
    const leftMarks=left?dynamic(state,left):null,rightMarks=right?dynamic(state,right):null;
    if(left)drawGex({...scope,layout:layouts.left,profile:left.profile,mapping:left.mapping,anchor,priceToY,lineProfile,markers:leftMarks});
    if(right)drawGex({...scope,layout:layouts.right,profile:right.profile,mapping:right.mapping,anchor,priceToY,lineProfile,markers:rightMarks});
    const spot=state.bars?.at(-1)?.c;
    if(srZonesToggle.checked&&(toggle.checked||spy5Toggle.checked)&&Number.isFinite(spot)){
      const sources=[['SPX 0DTE',zeroDtePair?.spx0dte,toggle.checked],['SPY 5DTE',zeroDtePair?.spy5dte,spy5Toggle.checked]].filter(([,series,enabled])=>series&&enabled);
      const zones=sources.flatMap(([source,series])=>series?gexDexZones({gex:{rows:series.rows,mapping:overlayMapping(series)},dex:null,spot,bars:state.bars??[],step:state.step,now:state.now??Date.now()}).map(zone=>({...zone,source})):[]);
      drawGexDexZones({...scope,zones,priceToY});
    }
  });price.attachPrimitive(primitive);
  let accelerationLines=[];
  function syncAccelerationLines(){
    for(const line of accelerationLines)price.removePriceLine?.(line);accelerationLines=[];
    const state=context();
    if(!(toggle.checked||spy5Toggle.checked)||!rthZonesToggle.checked||state.symbol!=='SPYUSDT'||!zeroDtePair||typeof price.createPriceLine!=='function')return;
    const closedBars=state.bars?.filter(bar=>Number.isFinite(state.step)&&bar.t+state.step<=(state.now??Date.now()))??[];
    for(const [name,series,enabled] of [['SPX 0DTE',zeroDtePair.spx0dte,toggle.checked],['SPY 5DTE',zeroDtePair.spy5dte,spy5Toggle.checked]]){
      if(!enabled)continue;
      const profile=overlayGex(series,0,name);if(!profile)continue;
      for(const zone of gexAccelerationZones(closedBars,profile.profile,profile.mapping)){
        const color=zone.direction>0?'#35e5b1':'#ff7c70';
        accelerationLines.push(price.createPriceLine({price:zone.trigger,color,lineWidth:1,lineStyle:2,axisLabelVisible:true,title:name+' phá '+(zone.direction>0?'↑':'↓')}));
        accelerationLines.push(price.createPriceLine({price:zone.target,color,lineWidth:2,axisLabelVisible:true,title:name+' → GEX'}));
      }
    }
  }
  function update({refresh=true}={}){
    autoLayer?.update({refresh});
    syncAccelerationLines();
    dotsToggle.disabled=!lineToggle.checked;
    if(!lineToggle.checked)dotStatus.textContent='Bật line thế năng để xem chấm động';
    else if(!dotsToggle.checked)dotStatus.textContent='Chấm động đang tắt';
    
    if(refresh)void refreshDots();panelToggle.checked=toggle.checked;
    const summary=settings.querySelector('summary');
    summary.textContent='GEX SPX 0DTE + SPY 5DTE · '+(toggle.checked?'BẬT':'TẮT');
    primitive.redraw();
  }
  function saveSetup(){
    try{globalThis.localStorage.setItem('netflow:gex:spy5dte-visible:v1',String(spy5Toggle.checked));globalThis.localStorage.setItem(VISIBLE_KEY,String(toggle.checked));globalThis.localStorage.setItem(LINE_KEY,String(lineToggle.checked));globalThis.localStorage.setItem(DOTS_KEY,String(dotsToggle.checked));}catch{throw Error('Không lưu được lựa chọn hiển thị GEX.');}
    const selection=autoLayer?.selection();
    try{globalThis.localStorage.setItem(RTH_ZONES_KEY,String(rthZonesToggle.checked));}catch{}
    try{globalThis.localStorage.setItem(GEX_DEX_ZONES_KEY,String(srZonesToggle.checked));}catch{}
    return {version:10,source:'TRADYTICS',symbol:'SPX',group:'0dte+5dte',enabled:toggle.checked,spy5dteGexEnabled:spy5Toggle.checked,dexEnabled:false,dexLineEnabled:false,lineEnabled:lineToggle.checked,pairedPotentialLinesEnabled:lineToggle.checked,dotsEnabled:dotsToggle.checked,rthZonesEnabled:rthZonesToggle.checked,srZonesEnabled:srZonesToggle.checked};
  }
  spy5Toggle.addEventListener('change',()=>{update({refresh:false});try{saveSetup();}catch{}});
  toggle.addEventListener('change',()=>{update({refresh:false});try{saveSetup();}catch{}});
  panelToggle.addEventListener('change',()=>{toggle.checked=panelToggle.checked;update({refresh:false});try{saveSetup();}catch{}});
  lineToggle.addEventListener('change',()=>{update({refresh:false});void refreshDots();try{saveSetup();}catch{}});
  dotsToggle.addEventListener('change',()=>{update({refresh:false});void refreshDots();try{saveSetup();}catch{}});
  const publishZoneToggle=(zone,enabled)=>{if(typeof CustomEvent==='function')globalThis.dispatchEvent?.(new CustomEvent('netflow:gex-zone-visibility',{detail:{zone,enabled}}));};
  globalThis.addEventListener?.('netflow:gex-zone-visibility',event=>{
    if(event.detail?.zone==='rth')rthZonesToggle.checked=Boolean(event.detail.enabled);
    if(event.detail?.zone==='sr')srZonesToggle.checked=Boolean(event.detail.enabled);
    if(!['rth','sr'].includes(event.detail?.zone))return;
    update({refresh:false});try{saveSetup();}catch{}
  });
  rthZonesToggle.addEventListener('change',()=>{publishZoneToggle('rth',rthZonesToggle.checked);update({refresh:false});try{saveSetup();}catch{}});
  srZonesToggle.addEventListener('change',()=>{publishZoneToggle('sr',srZonesToggle.checked);update({refresh:false});try{saveSetup();}catch{}});
  globalThis.addEventListener?.('netflow:gex-0dte-pair',event=>{
    const detail=event.detail;if(!detail?.pair)return;
    zeroDtePair=detail.pair;zeroDteRange=[0,1,2,5].includes(Number(detail.rangePct))?Number(detail.rangePct):5;
    syncAccelerationLines();primitive.redraw();
  });
  autoLayer=mountTradyticsGex({context,getM5,panel:settings.querySelector('.gex-panel'),onChange:update,onDisplayChange:()=>update({refresh:false}),show:()=>{toggle.checked=true;},pairedOnly:true});
  update();return {update,saveSetup};
}




