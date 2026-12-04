// Bound worker backlog to one active job plus one replaceable newest job.
export class LatestWorker {
 constructor(worker){this.worker=worker;this.busy=false;this.pending=null;this.onmessage=null;this.onerror=null;
  worker.onmessage=e=>{
   const complete=!e.data?.partial&&e.data?.type!=='history-ready';
   if(complete)this.busy=false;
   this.onmessage?.(e);
   if(complete&&this.pending){const next=this.pending;this.pending=null;this.postMessage(...next);}
  };
  worker.onerror=e=>{this.busy=false;this.pending=null;this.onerror?.(e);};
 }
 postMessage(data,transfer){
  if(data?.type==='prefetch'){this.worker.postMessage(data,transfer);return;}
  if(this.busy){this.pending=[data,transfer];return;}
  this.busy=true;this.worker.postMessage(data,transfer);
 }
 terminate(){this.pending=null;this.busy=false;this.onmessage=this.onerror=null;this.worker.onmessage=this.worker.onerror=null;this.worker.terminate();}
}
export function createMemo(limit=12){
 const entries=new Map();
 return (name,deps,compute)=>{
  const e=entries.get(name);if(e&&e.deps.length===deps.length&&deps.every((v,i)=>Object.is(v,e.deps[i])))return e.value;
  const value=compute();entries.delete(name);entries.set(name,{deps:[...deps],value});
  while(entries.size>limit)entries.delete(entries.keys().next().value);return value;
 };
}
export function createRedrawGate(draw,{interval=250,now=()=>performance.now(),schedule=setTimeout,cancel=clearTimeout}={}){
 let last=-Infinity,timer=null,closed=false;
 const flush=()=>{timer=null;if(closed)return;last=now();draw();};
 return {request(){if(closed||timer!==null)return;const wait=interval-(now()-last);if(wait<=0)flush();else timer=schedule(flush,wait);},close(){closed=true;if(timer!==null)cancel(timer);timer=null;}};
}
