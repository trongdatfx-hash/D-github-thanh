// Account quota comes from existing exposure responses: never query it separately.
export const GEX_API_USAGE_KEY='netflow-ml-spy:gex:api-usage:v1';
const utcDay=now=>new Date(now).toISOString().slice(0,10);
export function recordApiResponse(previous,response,now=Date.now()){
  const day=utcDay(now),same=previous?.day===day;
  const next={day,requests:(same?previous.requests:0)||0,answered:(same?previous.answered:0)||0,failed:(same?previous.failed:0)||0,since:same?previous.since:new Date(now).toISOString(),provider:same?previous.provider:null};
  next.requests++;if(response?.ok)next.answered++;else next.failed++;
  const read=name=>{const raw=response?.headers?.get?.(name);return raw===null||raw===undefined||raw===''?NaN:Number(raw);};
  const limit=read('X-RateLimit-Limit-Day'),remaining=read('X-RateLimit-Remaining-Day');
  if(Number.isInteger(limit)&&limit>0&&Number.isInteger(remaining)&&remaining>=0&&remaining<=limit){
    const candidate={day,limit,remaining,used:limit-remaining,observedAt:new Date(now).toISOString()};
    // Parallel responses may complete out of order; keep the higher used balance.
    if(!next.provider||next.provider.day!==day||candidate.used>=next.provider.used)next.provider=candidate;
  }
  return next;
}
export function apiUsageText(server,browser,now=Date.now()){
  const day=utcDay(now),entries=[server,browser].filter(x=>x?.day===day);
  const provider=entries.map(x=>x.provider).filter(x=>x?.day===day&&Number.isInteger(x.used)).sort((a,b)=>b.used-a.used)[0];
  const stamp=x=>new Date(x).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  if(provider)return {text:`API hôm nay: ${provider.used}/${provider.limit} · còn ${provider.remaining}`,detail:`Hạn mức tài khoản Tradytics tại ${stamp(provider.observedAt)} VN; ngày ${day} UTC. Đặt lại lúc 07:00 giờ Việt Nam. Bao gồm các nơi dùng chung tài khoản; số liệu cập nhật khi có phản hồi API mới.`};
  if(!entries.length)return {text:'API hôm nay: chưa có số liệu',detail:'Chưa đọc được hạn mức từ Tradytics. Bộ đếm bắt đầu khi có lần gọi mới; không gọi thêm API để kiểm tra.'};
  const answered=entries.reduce((n,x)=>n+(x.answered||0),0),failed=entries.reduce((n,x)=>n+(x.failed||0),0);
  return {text:`API ghi nhận: ${answered} thành công · ${failed} lỗi`,detail:`Ngày ${day} UTC (đặt lại 07:00 VN). Chỉ gồm máy chủ và trình duyệt này từ khi bật bộ đếm; chưa phải tổng hạn mức tài khoản. Lỗi HTTP không tính vào hạn mức ngày Tradytics; lỗi mạng có thể chưa xác định kết quả.`};
}
