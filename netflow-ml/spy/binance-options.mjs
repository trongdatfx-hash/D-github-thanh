// Binance Options OI model. GEX signs are a call/put convention, not dealer inventory.
export const OPTIONS_BASE='https://eapi.binance.com';
const DAY=86400000;
const number=(v,name)=>{if(v===null||v===undefined||v===''||!Number.isFinite(Number(v)))throw Error('Thiếu '+name);return Number(v);};
export function selectContracts(info,now,group='5dte',underlying='SPYUSDT'){
  if(!['SPYUSDT','XAUUSDT','EURUSDT'].includes(underlying)||!['5dte','eow'].includes(group)||!Number.isFinite(now))throw Error('Nhóm/thời gian không hợp lệ');
  let end=now+5*DAY;
  if(group==='eow'){
    const d=new Date(now);end=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+(5-d.getUTCDay()+7)%7,8);
    if(end<=now)end+=7*DAY;
  }
  if(!Array.isArray(info?.optionSymbols))throw Error('Binance chưa trả danh mục quyền chọn');
  if(group==='eow'){const fridays=info.optionSymbols.filter(c=>c.underlying===underlying&&Number(c.expiryDate)>now&&new Date(Number(c.expiryDate)).getUTCDay()===5).map(c=>Number(c.expiryDate));if(fridays.length)end=Math.min(...fridays);}
  const seen=new Set();
  const contracts=info.optionSymbols.filter(c=>c.underlying===underlying&&Number(c.expiryDate)>now&&Number(c.expiryDate)<=end&&(!c.status||c.status==='TRADING'));
  if(!contracts.length)throw Error('Binance không có quyền chọn '+underlying+' trong nhóm đã chọn');
  for(const c of contracts){
    if(seen.has(c.symbol)||!new RegExp('^'+underlying.replace('USDT','')+'-\\d{6}-[\\d.]+-[CP]$').test(c.symbol)||!['CALL','PUT'].includes(c.side)||number(c.strikePrice,'strike')<=0||number(c.unit,'đơn vị hợp đồng')!==1)throw Error('Hợp đồng '+underlying+' không hợp lệ hoặc đơn vị chưa hỗ trợ');
    seen.add(c.symbol);
  }
  return contracts;
}
export function buildOptionsExposure({info,marks,openInterest,spot,now,group='5dte',underlying='SPYUSDT'}){
  spot=number(spot,'giá SPY');if(spot<=0)throw Error('Giá SPY không hợp lệ');
  const contracts=selectContracts(info,now,group,underlying);
  if(!Array.isArray(marks)||!Array.isArray(openInterest))throw Error('Thiếu Greeks/OI');
  const markMap=new Map(marks.map(r=>[r.symbol,r])),oiMap=new Map();
  for(const r of openInterest){if(oiMap.has(r.symbol))throw Error('Trùng OI');oiMap.set(r.symbol,r);}
  const levels=new Map(),times=[];let active=0;
  for(const c of contracts){
    const oiRow=oiMap.get(c.symbol);
    if(!oiRow)throw Error('Thiếu OI '+c.symbol);
    const oi=number(oiRow.sumOpenInterest,'OI'),timestamp=number(oiRow.timestamp,'giờ OI');
    if(oi<0||timestamp>now+60000||now-timestamp>15*60000)throw Error('OI sai hoặc cũ: '+c.symbol);
    times.push(timestamp);if(oi===0)continue;
    const m=markMap.get(c.symbol);if(!m)throw Error('Thiếu Greeks '+c.symbol);
    const gamma=number(m.gamma,'gamma'),delta=number(m.delta,'delta'),call=c.side==='CALL';
    if(gamma<0||Math.abs(delta)>1.000001||(call?delta<0:delta>0))throw Error('Greeks không hợp lệ');
    const strike=Number(c.strikePrice),row=levels.get(strike)??{strike,call:0,put:0,net:0,callDex:0,putDex:0,netDex:0};
    // unit=1 SPY: sumOpenInterest is used once; never multiply by a stock-style 100.
    const gex=gamma*oi*spot*spot*.01, dex=delta*oi*spot;
    row[call?'call':'put']+=call?gex:-gex;
    row[call?'callDex':'putDex']+=dex;
    row.net=row.call+row.put;row.netDex=row.callDex+row.putDex;levels.set(strike,row);active++;
  }
  const rows=[...levels.values()].sort((a,b)=>a.strike-b.strike);
  if(!rows.length)throw Error('Nhóm quyền chọn SPY chưa có OI dương');
  return {version:1,source:'BINANCE_OPTIONS',symbol:underlying,group,spot,snapshotAt:now,oiOldestAt:Math.min(...times),oiNewestAt:Math.max(...times),validUntil:Math.min(now+15*60000,...contracts.map(c=>Number(c.expiryDate))),contracts:contracts.length,activeContracts:active,expirations:[...new Set(contracts.map(c=>c.symbol.split('-')[1]))].sort(),gexUnit:'USDT / 1% '+underlying.replace('USDT',''),dexUnit:'USDT',rows};
}
export function validOptionsSnapshot(s,now=Date.now(),group=s?.group,underlying=s?.symbol){
  return Boolean(s?.version===1&&s.source==='BINANCE_OPTIONS'&&s.symbol===underlying&&['SPYUSDT','XAUUSDT','EURUSDT'].includes(underlying)&&s.group===group&&Number.isFinite(s.spot)&&s.spot>0&&Number.isFinite(s.snapshotAt)&&s.snapshotAt<=now+60000&&now<s.validUntil&&s.validUntil<=s.snapshotAt+15*60000&&Number.isFinite(s.oiOldestAt)&&now-s.oiOldestAt<=15*60000&&Array.isArray(s.rows)&&s.rows.length&&s.rows.every(r=>r.strike>0&&['strike','call','put','net','callDex','putDex','netDex'].every(k=>Number.isFinite(r[k]))&&r.call>=0&&r.put<=0&&Math.abs(r.net-r.call-r.put)<Math.max(1,Math.abs(r.net))*1e-9&&Math.abs(r.netDex-r.callDex-r.putDex)<Math.max(1,Math.abs(r.netDex))*1e-9));
}
export async function fetchOptionsRest({group='5dte',underlying='SPYUSDT',fetcher=fetch}={}){
  async function get(path){
    const r=await fetcher(OPTIONS_BASE+path,{cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error('Binance Options HTTP '+r.status);
    const body=await r.json();if(body?.code<0)throw Error('Binance Options: '+body.msg);return body;
  }
  const [info,marks,clock,index]=await Promise.all([get('/eapi/v1/exchangeInfo'),get('/eapi/v1/mark'),get('/eapi/v1/time'),get('/eapi/v1/index?underlying='+underlying)]);
  const now=number(clock.serverTime,'giờ Binance'),contracts=selectContracts(info,now,group,underlying);
  const expirations=[...new Set(contracts.map(c=>c.symbol.split('-')[1]))];
  const interest=[];let next=0;
  await Promise.all(Array.from({length:Math.min(3,expirations.length)},async()=>{
    while(next<expirations.length){const date=expirations[next++],rows=await get('/eapi/v1/openInterest?underlyingAsset='+underlying.replace('USDT','')+'&expiration='+date);if(!Array.isArray(rows))throw Error('OI response không hợp lệ');interest.push(...rows);}
  }));
  return buildOptionsExposure({info,marks,openInterest:interest,spot:index.indexPrice,now,group,underlying});
}

export async function fetchOptionsExposure(options={}){
 if((options.underlying??'SPYUSDT')==='EURUSDT')throw Error('Binance chưa niêm yết quyền chọn EURUSDT; chưa có GEX/DEX');
 if(options.fetcher)return fetchOptionsRest(options);
 try{const {fetchOptionsStream}=await import('./binance-options-stream.mjs?v=20261204-native4');return await fetchOptionsStream(options);}
 catch(streamError){try{return await fetchOptionsRest(options);}catch(restError){throw Error(streamError.message+' · REST: '+restError.message);}}
}
