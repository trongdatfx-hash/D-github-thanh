export const GEX_COLLECTION_CACHE_KEY='netflow:gex:collection-status:v1';
const outcomes=new Set(['updated','unchanged','waiting','error','skipped']);
const modes=new Set(['schedule','condition','manual']);
const labels={asia:'ASIA',europe:'EUROPE','pre-open':'PRE-OPEN','rth-open':'RTH OPEN','opening-range':'OP. RANGE','charm-kick':'CHARM KICK','late-session':'CUỐI PHIÊN','sl-break':'Phá SL','market-event':'Wall / lệch giá',manual:'Thủ công'};
export function validateCollectionStatus(s){
  if(s?.version!==1||!Number.isFinite(Date.parse(s.updatedAt)))throw Error('Trạng thái GEX không hợp lệ.');
  for(const key of ['lastAttempt','lastScheduled','lastConditional','lastManual']){
    const r=s[key];if(!r)continue;
    if(!modes.has(r.mode)||!outcomes.has(r.outcome)||!Number.isFinite(Date.parse(r.finishedAt))||!r.groups)throw Error('Lần kiểm tra GEX không hợp lệ.');
    for(const g of Object.values(r.groups))if(!outcomes.has(g.outcome))throw Error('Kết quả nhóm GEX không hợp lệ.');
  }
  return s;
}
export function recordCollection(previous,attempt){
  const next={version:1,...(previous?.version===1?previous:{}),updatedAt:attempt.finishedAt,lastAttempt:attempt,...(attempt.apiUsage?{apiUsage:attempt.apiUsage}:{})};
  // A discarded DST candidate must not erase the last real scheduled check.
  if(attempt.outcome!=='skipped')next[attempt.mode==='schedule'?'lastScheduled':attempt.mode==='condition'?'lastConditional':'lastManual']=attempt;
  return validateCollectionStatus(next);
}
const format=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function collectionStatusLines(s,group='5dte'){
  if(!s)return ['Chưa có kết quả kiểm tra từ hệ thống.'];
  const line=(title,r)=>{
    if(!r)return title+': chưa ghi nhận lần kiểm tra.';
    const g=r.groups[group],o=g?.outcome??r.outcome;
    const text={updated:'✓ Đã cập nhật GEX mới',unchanged:'✓ Kiểm tra thành công · nguồn chưa có bản mới',waiting:'⏳ Chờ snapshot hợp lệ của phiên hiện tại',error:'⚠ Cập nhật thất bại · giữ GEX cũ',skipped:'⏸ Bỏ qua · ngoài lịch / ngoài RTH / ngày nghỉ'}[o];
    return title+(r.origin==='browser-auto'?' (web tự cập nhật)':'')+' · '+(labels[r.slot]??(/^rth-\d{4}$/.test(r.slot)?'RTH '+r.slot.slice(4,6)+':'+r.slot.slice(6)+' ET':'Lần kiểm tra'))+' · '+format.format(new Date(r.finishedAt))+' (VN): '+text+(g?.error?' ('+g.error+')':'');
  };
  const lines=[line('Theo lịch',s.lastScheduled),line('Theo điều kiện',s.lastConditional),line('Thủ công',s.lastManual)];
  if(s.lastAttempt?.outcome==='skipped')lines.push(line('Lần chạy gần nhất',s.lastAttempt));
  return lines;
}
export async function fetchCollectionStatus(fetcher=fetch){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    const options={cache:'no-store',signal:controller.signal,headers:{Accept:'application/vnd.github.raw+json'}};
    try{
      const r=await fetcher('https://api.github.com/repos/trongdatfx-hash/D-github-thanh/contents/netflow-stumpy/data/gex-collection-status.json?ref=main',options);
      if(!r.ok)throw Error('GitHub HTTP '+r.status);
      let body=await r.json();
      if(typeof body.content==='string'){
        const bytes=Uint8Array.from(atob(body.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
        body=JSON.parse(new TextDecoder().decode(bytes));
      }
      return validateCollectionStatus(body);
    }catch{
      const r=await fetcher(new URL('./data/gex-collection-status.json',import.meta.url).href+'?t='+Date.now(),options);
      if(!r.ok)throw Error('Chưa tải được trạng thái cập nhật GEX.');
      return validateCollectionStatus(await r.json());
    }
  }finally{clearTimeout(timer);}
}

