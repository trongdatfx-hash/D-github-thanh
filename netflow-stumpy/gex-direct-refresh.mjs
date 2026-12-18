import {buildTradyticsSnapshot,calibrateTradyticsSnapshot,shouldReplaceTradytics} from './gex-tradytics.mjs?v=20261218-spy-nullspot2';
import {buildDexSnapshot,calibrateDexSnapshot} from './dex-tradytics.mjs?v=20261218-spy-nullspot2';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261218-spy-nullspot2';
export async function loadPublicTradyticsKey(fetcher=fetch){
  const filename='tradytics-public-config.json';
  const urls=[
    'https://api.github.com/repos/trongdatfx-hash/D-github-thanh/contents/netflow-stumpy/data/'+filename+'?ref=main',
    new URL('./data/'+filename,import.meta.url).href
  ];
  for(const url of urls)try{
    const r=await fetcher(url,{cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Accept:'application/vnd.github.raw+json'}});
    if(!r.ok)continue;
    let body=await r.json();
    if(typeof body?.content==='string')body=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
    if(body?.version===1&&typeof body.apiKey==='string'&&body.apiKey.trim().length>=8)return body.apiKey.trim();
  }catch{}
  throw Error('Chưa tải được cấu hình gọi API trực tiếp; bản cấu hình đang chờ hệ thống xuất bản.');
}
async function exposure(key,symbol,greek,fetcher,onApiResponse){
  const url=new URL('https://tradytics.com/api/public/v1/options/exposure');
  for(const [name,value] of Object.entries({symbol,greek,by:'strike',dte:5,apiKey:key}))url.searchParams.set(name,value);
  let response;
  try{response=await fetcher(url.href,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});}
  catch{onApiResponse?.(null);throw Error('Không kết nối được Tradytics (mạng, CORS hoặc hết thời gian chờ).');}
  onApiResponse?.(response);
  if(!response.ok)throw Error('Tradytics HTTP '+response.status+(response.status===429?' · đã chạm giới hạn API.':response.status===401||response.status===403?' · khóa chưa được cấp quyền truy cập.':'.'));
  try{return await response.json();}catch{throw Error('Tradytics chưa trả về JSON hợp lệ.');}
}
export async function fetchDirectTradytics({fetcher=fetch,currentGex=null,currentDex=null,now=Date.now(),onApiResponse=null,symbol='SPX'}={}){
  const source=symbol==='SPY'?'SPY':'SPX';
  const key=await loadPublicTradyticsKey(fetcher);
  const results=await Promise.allSettled([
    (async()=>{
      const body=await exposure(key,source,'gamma',fetcher,onApiResponse),reference=source==='SPY'?await fetchTargetReference(body?.data?.time,fetcher):null;
      const raw=buildTradyticsSnapshot(body,reference,now,{dte:5,group:'5dte',symbol:source});
      if(currentGex?.mapping&&!shouldReplaceTradytics(currentGex,raw))return {outcome:'unchanged',snapshot:currentGex,sourceAt:raw.snapshotAt,sourceDate:raw.date};
      const snapshot=await calibrateTradyticsSnapshot(raw,fetcher);
      return {outcome:'updated',snapshot,sourceAt:raw.snapshotAt,sourceDate:raw.date};
    })(),
    (async()=>{
      const body=await exposure(key,source,'delta',fetcher,onApiResponse),reference=source==='SPY'?await fetchTargetReference(body?.data?.time,fetcher):null;
      const raw=buildDexSnapshot(body,reference,now,source);
      if(currentDex?.mapping&&Date.parse(currentDex.snapshotAt)>=Date.parse(raw.snapshotAt))return {outcome:'unchanged',snapshot:currentDex,sourceAt:raw.snapshotAt,sourceDate:raw.date};
      const snapshot=await calibrateDexSnapshot(raw,fetcher);
      return {outcome:'updated',snapshot,sourceAt:raw.snapshotAt,sourceDate:raw.date};
    })()
  ]);
  return Object.fromEntries(results.map((result,i)=>[i===0?'5dte':'dex5dte',result.status==='fulfilled'?result.value:{outcome:'error',error:safeError(result.reason)}]));
}
function safeError(error){
  const message=String(error?.message??'');
  if(message.startsWith('Tradytics HTTP ')||message.startsWith('Không kết nối được Tradytics')||message==='Tradytics chưa trả về JSON hợp lệ.')return message;
  if(message.includes('SPYUSDT')||message.includes('hiệu chỉnh'))return 'Chưa lấy được giá SPYUSDT tại giờ nguồn; giữ phổ cũ.';
  return 'Dữ liệu nguồn chưa hợp lệ; giữ phổ đã có.';
}
