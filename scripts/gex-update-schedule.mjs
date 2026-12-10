import {isUsMarketTradingDay} from '../netflow-stumpy/market-calendar.mjs';
import {closeMinute} from '../netflow-stumpy/rth-structure.mjs';
// Thirteen five-minute opening slots and ten half-hour slots: 46 exposure requests/day.
export const GEX_SCHEDULE_MARKER='active-market-check';
export const GEX_SCHEDULE_CRONS=['2-59/5 9 * * 1-5','2-32/5 10 * * 1-5','2,32 11-15 * * 1-5'];
const session=minute=>{const hhmm=String(Math.floor(minute/60)).padStart(2,'0')+String(minute%60).padStart(2,'0');return {id:minute===570?'rth-open':minute===630?'opening-range':'rth-'+hhmm,minute,label:'RTH '+hhmm.slice(0,2)+':'+hhmm.slice(2)+' ET'};};
export const GEX_SESSIONS=[...Array.from({length:13},(_,i)=>session(570+i*5)),...Array.from({length:10},(_,i)=>session(660+i*30))];
export function newYorkTime(time){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time)).map(p=>[p.type,p.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function sessionsFor(now){
  const {day}=newYorkTime(now);
  return isUsMarketTradingDay(day)?GEX_SESSIONS.filter(s=>s.minute<closeMinute(day)):[];
}
export function scheduledCollection(now,previous={}){
  const local=newYorkTime(now);
  if(!isUsMarketTradingDay(local.day)||local.minute<570||local.minute>=closeMinute(local.day))return {slot:'skip'};
  const session=sessionsFor(now).filter(s=>s.minute<=local.minute).at(-1);
  const slotKey=local.day+'/'+session.id;
  if(previous.lastScheduled?.slotKey===slotKey)return {slot:'skip',slotKey};
  return {slot:session.id,slotKey};
}
export function collectionSlot(now,schedule='manual'){
  if(!schedule||schedule==='manual')return 'manual';
  if(schedule!==GEX_SCHEDULE_MARKER)return 'skip';
  return scheduledCollection(now).slot;
}
export function requiresCurrentRth(slot){return slot.startsWith('rth-')||['opening-range','charm-kick','late-session'].includes(slot);}
export function isCurrentRthSnapshot(snapshot,now){
  const current=newYorkTime(now),source=newYorkTime(Date.parse(snapshot.snapshotAt));
  return Date.parse(snapshot.snapshotAt)<=now+60000&&source.day===current.day&&isUsMarketTradingDay(source.day)&&source.minute>=570&&source.minute<closeMinute(source.day);
}

