import {isUsMarketTradingDay} from '../netflow-stumpy/market-calendar.mjs';
export function newYorkTime(time){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time)).map(p=>[p.type,p.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function collectionSlot(now,schedule='manual'){
  if(schedule!=='45 13,14 * * 1-5')return 'daily';
  const local=newYorkTime(now);
  // Accept queued jobs until 10:30, reject the other DST candidate hour.
  return isUsMarketTradingDay(local.day)&&local.minute>=585&&local.minute<630?'rth':'skip';
}
export function isCurrentRthSnapshot(snapshot,now){
  const current=newYorkTime(now),source=newYorkTime(Date.parse(snapshot.snapshotAt));
  return source.day===current.day&&isUsMarketTradingDay(source.day)&&source.minute>=570&&source.minute<960;
}
