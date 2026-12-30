import {closeMinute, ny} from './rth-structure.mjs';
import {isUsMarketTradingDay} from './market-calendar.mjs?v=20261029-price-delta1';

export const DEX_SYMBOLS = Object.freeze(['SPX', 'SPY']);
// Snapshot weekly gamma after each quarter-hour close, plus the prior final 11:14 slot.
export const DEX_AUTO_MINUTES = Object.freeze([571,586,601,616,631,646,661,674]);
export const DEX_AUTO_LIMIT = DEX_AUTO_MINUTES.length * DEX_SYMBOLS.length;
const AUTO_STOP = 675;
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function dexAutoSession(now) {
  const {day, minute} = ny(now);
  if (!isUsMarketTradingDay(day) || minute >= Math.min(AUTO_STOP, closeMinute(day)) ||
      !DEX_AUTO_MINUTES.includes(minute)) return null;
  return {day, minute};
}

export function dexRequestSession(now) {
  const {day, minute} = ny(now);
  if (isUsMarketTradingDay(day) && minute >= 570) {
    return {day, live:minute < closeMinute(day)};
  }
  let prior = Date.parse(day + 'T16:00:00Z');
  do {
    prior -= 86400000;
  } while (!isUsMarketTradingDay(ny(prior).day));
  return {day:ny(prior).day, live:false};
}

export function claimDexAttempt(prior, session, symbol) {
  if (!session || !DEX_SYMBOLS.includes(symbol) || !DEX_AUTO_MINUTES.includes(session.minute)) return null;
  const claims = prior?.day === session.day && Array.isArray(prior.claims) ? prior.claims : [];
  const id = session.minute + ':' + symbol;
  if (claims.length >= DEX_AUTO_LIMIT || claims.includes(id)) return null;
  return {day:session.day, claims:[...claims, id]};
}

export function dexQuery(symbol, {day, live}) {
  if (!DEX_SYMBOLS.includes(symbol) || !isDate(day)) throw Error('Mã hoặc phiên DEX không hợp lệ.');
  return {symbol, greek:'delta', dte:0, by:'strike', expiry:day, ...(!live ? {date:day} : {})};
}

export function dexSourceInfo(body) {
  const data = body?.data ?? body;
  const meta = body?.meta ?? data?.meta;
  const date = isDate(meta?.date) ? meta.date : isDate(data?.date) ? data.date : null;
  const delayed = meta?.delayed === true || data?.delayed === true;
  const note = typeof meta?.note === 'string' ? meta.note : '';
  return {date, delayed, freePrevious:delayed && /\bfree plan\b/i.test(note) && /\bprevious\b/i.test(note)};
}

export function readDexSnapshot(body, symbol, session, now = Date.now()) {
  const data = body?.data ?? body;
  const source = dexSourceInfo(body);
  const date = isDate(data?.date) ? data.date : source.date;
  const timestamp = Date.parse(data?.time);
  if (!date || !isUsMarketTradingDay(date) || (source.date && source.date !== date)) {
    throw Error('Ngày phiên DEX chưa hợp lệ.');
  }
  if (!Number.isFinite(timestamp) || timestamp > now + 60000 ||
      data?.symbol !== symbol || data.greek !== 'delta' || data.unit !== 'shares') {
    throw Error('Phản hồi thiếu giờ snapshot, mã hoặc đơn vị DEX.');
  }
  const spot = Number.isFinite(data.spot) && data.spot > 0 ? data.spot : null;
  if ((symbol === 'SPX' && !spot) || !Array.isArray(data.rows) ||
      data.rows.length < 2 || data.rows.length > 5000 || body?.next_cursor || data.next_cursor) {
    throw Error('Phổ DEX thiếu giá tham chiếu, chưa đủ strike hoặc còn trang.');
  }
  const seen = new Set();
  const rows = data.rows.map(row => {
    if (!Number.isFinite(row?.strike) || row.strike <= 0 ||
        !Number.isFinite(row.net) || seen.has(row.strike) ||
        (row.expiry != null && row.expiry !== date)) {
      throw Error('Strike, Delta hoặc đáo hạn DEX không khớp phiên.');
    }
    seen.add(row.strike);
    return {strike:row.strike, net:row.net,
      ...(Number.isFinite(row.call) && Number.isFinite(row.put) ? {call:row.call, put:row.put} : {})};
  }).sort((a,b) => a.strike-b.strike);
  return {symbol,date,timestamp,spot,rows,delayed:source.delayed};
}

export function keepDexSnapshot(previous, latest) {
  if (!previous || latest.date > previous.date ||
      (latest.date === previous.date && latest.timestamp > previous.timestamp)) return latest;
  return previous;
}

export function dexRowsInRange(snapshot, range) {
  return snapshot?.rows.filter(row => !range || Math.abs(row.strike / snapshot.spot - 1) <= range / 100) ?? [];
}

export function dexTotals(rows) {
  if (!rows.length) return null;
  let net=0, call=0, put=0, split=true;
  for (const row of rows) {
    net+=row.net;
    if (Number.isFinite(row.call) && Number.isFinite(row.put)) {
      call+=row.call;
      put+=row.put;
    } else split=false;
  }
  return {net, call:split?call:null, put:split?put:null};
}

export function dexLinePoints(snapshot, range) {
  const rows=dexRowsInRange(snapshot, range);
  const peak = rows.reduce((max, row) => Math.max(max, Math.abs(row.net)), 0);
  return rows.map(row => ({strike:row.strike, net:row.net, price:row.strike * (snapshot.reference / snapshot.spot), delta:peak > 0 ? row.net / peak : 0}));
}

/** Smooth the curve between strike observations with monotone cubic interpolation. */
export function smoothDexLine(points, steps=4) {
  if (points.length<3) return points;
  const widths=[], slopes=[];
  for (let i=1;i<points.length;i++) {
    const width=points[i].price-points[i-1].price;
    if (!(width>0)) return points;
    widths.push(width);
    slopes.push((points[i].delta-points[i-1].delta)/width);
  }
  const tangents=[slopes[0]];
  for (let i=1;i<points.length-1;i++) {
    const a=slopes[i-1], b=slopes[i];
    const left=widths[i-1], right=widths[i];
    const first=2*right+left, second=right+2*left;
    tangents.push(a*b>0 ? (first+second)/(first/a+second/b) : 0);
  }
  tangents.push(slopes.at(-1));
  const result=[points[0]];
  for (let i=0;i<widths.length;i++) {
    const a=points[i], b=points[i+1], width=widths[i];
    const min=Math.min(a.delta,b.delta), max=Math.max(a.delta,b.delta);
    for (let j=1;j<steps;j++) {
      const t=j/steps, t2=t*t, t3=t2*t;
      const delta=(2*t3-3*t2+1)*a.delta+(t3-2*t2+t)*width*tangents[i]
        +(-2*t3+3*t2)*b.delta+(t3-t2)*width*tangents[i+1];
      result.push({price:a.price+t*width, delta:Math.max(min,Math.min(max,delta))});
    }
    result.push(b);
  }
  return result;
}

