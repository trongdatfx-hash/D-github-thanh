// Native BTC-USDT-SWAP trades; never add an uncertain REST snapshot to a WS prefix.
export const LIVE_STEPS={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000};
export class LiveTakerStore{
 constructor(unit){if(!(unit>0))throw Error('Invalid contract unit');this.unit=unit;this.bins=new Map();this.invalid=new Map();this.seen=new Map();this.connected=false;this.from=Infinity;this.lastAt=0;this.mode='';}
 begin(at,mode){this.invalidate(at);this.from=at;this.mode=mode;this.connected=true;this.lastAt=at;this.seen.clear();}
 invalidate(at){for(const [key,b] of this.bins){if(b.t+b.step>at){this.invalid.set(key,b.t);this.bins.delete(key);}}this.connected=false;}
 touch(at){this.lastAt=at;}
 add(rows,observedAt){
  for(const r of rows){
   const ts=Number(r.ts),px=Number(r.px),qty=Number(r.sz);
   if(r.instId!=='BTC-USDT-SWAP'||!/^\d+$/.test(String(r.tradeId))||!['buy','sell'].includes(r.side)||![ts,px,qty].every(Number.isFinite)||px<=0||qty<=0||ts>observedAt+5000||ts<this.from)continue;
   const id=r.tradeId+':'+(r.source??'0');if(this.seen.has(id))continue;this.seen.set(id,ts);if(this.seen.size>10000)this.seen.delete(this.seen.keys().next().value);
   // sz is TOTAL contracts in an aggregated message. count is not a multiplier.
   const quote=px*qty*this.unit;
   for(const step of Object.values(LIVE_STEPS)){const t=Math.floor(ts/step)*step,key=step+':'+t;let b=this.bins.get(key);if(!b){b={t,step,buy:0,sell:0,complete:t>=this.from,from:Math.max(t,this.from),lastAt:0};this.bins.set(key,b);if(b.complete)this.invalid.delete(key);}b[r.side]+=quote;b.lastAt=Math.max(b.lastAt,ts);}
  }
  this.lastAt=observedAt;for(const [key,b] of this.bins)if(b.t<observedAt-6*3600000)this.bins.delete(key);for(const [key,t] of this.invalid)if(t<observedAt-6*3600000)this.invalid.delete(key);
 }
 current(interval,now){const step=LIVE_STEPS[interval],t=Math.floor(now/step)*step,key=step+':'+t;if(!step)return null;let b=this.bins.get(key);if(!b&&this.connected){b={t,step,buy:0,sell:0,complete:t>=this.from,from:Math.max(t,this.from),lastAt:0};this.bins.set(key,b);}return b?{...b,net:b.buy-b.sell,fresh:this.connected&&now-this.lastAt<15000,mode:this.mode}:null;}
 enrich(data,prices,now){
  if(!data||data.source!=='OKX')return data;const step=LIVE_STEPS[data.interval],current=this.current(data.interval,now),byTime=new Map((data.BTCUSDT??[]).filter(r=>r.flowSource!=='OKX_TRADES_COMPLETE'||!this.invalid.has(step+':'+r.t)).map(r=>[r.t,r]));
  for(const p of prices){const b=this.bins.get(step+':'+p.t);if(!b?.complete)continue;if(p.t+step>now&&!current?.fresh)continue;
   const q=b.buy+b.sell;byTime.set(p.t,{...byTime.get(p.t),...p,buy:b.buy,sell:b.sell,q,net:b.buy-b.sell,nf:q?100*(b.buy-b.sell)/q:0,flowSource:'OKX_TRADES_COMPLETE'});
  }
  return {...data,BTCUSDT:[...byTime.values()].sort((a,b)=>a.t-b.t),liveFlowAt:current?.fresh&&current.complete?this.lastAt:0,liveCurrentComplete:!!(current?.complete&&current.fresh)};
 }
}
export class LiveOiBoundaries{
 constructor(){this.previous=null;}
 observe(sample){
  const old=this.previous;if(!sample||!(sample.oi>0)||!Number.isFinite(sample.time)||old&&sample.time<=old.time)return {};
  this.previous=sample;const out={};if(!old)return out;
  for(const [interval,step] of Object.entries(LIVE_STEPS)){const boundary=Math.floor(sample.time/step)*step;
   // Last actual exchange observation AT or BEFORE close, never future-filled.
   if(old.time<boundary&&sample.time>=boundary&&boundary-old.time<=5000&&sample.time-boundary<=5000)out[interval]=[{symbol:'BTCUSDT',timestamp:boundary,sumOpenInterest:old.oi,observedAt:old.time,source:'OKX_LIVE_BOUNDARY'}];
  }return out;
 }
}
export class OkxLiveFlowFeed{
 constructor({get,WebSocketImpl=globalThis.WebSocket,now=Date.now,onUpdate=()=>{},onInterest=()=>{},onState=()=>{},emitMs=3000}={}){Object.assign(this,{get,WebSocketImpl,now,onUpdate,onInterest,onState,emitMs});this.generation=0;this.store=null;this.lastEmit=0;}
 emit(){if(this.now()-this.lastEmit<this.emitMs||this.emitTimer)return;this.lastEmit=this.now();this.emitTimer=setTimeout(()=>{this.emitTimer=null;this.onUpdate(this.store);},0);}
 stop(){this.generation++;clearTimeout(this.timer);clearTimeout(this.retry);clearTimeout(this.emitTimer);this.timer=this.retry=this.emitTimer=null;this.controller?.abort();const s=this.socket;this.socket=null;if(s){s.onopen=s.onmessage=s.onclose=s.onerror=null;try{s.close();}catch{}}this.store?.invalidate(this.now());}
 start(){
  this.stop();const generation=this.generation,current=()=>this.generation===generation,abort=new AbortController();this.controller=abort;let wsReady=false,lastMessage=this.now(),lastRest=0,lastRestId=null,lastRestTime=0,attempts=0;
  const state=(s,d='')=>{if(current())this.onState(s,d);};
  const fail=detail=>{if(!current())return;wsReady=false;this.store?.invalidate(Math.min(this.now(),lastMessage));const s=this.socket;this.socket=null;if(s){s.onopen=s.onmessage=s.onclose=s.onerror=null;try{s.close();}catch{}}state('reconnecting',detail);if(!this.retry)this.retry=setTimeout(()=>{this.retry=null;if(current())connect();},Math.min(30000,5000*2**attempts++));};
  const connect=()=>{
   if(!current())return;try{const s=new this.WebSocketImpl('wss://ws.okx.com/ws/v5/public');this.socket=s;lastMessage=this.now();
    s.onopen=()=>{if(current()&&this.socket===s)s.send(JSON.stringify({op:'subscribe',args:[{channel:'trades',instId:'BTC-USDT-SWAP'},{channel:'open-interest',instId:'BTC-USDT-SWAP'}]}));};
    s.onmessage=e=>{if(!current()||this.socket!==s)return;lastMessage=this.now();if(e.data==='pong'){if(wsReady)this.store.touch(this.now());return;}try{const m=JSON.parse(e.data);if(m.event==='error')throw Error(m.msg);
     if(m.event==='subscribe'&&m.arg?.channel==='trades'){wsReady=true;attempts=0;this.store.begin(this.now(),'WS');state('live');return;}
     if(m.arg?.instId!=='BTC-USDT-SWAP'||!Array.isArray(m.data))return;
     if(m.arg.channel==='trades'){if(!wsReady){wsReady=true;this.store.begin(this.now(),'WS');}this.store.add(m.data,this.now());state('live');this.emit();}
     if(m.arg.channel==='open-interest')for(const r of m.data)this.onInterest(r);
    }catch(e){fail(e.message);}};
    s.onerror=()=>fail('WebSocket chưa kết nối');s.onclose=()=>fail('OKX đóng kết nối');
   }catch(e){fail(e.message);}
  };
  const poll=async()=>{
   if(!current())return;const now=this.now();
   if(this.socket&&now-lastMessage>25000)fail('Luồng giao dịch gián đoạn');
   else if(this.socket&&now-lastMessage>10000){try{this.socket.send('ping');}catch{}}
   if(!wsReady&&now-lastRest>=3000){lastRest=now;try{
    const rows=await this.get('/api/v5/market/trades?instId=BTC-USDT-SWAP&limit=500',AbortSignal.any([abort.signal,AbortSignal.timeout(4000)]));
    if(!current())return;if(!wsReady){const latest=rows[0],oldest=rows.at(-1);if(!latest||now-Number(latest.ts)>15000)throw Error('Giao dịch REST cũ');
    const overlap=lastRestId&&rows.some(r=>r.tradeId===lastRestId);
    if(this.store.mode!=='REST'||!overlap&&latest.tradeId!==lastRestId){if(lastRestTime)this.store.invalidate(lastRestTime);this.store.begin(Number(oldest.ts),'REST');}
    this.store.add([...rows].reverse(),now);lastRestId=latest.tradeId;lastRestTime=Number(latest.ts);state('rest');this.emit();}
   }catch(e){if(current()&&!wsReady)state('waiting',e.message);}}
   if(current())this.timer=setTimeout(poll,1000);
  };
  void (async()=>{try{
   const rows=await this.get('/api/v5/public/instruments?instType=SWAP&instId=BTC-USDT-SWAP',abort.signal);if(!current())return;
   const c=rows.find(r=>r.instId==='BTC-USDT-SWAP'&&r.state==='live'&&r.ctValCcy==='BTC'&&r.settleCcy==='USDT');const unit=Number(c?.ctVal)*Number(c?.ctMult||1);this.store=new LiveTakerStore(unit);connect();void poll();
  }catch(e){if(current()){state('waiting',e.message);this.retry=setTimeout(()=>{this.retry=null;if(current())this.start();},10000);}}})();
 }
}


