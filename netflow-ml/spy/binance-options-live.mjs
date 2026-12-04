import {buildOptionsExposure,selectContracts} from './binance-options.mjs?v=20261204-native4';
import {OPTIONS_WS,optionContract,exposureFromStream} from './binance-options-stream.mjs?v=20261204-native4';
export function buildLiveExposure({marks,interest,underlying='SPYUSDT',group='5dte',now=Date.now()}){
 const result=exposureFromStream({marks,interest,underlying,group,now});
 const chosen=selectContracts({optionSymbols:marks.map(r=>optionContract(r.symbol,underlying))},now,group,underlying);
 const current=marks.filter(r=>chosen.some(c=>c.symbol===r.symbol)&&now-r.time<15000&&r.time<=now+60000);
 const byExpiry=result.expirations.map(date=>{
  const info={optionSymbols:chosen.filter(c=>c.symbol.split('-')[1]===date)};
  const part=buildOptionsExposure({info,marks:current,openInterest:interest,spot:result.spot,now,group,underlying});
  return {date,expiryAt:Math.min(...info.optionSymbols.map(c=>c.expiryDate)),rows:part.rows,contracts:part.contracts,activeContracts:part.activeContracts};
 });
 return {...result,transport:'WEBSOCKET_LIVE',greeksOldestAt:Math.min(...current.map(r=>r.time)),greeksNewestAt:Math.max(...current.map(r=>r.time)),byExpiry};
}
export function exposureSlice(snapshot,mode='all',now=Date.now()){
 if(mode!=='nearest')return snapshot;
 const part=snapshot?.byExpiry?.filter(p=>p.expiryAt>now).sort((a,b)=>a.expiryAt-b.expiryAt)[0];
 if(!part)return null;
 return {...snapshot,...part,expirations:[part.date],sliceLabel:part.date};
}
export function watchOptionsExposure({underlying='SPYUSDT',group='5dte',onSnapshot=()=>{},onStatus=()=>{},WebSocketImpl=globalThis.WebSocket,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,emitMs=5000}={}){
 let stopped=false,socket=null,retry=null,pulse=null,attempt=0,generation=0;
 const report=(state,detail='')=>onStatus({state,detail});
 function clearSocket(){const s=socket;socket=null;generation++;if(s){s.onopen=s.onmessage=s.onclose=s.onerror=null;try{s.close();}catch{}}if(pulse!==null){clearTimer(pulse);pulse=null;}}
 function reconnect(reason){
  if(stopped||retry!==null)return;
  clearSocket();report('reconnecting',reason);
  retry=setTimer(()=>{retry=null;connect();},Math.min(30000,1000*2**Math.min(attempt++,5)));
 }
 function connect(){
  if(stopped)return;
  clearSocket();const token=generation,marks=new Map(),interest=new Map(),wanted=new Set();
  let lastMessage=now(),lastGood=now(),lastEmit=-Infinity,dirty=false,lastError='';
  report('connecting');
  try{socket=new WebSocketImpl(OPTIONS_WS);}catch(e){reconnect(e.message);return;}
  const current=()=>!stopped&&token===generation&&socket;
  function subscribe(){
   if(!marks.size)return;
   const contracts=selectContracts({optionSymbols:[...marks.keys()].map(s=>optionContract(s,underlying))},now(),group,underlying);
   const dates=new Set(contracts.map(c=>c.symbol.split('-')[1])),add=[...dates].filter(d=>!wanted.has(d)),remove=[...wanted].filter(d=>!dates.has(d));
   if(add.length){socket.send(JSON.stringify({method:'SUBSCRIBE',params:add.map(d=>underlying.toLowerCase()+'@optionOpenInterest@'+d),id:2}));for(const d of add)wanted.add(d);}
   if(remove.length){socket.send(JSON.stringify({method:'UNSUBSCRIBE',params:remove.map(d=>underlying.toLowerCase()+'@optionOpenInterest@'+d),id:3}));for(const d of remove)wanted.delete(d);}
   // Expired symbols must not stay in the live catalogue.
   for(const [s] of marks)if(optionContract(s,underlying).expiryDate<=now()){marks.delete(s);interest.delete(s);}
  }
  function emit(){
   if(!dirty||now()-lastEmit<emitMs)return;
   try{
    const s=buildLiveExposure({marks:[...marks.values()],interest:[...interest.values()],underlying,group,now:now()});
    // A live label requires fresh Greeks AND OI; stale OI cannot be refreshed by new Greeks.
    if(now()-s.oiOldestAt>150000)throw Error('OI quá 150 giây; đang chờ OI mới');
    lastEmit=now();lastGood=now();dirty=false;attempt=0;lastError='';
    report('live');onSnapshot(s);
   }catch(e){lastError=e.message;}
  }
  socket.onopen=()=>{if(current()){lastMessage=now();socket.send(JSON.stringify({method:'SUBSCRIBE',params:[underlying.toLowerCase()+'@optionMarkPrice'],id:1}));report('waiting','Chờ đủ Greeks và OI các kỳ hạn (tối đa khoảng 1 phút)');}};
  socket.onmessage=event=>{
   if(!current())return;
   try{
    const body=JSON.parse(event.data);lastMessage=now();
    if(body.code!==undefined){reconnect('Binance '+body.code+': '+body.msg);return;}
    const data=body.data??body;
    for(const r of Array.isArray(data)?data:[data]){
     if(typeof r.s!=='string'||!r.s.startsWith(underlying.replace('USDT','')+'-'))continue;
     const time=Number(r.E);if(!Number.isFinite(time)||time>now()+60000)continue;
     if(r.e==='markPrice'&&r.d!==undefined&&r.g!==undefined&&now()-time<15000){
      if(time>=(marks.get(r.s)?.time??0)){marks.set(r.s,{symbol:r.s,delta:r.d,gamma:r.g,spot:Number(r.i),time});dirty=true;}
     }
     if(r.e==='openInterest'&&time>=(interest.get(r.s)?.timestamp??0)){
      interest.set(r.s,{symbol:r.s,sumOpenInterest:r.o,timestamp:time});dirty=true;
     }
    }
    subscribe();emit();
   }catch(e){lastError=e.message;}
  };
  socket.onerror=()=>{if(current())reconnect('Lỗi kết nối Binance');};
  socket.onclose=()=>{if(current())reconnect('Binance ngắt kết nối');};
  function tick(){
   if(!current())return;
   if(now()-lastMessage>30000||now()-lastGood>90000){reconnect(lastError||'Dữ liệu Binance tạm gián đoạn');return;}
   try{subscribe();emit();}catch(e){lastError=e.message;}
   pulse=setTimer(tick,1000);
  }
  pulse=setTimer(tick,1000);
 }
 connect();
 return {close(){stopped=true;if(retry!==null)clearTimer(retry);retry=null;clearSocket();},restart(){if(stopped)return;if(retry!==null)clearTimer(retry);retry=null;attempt=0;connect();}};
}
