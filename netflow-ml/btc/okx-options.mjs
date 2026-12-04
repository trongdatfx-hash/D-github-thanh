import {buildOptionsExposure,validOptionsSnapshot} from './binance-options.mjs?v=20261204-native4';
export const OKX_REST='https://www.okx.com';
export const OKX_WS='wss://ws.okx.com/ws/v5/public';
const FAMILY='BTC-USD';
const num=(v,name)=>{if(v===null||v===undefined||v===''||!Number.isFinite(Number(v)))throw Error('Thiếu '+name);return Number(v);};
export function okxContracts(instruments,now,group='5dte'){
 if(!['5dte','eow'].includes(group))throw Error('Nhóm đáo hạn không hợp lệ');
 const all=instruments.filter(c=>c.instType==='OPTION'&&c.instFamily===FAMILY&&c.settleCcy==='BTC'&&c.state==='live'&&Number(c.expTime)>now);
 let end=now+5*86400000;
 if(group==='eow'){const fridays=all.filter(c=>new Date(Number(c.expTime)).getUTCDay()===5);if(!fridays.length)throw Error('OKX chưa có kỳ hạn thứ Sáu');end=Math.min(...fridays.map(c=>Number(c.expTime)));}
 const chosen=all.filter(c=>Number(c.expTime)<=end);
 if(!chosen.length)throw Error('OKX chưa có quyền chọn BTC trong nhóm');
 if(new Set(chosen.map(c=>c.instId)).size!==chosen.length)throw Error('Trùng hợp đồng OKX');
 return chosen;
}
export function okxOiBtc(c,r){
 if(c.ctValCcy!=='BTC')throw Error('Đơn vị hợp đồng OKX chưa hỗ trợ');
 const size=num(c.ctVal,'ctVal')*(c.ctMult===''||c.ctMult===undefined?1:num(c.ctMult,'ctMult'));
 if(size<=0)throw Error('Quy cách hợp đồng OKX không hợp lệ');
 const contracts=num(r.oi,'OI contracts'),converted=contracts*size;
 if(contracts<0)throw Error('OI âm');
 if(r.oiCcy!==undefined&&r.oiCcy!==''){
  const amount=num(r.oiCcy,'OI BTC');
  if(amount<0||Math.abs(amount-converted)>Math.max(1e-8,Math.abs(amount)*1e-6))throw Error('Đơn vị OI OKX không khớp');
  return amount; // Already BTC: do not multiply ctVal a second time.
 }
 return converted;
}
export function buildOkxExposure({instruments,greeks,interest,index,group='5dte',now=Date.now(),transport='REST'}){
 const spot=num(index?.idxPx,'index BTC/USD'),indexAt=num(index?.ts,'giờ index');
 if(spot<=0||now-indexAt>90000||indexAt>now+60000)throw Error('Index OKX cũ hoặc không hợp lệ');
 const chosen=okxContracts(instruments,now,group),info={optionSymbols:[]},marks=[],openInterest=[],greekTimes=[];
 for(const c of chosen){
  const oi=interest.get(c.instId),g=greeks.get(c.instId);
  if(!oi)throw Error('Chờ OI '+c.instId);
  const amount=okxOiBtc(c,oi),oiAt=num(oi.ts,'giờ OI');
  if(now-oiAt>150000||oiAt>now+60000)throw Error('OI OKX cũ: '+c.instId);
  if(!['C','P'].includes(c.optType))throw Error('Loại quyền chọn OKX không hợp lệ');
  const date=new Date(Number(c.expTime)).toISOString().slice(2,10).replaceAll('-',''),symbol='BTC-'+date+'-'+num(c.stk,'strike')+'-'+c.optType;
  info.optionSymbols.push({symbol,underlying:'BTCUSDT',expiryDate:Number(c.expTime),strikePrice:c.stk,side:c.optType==='C'?'CALL':'PUT',unit:1});
  openInterest.push({symbol,sumOpenInterest:amount,timestamp:oiAt});
  if(amount>0){
   if(!g)throw Error('Chờ Greeks '+c.instId);
   const time=num(g.ts,'giờ Greeks');if(now-time>90000||time>now+60000)throw Error('Greeks OKX cũ: '+c.instId);
   // BS Greeks, not OKX coin/PA Greeks. Both exposure amounts are in USD.
   marks.push({symbol,delta:num(g.deltaBS,'deltaBS'),gamma:num(g.gammaBS,'gammaBS')});greekTimes.push(time);
  }
 }
 const result=buildOptionsExposure({info,marks,openInterest,spot,now,group});
 const byExpiry=result.expirations.map(date=>{
  const subset=info.optionSymbols.filter(c=>c.symbol.split('-')[1]===date);
  if(!subset.some(c=>openInterest.find(r=>r.symbol===c.symbol)?.sumOpenInterest>0))return null;
  const part=buildOptionsExposure({info:{optionSymbols:subset},marks,openInterest,spot,now,group});
  return {date,expiryAt:Math.min(...subset.map(c=>c.expiryDate)),rows:part.rows,contracts:part.contracts,activeContracts:part.activeContracts};
 }).filter(Boolean);
 return {...result,source:'OKX_OPTIONS',transport,gexUnit:'USD / 1% BTC',dexUnit:'USD',indexAt,greeksOldestAt:Math.min(...greekTimes),greeksNewestAt:Math.max(...greekTimes),byExpiry};
}
export function validOkxSnapshot(s,now=Date.now(),group=s?.group,market='BTCUSDT'){
 return Boolean(market==='BTCUSDT'&&s?.source==='OKX_OPTIONS'&&Number.isFinite(s.greeksOldestAt)&&Number.isFinite(s.indexAt)&&now-s.greeksOldestAt<=90000&&now-s.indexAt<=90000&&now-s.oiOldestAt<=150000&&validOptionsSnapshot({...s,source:'BINANCE_OPTIONS'},now,group,market));
}
export function watchOkxExposure({group='5dte',onSnapshot=()=>{},onStatus=()=>{},fetcher=globalThis.fetch,WebSocketImpl=globalThis.WebSocket,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,emitMs=5000}={}){
 let stopped=false,socket=null,timer=null,retry=null,abort=null,generation=0;
 const report=(state,detail='')=>onStatus({state,detail});
 function clean(){generation++;abort?.abort();abort=null;if(timer!==null)clearTimer(timer);timer=null;if(retry!==null)clearTimer(retry);retry=null;const s=socket;socket=null;if(s){s.onopen=s.onmessage=s.onclose=s.onerror=null;try{s.close();}catch{}}}
 function connect(){
  if(stopped)return;clean();const token=generation,greeks=new Map(),interest=new Map(),wanted=new Set();let instruments=[],index=null,busy=false,lastRest=-Infinity,lastEmit=-Infinity,lastMessage=now(),lastPing=now(),wsReady=false;
  abort=new AbortController();const signal=abort.signal,current=()=>!stopped&&generation===token;
  report('connecting');
  const merge=(map,rows)=>{for(const r of rows)if(r.instId?.startsWith('BTC-USD-')&&Number.isFinite(Number(r.ts))&&Number(r.ts)<=now()+60000&&Number(r.ts)>=Number(map.get(r.instId)?.ts??0))map.set(r.instId,r);};
  async function get(path){const response=await fetcher(OKX_REST+path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});if(!response.ok)throw Error('OKX HTTP '+response.status);const body=await response.json();if(body.code!=='0'||!Array.isArray(body.data))throw Error('OKX: '+(body.msg||body.code||'dữ liệu không hợp lệ'));return body.data;}
  function subscribe(){
   if(!wsReady||!instruments.length)return;
   const channels=new Set(okxContracts(instruments,now(),group).map(c=>c.instId)),add=[...channels].filter(c=>!wanted.has(c)),remove=[...wanted].filter(c=>!channels.has(c));
   for(let i=0;i<add.length;i+=50)socket.send(JSON.stringify({op:'subscribe',args:add.slice(i,i+50).map(instId=>({channel:'open-interest',instId}))}));
   for(let i=0;i<remove.length;i+=50)socket.send(JSON.stringify({op:'unsubscribe',args:remove.slice(i,i+50).map(instId=>({channel:'open-interest',instId}))}));
   wanted.clear();for(const c of channels)wanted.add(c);
  }
  function emit(){if(!current()||!instruments.length||now()-lastEmit<emitMs)return;try{const s=buildOkxExposure({instruments,greeks,interest,index,group,now:now(),transport:wsReady?'WEBSOCKET_LIVE':'REST'});lastEmit=now();report(wsReady?'live':'rest',wsReady?'':'WebSocket chưa nối; dự phòng REST mỗi 60 giây');onSnapshot(s);}catch(e){report('waiting',e.message);}}
  async function refresh(){
   if(busy||!current())return;busy=true;lastRest=now();
   try{
    const listing=instruments.length?Promise.resolve(instruments):get('/api/v5/public/instruments?instType=OPTION&instFamily=BTC-USD');
    const [catalogue,oi,g,idx]=await Promise.all([listing,get('/api/v5/public/open-interest?instType=OPTION&instFamily=BTC-USD'),get('/api/v5/public/opt-summary?instFamily=BTC-USD'),get('/api/v5/market/index-tickers?instId=BTC-USD')]);
    if(!current())return;instruments=catalogue;merge(interest,oi);merge(greeks,g);if(idx[0]&&Number(idx[0].ts)>=Number(index?.ts??0))index=idx[0];subscribe();emit();
   }catch(e){if(current())report('waiting','Chưa tải đủ OKX: '+e.message);}finally{busy=false;}
  }
  function openSocket(){
   if(!current())return;wsReady=false;wanted.clear();lastMessage=now();
   try{socket=new WebSocketImpl(OKX_WS);}catch{scheduleRetry();return;}
   const s=socket,isSocket=()=>current()&&socket===s;
   s.onopen=()=>{if(!isSocket())return;wsReady=true;lastMessage=now();s.send(JSON.stringify({op:'subscribe',args:[{channel:'opt-summary',instFamily:FAMILY},{channel:'index-tickers',instId:FAMILY},{channel:'instruments',instType:'OPTION',instFamily:FAMILY}]}));try{subscribe();}catch(e){report('waiting',e.message);}};
   s.onmessage=event=>{if(!isSocket())return;lastMessage=now();if(event.data==='pong')return;try{
    const body=JSON.parse(event.data);if(body.event==='error'){scheduleRetry();return;}
    const rows=body.data;if(!Array.isArray(rows))return;
    if(body.arg?.channel==='opt-summary')merge(greeks,rows);
    if(body.arg?.channel==='open-interest')merge(interest,rows);
    if(body.arg?.channel==='index-tickers'&&rows[0]?.instId===FAMILY&&Number(rows[0].ts)>=Number(index?.ts??0))index=rows[0];
    if(body.arg?.channel==='instruments'&&instruments.length){const map=new Map(instruments.map(c=>[c.instId,c]));for(const c of rows)if(c.instFamily===FAMILY)map.set(c.instId,c);instruments=[...map.values()];subscribe();}
    emit();
   }catch(e){report('waiting','OKX: '+e.message);}};
   s.onerror=()=>{if(isSocket())scheduleRetry();};s.onclose=()=>{if(isSocket())scheduleRetry();};
  }
  function scheduleRetry(){
   if(!current()||retry!==null)return;wsReady=false;const s=socket;socket=null;if(s){s.onopen=s.onmessage=s.onerror=s.onclose=null;try{s.close();}catch{}}
   report('reconnecting','Đang nối lại WebSocket OKX; vẫn kiểm tra REST');retry=setTimer(()=>{retry=null;openSocket();},15000);
  }
  function tick(){
   if(!current())return;
   if(wsReady){if(now()-lastMessage>45000)scheduleRetry();else if(now()-lastPing>=20000){try{socket.send('ping');lastPing=now();}catch{scheduleRetry();}}}
   if(now()-lastRest>=60000)void refresh();
   try{subscribe();emit();}catch(e){report('waiting',e.message);}
   timer=setTimer(tick,5000);
  }
  openSocket();void refresh();timer=setTimer(tick,5000);
 }
 connect();return {close(){stopped=true;clean();},restart(){if(!stopped)connect();}};
}

