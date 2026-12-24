// The scheduled quota belongs to gamma, never delta. DEX remains manual-only.
import {isUsMarketTradingDay} from './market-calendar.mjs?v=20261029-price-delta1';
import {DEX_SYMBOLS,dexQuery,dexSourceInfo} from './dex-0dte.mjs?v=20261223-dex-strikes1';
export const EXPOSURE_MODES = Object.freeze(['dex','gex']);
export const AUTO_CHOICES = Object.freeze(['off','both','SPX','SPY']);
export const exposureLabel = mode => mode==='gex'?'GEX 5DTE':'DEX 0DTE';
export const exposureUnit = mode => mode==='gex'?'USD/1%':'cp EQ';
export function selectedAutoSymbols(choice) {
  return choice==='both' ? [...DEX_SYMBOLS] : DEX_SYMBOLS.includes(choice) ? [choice] : [];
}
export function exposureQuery(mode,symbol,session) {
  if(mode==='dex')return dexQuery(symbol,session);
  if(mode!=='gex'||!DEX_SYMBOLS.includes(symbol)||!/^\d{4}-\d{2}-\d{2}$/.test(session?.day??''))
    throw Error('Mã hoặc phiên GEX không hợp lệ.');
  return {symbol,greek:'gamma',dte:5,by:'strike',...(!session.live?{date:session.day}:{})};
}
export function readGammaSnapshot(body,symbol,now=Date.now()) {
  const data=body?.data??body, source=dexSourceInfo(body);
  const date=data?.date??source.date, timestamp=Date.parse(data?.time);
  if(!DEX_SYMBOLS.includes(symbol)||data?.symbol!==symbol||data.greek!=='gamma'||
    data.unit!=='usd_per_1pct_move'||(data.dte!=null&&Number(data.dte)!==5)||
    !/^\d{4}-\d{2}-\d{2}$/.test(date??'')||!isUsMarketTradingDay(date)||(source.date&&source.date!==date)||
    !Number.isFinite(timestamp)||timestamp>now+60000)
    throw Error('Phản hồi GEX 5DTE sai mã, kỳ hạn, ngày hoặc đơn vị.');
  const spot=Number.isFinite(data.spot)&&data.spot>0?data.spot:null;
  if((symbol==='SPX'&&!spot)||!Array.isArray(data.rows)||data.rows.length<2||data.rows.length>5000||
    body?.next_cursor||data.next_cursor||!Number.isFinite(data.total))
    throw Error('Phổ GEX thiếu dữ liệu hoặc chưa đủ trang.');
  const seen=new Set();
  const rows=data.rows.map(row=>{
    if(!Number.isFinite(row?.strike)||row.strike<=0||seen.has(row.strike)||
      !Number.isFinite(row.net)||!Number.isFinite(row.call)||!Number.isFinite(row.put))
      throw Error('Strike GEX trùng hoặc không hợp lệ.');
    seen.add(row.strike);
    return {strike:row.strike,net:row.net,call:row.call,put:row.put};
  }).sort((a,b)=>a.strike-b.strike);
  const sum=rows.reduce((s,r)=>s+r.net,0),gross=rows.reduce((s,r)=>s+Math.abs(r.net),0);
  if(Math.abs(sum-data.total)>Math.max(100,gross*.0001))throw Error('Tổng GEX không khớp strike.');
  return {symbol,date,timestamp,spot,rows,delayed:source.delayed,greek:'gamma',dte:5,unit:data.unit};
}
