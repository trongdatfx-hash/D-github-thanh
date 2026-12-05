import {okxRequest,validateOkxSwap,INST} from './data.mjs?v=20261205-hybrid3';
export function crc32(text){let c=-1;for(let i=0;i<text.length;i++){c^=text.charCodeAt(i);for(let j=0;j<8;j++)c=c&1?(c>>>1)^0xedb88320:c>>>1;}return (c^-1)|0;}
export class OkxBook {
 constructor(unit){if(!(unit>0))throw Error('Đơn vị book OKX không hợp lệ');this.unit=unit;this.id=null;this.rawBids=new Map();this.rawAsks=new Map();}
 apply(row,action,now=Date.now()){
  const ts=Number(row.ts),id=Number(row.seqId),prev=Number(row.prevSeqId);
  if(!Number.isSafeInteger(id)||!Number.isFinite(ts)||Math.abs(now-ts)>15000)throw Error('Book OKX cũ/không hợp lệ');
  if(action!=='snapshot'&&this.id===null)throw Error('Chưa có snapshot OKX');
  if(action!=='snapshot'&&id===this.id)return false;
  if(action!=='snapshot'&&prev!==this.id)throw Error('Mất chuỗi book OKX');
  if(action==='snapshot'){this.rawBids.clear();this.rawAsks.clear();}
  for(const [rows,map] of [[row.bids,this.rawBids],[row.asks,this.rawAsks]]){
   if(!Array.isArray(rows))throw Error('Thiếu mức book');for(const r of rows){const p=Number(r[0]),q=Number(r[1]);if(!(p>0)||!Number.isFinite(q)||q<0)throw Error('Mức book không hợp lệ');if(q===0)map.delete(p);else map.set(p,[r[0],r[1]]);}
  }
  const bids=[...this.rawBids].sort((a,b)=>b[0]-a[0]),asks=[...this.rawAsks].sort((a,b)=>a[0]-b[0]);
  if(!bids.length||!asks.length||bids[0][0]>=asks[0][0])throw Error('Book OKX bị chéo');
  if(row.checksum!==undefined){const fields=[];for(let i=0;i<25;i++){if(bids[i])fields.push(...bids[i][1]);if(asks[i])fields.push(...asks[i][1]);}if(crc32(fields.join(':'))!==Number(row.checksum))throw Error('Checksum book OKX không khớp');}
  for(const [p] of bids.slice(400))this.rawBids.delete(p);for(const [p] of asks.slice(400))this.rawAsks.delete(p);
  this.id=id;this.time=ts;this.bids=new Map(bids.slice(0,400).map(([p,r])=>[p,Number(r[1])*this.unit]));this.asks=new Map(asks.slice(0,400).map(([p,r])=>[p,Number(r[1])*this.unit]));this.symbol='BTCUSDT';this.transport='OKX WS';return true;
 }
}
export class OkxDepthFeed {
 constructor({onBook=()=>{},onState=()=>{},get=okxRequest,WebSocketImpl=globalThis.WebSocket,now=Date.now}={}){Object.assign(this,{onBook,onState,get,WebSocketImpl,now});this.generation=0;}
 stop(){this.generation++;clearTimeout(this.timer);clearTimeout(this.retry);this.timer=null;this.retry=null;this.controller?.abort();const s=this.socket;this.socket=null;if(s){s.onopen=s.onmessage=s.onerror=s.onclose=null;try{s.close();}catch{}}this.onBook(null);}
 start(symbol='BTCUSDT'){
  this.stop();if(symbol!=='BTCUSDT')return;const token=this.generation,controller=new AbortController();this.controller=controller;const current=()=>this.generation===token;let unit=0,book=null,wsReady=false,lastMessage=this.now(),lastRest=0;
  this.onState('connecting');
  const emit=()=>{if(!current())return;this.onState('live');this.onBook(book);};
  const fail=message=>{if(!current())return;const s=this.socket;this.socket=null;wsReady=false;if(s){s.onopen=s.onmessage=s.onerror=s.onclose=null;try{s.close();}catch{}}if(book&&this.now()-book.time<=15000){this.onState('live');this.onBook(book);}else this.onState('offline',message);if(!this.retry)this.retry=setTimeout(()=>{this.retry=null;if(current())connect();},5000);};
  const connect=()=>{if(!current())return;wsReady=false;const wsBook=new OkxBook(unit);lastMessage=this.now();try{const s=new this.WebSocketImpl('wss://ws.okx.com/ws/v5/public');this.socket=s;s.onopen=()=>{if(current())s.send(JSON.stringify({op:'subscribe',args:[{channel:'books',instId:INST}]}));};s.onmessage=e=>{if(!current()||this.socket!==s)return;lastMessage=this.now();if(e.data==='pong')return;try{const m=JSON.parse(e.data);if(m.event==='error')throw Error(m.msg);if(m.arg?.channel==='books'&&m.arg.instId===INST)for(const r of m.data??[])if(wsBook.apply(r,m.action,this.now())){wsReady=true;book=wsBook;emit();}}catch(error){fail(error.message);}};s.onerror=()=>fail('Không kết nối được book OKX');s.onclose=()=>fail('OKX ngắt book');}catch(e){fail(e.message);}};
  const poll=async()=>{if(!current())return;if(this.socket&&this.now()-lastMessage>15000)fail('Book OKX tạm gián đoạn');if(!wsReady&&this.now()-lastRest>3000){lastRest=this.now();try{const rows=await this.get('/api/v5/market/books?instId='+INST+'&sz=400',controller.signal);if(!current())return;const r=rows[0],fallback=new OkxBook(unit);fallback.apply({...r,seqId:Number(r.ts)},'snapshot',this.now());fallback.transport='OKX REST';if(!wsReady){book=fallback;emit();}}catch{if(current()&&!wsReady&&(!book||this.now()-book.time>15000))this.onState('offline','Chưa có book OKX');}}if(current())this.timer=setTimeout(poll,1000);};
  void (async()=>{try{const c=validateOkxSwap(await this.get('/api/v5/public/instruments?instType=SWAP&instId='+INST,controller.signal));if(!current())return;unit=Number(c.ctVal)*Number(c.ctMult||1);connect();void poll();}catch(e){if(current())this.onState('offline',e.message);}})();
 }
}





