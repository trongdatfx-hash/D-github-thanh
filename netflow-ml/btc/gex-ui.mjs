import {watchOptionsExposure,exposureSlice} from './binance-options-live.mjs?v=20261204-btc-live1';
import {btcExposureView} from './btc-exposure-view.mjs?v=20261204-btc-live2';
import {writeSetupJSON} from './chart-setup-state.mjs?v=20261204-setup-quota1';
import {validOptionsSnapshot} from './binance-options.mjs?v=20261204-native4';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261204-native4';
import {drawGex} from './gex-profile.mjs?v=20261204-btc-scale1';
import {drawDex,exposureLayouts} from './dex-tradytics.mjs?v=20261204-btc-scale1';

export function mountGex({chart,price,context}){
 const MARKET=context().symbol,SHORT=MARKET.replace('USDT',''),KEY='netflow-ml:'+MARKET+':options:v1',PREF='netflow-ml:'+MARKET+':exposure-display:v1';
 const label=document.createElement('label');label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox" checked>Phổ GEX BTC'.replaceAll('BTC',SHORT);
 document.getElementById('cvd-spectrum-toggle').closest('label').after(label);
 const panel=document.createElement('details');panel.id='gex-settings';
 panel.innerHTML='<summary>GEX / DEX · Binance</summary><div class="btc-options-panel"><label>Đáo hạn <select id="btc-options-group"><option value="5dte">5DTE · 5 ngày tới</option><option value="eow">EOW · tới đáo hạn thứ Sáu</option></select></label><label>Xem <select id="btc-options-slice"><option value="all">Tổng nhóm đáo hạn</option><option value="nearest">Kỳ đáo hạn gần nhất</option></select></label><label>Vùng GEX / DEX <select id="btc-gex-range"><option value="5">±5%</option><option value="10" selected>±10%</option><option value="18">±18%</option></select></label><label><input id="dex-spectrum-toggle" type="checkbox" checked>Phổ DEX BTC</label><label><input id="gex-line-toggle" type="checkbox" checked>Line thế năng GEX</label><label><input id="dex-line-toggle" type="checkbox" checked>Line thế năng DEX</label><button id="btc-options-refresh">Kết nối lại GEX + DEX</button><small id="btc-options-status" role="status"></small><small>Binance Options · BTC · kết nối liên tục khi trang hiển thị. Greeks nguồn 1 giây; tính lại phổ tối đa mỗi 5 giây; OI nguồn 60 giây. Tự nối lại khi mất mạng. Nhãn LIVE chỉ hiện khi Greeks và OI đều còn mới. GEX = gamma × OI × BTC² × 1%; Call dương, Put âm (quy ước mô hình). DEX = delta × OI × BTC, đơn vị USDT. Đây là exposure tính từ tổng OI, không phải vị thế ròng dealer. Strike giữ nguyên giá BTC. Biên độ phổ được chuẩn hóa riêng theo các strike đang thấy; độ dài hai phổ không dùng để so sánh đơn vị GEX với DEX. Phổ và line GEX/DEX cùng dùng vùng đã chọn ±5/10/18% quanh giá index BTC mới nhất. Dữ liệu ngoài vùng vẫn được lưu. Line là tổng hợp tương đối tại strike, không phải dự báo giá hay đường gamma tái định giá. Phân phiên New York của các chỉ báo DVP vẫn được giữ.</small></div>'.replaceAll('BTC',SHORT);
 const style=document.createElement('style');style.textContent='#gex-settings summary{cursor:pointer;font-size:12px}.btc-options-panel{position:fixed;right:8px;top:65px;z-index:210;display:flex;flex-direction:column;gap:10px;width:min(390px,calc(100vw - 40px));max-height:75dvh;overflow:auto;padding:12px;border:1px solid #496178;border-radius:8px;background:#101e30;color:#e2e8f0;white-space:normal}.btc-options-panel label{display:flex;align-items:center;gap:6px}.btc-options-panel small{font-size:11px;line-height:1.5}.btc-options-panel button,.btc-options-panel select{min-height:36px;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px}';
 panel.append(style);document.querySelector('.chart-actions').append(panel);
 const $=id=>document.getElementById(id),toggle=label.querySelector('input'),group=$('btc-options-group'),status=$('btc-options-status'),button=$('btc-options-refresh');
 const dex=$('dex-spectrum-toggle'),gLine=$('gex-line-toggle'),dLine=$('dex-line-toggle'),slice=$('btc-options-slice'),gexRange=$('btc-gex-range');
 let snapshot=null,error='',derived=null,derivedFrom=null,derivedKey='',feed=null,streamState='connecting',lastPersist=0;
 function restore(){try{const p=JSON.parse(localStorage.getItem(PREF)||'null');if(p){group.value=p.group==='eow'?'eow':'5dte';slice.value=p.slice==='nearest'?'nearest':'all';gexRange.value=[5,10,18].includes(Number(p.gexRangePct))?String(p.gexRangePct):'10';toggle.checked=p.enabled!==false;dex.checked=p.dexEnabled!==false;gLine.checked=p.lineEnabled!==false;dLine.checked=p.dexLineEnabled!==false;}}catch{}}
 function read(){snapshot=null;try{const s=JSON.parse(localStorage.getItem(KEY+':'+group.value)||'null');if(validOptionsSnapshot(s,Date.now(),group.value,MARKET))snapshot=s;}catch{}}
 restore();read();
 function saveSetup(){const p={source:'BINANCE_OPTIONS',group:group.value,slice:slice.value,gexRangePct:Number(gexRange.value),enabled:toggle.checked,dexEnabled:dex.checked,lineEnabled:gLine.checked,dexLineEnabled:dLine.checked,dotsEnabled:false};writeSetupJSON(PREF,p);return p;}
 function presentation(s){
  const selected=exposureSlice(s,slice.value),key=slice.value+':'+gexRange.value+':'+(selected?.sliceLabel??'all');
  if(!selected)return null;
  if(derivedFrom===s&&derivedKey===key)return derived;
  derivedFrom=s;derivedKey=key;derived=btcExposureView(selected,{gexRangePct:Number(gexRange.value)});return derived;
 }
 function persist(){
  if(!snapshot)return;try{localStorage.setItem(KEY+':'+snapshot.group,JSON.stringify(snapshot));lastPersist=Date.now();}catch{}
 }
 function connect(){
  feed?.close();feed=null;
  if(document.hidden||context().symbol!==MARKET){streamState='paused';return;}
  feed=watchOptionsExposure({underlying:MARKET,group:group.value,
   onSnapshot:s=>{snapshot=s;error='';if(Date.now()-lastPersist>=60000)persist();update();},
   onStatus:s=>{streamState=s.state;error=s.detail;update();}
  });
 }
 const primitive=new SpectrumPrimitive(scope=>{
   const state=context();if(state.symbol!==MARKET||!validOptionsSnapshot(snapshot,Date.now(),group.value,MARKET))return;
   const anchor=chart.timeScale().timeToCoordinate(state.anchor/1000);if(!Number.isFinite(anchor))return;
   const p=presentation(snapshot);if(!p)return;const both=toggle.checked&&dex.checked,layouts=exposureLayouts(scope.mediaSize.width,anchor,both),priceToY=v=>price.priceToCoordinate(v);
   if(toggle.checked)drawGex({...scope,profile:p.profile,mapping:p.mapping,anchor,priceToY,lineProfile:gLine.checked,layout:layouts?.gex});
   if(dex.checked)drawDex({...scope,snapshot:p.dex,range:0,normalizeVisible:true,priceToY,lineProfile:dLine.checked,layout:layouts?.dex??exposureLayouts(scope.mediaSize.width,anchor,true)?.gex});
 });price.attachPrimitive(primitive);
 const clock=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
 function update(){
   const now=Date.now(),valid=validOptionsSnapshot(snapshot,now,group.value,MARKET),p=valid?presentation(snapshot):null;
   const live=streamState==='live'&&now-(snapshot?.greeksOldestAt??0)<=15000&&now-(snapshot?.oiOldestAt??0)<=150000;
   const state=live?'LIVE':streamState==='paused'?'Tạm dừng':streamState==='reconnecting'?'Đang nối lại':'Chờ dữ liệu mới';
   const selected=valid?exposureSlice(snapshot,slice.value):null;
   const gross=rows=>rows.reduce((sum,r)=>sum+r.call-r.put,0),total=valid?gross(snapshot.rows):0,part=selected?gross(selected.rows):0;
   status.textContent=state+(valid?' · Tính lúc '+clock(snapshot.snapshotAt)+' (VN) · Greeks '+(snapshot.greeksOldestAt?clock(snapshot.greeksOldestAt):'bản lưu')+' · OI '+clock(snapshot.oiOldestAt)+' · '+snapshot.activeContracts+'/'+snapshot.contracts+' hợp đồng · '+snapshot.expirations.length+' kỳ · index '+snapshot.spot.toFixed(2)+' USDT'+(p?' · GEX ±'+p.rangePct+'%: '+p.visibleStrikes+' strike · DEX ±'+p.rangePct+'%: '+p.dexVisibleStrikes+' strike':' · Chờ dữ liệu kỳ gần nhất')+(slice.value==='nearest'&&selected?' · Đáo hạn '+clock(selected.expiryAt)+' · '+(total?100*part/total:0).toFixed(1)+'% gross GEX của nhóm':'')+'.':' · Chờ đủ quyền chọn; phổ hết hạn được ẩn.')+(error?' '+error:'');
   panel.querySelector('summary').textContent='GEX / DEX '+SHORT+' · '+(slice.value==='nearest'?'Kỳ gần nhất':group.value==='eow'?'EOW':'5DTE')+' · '+state;
   const node=document.getElementById('chart');
   if(node){node.dataset.btcExposureRangePct=gexRange.value;node.dataset.btcDexRangePct=gexRange.value;node.dataset.btcExposureLive=String(live);node.dataset.btcExposureSnapshotAt=String(snapshot?.snapshotAt??0);node.dataset.btcExposureOiAt=String(snapshot?.oiOldestAt??0);node.dataset.btcExposureSlice=slice.value;if(p){node.dataset.btcExposureLow=String(p.lo);node.dataset.btcExposureHigh=String(p.hi);node.dataset.btcExposureVisibleStrikes=String(p.visibleStrikes);}}
   primitive.redraw();
 }
 for(const el of [toggle,dex,gLine,dLine,slice,gexRange])el.addEventListener('change',()=>{try{saveSetup();}catch{}update();});
 group.addEventListener('change',()=>{feed?.close();feed=null;read();derivedFrom=null;lastPersist=0;try{saveSetup();}catch{}connect();update();});
 button.addEventListener('click',()=>{connect();update();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){persist();feed?.close();feed=null;streamState='paused';update();}else{connect();update();}});
 window.addEventListener('pagehide',()=>{persist();feed?.close();feed=null;});
 window.addEventListener('pageshow',()=>{if(!feed)connect();});
 setInterval(update,5000);update();connect();return {update,saveSetup};
}
