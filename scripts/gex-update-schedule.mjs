import {isUsMarketTradingDay} from '../netflow-stumpy/market-calendar.mjs';
// Existing ET sessions plus a 15:00 ET late-session refresh.
// Each UTC cron has both DST candidates; only the matching ET window may call API.
export const GEX_SESSIONS=[
  {id:'asia',label:'ASIA',minute:1081,cron:'1 22,23 * * 0-4'},
  {id:'europe',label:'EUROPE',minute:195,cron:'15 7,8 * * 1-5'},
  {id:'pre-open',label:'PRE-OPEN',minute:480,cron:'0 12,13 * * 1-5'},
  {id:'rth-open',label:'RTH OPEN',minute:570,cron:'30 13,14 * * 1-5'},
  {id:'opening-range',label:'OP. RANGE',minute:630,cron:'30 14,15 * * 1-5'},
  {id:'charm-kick',label:'CHARM KICK',minute:780,cron:'0 17,18 * * 1-5'},
  {id:'late-session',label:'CUỐI PHIÊN',minute:900,cron:'0 19,20 * * 1-5'}
];
export function newYorkTime(time){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time)).map(p=>[p.type,p.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function collectionSlot(now,schedule='manual'){
  if(!schedule||schedule==='manual')return 'manual';
  const session=GEX_SESSIONS.find(s=>s.cron===schedule);
  if(!session)return 'skip';
  const local=newYorkTime(now);
  // Asia starts the NEXT trading session (Sunday evening -> Monday).
  const day=session.id==='asia'?nextDay(local.day):local.day;
  // Allow up to 44 minutes of queue delay, never the alternate DST hour.
  return isUsMarketTradingDay(day)&&local.minute>=session.minute&&local.minute<session.minute+45?session.id:'skip';
}
function nextDay(day){return new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);}
export function requiresCurrentRth(slot){return ['rth-open','opening-range','charm-kick','late-session'].includes(slot);}
export function isCurrentRthSnapshot(snapshot,now){
  const current=newYorkTime(now),source=newYorkTime(Date.parse(snapshot.snapshotAt));
  return Date.parse(snapshot.snapshotAt)<=now+60000&&source.day===current.day&&isUsMarketTradingDay(source.day)&&source.minute>=570&&source.minute<960;
}
