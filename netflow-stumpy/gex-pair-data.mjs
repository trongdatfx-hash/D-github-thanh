// Shared format for published SPX gamma snapshots.
const finite = Number.isFinite;
export function validatePairSnapshot(s, dte) {
  if (!s || s.symbol !== (dte===5?'SPY':'SPX') || s.greek !== 'gamma' || s.dte !== dte ||
      !finite(s.spot) || s.spot <= 0 || !finite(Date.parse(s.snapshotAt)) ||
      !Array.isArray(s.rows) || !s.rows.length || s.rows.length > 5000)
    throw Error('Phổ SPX không hợp lệ.');
  const seen = new Set();
  for (const r of s.rows) {
    if (!finite(r.strike) || r.strike <= 0 || !finite(r.net) || seen.has(r.strike))
      throw Error('Strike GEX không hợp lệ.');
    seen.add(r.strike);
  }
  return s;
}
export function fromTradytics(body, dte, now = Date.now()) {
  const d = body?.data;
  if (d?.symbol !== 'SPY' || d.greek !== 'gamma' || d.unit !== 'usd_per_1pct_move' ||
      d.next_cursor || !finite(d.total) || !Array.isArray(d.rows))
    throw Error('Nguồn GEX chưa đầy đủ hoặc sai đơn vị.');
  const time = Date.parse(d.time);
  if (!finite(time) || time > now + 60000) throw Error('Thời gian nguồn không hợp lệ.');
  const rows = d.rows.map(r => ({strike:r.strike, call:r.call, put:r.put, net:r.net}));
  if (rows.some(r => !finite(r.call) || !finite(r.put))) throw Error('Thiếu Call hoặc Put.');
  const s = validatePairSnapshot({version:1, source:'TRADYTICS', symbol:'SPY',
    greek:'gamma', dte, spot:d.spot, snapshotAt:new Date(time).toISOString(),
    date:d.date, unit:d.unit, total:d.total, rows,
    levels: d.levels ?? null, collectedAt:new Date(now).toISOString()}, dte);
  const sum = rows.reduce((a,r)=>a+r.net,0);
  const gross = rows.reduce((a,r)=>a+Math.abs(r.net),0);
  if (Math.abs(sum-d.total) > Math.max(100,gross*.0001))
    throw Error('Tổng GEX không khớp các strike.');
  return s;
}
// The 0DTE endpoint returns a separate strike view.
export function fromTradytics0dte(body, now = Date.now()) {
  const d=body?.data??body;
  if (!d || (d.symbol&&d.symbol!=='SPX') || (d.greek&&d.greek!=='gamma') ||
      (d.unit&&d.unit!=='usd_per_1pct_move') || d.next_cursor)
    throw Error('Phổ SPX 0DTE không hợp lệ.');
  const raw=d.rows??d.strikes??d.profile??d.exposure;
  const timeValue=d.time??d.timestamp??d.asOf;
  const time=typeof timeValue==='number'?(timeValue<1e12?timeValue*1000:timeValue):Date.parse(timeValue);
  const spot=Number(d.spot??d.spotPrice??d.underlyingPrice??d.underlying?.price);
  if (!Array.isArray(raw)||!finite(time)||time>now+60000)
    throw Error('Thiếu phổ hoặc thời gian SPX 0DTE.');
  const rows=raw.map(r=>({
    strike:Number(r.strike??r.strikePrice??r.price),
    net:Number(r.net??r.netGex??r.netGamma??r.gex??r.total),
    call:Number(r.call??r.calls??r.callGex??r.callGamma??0),
    put:Number(r.put??r.puts??r.putGex??r.putGamma??0)
  }));
  const snapshotAt=new Date(time).toISOString();
  return validatePairSnapshot({version:1,source:'TRADYTICS',symbol:'SPX',greek:'gamma',
    dte:0,spot,snapshotAt,date:new Date(time).toLocaleDateString('sv-SE',{timeZone:'America/New_York'}),
    unit:'usd_per_1pct_move',rows,collectedAt:new Date(now).toISOString()},0);
}
export async function fetchPairSnapshot(dte, fetcher = fetch) {
  const file = dte===5?'gex-spy-5dte.json':'gex-spx-0dte.json';
  const urls = [];
  // Read the branch directly on GitHub Pages so new data appears even when
  // a workflow commit does not trigger a new Pages build.
  if (typeof location !== 'undefined' && location.hostname.endsWith('.github.io')) {
    const owner = location.hostname.slice(0,-10);
    const repo = location.pathname.split('/').filter(Boolean)[0];
    if (owner && repo) urls.push(new URL('https://raw.githubusercontent.com/'+
      encodeURIComponent(owner)+'/'+encodeURIComponent(repo)+'/main/netflow-stumpy/data/'+file));
  }
  urls.push(new URL('./data/'+file, import.meta.url));
  for (const url of urls) {
    url.searchParams.set('t', String(Date.now()));
    try {
      const response = await fetcher(url.href, {cache:'no-store', signal:AbortSignal.timeout(15000)});
      if (response.ok) return validatePairSnapshot(await response.json(), dte);
    } catch {}
  }
  throw Error('Chưa có bản GEX công khai.');
}
