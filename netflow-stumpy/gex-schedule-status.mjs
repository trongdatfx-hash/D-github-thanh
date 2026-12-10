import {scheduledCollection,sessionsFor,newYorkTime,requiresCurrentRth} from '../scripts/gex-update-schedule.mjs?v=20261210-quota-aware-session1';
export const GEX_PLAN_GRACE_MS=10*60000;
const sourceAllowance=5*60000;
const dateFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=value=>Date.parse(value);
const isoDayDelta=(a,b)=>(Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000;
export function expectedGexSlot(now){
  const due=scheduledCollection(now);
  if(due.slot==='skip')return null;
  const local=newYorkTime(now),session=sessionsFor(now).find(s=>s.id===due.slot);
  if(!session)return null;
  let sourceDay=due.slotKey.split('/')[0];
  if(due.slot==='asia')sourceDay=new Date(Date.parse(sourceDay+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const elapsed=isoDayDelta(local.day,sourceDay)*1440+local.minute-session.minute;
  return {...due,label:session.label,dueAt:Math.floor(now/60000)*60000-elapsed*60000};
}
export function gexScheduleState({now=Date.now(),collection=null,snapshot=null,group='5dte',statusError=false}={}){
  if(!Number.isFinite(now))return {state:'unknown',short:'CHƯA RÕ',color:'#b6c8dd',text:'GEX: chưa xác định được thời gian.',detail:'Chưa có thời gian hợp lệ.'};
  const due=expectedGexSlot(now),source=stamp(snapshot?.snapshotAt);
  const result=(state,short,text,color='#ffcf70',receipt=null)=>{
    const checked=stamp(receipt?.finishedAt),sourceAt=stamp(receipt?.groups?.[group]?.sourceAt);
    const detail=[due?'Mốc kế hoạch: '+dateFormat.format(due.dueAt)+' (VN) · '+due.label+'.':'Ngoài lịch thu thập theo ngày giao dịch Mỹ.',
      Number.isFinite(checked)?'Đã kiểm tra: '+dateFormat.format(checked)+' (VN).':'',
      Number.isFinite(sourceAt)?'Giờ nguồn: '+dateFormat.format(sourceAt)+' (VN).':Number.isFinite(source)?'Giờ nguồn đang hiển thị: '+dateFormat.format(source)+' (VN).':'',
      receipt?.origin==='browser-auto'?'Nguồn kiểm tra: web đang mở (dự phòng GitHub).':'',
      'Cho phép chờ 10 phút sau mốc kế hoạch.'].filter(Boolean).join(' ');
    return {state,short,text,color,detail,dueAt:due?.dueAt??null,slotKey:due?.slotKey??null};
  };
  if(!due)return result('outside','NGOÀI LỊCH','GEX: ngoài RTH · giữ bản gần nhất.','#b6c8dd');
  function fresh(receipt){
    const g=receipt?.groups?.[group],at=stamp(g?.sourceAt),finished=stamp(receipt?.finishedAt);
    if(!g||!Number.isFinite(at)||!Number.isFinite(source)||source<at||source>now+60000||at>now+60000||!Number.isFinite(finished)||finished<due.dueAt||finished>now+60000)return false;
    if(requiresCurrentRth(due.slot)){
      const local=newYorkTime(at);
      if(local.day!==newYorkTime(due.dueAt).day||local.minute<570||local.minute>=960||at<due.dueAt-sourceAllowance)return false;
    }
    return true;
  }
  const scheduled=collection?.lastScheduled,matched=scheduled?.slotKey===due.slotKey;
  const scheduledGroup=matched?scheduled.groups?.[group]:null;
  const manual=collection?.lastManual;
  const scheduledAt=stamp(scheduled?.finishedAt);
  const manualCurrent=['updated','unchanged'].includes(manual?.groups?.[group]?.outcome)&&fresh(manual)&&stamp(manual.groups[group].sourceAt)>=due.dueAt-sourceAllowance&&stamp(manual.finishedAt)>=(Number.isFinite(scheduledAt)?scheduledAt:-Infinity);
  // Manual calls may satisfy the current data requirement, but never pretend the scheduler ran.
  if((!matched||!fresh(scheduled)||scheduledGroup?.outcome==='error')&&manualCurrent)return result('manual','ĐÃ CẬP NHẬT · T.CÔNG','GEX: đã cập nhật cho mốc hiện tại bằng gọi thủ công.','#58dfb0',manual);
  if(statusError||!collection)return result('unknown','CHƯA XÁC NHẬN','GEX: chưa xác nhận được kết quả theo lịch.','#b6c8dd');
  if(!matched||!scheduledGroup){
    const plan=sessionsFor(now),current=plan.find(s=>s.id===due.slot),last=plan.findIndex(s=>scheduled?.slotKey===due.slotKey.split('/')[0]+'/'+s.id);
    const firstMissing=plan[last+1]??current;
    const waitingSince=due.dueAt-(current.minute-firstMissing.minute)*60000;
    if(now-waitingSince<=GEX_PLAN_GRACE_MS)return result('pending','ĐANG CHỜ','GEX: đang chờ cập nhật theo kế hoạch.');
    return result('overdue','CHƯA ĐÚNG LỊCH','GEX: chưa có kết quả cập nhật cho mốc kế hoạch.','#ff8585');
  }
  const outcome=scheduledGroup.outcome,finished=stamp(scheduled.finishedAt),late=finished-due.dueAt>GEX_PLAN_GRACE_MS;
  if(outcome==='error')return result('error','LỖI CẬP NHẬT','GEX: cập nhật theo lịch thất bại · đang giữ bản cũ.','#ff8585',scheduled);
  if(outcome==='waiting'||outcome==='skipped')return result('waiting','CHỜ NGUỒN','GEX: đã gọi theo lịch · đang chờ nguồn hợp lệ.','#ffcf70',scheduled);
  if(!Number.isFinite(finished)||finished<due.dueAt||finished>now+60000)return result('unknown','CHƯA XÁC NHẬN','GEX: thời gian kiểm tra chưa hợp lệ.','#b6c8dd',scheduled);
  if(outcome==='unchanged')return result('unchanged',late?'KIỂM TRA TRỄ':'NGUỒN CHƯA ĐỔI','GEX: đã kiểm tra '+(late?'trễ lịch':'đúng lịch')+' · Tradytics chưa có bản mới.','#ffcf70',scheduled);
  if(outcome==='updated'&&!fresh(scheduled))return result('stale','CHƯA ĐỦ MỚI','GEX: đã nhận dữ liệu · giờ nguồn chưa đáp ứng mốc hiện tại.','#ffcf70',scheduled);
  if(outcome==='updated'&&late)return result('late','CẬP NHẬT TRỄ','GEX: đã cập nhật · trễ kế hoạch '+Math.ceil((finished-due.dueAt)/60000)+' phút.','#ffcf70',scheduled);
  if(outcome==='updated')return result('on-time',scheduled.origin==='browser-auto'?'WEB ĐÚNG LỊCH':'ĐÚNG KẾ HOẠCH',scheduled.origin==='browser-auto'?'GEX: web đã tự cập nhật đúng kế hoạch.':'GEX: đã cập nhật đúng kế hoạch.','#58dfb0',scheduled);
  return result('unknown','CHƯA XÁC NHẬN','GEX: chưa xác nhận được kết quả theo lịch.','#b6c8dd',scheduled);
}
