import {gexCacheKey,requireTradyticsScope} from './gex-tradytics.mjs?v=20261218-spx-spy-gex1';
import {DEX_CACHE_KEY,dexCacheKey,validateDexSnapshot} from './dex-tradytics.mjs?v=20261218-spx-spy-gex1';

export const GEX_DEVICE_KEY=gexCacheKey('5dte');
export const DEX_DEVICE_KEY=DEX_CACHE_KEY;
const DEVICE_DB_NAME='netflow-device-snapshots';
const DEVICE_DB_VERSION=1;
const DEVICE_STORE='snapshots';

function normalizeGex(value){
  const {profile,...persist}=value;
  const {profile:ignored,...validated}=requireTradyticsScope(persist,'5dte',persist.symbol);
  return validated;
}
function normalizeDex(value){return validateDexSnapshot(value);}
function quotaError(error){return error?.name==='QuotaExceededError'||error?.name==='NS_ERROR_DOM_QUOTA_REACHED';}
function errorMessage(label,error){
  if(quotaError(error))return 'Bộ nhớ của trình duyệt đã hết dung lượng; không lưu được '+label+'. Hãy giải phóng dung lượng trang web hoặc thử lại.';
  return 'Không lưu được '+label+' trên thiết bị này.';
}

function openDeviceDb(indexedDB){
  return new Promise((resolve,reject)=>{
    let request;
    try{request=indexedDB.open(DEVICE_DB_NAME,DEVICE_DB_VERSION);}catch(error){reject(error);return;}
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(DEVICE_STORE))db.createObjectStore(DEVICE_STORE);
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error??Error('IndexedDB open failed'));
    request.onblocked=()=>reject(Error('IndexedDB is blocked'));
  });
}

async function writeIndexedDb(indexedDB,key,value){
  const db=await openDeviceDb(indexedDB);
  try{
    await new Promise((resolve,reject)=>{
      let transaction;
      try{transaction=db.transaction(DEVICE_STORE,'readwrite');transaction.objectStore(DEVICE_STORE).put(value,key);}
      catch(error){reject(error);return;}
      transaction.oncomplete=resolve;
      transaction.onerror=()=>reject(transaction.error??Error('IndexedDB write failed'));
      transaction.onabort=()=>reject(transaction.error??Error('IndexedDB write aborted'));
    });
  }finally{db.close?.();}
}

async function readIndexedDb(indexedDB,key,validate){
  const db=await openDeviceDb(indexedDB);
  try{
    const value=await new Promise((resolve,reject)=>{
      let request;
      try{request=db.transaction(DEVICE_STORE,'readonly').objectStore(DEVICE_STORE).get(key);}
      catch(error){reject(error);return;}
      request.onsuccess=()=>resolve(request.result??null);
      request.onerror=()=>reject(request.error??Error('IndexedDB read failed'));
    });
    return value?validate(value):null;
  }finally{db.close?.();}
}

function readLocal(storage,key,validate){
  try{const raw=storage?.getItem(key);return raw?validate(JSON.parse(raw)):null;}catch{return null;}
}

async function save(storage,indexedDB,key,snapshot,validate,label){
  if(!snapshot)return {ok:false,message:'Chưa có dữ liệu '+label+' để lưu.'};
  let value;
  try{value=validate(snapshot);}catch{return {ok:false,message:'Dữ liệu '+label+' không hợp lệ, chưa lưu.'};}
  // IndexedDB has a separate, much larger quota than localStorage. Use it first
  // so a full localStorage bucket does not prevent the user's explicit save.
  if(indexedDB?.open){
    try{await writeIndexedDb(indexedDB,key,value);return {ok:true,storage:'indexedDB'};}
    catch(indexedError){
      // Keep older browsers and restricted contexts working where localStorage
      // is still writable, while preserving the more useful error if both fail.
      if(!storage)return {ok:false,message:errorMessage(label,indexedError)};
      try{
        const text=JSON.stringify(value);storage.setItem(key,text);
        const written=storage.getItem(key);
        if(written!==text)throw Error('write verification failed');
        validate(JSON.parse(written));return {ok:true,storage:'localStorage'};
      }catch(storageError){return {ok:false,message:errorMessage(label,quotaError(indexedError)?indexedError:storageError)};}
    }
  }
  if(!storage)return {ok:false,message:'Bộ nhớ trình duyệt không khả dụng.'};
  try{
    const text=JSON.stringify(value);storage.setItem(key,text);
    const written=storage.getItem(key);
    if(written!==text)throw Error('write verification failed');
    validate(JSON.parse(written));return {ok:true,storage:'localStorage'};
  }catch(error){return {ok:false,message:errorMessage(label,error)};}
}

async function load(storage,indexedDB,key,validate){
  if(indexedDB?.open){try{const value=await readIndexedDb(indexedDB,key,validate);if(value)return value;}catch{}}
  return readLocal(storage,key,validate);
}

export function saveGexDeviceSnapshot(storage,snapshot,indexedDB=globalThis.indexedDB){
  return save(storage,indexedDB,gexCacheKey('5dte',snapshot?.symbol),snapshot,normalizeGex,'GEX');
}
export function saveDexDeviceSnapshot(storage,snapshot,indexedDB=globalThis.indexedDB){
  return save(storage,indexedDB,dexCacheKey(snapshot?.symbol),snapshot,normalizeDex,'DEX');
}
export function loadGexDeviceSnapshot(storage,indexedDB=globalThis.indexedDB,symbol='SPX'){
  return load(storage,indexedDB,gexCacheKey('5dte',symbol),normalizeGex);
}
export function loadDexDeviceSnapshot(storage,indexedDB=globalThis.indexedDB,symbol='SPX'){
  return load(storage,indexedDB,dexCacheKey(symbol),normalizeDex);
}
