import {btcSpectrumScale} from './btc-display-profile.mjs?v=20261204-btc-scale1';
import {writeSetupJSON} from './chart-setup-state.mjs?v=20261204-setup-quota1';
import {fetchOptionsExposure,validOptionsSnapshot} from './binance-options.mjs?v=20261204-native4';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261204-native4';
import {drawGex} from './gex-profile.mjs?v=20261204-btc-scale1';
import {gexPotentialCurve} from './gex-potential.mjs?v=20261204-native4';
import {drawDex,exposureLayouts} from './dex-tradytics.mjs?v=20261204-btc-scale1';

export function mountGex({chart,price,context}){
 const MARKET=context().symbol,SHORT=MARKET.replace('USDT',''),KEY='netflow-ml:'+MARKET+':options:v1',PREF='netflow-ml:'+MARKET+':exposure-display:v1';
 const label=document.createElement('label');label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox" checked>Phổ GEX BTC'.replaceAll('BTC',SHORT);
 document.getElementById('cvd-spectrum-toggle').closest('label').after(label);
 const panel=document.createElement('details');panel.id='gex-settings';
 panel.innerHTML='<summary>GEX / DEX · Binance</summary><div class="btc-options-panel"><label>Đáo hạn <select id="btc-options-group"><option value="5dte">5DTE · 5 ngày tới</option><option value="eow">EOW · tới đáo hạn thứ Sáu</option></select></label><label><input id="dex-spectrum-toggle" type="checkbox" checked>Phổ DEX BTC</label><label><input id="gex-line-toggle" type="checkbox" checked>Line thế năng GEX</label><label><input id="dex-line-toggle" type="checkbox" checked>Line thế năng DEX</label><button id="btc-options-refresh">Cập nhật GEX + DEX Binance</button><small id="btc-options-status" role="status"></small><small>Binance Options · BTC · tự cập nhật mỗi 5 phút khi mở trang. GEX = gamma × OI × BTC² × 1%; Call dương, Put âm (quy ước mô hình). DEX = delta × OI × BTC, đơn vị USDT. Đây là exposure tính từ tổng OI, không phải vị thế ròng dealer. Strike giữ nguyên giá BTC. Biên độ phổ được chuẩn hóa riêng theo các strike đang thấy; độ dài hai phổ không dùng để so sánh đơn vị GEX với DEX. Line thế năng theo vùng biến động BTC. Phân phiên New York của các chỉ báo DVP vẫn được giữ.</small></div>'.replaceAll('BTC',SHORT);
 const style=document.createElement('style');style.textContent='#gex-settings summary{cursor:pointer;font-size:12px}.btc-options-panel{position:fixed;right:8px;top:65px;z-index:210;display:flex;flex-direction:column;gap:10px;width:min(390px,calc(100vw - 40px));max-height:75dvh;overflow:auto;padding:12px;border:1px solid #496178;border-radius:8px;background:#101e30;color:#e2e8f0;white-space:normal}.btc-options-panel label{display:flex;align-items:center;gap:6px}.btc-options-panel small{font-size:11px;line-height:1.5}.btc-options-panel button,.btc-options-panel select{min-height:36px;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px}';
 panel.append(style);document.querySelector('.chart-actions').append(panel);
 const $=id=>document.getElementById(id),toggle=label.querySelector('input'),group=$('btc-options-group'),status=$('btc-options-status'),button=$('btc-options-refresh');
 const dex=$('dex-spectrum-toggle'),gLine=$('gex-line-toggle'),dLine=$('dex-line-toggle');
 let snapshot=null,busy=false,error='',nextAt=0,derived=null,derivedFrom=null;
 function restore(){try{const p=JSON.parse(localStorage.getItem(PREF)||'null');if(p){group.value=p.group==='eow'?'eow':'5dte';toggle.checked=p.enabled!==false;dex.checked=p.dexEnabled!==false;gLine.checked=p.lineEnabled!==false;dLine.checked=p.dexLineEnabled!==false;}}catch{}}
 function read(){snapshot=null;try{const s=JSON.parse(localStorage.getItem(KEY+':'+group.value)||'null');if(validOptionsSnapshot(s,Date.now(),group.value,MARKET))snapshot=s;}catch{}}
 restore();read();
 function saveSetup(){const p={source:'BINANCE_OPTIONS',group:group.value,enabled:toggle.checked,dexEnabled:dex.checked,lineEnabled:gLine.checked,dexLineEnabled:dLine.checked,dotsEnabled:false};writeSetupJSON(PREF,p);return p;}
 function presentation(s,rangePct){
  if(derivedFrom===s&&derived?.rangePct===rangePct)return derived;
  const peak=Math.max(1e-30,...s.rows.flatMap(r=>[r.call,-r.put]));
  const mapping={ratio:1,offset:0},name=s.group==='eow'?'EOW':'5DTE';
  const profile={label:'GEX '+SHORT+' '+name,view:'call-put',relativeToViewport:true,zeroGamma:null,bins:s.rows.map(r=>({strike:r.strike,force:Math.abs(r.net)/peak*10,sign:Math.sign(r.net),callForce:r.call/peak*10,putForce:-r.put/peak*10})),potential:gexPotentialCurve(s.rows,s.spot,{rangePct})};
  derivedFrom=s;derived={profile,mapping,rangePct,dex:{potentialRangePct:rangePct,label:'DEX '+SHORT+' '+name,spot:s.spot,mapping,rows:s.rows.map(r=>({strike:r.strike,call:r.callDex,put:r.putDex,net:r.netDex}))}};return derived;
 }
 const primitive=new SpectrumPrimitive(scope=>{
   const state=context();if(state.symbol!==MARKET||!validOptionsSnapshot(snapshot,Date.now(),group.value,MARKET))return;
   const anchor=chart.timeScale().timeToCoordinate(state.anchor/1000);if(!Number.isFinite(anchor))return;
   const scale=btcSpectrumScale(state.bars,{now:state.now,step:state.step}),p=presentation(snapshot,scale.potentialRangePct),both=toggle.checked&&dex.checked,layouts=exposureLayouts(scope.mediaSize.width,anchor,both),priceToY=v=>price.priceToCoordinate(v);
   if(toggle.checked)drawGex({...scope,profile:p.profile,mapping:p.mapping,anchor,priceToY,lineProfile:gLine.checked,layout:layouts?.gex});
   if(dex.checked)drawDex({...scope,snapshot:p.dex,range:0,normalizeVisible:true,priceToY,lineProfile:dLine.checked,layout:layouts?.dex??exposureLayouts(scope.mediaSize.width,anchor,true)?.gex});
 });price.attachPrimitive(primitive);
 const clock=t=>new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
 function update({refresh=true}={}){
   const valid=validOptionsSnapshot(snapshot,Date.now(),group.value,MARKET),age=snapshot?Math.max(0,Math.floor((Date.now()-snapshot.snapshotAt)/60000)):null;
   status.textContent=(valid?'Cập nhật '+clock(snapshot.snapshotAt)+' (VN) · '+age+' phút · OI từ '+clock(snapshot.oiOldestAt)+' · '+snapshot.activeContracts+'/'+snapshot.contracts+' hợp đồng · '+snapshot.expirations.length+' ngày đáo hạn · '+(snapshot.transport??'REST')+'.':snapshot?'Snapshot cũ/hết hạn; tạm ẩn phổ.':'Chưa có dữ liệu quyền chọn '+SHORT+'.')+(busy?' Đang tải…':error?' '+error:'');
   panel.querySelector('summary').textContent='GEX / DEX '+SHORT+' · '+(group.value==='eow'?'EOW':'5DTE')+' · '+(valid?'Binance':'chờ dữ liệu');
   primitive.redraw();if(refresh&&!document.hidden&&context().symbol===MARKET&&Date.now()>=nextAt&&!busy)void refreshData();
 }
 async function refreshData(){
   if(busy)return;busy=true;button.disabled=true;nextAt=Date.now()+5*60000;const requested=group.value;error='';update({refresh:false});
   try{const s=await fetchOptionsExposure({group:requested,underlying:MARKET});if(group.value!==requested)return;snapshot=s;try{localStorage.setItem(KEY+':'+requested,JSON.stringify(s));}catch{}}
   catch(e){error=e.message+'. Giữ bản còn hạn nếu có; không thay bằng OI futures.';}
   finally{busy=false;button.disabled=false;update({refresh:false});}
 }
 for(const el of [toggle,dex,gLine,dLine])el.addEventListener('change',()=>{try{saveSetup();}catch{}update({refresh:false});});
 group.addEventListener('change',()=>{read();derivedFrom=null;nextAt=0;try{saveSetup();}catch{}update();});
 button.addEventListener('click',()=>{nextAt=0;void refreshData();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)update();});
 setInterval(()=>update(),30000);update();return {update,saveSetup};
}
