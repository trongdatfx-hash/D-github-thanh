import {isUsMarketTradingDay} from '../netflow-stumpy/market-calendar.mjs';
// Existing ET sessions plus a 15:00 ET late-session refresh.
// A heartbeat selects the latest due ET slot; persisted slot keys prevent duplicate calls.
export const GEX_HEARTBEAT='7,22,37,52 * * * *';
export const GEX_SESSIONS=[
  {id:'asia',label:'ASIA',minute:1081,cron:'1 22,23 * * 0-4'},
  {id:'europe',label:'EUROPE',minute:195,cron:'15 7,8 * * 1-5'},
  {id:'pre-open',label:'PRE-OPEN',minute:480,cron:'0 12,13 * * 1-5'},
  {id:'rth-open',label:'RTH OPEN',minute:570,cron:'30 13,14 * * 1-5'},
  {id:'opening-range',label:'OP. RANGE',minute:630,cron:'30 14,15 * * 1-5'},
  {id:'charm-kick',label:'CHARM KICK',minute:780,cron:'0 17,18 * * 1-5'},
  {id:'late-session',label:'CU?I PHI�N',minute:900,cron:'0 19,20 * * 1-5'}
];
export function newYorkTime(time){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time)).map(p=>[p.type,p.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function scheduledCollection(now,previous={}){
  const local=newYorkTime(now);
  const asia=GEX_SESSIONS[0];
  let session,day;
  if(local.minute>=asia.minute){
    day=nextDay(local.day);
    if(!isUsMarketTradingDay(day))return {slot:'skip'};
    session=asia;
  }else{
    day=local.day;
    if(!isUsMarketTradingDay(day))return {slot:'skip'};
    session=GEX_SESSIONS.filter(s=>s.id!=='asia'&&s.minute<=local.minute).at(-1)??asia;
  }
  const slotKey=day+'/'+session.id;
  // Consume only actual API attempts. Failed/waiting attempts retry at the next session,
  // keeping the scheduled budget at at most two requests per slot.
  if(previous.lastScheduled?.slotKey===slotKey)return {slot:'skip',slotKey};
  return {slot:session.id,slotKey};
}
export function collectionSlot(now,schedule='manual'){
  if(!schedule||schedule==='manual')return 'manual';
  if(schedule!==GEX_HEARTBEAT&&!GEX_SESSIONS.some(s=>s.cron===schedule))return 'skip';
  return scheduledCollection(now).slot;
}
function nextDay(day){return new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);}
export function requiresCurrentRth(slot){return ['rth-open','opening-range','charm-kick','late-session'].includes(slot);}
export function isCurrentRthSnapshot(snapshot,now){
  const current=newYorkTime(now),source=newYorkTime(Date.parse(snapshot.snapshotAt));
  return Date.parse(snapshot.snapshotAt)<=now+60000&&source.day===current.day&&isUsMarketTradingDay(source.day)&&source.minute>=570&&source.minute<960;
}

