import {closeMinute, ny} from './rth-structure.mjs';
import {isUsMarketTradingDay} from './market-calendar.mjs?v=20261029-price-delta1';

export const DEX_SYMBOLS = Object.freeze(['SPX', 'SPY']);
export const DEX_AUTO_LIMIT = 40;
export const DEX_AUTO_MINUTES = Object.freeze([
  571,575,579,583,587,591,595,599,603,607,611,615,619,623,627,
  631,639,647,656,666
]);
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
  if (!date || !isUsMarketTradingDay(date) || date > session.day || (source.date && source.date !== date)) {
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
    return {strike:row.strike, net:row.net};
  }).sort((a,b) => a.strike-b.strike);
  return {symbol,date,timestamp,spot,rows,delayed:source.delayed};
}

export function keepDexSnapshot(previous, latest) {
  if (!previous || latest.date > previous.date ||
      (latest.date === previous.date && latest.timestamp > previous.timestamp)) return latest;
  return previous;
}

export function dexLinePoints(snapshot, range) {
  if (!snapshot) return [];
  const rows = snapshot.rows.filter(row => !range || Math.abs(row.strike / snapshot.spot - 1) <= range / 100);
  const peak = rows.reduce((max, row) => Math.max(max, Math.abs(row.net)), 0);
  return rows.map(row => ({price:row.strike * (snapshot.reference / snapshot.spot), delta:peak > 0 ? row.net / peak : 0}));
}
