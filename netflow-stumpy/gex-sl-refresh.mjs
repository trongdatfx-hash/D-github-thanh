import {isUsMarketTradingDay} from './market-calendar.mjs';
export function isGexRth(now){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const minute=+p.hour*60+ +p.minute;
 return isUsMarketTradingDay(p.year+'-'+p.month+'-'+p.day)&&minute>=570&&minute<960;
}
export function createSlGexRefresh({token,notify,fetcher=fetch,now=Date.now}){
 const seen=new Set();let pending=false;
 return async event=>{
  const time=now();
  if(!event?.observed||!isGexRth(time)||time-event.time<0||time-event.time>=900000)return;
  const id=[event.zoneId,event.time].join('|');
  if(seen.has(id))return;
  const credential=token().trim();
  if(!credential){notify('Phá '+event.label+' · cần kết nối GitHub để tự lấy GEX mới.');return;}
  if(pending)return;
  pending=true;
  try{
   const r=await fetcher('https://api.github.com/repos/trongdatfx-hash/D-github-thanh/actions/workflows/tradytics-gex.yml/dispatches',{method:'POST',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+credential,'Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{reason:'sl-break'}}),signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('GitHub HTTP '+r.status);
   seen.add(id);notify('Phá '+event.label+' · đã yêu cầu lấy GEX 5DTE mới; chờ GitHub xử lý.');
  }catch(e){seen.add(id);notify('Chưa kích hoạt được GEX: '+e.message+' · kiểm tra quyền Actions của token.');}
  finally{pending=false;}
 };
}
