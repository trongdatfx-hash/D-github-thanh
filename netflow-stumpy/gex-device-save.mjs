import {gexCacheKey,requireTradyticsScope} from './gex-tradytics.mjs?v=20261203-gex-sync1';
import {DEX_CACHE_KEY,validateDexSnapshot} from './dex-tradytics.mjs?v=20261203-gex-sync1';

export const GEX_DEVICE_KEY=gexCacheKey('5dte');
export const DEX_DEVICE_KEY=DEX_CACHE_KEY;

function writeSnapshot(storage,key,snapshot,validate,label){
  if(!storage)return {ok:false,message:'Bộ nhớ trình duyệt không khả dụng.'};
  if(!snapshot)return {ok:false,message:'Chưa có dữ liệu '+label+' để lưu.'};
  try{
    const valid=validate(snapshot),persist={...valid};delete persist.profile;const text=JSON.stringify(persist);
    storage.setItem(key,text);
    const written=storage.getItem(key);
    if(written!==text)throw Error('write verification failed');
    validate(JSON.parse(written));
    return {ok:true};
  }catch(error){
    const quota=error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_DOM_QUOTA_REACHED';
    return {ok:false,message:quota?'Bộ nhớ trình duyệt đã đầy; không lưu được '+label+'.':'Không lưu được '+label+' trên thiết bị này.'};
  }
}

export function saveGexDeviceSnapshot(storage,snapshot){
  return writeSnapshot(storage,GEX_DEVICE_KEY,snapshot,value=>{
    const {profile,...persist}=value;
    return requireTradyticsScope(persist,'5dte');
  },'GEX');
}

export function saveDexDeviceSnapshot(storage,snapshot){
  return writeSnapshot(storage,DEX_DEVICE_KEY,snapshot,validateDexSnapshot,'DEX');
}
