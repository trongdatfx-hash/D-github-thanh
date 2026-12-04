import {expectedGexSlot} from './gex-schedule-status.mjs?v=20261204-native4';
export const GEX_AUTO_KEY='netflow-ml-eur:gex:auto-refresh:enabled';
export const GEX_AUTO_SLOT_KEY='netflow-ml-eur:gex:auto-refresh:slot:v1';
export function browserRefreshDue({now=Date.now(),collection=null,lastSlot=null,usage=[],hidden=false,enabled=true,ready=false}={}){
  if(!enabled||hidden||!ready||!Number.isFinite(now))return null;
  const due=expectedGexSlot(now);
  if(!due||now-due.dueAt<120000||lastSlot===due.slotKey)return null;
  const day=new Date(now).toISOString().slice(0,10);
  if(usage.some(u=>u?.provider?.day===day&&u.provider.remaining<2))return null;
  const scheduled=collection?.lastScheduled;
  if(scheduled?.slotKey===due.slotKey&&Object.values(scheduled.groups??{}).some(g=>g.apiCalled))return null;
  // A recent manual request already paid for this slot. No extra API just for a label.
  const manual=collection?.lastManual;
  if(Date.parse(manual?.finishedAt)>=due.dueAt&&Object.values(manual.groups??{}).some(g=>g.apiCalled))return null;
  return due;
}
export async function claimBrowserSlot(storage,slotKey,action,locks=globalThis.navigator?.locks){
  // Web Locks coordinates all tabs on this origin. Without it, keep manual mode.
  if(!locks?.request)return false;
  return locks.request('netflow-ml-eur:gex:auto-refresh',{ifAvailable:true},async lock=>{
    if(!lock)return false;
    try{if(storage.getItem(GEX_AUTO_SLOT_KEY)===slotKey)return false;storage.setItem(GEX_AUTO_SLOT_KEY,slotKey);}catch{return false;}
    await action();return true;
  });
}
