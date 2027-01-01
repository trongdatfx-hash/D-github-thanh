import {btcHedgeReference,btcHedgeSpectrum,drawBtcHedge,HEDGE_MODES} from './btc-hedge-pressure.mjs?v=20270101-btc-wlr-nf-hedge1';
import {okxRequest,parseOkxCandles,INST} from './okx-market-data.mjs?v=20261205-hybrid1';
import {gammaField,drawField} from './btc-gex-field.mjs?v=20261224-btc-signed1';
import {watchOkxExposure,validOkxSnapshot} from './okx-options.mjs?v=20261205-okx1';
const exposureSlice=(snapshot,mode='all',now=Date.now())=>{if(mode!=='nearest')return snapshot;const part=snapshot?.byExpiry?.filter(p=>p.expiryAt>now).sort((a,b)=>a.expiryAt-b.expiryAt)[0];return part?{...snapshot,...part,expirations:[part.date],sliceLabel:part.date}:null;};
import {btcExposureView} from './btc-exposure-view.mjs?v=20270101-btc-wlr-nf-hedge1';
import {writeSetupJSON} from './chart-setup-state.mjs?v=20261204-setup-quota1';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261204-native4';
import {drawGex,gexLayout} from './gex-profile.mjs?v=20261204-btc-scale1';
import {drawDex,exposureLayouts} from './dex-tradytics.mjs?v=20270101-btc-wlr-nf-hedge2';
import {btcGexDexZones,drawBtcGexDexZones} from './gex-dex-zones.mjs?v=20261212-native-zones1';
import {btcGexAccelerationZones} from './gex-acceleration-zones.mjs?v=20261212-native-zones1';

