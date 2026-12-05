import {okxRequest,parseOkxCandles,INST} from './data.mjs?v=20261205-hybrid1';
const steps={'5m':300000,'15m':900000,'30m':1800000,'1h':3600000};
export function mergePriceBars(history,latest,limit=1500){
 const map=new Map(history.map(r=>[r.t,r]));for(const r of latest)map.set(r.t,{...map.get(r.t),...r});
 return [...map.values()].sort((a,b)=>a.t-b.t).slice(-limit);
}
export function priceFresh(bars,interval,receivedAt,now=Date.now()){
 const last=bars.at(-1),step=steps[interval];return !!step&&Number.isFinite(receivedAt)&&now>=receivedAt&&now-receivedAt<15000&&Number.isFinite(last?.t)&&last.end===last.t+step-1&&last.t<=now&&now-last.end<15000;
}
export class OkxPriceFeed{
 constructor({get=okxRequest,onData=()=>{},onError=()=>{},now=Date.now,isHidden=()=>globalThis.document?.hidden??false}={}){Object.assign(this,{get,onData,onError,now,isHidden});this.generation=0;}
 stop(){this.generation++;clearTimeout(this.timer);this.controller?.abort();}
 start(interval){
  this.stop();const token=this.generation,step=steps[interval];if(!step)return;
  this.interval=interval;this.rows=[];const controller=new AbortController();this.controller=controller;
  const poll=async()=>{try{
   if(this.isHidden()&&this.rows.length)return;
   const raw=await this.get('/api/v5/market/candles?instId='+INST+'&bar='+(interval==='1h'?'1H':interval)+'&limit='+(this.rows.length?3:300),AbortSignal.any([controller.signal,AbortSignal.timeout(6000)]));
   if(token!==this.generation)return;const receivedAt=this.now(),latest=parseOkxCandles(raw,step,receivedAt);
   if(!latest.length)throw Error('Chưa có nến OKX');
   this.rows=mergePriceBars(this.rows,latest);this.onData(this.rows,receivedAt,interval);
  }catch(e){if(token===this.generation)this.onError(e);}finally{if(token===this.generation)this.timer=setTimeout(poll,3000);}};
  void poll();
 }
}




