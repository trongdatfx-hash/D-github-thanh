import {buildOptionsExposure,validOptionsSnapshot} from './binance-options.mjs?v=20261204-native4';
export const DERIBIT_WS='wss://www.deribit.com/ws/api/v2';
export const DERIBIT_OI_DELAY_MS=8*3600000;
export function deribitContracts(instruments,now,group='5dte'){
 if(!['5dte','eow'].includes(group))throw Error('Nhóm đáo hạn không hợp lệ');
 const all=instruments.filter(c=>c.kind==='option'&&c.base_currency==='BTC'&&c.settlement_currency==='BTC'&&c.is_active&&c.expiration_timestamp>now);
 let end=now+5*86400000;
 if(group==='eow')end=Math.min(...all.filter(c=>new Date(c.expiration_timestamp).getUTCDay()===5).map(c=>c.expiration_timestamp));
 const selected=all.filter(c=>c.expiration_timestamp<=end);
 if(!selected.length)throw Error('Deribit chưa có quyền chọn BTC trong nhóm');
 return selected;
}
export function buildDeribitExposure({instruments,tickers,group='5dte',now=Date.now(),spot}){
 const chosen=deribitContracts(instruments,now,group),info={optionSymbols:[]},marks=[],openInterest=[],times=[];
 for(const c of chosen){
  const r=tickers.get(c.instrument_name);
  if(!r||!Number.isFinite(r.timestamp)||now-r.timestamp>15*60000||r.timestamp>now+60000)throw Error('Chờ ticker '+c.instrument_name);
  if(!Number.isFinite(r.open_interest)||r.open_interest<0)throw Error('Thiếu OI '+c.instrument_name);
  if(!['call','put'].includes(c.option_type)||!Number.isFinite(c.strike)||c.strike<=0||c.contract_size!==1)throw Error('Quy cách hợp đồng Deribit chưa hỗ trợ');
  const date=new Date(c.expiration_timestamp).toISOString().slice(2,10).replaceAll('-','');
  const symbol='BTC-'+date+'-'+c.strike+'-'+(c.option_type==='call'?'C':'P');
  info.optionSymbols.push({symbol,underlying:'BTCUSDT',expiryDate:c.expiration_timestamp,strikePrice:c.strike,side:c.option_type.toUpperCase(),unit:1});
  // Deribit option OI is already in BTC amount units: no extra contract-size multiplier.
  openInterest.push({symbol,sumOpenInterest:r.open_interest,timestamp:r.timestamp});
  marks.push({symbol,gamma:r.greeks?.gamma,delta:r.greeks?.delta});times.push(r.timestamp);
 }
 const result=buildOptionsExposure({info,marks,openInterest,spot,now,group});
 const byExpiry=result.expirations.map(date=>{
  const partInfo={optionSymbols:info.optionSymbols.filter(c=>c.symbol.split('-')[1]===date)};
  if(!partInfo.optionSymbols.some(c=>Number(openInterest.find(r=>r.symbol===c.symbol)?.sumOpenInterest)>0))return null;
  const part=buildOptionsExposure({info:partInfo,marks,openInterest,spot,now,group});
  return {date,expiryAt:Math.min(...partInfo.optionSymbols.map(c=>c.expiryDate)),rows:part.rows,contracts:part.contracts,activeContracts:part.activeContracts};
 }).filter(Boolean);
 return {...result,source:'DERIBIT_OPTIONS',transport:'WEBSOCKET_LIVE',gexUnit:'USD / 1% BTC',dexUnit:'USD',oiDelayMs:DERIBIT_OI_DELAY_MS,oiEffectiveAt:Math.min(...times)-DERIBIT_OI_DELAY_MS,greeksOldestAt:Math.min(...times),greeksNewestAt:Math.max(...times),byExpiry};
}
export function validExposureSnapshot(s,now,group,market,source='BINANCE_OPTIONS'){
 if(s?.source!==source)return false;
 if(source==='DERIBIT_OPTIONS'&&(market!=='BTCUSDT'||s.oiDelayMs!==DERIBIT_OI_DELAY_MS||!Number.isFinite(s.oiEffectiveAt)))return false;
 return validOptionsSnapshot(source==='DERIBIT_OPTIONS'?{...s,source:'BINANCE_OPTIONS'}:s,now,group,market);
}
export function watchDeribitExposure({group='5dte',onSnapshot=()=>{},onStatus=()=>{},WebSocketImpl=globalThis.WebSocket,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,emitMs=5000}={}){
 let stopped=false,socket=null,retry=null,pulse=null,attempt=0,generation=0;
 const report=(state,detail='')=>onStatus({state,detail});
 function clean(){generation++;if(pulse!==null)clearTimer(pulse);pulse=null;const s=socket;socket=null;if(s){s.onopen=s.onmessage=s.onclose=s.onerror=null;try{s.close();}catch{}}}
 function reconnect(reason){if(stopped||retry!==null)return;clean();report('reconnecting',reason);retry=setTimer(()=>{retry=null;connect();},Math.min(60000,10000*2**Math.min(attempt++,3)));}
 function connect(){
  if(stopped)return;clean();const token=generation,tickers=new Map(),wanted=new Set();let instruments=[],spot=0,spotAt=0,lastMessage=now(),lastGood=now(),lastEmit=-Infinity,lastCatalogue=now(),catalogueBusy=false,id=10;
  const current=()=>!stopped&&token===generation&&socket;
  const send=(method,params={},requestId=++id)=>socket.send(JSON.stringify({jsonrpc:'2.0',id:requestId,method,params}));
  function catalogue(){if(catalogueBusy)return;catalogueBusy=true;lastCatalogue=now();send('public/get_instruments',{currency:'BTC',kind:'option',expired:false},1);}
  function subscribe(){
   const selected=deribitContracts(instruments,now(),group),channels=new Set(selected.map(c=>'ticker.'+c.instrument_name+'.agg2'));
   const add=[...channels].filter(c=>!wanted.has(c)),remove=[...wanted].filter(c=>!channels.has(c));
   for(let i=0;i<add.length;i+=100)send('public/subscribe',{channels:add.slice(i,i+100)});
   if(remove.length)send('public/unsubscribe',{channels:remove});
   wanted.clear();for(const c of channels)wanted.add(c);
  }
  function emit(){if(!instruments.length||!spot||now()-lastEmit<emitMs)return;try{if(now()-spotAt>15000)throw Error('Chờ index BTC/USD mới');const s=buildDeribitExposure({instruments,tickers,group,spot,now:now()});lastEmit=now();lastGood=now();attempt=0;report('live');onSnapshot(s);}catch(e){report('waiting',e.message);}}
  report('connecting');try{socket=new WebSocketImpl(DERIBIT_WS);}catch(e){reconnect(e.message);return;}
  socket.onopen=()=>{if(!current())return;send('public/set_heartbeat',{interval:15});send('public/subscribe',{channels:['ticker.BTC-PERPETUAL.agg2','instrument.state.option.BTC','instrument.creation.option.BTC']});catalogue();report('waiting','Đang nạp danh mục và ticker quyền chọn Deribit');};
  socket.onmessage=event=>{if(!current())return;try{
   const body=JSON.parse(event.data);lastMessage=now();
   if(body.error){reconnect('Deribit: '+body.error.message);return;}
   if(body.method==='heartbeat'){if(body.params?.type==='test_request')send('public/test');return;}
   if(body.id===1){catalogueBusy=false;if(!Array.isArray(body.result))throw Error('Danh mục Deribit không hợp lệ');instruments=body.result;subscribe();}
   if(body.method==='subscription'){
    const channel=body.params?.channel??'',r=body.params?.data;
    if(channel.startsWith('instrument.')&&now()-lastCatalogue>=60000)catalogue();
    if(channel==='ticker.BTC-PERPETUAL.agg2'&&Number.isFinite(r?.index_price)&&r.index_price>0&&now()-r.timestamp<15000&&r.timestamp<=now()+60000&&r.timestamp>=spotAt){spot=r.index_price;spotAt=r.timestamp;}
    if(wanted.has(channel)&&r?.instrument_name&&Number.isFinite(r.timestamp)&&now()-r.timestamp<15000&&r.timestamp<=now()+60000&&r.timestamp>=(tickers.get(r.instrument_name)?.timestamp??0))tickers.set(r.instrument_name,r);
   }
   emit();
  }catch(e){report('waiting',e.message);}};
  socket.onerror=()=>{if(current())reconnect('Lỗi kết nối Deribit');};socket.onclose=()=>{if(current())reconnect('Deribit ngắt kết nối');};
  function tick(){if(!current())return;if(now()-lastMessage>45000||now()-lastGood>120000){reconnect('Chưa đủ dữ liệu Deribit mới');return;}try{if(instruments.length)subscribe();emit();}catch(e){report('waiting',e.message);}pulse=setTimer(tick,5000);}
  pulse=setTimer(tick,5000);
 }
 connect();return {close(){stopped=true;if(retry!==null)clearTimer(retry);retry=null;clean();},restart(){if(stopped)return;if(retry!==null)clearTimer(retry);retry=null;connect();}};
}

