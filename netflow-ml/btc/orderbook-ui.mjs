import {createRedrawGate} from './render-budget.mjs?v=20261204-perf1';
import {drawBtcBook,createBookGeometryCache} from './orderbook-btc-display.mjs?v=20261204-ob-fix1';
import {OkxDepthFeed} from './okx-depth.mjs?v=20261205-hybrid3';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261204-native4';

export function mountOrderBook({chart,price,host,actions,symbolControl}){
  const key='dvp-native-btcusdt:orderbook:v1';let options={enabled:true,spectrumEnabled:true,step:0,width:.25,zoom:'auto',enhance:true,values:true};
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&typeof saved==='object')options={...options,...saved};}catch{}
  options.enabled=options.enabled!==false;options.spectrumEnabled=options.spectrumEnabled!==false;options.step=[0,.01,.05,.1,.25,.5,1,2,5,10,25,50,100,250,500].includes(options.step)?options.step:0;options.width=[.1,.18,.25].includes(options.width)?options.width:.18;
  options.zoom=options.zoom==='off'?'off':'auto';options.enhance=options.enhance!==false;
  let book=null,state='connecting',drawing=0;
  const button=document.createElement('button');button.id='orderbook-toggle';button.type='button';button.title='Lệnh chờ OKX BTC-USDT-SWAP: Bid xanh / Ask đỏ cam';
  const settings=document.createElement('details');settings.id='orderbook-settings';
  settings.innerHTML='<summary aria-label="Cài đặt Order Book">OB ⚙</summary><div class="orderbook-panel"><label>Bước giá <select id="orderbook-step"><option value="0">Tự động</option><option>0.01</option><option>0.05</option><option>0.1</option><option>0.25</option><option>0.5</option><option>1</option><option>2</option><option>5</option><option>10</option><option>25</option><option>50</option><option>100</option><option>250</option><option>500</option></select></label><label>Độ rộng <select id="orderbook-width"><option value="0.1">10%</option><option value="0.18">18%</option><option value="0.25">25%</option></select></label><label>Phóng đại dọc <select id="orderbook-zoom"><option value="auto">Tự động · góc trái, giá riêng</option><option value="off">Tắt · bám giá chart</option></select></label><label><input id="orderbook-spectrum" type="checkbox">Phổ OB · Bid / Ask</label><label><input id="orderbook-enhance" type="checkbox">Rõ lệnh nhỏ (√)</label><label><input id="orderbook-values" type="checkbox">Khối lượng</label><fieldset class="ob-gex-toggles"><legend>Vùng GEX</legend><label><input id="ob-gex-sr" type="checkbox">HT / KC GEX + DEX</label><label><input id="ob-gex-rth" type="checkbox">Thoát nén RTH → GEX</label></fieldset><small>Bid: mua chờ · Ask: bán chờ. Khối lượng BTC. Độ rộng √ giúp nhìn lệnh nhỏ; bật phóng đại ở góc trái dùng thang giá riêng có ghi hai biên. Tắt phóng đại để phổ bám đúng trục giá chart. Chỉ vẽ vùng dữ liệu OKX đang cung cấp. Bid/Ask là lệnh chờ, không phải giao dịch đã khớp.</small></div>';
  const style=document.createElement('style');style.textContent='#orderbook-toggle{font-variant-numeric:tabular-nums}#orderbook-toggle[data-state=live]{color:#49e3b7}#orderbook-toggle[data-state=offline]{color:#ffb46b}#orderbook-settings{flex:0 0 auto;margin:0;padding:0;border:0;background:transparent}#orderbook-settings>summary{cursor:pointer;padding:5px 7px;font:600 12px system-ui;color:#cedbea;white-space:nowrap}#orderbook-settings .orderbook-panel{position:absolute;right:8px;top:100%;z-index:65;width:min(330px,calc(100vw - 24px));padding:12px;border:1px solid #48617b;border-radius:6px;background:#101c2d;color:#dce8f6;box-shadow:0 8px 22px #0008;display:grid;gap:12px;font:14px/1.45 system-ui;pointer-events:auto}#orderbook-settings:not([open]) .orderbook-panel{display:none}#orderbook-settings label{display:flex;align-items:center;justify-content:space-between;gap:10px}#orderbook-settings select{font:inherit;padding:4px 7px}#orderbook-settings .ob-gex-toggles{display:grid;gap:8px;margin:0;padding:8px;border:1px solid #3e556f;border-radius:5px}#orderbook-settings .ob-gex-toggles legend{padding:0 4px;font-size:12px;color:#ffe4a0}#orderbook-settings .ob-gex-toggles label{justify-content:flex-start}#orderbook-settings small{font-size:12px;color:#aebfd3}.chart-head:has(#orderbook-settings[open]){z-index:70!important}';
  host.append(style);const anchor=actions.querySelector('#fullscreen');if(anchor)anchor.after(button,settings);else actions.append(button,settings);
  const stepInput=settings.querySelector('#orderbook-step'),widthInput=settings.querySelector('#orderbook-width'),spectrumInput=settings.querySelector('#orderbook-spectrum'),valueInput=settings.querySelector('#orderbook-values');
  const zoomInput=settings.querySelector('#orderbook-zoom'),enhanceInput=settings.querySelector('#orderbook-enhance');zoomInput.value=options.zoom;enhanceInput.checked=options.enhance;
  const srZonesInput=settings.querySelector('#ob-gex-sr'),rthZonesInput=settings.querySelector('#ob-gex-rth'),SR_ZONES_KEY='netflow-ml:BTCUSDT:gex-dex-zones:v1',RTH_ZONES_KEY='netflow-ml:BTCUSDT:gex-rth-zones:v1',ZONE_EVENT='netflow-ml:btc:gex-zone-visibility';
  stepInput.value=String(options.step);widthInput.value=String(options.width);spectrumInput.checked=options.spectrumEnabled;valueInput.checked=options.values;
  try{srZonesInput.checked=localStorage.getItem(SR_ZONES_KEY)!=='false';rthZonesInput.checked=localStorage.getItem(RTH_ZONES_KEY)!=='false';}catch{srZonesInput.checked=true;rthZonesInput.checked=true;}
  const publishZoneToggle=(zone,enabled)=>globalThis.dispatchEvent?.(new CustomEvent(ZONE_EVENT,{detail:{zone,enabled}}));
  srZonesInput.addEventListener('change',()=>publishZoneToggle('sr',srZonesInput.checked));rthZonesInput.addEventListener('change',()=>publishZoneToggle('rth',rthZonesInput.checked));
  globalThis.addEventListener?.(ZONE_EVENT,event=>{if(event.detail?.zone==='sr')srZonesInput.checked=Boolean(event.detail.enabled);if(event.detail?.zone==='rth')rthZonesInput.checked=Boolean(event.detail.enabled);});
  const persist=()=>{try{localStorage.setItem(key,JSON.stringify(options));}catch{}};
  const displayState=()=>{
    button.setAttribute('aria-pressed',String(options.enabled));button.dataset.state=options.enabled?state:'off';
    button.textContent=!options.enabled?'Order Book: TẮT':state==='live'?`Order Book: LIVE · ${book?.transport==='WS20'?'20 mức':book?.transport??''}`:state==='offline'?'Order Book: MẤT KẾT NỐI':'Order Book: ĐANG NẠP';
    host.dataset.orderbookState=options.enabled?state:'off';host.dataset.orderbookSymbol=symbolControl.value;host.dataset.orderbookPaintHz='4';
  };
  const geometryCache=createBookGeometryCache();
  const primitive=new SpectrumPrimitive(scope=>{
    host.dataset.orderbookRows='0';host.dataset.orderbookMagnified='false';
    const {width,height}=scope.mediaSize;
    if(!options.enabled||!options.spectrumEnabled||state!=='live'||!book||width<100||height<40)return;
    const a=price.coordinateToPrice(0),b=price.coordinateToPrice(height);
    const scaleReady=Number.isFinite(a)&&Number.isFinite(b);
    if(!scaleReady&&options.zoom!=='auto')return;
    const low=scaleReady?Math.min(a,b):-Infinity,high=scaleReady?Math.max(a,b):Infinity,priceToY=p=>price.priceToCoordinate(p);
    const geometry=geometryCache(book,{low,high,height,priceToY,step:options.step,zoom:options.zoom});
    const g=drawBtcBook({...scope,book,options,priceToY,low,high,geometry});
    if(g){host.dataset.orderbookRows=String(g.count);host.dataset.orderbookStep=String(g.step);host.dataset.orderbookMagnified=String(g.magnified);host.dataset.orderbookScale=options.enhance?'sqrt':'linear';host.dataset.orderbookBandLow=String(g.low);host.dataset.orderbookBandHigh=String(g.high);}
  });
  price.attachPrimitive(primitive);
  const paintGate=createRedrawGate(()=>{if(!document.hidden&&!drawing)drawing=requestAnimationFrame(()=>{drawing=0;primitive.redraw();});},{interval:250});
  const redraw=()=>paintGate.request();
  const feed=new OkxDepthFeed({onState:(next,error)=>{state=next;button.title=error?`Order Book OKX: ${error}`:'Lệnh chờ OKX BTC-USDT-SWAP: Bid xanh / Ask đỏ cam';displayState();redraw();},onBook:next=>{book=next;if(next?.coverage===20)button.title='Order Book dự phòng · 20 mức Bid/Ask gần nhất · đang chờ đồng bộ sổ lệnh đầy đủ';host.dataset.orderbookUpdatedAt=next?String(Date.now()):'';host.dataset.orderbookTransport=next?.transport??'';displayState();redraw();}});
  const restart=()=>{book=null;if(options.enabled&&!document.hidden){feed.start(symbolControl.value);}else{feed.stop();state=document.hidden?'offline':'connecting';displayState();redraw();}};
  button.addEventListener('click',()=>{options.enabled=!options.enabled;persist();restart();});
  spectrumInput.addEventListener('change',()=>{options.spectrumEnabled=spectrumInput.checked;persist();redraw();});
  for(const input of [stepInput,widthInput,valueInput,zoomInput,enhanceInput])input.addEventListener('change',()=>{options.step=Number(stepInput.value);options.width=Number(widthInput.value);options.values=valueInput.checked;options.zoom=zoomInput.value;options.enhance=enhanceInput.checked;persist();redraw();});
  settings.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();settings.open=false;}});
  document.addEventListener('pointerdown',event=>{if(!settings.contains(event.target))settings.open=false;});
  symbolControl.addEventListener('change',restart);document.addEventListener('visibilitychange',restart);
  window.addEventListener('pagehide',()=>{feed.stop();});window.addEventListener('pageshow',event=>{if(event.persisted)restart();});
  restart();return {feed,primitive};
}




