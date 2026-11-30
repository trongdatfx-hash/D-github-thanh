import {isGexRth} from './gex-sl-refresh.mjs?v=20261130-gex-events1';
import {gexMapping,projectGexStrike} from './gex-calibration.mjs?v=20261126-gex3';
// Observe live M5 closes only; mounting a chart never replays historical crossings.
export function createGexMarketSignals(){
 let revision=null,lastCloseTime=0,previous=null,driftSent=false;
 return ({snapshot,closed,price,time})=>{
  if(!snapshot?.mapping||!isGexRth(time))return [];
  const key=snapshot.revision??snapshot.snapshotAt;
  const changed=key!==revision;
  if(changed){revision=key;lastCloseTime=0;previous=null;driftSent=false;}
  const events=[],mapping=gexMapping(snapshot.mapping);
  const base=mapping.target;
  if(Number.isFinite(price)&&price>0&&base>0&&!driftSent&&Math.abs(price-base)>=base*0.005){
   driftSent=true;events.push({observed:true,time,zoneId:'drift:'+key,label:'Giá lệch ≥0,5% so với GEX',reason:'market-event'});
  }
  if(!closed||!Number.isFinite(closed.c)||!Number.isFinite(closed.time)||closed.time>time||time-closed.time>300000||closed.time<=lastCloseTime)return events;
  if(previous!==null&&!changed&&isGexRth(closed.time-1)){
   for(const [name,value,direction] of [['Call Wall',snapshot.levels?.call_wall,1],['Put Wall',snapshot.levels?.put_wall,-1]]){
    if(!Number.isFinite(value)||value<=0)continue;
    const wall=projectGexStrike(value,mapping);
    if(direction===1?previous<=wall&&closed.c>wall:previous>=wall&&closed.c<wall){
     events.push({observed:true,time:closed.time,zoneId:name+':'+key,label:'M5 vượt '+name,reason:'market-event'});
    }
   }
  }
  previous=closed.c;lastCloseTime=closed.time;
  return events;
 };
}
