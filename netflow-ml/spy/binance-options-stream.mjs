import {buildOptionsExposure,selectContracts} from './binance-options.mjs?v=20261204-native4';
export const OPTIONS_WS='wss://fstream.binance.com/market/stream';
export function optionContract(symbol,underlying){
 const p=String(symbol).split('-');if(p.length!==4||p[0]!==underlying.replace('USDT','')||!/^\d{6}$/.test(p[1])||!['C','P'].includes(p[3]))throw Error('Mã quyền chọn không hợp lệ');
 const y=2000+Number(p[1].slice(0,2)),m=Number(p[1].slice(2,4)),d=Number(p[1].slice(4,6));
 let expiryDate=Date.UTC(y,m-1,d,8);
 if(underlying==='XAUUSDT'){
   // Commodity options expire at 17:00 New York; respect DST.
   const noon=Date.UTC(y,m-1,d,17),parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'}).formatToParts(noon).map(p=>[p.type,p.value]));
   expiryDate=noon+(17-Number(parts.hour))*3600000;
 }
 if(new Date(expiryDate).toISOString().slice(2,10).replaceAll('-','')!==p[1])throw Error('Ngày quyền chọn không hợp lệ');
 return {symbol,underlying,expiryDate,strikePrice:p[2],unit:1,side:p[3]==='C'?'CALL':'PUT',status:'TRADING'};
}
export function exposureFromStream({marks,interest,underlying,group,now=Date.now()}){
 const contracts=new Map();
 for(const r of [...marks,...interest])contracts.set(r.symbol,optionContract(r.symbol,underlying));
 const chosen=selectContracts({optionSymbols:[...contracts.values()]},now,group,underlying),dates=new Set(chosen.map(c=>c.symbol.split('-')[1]));
 const oi=interest.filter(r=>dates.has(r.symbol.split('-')[1]));
 const spotRow=marks.filter(r=>Number(r.spot)>0&&now-r.time<15000).sort((a,b)=>b.time-a.time)[0];
 if(!spotRow)throw Error('Chờ giá index/Greeks mới từ Binance');
 const result=buildOptionsExposure({info:{optionSymbols:chosen},marks:marks.filter(r=>now-r.time<15000&&r.time<=now+60000),openInterest:oi,underlying,group,spot:spotRow.spot,now});
 return {...result,transport:'WEBSOCKET',expiryRule:underlying==='XAUUSDT'?'17:00 America/New_York':'08:00 UTC'};
}
export function fetchOptionsStream({underlying='SPYUSDT',group='5dte',WebSocketImpl=globalThis.WebSocket,timeout=75000}={}){
 if(!['SPYUSDT','XAUUSDT'].includes(underlying))return Promise.reject(Error('Binance chưa niêm yết quyền chọn '+underlying));
 return new Promise((resolve,reject)=>{
  const marks=new Map(),interest=new Map(),wanted=new Set(),received=new Set(),lower=underlying.toLowerCase();
  let done=false,lastError='',socket;
  const timer=setTimeout(()=>finish(Error('Chưa đủ OI/Greeks Binance sau 75 giây'+(lastError?': '+lastError:''))),timeout);
  function finish(error,value){if(done)return;done=true;clearTimeout(timer);try{socket?.close();}catch{}error?reject(error):resolve(value);}
  try{socket=new WebSocketImpl(OPTIONS_WS);}catch(e){finish(e);return;}
  socket.onopen=()=>socket.send(JSON.stringify({method:'SUBSCRIBE',params:[lower+'@optionMarkPrice'],id:1}));
  socket.onerror=()=>finish(Error('Không kết nối được Binance Options WebSocket'));
  socket.onclose=()=>{if(!done)finish(Error('Binance Options WebSocket đã ngắt'));};
  socket.onmessage=event=>{
   if(done)return;
   try{
    const body=JSON.parse(event.data);if(body.code!==undefined){finish(Error('Binance WS '+body.code+': '+body.msg));return;}
    const payload=body.data??body,rows=Array.isArray(payload)?payload:[payload],now=Date.now();
    for(const r of rows){
     if(typeof r.s!=='string'||!r.s.startsWith(underlying.replace('USDT','')+'-'))continue;
     if(r.e==='markPrice'&&r.d!==undefined&&r.g!==undefined){
      if(now-Number(r.E)>15000||Number(r.E)>now+60000)continue;
      marks.set(r.s,{symbol:r.s,delta:r.d,gamma:r.g,spot:Number(r.i),time:Number(r.E)});
     }
     if(r.e==='openInterest'){
      interest.set(r.s,{symbol:r.s,sumOpenInterest:r.o,timestamp:Number(r.E)});
      received.add(r.s.split('-')[1]);
     }
    }
    if(!marks.size)return;
    const contracts=selectContracts({optionSymbols:[...marks.keys()].map(s=>optionContract(s,underlying))},now,group,underlying);
    const dates=[...new Set(contracts.map(c=>c.symbol.split('-')[1]))],add=dates.filter(d=>!wanted.has(d));
    if(add.length){for(const d of add)wanted.add(d);socket.send(JSON.stringify({method:'SUBSCRIBE',params:add.map(d=>lower+'@optionOpenInterest@'+d),id:2}));}
    if(!dates.every(d=>received.has(d)))return;
    try{const value=exposureFromStream({marks:[...marks.values()],interest:[...interest.values()],underlying,group,now});finish(null,value);}
    catch(e){lastError=e.message;}
   }catch(e){lastError=e.message;}
  };
 });
}