export function mountGex({chart,price,context}){
 const MARKET=context().symbol,SHORT=MARKET.replace('USDT',''),KEY='netflow-ml:'+MARKET+':options:v1',PREF='netflow-ml:'+MARKET+':exposure-display:v1';
 const label=document.createElement('label');label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox" checked>Phổ GEX BTC'.replaceAll('BTC',SHORT);
 document.getElementById('cvd-spectrum-toggle').closest('label').after(label);
 const panel=document.createElement('details');panel.id='gex-settings';
 panel.innerHTML='<summary>GEX / DEX · OKX</summary><div class="btc-options-panel"><label>Nguồn GEX / DEX <select id="btc-options-source"><option value="OKX_OPTIONS">OKX Options · BTC/USD</option></select></label><label>Chế độ phổ <select id="btc-hedge-mode"><option value="hedge">Hedge Pressure · Δ M15</option><option value="sensitivity">Gamma Sensitivity · ±0,1%</option><option value="gex">GEX gốc</option></select></label><label>Đáo hạn <select id="btc-options-group"><option value="5dte">5DTE · 5 ngày tới</option><option value="eow">EOW · tới đáo hạn thứ Sáu</option></select></label><label>Xem <select id="btc-options-slice"><option value="all">Tổng nhóm đáo hạn</option><option value="nearest">Kỳ đáo hạn gần nhất</option></select></label><label>Vùng GEX / DEX <select id="btc-gex-range"><option value="5">±5%</option><option value="10" selected>±10%</option><option value="18">±18%</option></select></label><label><input id="dex-spectrum-toggle" type="checkbox" checked>Phổ DEX BTC</label><label><input id="btc-gex-zones-toggle" type="checkbox" checked>Vùng HT / KC GEX + DEX</label><label><input id="btc-gex-rth-toggle" type="checkbox" checked>Thoát nén RTH → GEX</label><label><input id="gex-line-toggle" type="checkbox" checked>Đường phổ GEX nét liền</label><label><input id="btc-field-line" type="checkbox" checked>Đường thế năng nét đứt</label><label><input id="btc-field-zones" type="checkbox" checked>Vùng hút ước tính</label><small>Nét đứt xanh trái: GEX ròng dương · đỏ cam phải: GEX ròng âm. Thanh dài hơn biểu thị vùng hút ước tính mạnh hơn. Vàng đứt: ranh giới. ATR(14) theo khung đang mở.</small><label><input id="dex-line-toggle" type="checkbox" checked>Line thế năng DEX</label><button id="btc-options-refresh">Kết nối lại GEX + DEX</button><small id="btc-options-status" role="status"></small><small>HT/KC: tối đa 3 cụm strike mỗi phía; độ dài theo GEX, DEX xác nhận. Viền vàng báo giá đang thử xuyên; sau nến đóng phá biên, HT đỏ / KC xanh đến khi giá lấy lại vùng.</small><small>Thoát nén RTH: 8 nến co trong ≤2,5 ATR; nến RTH đóng vượt biên 0,25 ATR để đánh dấu đích strike GEX cùng hướng. BTC giao dịch 24/7; RTH ở đây chỉ là khung giờ New York 09:30–16:00.</small><small id="btc-options-help">Binance Options · BTC · kết nối liên tục khi trang hiển thị. Greeks nguồn 1 giây; tính lại phổ tối đa mỗi 5 giây; OI nguồn 60 giây. Tự nối lại khi mất mạng. Nhãn LIVE chỉ hiện khi Greeks và OI đều còn mới. GEX = gamma × OI × BTC² × 1%; Call dương, Put âm (quy ước mô hình). DEX = delta × OI × BTC, đơn vị USDT. Đây là exposure tính từ tổng OI, không phải vị thế ròng dealer. Strike giữ nguyên giá BTC. Biên độ phổ được chuẩn hóa riêng theo các strike đang thấy; độ dài hai phổ không dùng để so sánh đơn vị GEX với DEX. Phổ và line GEX/DEX cùng dùng vùng đã chọn ±5/10/18% quanh giá index BTC mới nhất. Dữ liệu ngoài vùng vẫn được lưu. Line là tổng hợp tương đối tại strike, không phải dự báo giá hay đường gamma tái định giá. Phân phiên New York của các chỉ báo DVP vẫn được giữ.</small></div>'.replaceAll('BTC',SHORT);
 const style=document.createElement('style');style.textContent='#gex-settings summary{cursor:pointer;font-size:12px}.btc-options-panel{position:fixed;right:8px;top:65px;z-index:210;display:flex;flex-direction:column;gap:10px;width:min(390px,calc(100vw - 40px));max-height:75dvh;overflow:auto;padding:12px;border:1px solid #496178;border-radius:8px;background:#101e30;color:#e2e8f0;white-space:normal}.btc-options-panel label{display:flex;align-items:center;gap:6px}.btc-options-panel small{font-size:11px;line-height:1.5}.btc-options-panel button,.btc-options-panel select{min-height:36px;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px}';
 panel.append(style);document.querySelector('.chart-actions').append(panel);
 const $=id=>document.getElementById(id),toggle=label.querySelector('input'),group=$('btc-options-group'),status=$('btc-options-status'),button=$('btc-options-refresh'),srZonesToggle=$('btc-gex-zones-toggle'),rthZonesToggle=$('btc-gex-rth-toggle');
 const source=$('btc-options-source'),sourceName=()=>({BINANCE_OPTIONS:'Binance',DERIBIT_OPTIONS:'Deribit',OKX_OPTIONS:'OKX'}[source.value]),cacheKey=()=>source.value!=='BINANCE_OPTIONS'?KEY+':'+source.value+':'+group.value:KEY+':'+group.value,valid=(s,now=Date.now())=>validOkxSnapshot(s,now,group.value,MARKET);
 const okxHelp='OKX BTC/USD Options · API công khai miễn phí. OI WebSocket mỗi 3 giây khi thay đổi; Greeks qua opt-summary; tính lại phổ tối đa mỗi 5 giây. Đối chiếu REST mỗi 60 giây; mất WebSocket có thể dùng REST và ghi rõ trạng thái. Chỉ chạy nguồn đang chọn, tạm dừng khi ẩn trang. Dùng deltaBS/gammaBS Black–Scholes, không dùng Greeks theo coin/PA. OI contracts được đổi sang BTC theo quy cách hợp đồng và đối chiếu oiCcy; không nhân đơn vị hai lần. GEX = gammaBS × OI(BTC) × index² × 1%; DEX = deltaBS × OI(BTC) × index (USD). Call dương/Put âm là quy ước GEX, không xác định vị thế dealer. Nhãn ghi giờ dữ liệu nguồn; nhịp phát không phải cam kết độ trễ end-to-end. Strike BTC/USD giữ nguyên khi vẽ trên BTCUSDT; có thể có chênh lệch USD/USDT. Hai phổ và line dùng chung vùng ±5/10/18%, chuẩn hóa riêng. Taker/OI trên chart dùng Binance. Hedge = −GEX ròng × % thân M15; sensitivity giả lập ±0,1%. Đây chỉ là ước tính theo quy ước Call/Put, không phải giao dịch dealer thực.';
 const binanceHelp=$('btc-options-help').textContent;
 const deribitHelp='Deribit BTC Options · Greeks qua WebSocket agg2 (2 giây); tính lại phổ tối đa mỗi 5 giây. OI công khai do sàn báo trễ 8 giờ: phổ dùng Greeks mới × OI trễ, không phải GEX/DEX hoàn toàn tức thời. GEX = gamma × OI(BTC) × index² × 1%, Call dương / Put âm; DEX = delta Black–Scholes × OI(BTC) × index, đơn vị USD, không dùng Net Transaction Delta. Không nhân OI thêm 100 hay contract size. Đây là mô hình exposure tổng OI, không xác định vị thế dealer. Strike BTC/USD giữ nguyên trên chart BTCUSDT (USD và USDT có thể chênh lệch). GEX và DEX dùng chung vùng ±5/10/18%, chuẩn hóa riêng. Chỉ chạy nguồn đang chọn; tự nối lại, tạm dừng khi ẩn trang. Phổ OI tích lũy vẫn dùng nguồn và cách tính cũ.';
 const dex=$('dex-spectrum-toggle'),gLine=$('gex-line-toggle'),dLine=$('dex-line-toggle'),slice=$('btc-options-slice'),gexRange=$('btc-gex-range'),SR_ZONES_KEY='netflow-ml:'+MARKET+':gex-dex-zones:v1',RTH_ZONES_KEY='netflow-ml:'+MARKET+':gex-rth-zones:v1',ZONE_EVENT='netflow-ml:btc:gex-zone-visibility';
 let snapshot=null,error='',derived=null,derivedFrom=null,derivedKey='',feed=null,streamState='connecting',lastPersist=0;
 const dashed=$('btc-field-line'),wells=$('btc-field-zones'),mode=$('btc-hedge-mode');
 let m15Bars=[],m15At=0,m15Pending=false,lastM15Request=0;
 function m15Reference(state){
  const now=state.now??Date.now();
  if(state.step===900000&&state.live){const ref=btcHedgeReference(state.bars,now,state.priceReceivedAt,state.live);if(ref.live)return ref;}
  if(!document.hidden&&now-lastM15Request>=5000&&!m15Pending&&mode.value==='hedge'){
   m15Pending=true;lastM15Request=now;
   okxRequest('/api/v5/market/candles?instId='+INST+'&bar=15m&limit=2').then(raw=>{m15At=Date.now();m15Bars=parseOkxCandles(raw,900000,m15At);primitive.redraw();}).catch(()=>{}).finally(()=>m15Pending=false);
  }
  return btcHedgeReference(m15Bars,now,m15At,now-m15At<15000);
 }

 function restore(){try{const p=JSON.parse(localStorage.getItem(PREF)||'null');if(p){source.value='OKX_OPTIONS';mode.value=HEDGE_MODES.includes(p.hedgeMode)?p.hedgeMode:'hedge';group.value=p.group==='eow'?'eow':'5dte';slice.value=p.slice==='nearest'?'nearest':'all';gexRange.value=[5,10,18].includes(Number(p.gexRangePct))?String(p.gexRangePct):'10';toggle.checked=p.enabled!==false;dex.checked=p.dexEnabled!==false;gLine.checked=p.lineEnabled!==false;dashed.checked=p.dashed!==false;wells.checked=p.wells!==false;dLine.checked=p.dexLineEnabled!==false;}}catch{}try{srZonesToggle.checked=localStorage.getItem(SR_ZONES_KEY)!=='false';rthZonesToggle.checked=localStorage.getItem(RTH_ZONES_KEY)!=='false';}catch{}}
 function read(){snapshot=null;try{const s=JSON.parse(localStorage.getItem(cacheKey())||'null');if(valid(s))snapshot=s;}catch{}}
 restore();source.value='OKX_OPTIONS';source.disabled=true;read();
 function saveSetup(){const p={source:source.value,hedgeMode:mode.value,group:group.value,slice:slice.value,gexRangePct:Number(gexRange.value),enabled:toggle.checked,dexEnabled:dex.checked,lineEnabled:gLine.checked,dashed:dashed.checked,wells:wells.checked,dexLineEnabled:dLine.checked,srZonesEnabled:srZonesToggle.checked,rthZonesEnabled:rthZonesToggle.checked,dotsEnabled:false};writeSetupJSON(PREF,p);try{localStorage.setItem(SR_ZONES_KEY,String(srZonesToggle.checked));localStorage.setItem(RTH_ZONES_KEY,String(rthZonesToggle.checked));}catch{}return p;}
 function presentation(s){
  const selected=exposureSlice(s,slice.value),state=context(),liveSpot=state.live?state.bars?.at(-1)?.c:null,spot=liveSpot>0?liveSpot:s.spot,key=slice.value+':'+gexRange.value+':'+(selected?.sliceLabel??'all')+':'+spot;
  if(!selected)return null;
  if(derivedFrom===s&&derivedKey===key)return derived;
  derivedFrom=s;derivedKey=key;derived=btcExposureView(selected,{gexRangePct:Number(gexRange.value),referenceSpot:spot});return derived;
 }
 function persist(){
  if(!snapshot)return;try{localStorage.setItem(snapshot.source!=='BINANCE_OPTIONS'?KEY+':'+snapshot.source+':'+snapshot.group:KEY+':'+snapshot.group,JSON.stringify(snapshot));lastPersist=Date.now();}catch{}
 }
 function connect(){
  feed?.close();feed=null;
  if(document.hidden||context().symbol!==MARKET){streamState='paused';return;}
  const watcher=watchOkxExposure;
  feed=watcher({underlying:MARKET,group:group.value,
   onSnapshot:s=>{snapshot=s;error='';if(Date.now()-lastPersist>=60000)persist();update();},
   onStatus:s=>{streamState=s.state;error=s.detail;update();}
  });
 }
 let accelerationLines=[];
 function syncRthZones(){
  for(const line of accelerationLines)price.removePriceLine?.(line);accelerationLines=[];
  const state=context();if(!rthZonesToggle.checked||state.symbol!==MARKET||!price.createPriceLine||!valid(snapshot))return;
  const p=presentation(snapshot);if(!p)return;
  const closed=state.bars?.filter(bar=>Number.isFinite(state.step)&&bar.t+state.step<=(state.now??Date.now()))??[];
  for(const zone of btcGexAccelerationZones(closed,p.profile,p.mapping)){
   const color=zone.direction>0?'#35e5b1':'#ff7c70';
   accelerationLines.push(price.createPriceLine({price:zone.trigger,color,lineWidth:1,lineStyle:2,axisLabelVisible:true,title:'RTH phá '+(zone.direction>0?'↑':'↓')}));
   accelerationLines.push(price.createPriceLine({price:zone.target,color,lineWidth:2,axisLabelVisible:true,title:'RTH → GEX'}));
  }
 }
 let fieldCache=null;
 function paintField(scope,state,p,layout,toY){
   if(!dashed.checked&&!wells.checked)return;
   const bars=state.bars??[],spot=bars.at(-1)?.c;
   if(bars.length<15||!Number.isFinite(spot))return;
   const last=bars.at(-2);
   if(fieldCache?.profile!==p.profile||fieldCache.spot!==spot||fieldCache.last!==last||fieldCache.step!==state.step){
     let total=0;
     for(let i=bars.length-15;i<bars.length-1;i++){
       const b=bars[i],prev=bars[i-1]?.c??b.o;
       total+=Math.max(b.h,prev)-Math.min(b.l,prev);
     }
     const points=p.profile.bins.map(b=>({price:b.strike*p.mapping.ratio+p.mapping.offset,delta:b.sign*b.force/10}));
     fieldCache={profile:p.profile,spot,last,step:state.step,field:gammaField(points,spot,total/14)};
   }
   if(!fieldCache.field)return;
   const {x,half,font}=layout;
   drawField(scope.context,fieldCache.field,x,half,mode.value==='gex'?font*(gLine.checked?3:2)+14:font*6+18,scope.mediaSize.height,toY,font,dashed.checked,wells.checked);
 }
 const primitive=new SpectrumPrimitive(scope=>{
   const state=context();if(state.symbol!==MARKET||!valid(snapshot))return;
   const anchor=chart.timeScale().timeToCoordinate(state.anchor/1000);if(!Number.isFinite(anchor))return;
   const p=presentation(snapshot);if(!p)return;const both=toggle.checked&&dex.checked,layouts=exposureLayouts(scope.mediaSize.width,anchor,both),priceToY=v=>price.priceToCoordinate(v);
   if(toggle.checked){
    if(mode.value==='gex')drawGex({...scope,profile:p.profile,mapping:p.mapping,anchor,priceToY,lineProfile:gLine.checked,layout:layouts?.gex});
    else{
     const ref=m15Reference(state),selected=exposureSlice(snapshot,slice.value),spot=state.live&&state.bars?.at(-1)?.c>0?state.bars.at(-1).c:snapshot.spot;
     const model=btcHedgeSpectrum(selected,spot,Number(gexRange.value),mode.value,ref.move);
     const fresh=streamState==='live'&&Date.now()-snapshot.snapshotAt<=15000;
     drawBtcHedge({...scope,layout:layouts?.gex??gexLayout(scope.mediaSize.width,anchor),priceToY,model,ref,snapshot,fresh,label:'BTC '+(group.value==='eow'?'EOW':'5DTE')});
     const host=$('chart');if(host){host.dataset.btcHedgeMode=mode.value;host.dataset.btcHedgeMove=String(ref.move??'');host.dataset.btcHedgeMaxStrike=String(model?.peak?.strike??'');host.dataset.btcHedgePriceLive=String(ref.live);}
    }
   }
   if(dex.checked)drawDex({...scope,snapshot:p.dex,range:0,normalizeVisible:true,priceToY,lineProfile:dLine.checked,layout:layouts?.dex??exposureLayouts(scope.mediaSize.width,anchor,true)?.gex});
   if(srZonesToggle.checked)drawBtcGexDexZones({...scope,zones:btcGexDexZones({profile:p.profile,dex:p.dex,spot:state.bars?.at(-1)?.c??snapshot.spot,referenceSpot:snapshot.spot,bars:state.bars??[],step:state.step,now:state.now??Date.now()}),priceToY});
   if(toggle.checked)paintField(scope,state,p,layouts?.gex??gexLayout(scope.mediaSize.width,anchor),priceToY);
 });price.attachPrimitive(primitive);
 const clock=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
 function update(){
   const now=Date.now(),isValid=valid(snapshot,now),p=isValid?presentation(snapshot):null;
   syncRthZones();
   $('btc-options-help').textContent=source.value==='OKX_OPTIONS'?okxHelp:source.value==='DERIBIT_OPTIONS'?deribitHelp:binanceHelp;
   const live=isValid&&streamState==='live'&&now-snapshot.snapshotAt<=15000&&(source.value==='DERIBIT_OPTIONS'||source.value==='OKX_OPTIONS'||(now-(snapshot?.greeksOldestAt??0)<=15000&&now-(snapshot?.oiOldestAt??0)<=150000));
   const state=live?(source.value==='DERIBIT_OPTIONS'?'Greeks LIVE · OI trễ 8h':'LIVE'):streamState==='rest'?'REST dự phòng':streamState==='paused'?'Tạm dừng':streamState==='reconnecting'?'Đang nối lại':'Chờ dữ liệu mới';
   const selected=isValid?exposureSlice(snapshot,slice.value):null;
   const gross=rows=>rows.reduce((sum,r)=>sum+r.call-r.put,0),total=isValid?gross(snapshot.rows):0,part=selected?gross(selected.rows):0;
   status.textContent=sourceName()+' · '+state+(isValid?' · Tính lúc '+clock(snapshot.snapshotAt)+' (VN) · Greeks '+(snapshot.greeksOldestAt?clock(snapshot.greeksOldestAt):'bản lưu')+(source.value==='DERIBIT_OPTIONS'?' · OI nhận '+clock(snapshot.oiOldestAt)+' (OI thực tế khoảng '+clock(snapshot.oiEffectiveAt)+')':' · OI '+clock(snapshot.oiOldestAt))+' · '+snapshot.activeContracts+'/'+snapshot.contracts+' hợp đồng · '+snapshot.expirations.length+' kỳ · index '+snapshot.spot.toFixed(2)+(source.value!=='BINANCE_OPTIONS'?' USD':' USDT')+(p?' · GEX ±'+p.rangePct+'%: '+p.visibleStrikes+' strike · DEX ±'+p.rangePct+'%: '+p.dexVisibleStrikes+' strike':' · Chờ dữ liệu kỳ gần nhất')+(slice.value==='nearest'&&selected?' · Đáo hạn '+clock(selected.expiryAt)+' · '+(total?100*part/total:0).toFixed(1)+'% gross GEX của nhóm':'')+'.':' · Chờ đủ quyền chọn; phổ hết hạn được ẩn.')+(error?' '+error:'');
   panel.querySelector('summary').textContent=(mode.value==='hedge'?'Hedge Pressure':mode.value==='sensitivity'?'Gamma Sensitivity':'GEX / DEX')+' '+SHORT+' · '+sourceName()+' · '+(slice.value==='nearest'?'Kỳ gần nhất':group.value==='eow'?'EOW':'5DTE')+' · '+state;
   const node=document.getElementById('chart');
   if(node){node.dataset.btcExposureSource=source.value;node.dataset.btcExposureOiDelayHours=source.value==='DERIBIT_OPTIONS'?'8':source.value==='OKX_OPTIONS'?'':'0';node.dataset.btcExposureTransport=snapshot?.transport??'';node.dataset.btcExposureRangePct=gexRange.value;node.dataset.btcDexRangePct=gexRange.value;node.dataset.btcExposureLive=String(live);node.dataset.btcExposureSnapshotAt=String(snapshot?.snapshotAt??0);node.dataset.btcExposureOiAt=String(snapshot?.oiOldestAt??0);node.dataset.btcExposureSlice=slice.value;if(p){node.dataset.btcExposureLow=String(p.lo);node.dataset.btcExposureHigh=String(p.hi);node.dataset.btcExposureVisibleStrikes=String(p.visibleStrikes);}}
   primitive.redraw();
 }
 const publishZoneToggle=(zone,enabled)=>globalThis.dispatchEvent?.(new CustomEvent(ZONE_EVENT,{detail:{zone,enabled}}));
 globalThis.addEventListener?.(ZONE_EVENT,event=>{if(event.detail?.zone==='sr')srZonesToggle.checked=Boolean(event.detail.enabled);if(event.detail?.zone==='rth')rthZonesToggle.checked=Boolean(event.detail.enabled);if(!['sr','rth'].includes(event.detail?.zone))return;try{saveSetup();}catch{}update();});
 for(const el of [toggle,dex,gLine,dashed,wells,dLine,slice,gexRange,mode])el.addEventListener('change',()=>{try{saveSetup();}catch{}update();});
 srZonesToggle.addEventListener('change',()=>{publishZoneToggle('sr',srZonesToggle.checked);try{saveSetup();}catch{}update();});
 rthZonesToggle.addEventListener('change',()=>{publishZoneToggle('rth',rthZonesToggle.checked);try{saveSetup();}catch{}update();});
 for(const control of [group,source])control.addEventListener('change',()=>{persist();feed?.close();feed=null;snapshot=null;error='';read();derivedFrom=null;lastPersist=0;try{saveSetup();}catch{}connect();update();});
 button.addEventListener('click',()=>{connect();update();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){persist();feed?.close();feed=null;streamState='paused';update();}else{connect();update();}});
 window.addEventListener('pagehide',()=>{persist();feed?.close();feed=null;});
 window.addEventListener('pageshow',()=>{if(!feed)connect();});
 setInterval(update,5000);update();connect();return {update,saveSetup,redraw:()=>primitive.redraw()};
}
