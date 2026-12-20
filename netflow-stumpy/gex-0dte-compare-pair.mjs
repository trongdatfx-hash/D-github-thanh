import {loadPublicTradyticsKey} from './gex-direct-refresh.mjs?v=20261219-delta1';
import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {sessionsFor,newYorkTime} from '../scripts/gex-update-schedule.mjs?v=20261214-staged-rth-cadence1';
import {mergeDeltaFlow,deltaFlowSeries} from './spy-0dte-delta-flow.mjs?v=20261219-delta1';
import {closeMinute} from './rth-structure.mjs';
import {fetchPairSnapshot} from './gex-pair-data.mjs?v=20261219-spy5dte2';

const STATE_KEY = 'netflow:0dte-right-profile:v1';
const SAVED_KEY = STATE_KEY + ':saved';
const USAGE_KEY = 'netflow:tradytics:usage:utc:v1';
const COOLDOWN_KEY = STATE_KEY + ':retry-at';
const AUTO_KEY = STATE_KEY + ':last-auto-slot';
const BUDGET_KEY = STATE_KEY + ':daily-budget';
const AUTO_LIMIT = 40;
const MODES = ['gex', 'flow'];
const RANGES = [0, 1, 2, 5];
const PROFILES = {
  left: {symbol:'SPY', greek:'gamma', label:'SPY GEX 5DTE'},
  gex: {symbol:'SPX', greek:'gamma', label:'SPX GEX 0DTE'},
  flow: {symbol:'SPY', greek:'delta_flow', label:'SPY Δ Flow 0DTE'}
};

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let profileDb;
function openProfileDb() {
  if (!profileDb) profileDb = new Promise((resolve, reject) => {
    const req = indexedDB.open('netflow-profiles', 1);
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(Error('IndexedDB timeout')); }, 3000);
    req.onupgradeneeded = () => req.result.createObjectStore('profiles');
    req.onerror = () => { clearTimeout(timer); reject(req.error); };
    req.onblocked = () => { clearTimeout(timer); expired = true; reject(Error('IndexedDB blocked')); };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      if (expired) { db.close(); return; }
      db.onversionchange = () => { db.close(); profileDb = null; };
      db.onclose = () => { profileDb = null; };
      resolve(db);
    };
  }).catch(error => { profileDb = null; throw error; });
  return profileDb;
}

async function profileStore(key, value) {
  const db = await openProfileDb();
  const writing = value !== undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('profiles', writing ? 'readwrite' : 'readonly');
    const store = tx.objectStore('profiles');
    const req = writing ? store.put(value, key) : store.get(key);
    const timer = setTimeout(() => tx.abort(), 3000);
    tx.oncomplete = () => { clearTimeout(timer); resolve(writing ? value : req.result); };
    tx.onabort = () => { clearTimeout(timer); reject(tx.error || Error('Storage aborted')); };
  });
}

function unpackProfile(record) {
  if (!record || typeof record !== 'object') return null;
  const stored = record.entries ?? (record.version ? {left:record.left, [record.mode]:record.entry} : record);
  const entries = {};
  for (const [name, profile] of Object.entries(PROFILES)) {
    const entry = stored[name];
    const series = entry?.series;
    if (series?.symbol !== profile.symbol || series.greek !== profile.greek ||
        !Number.isFinite(Date.parse(series.snapshotAt)) || !Array.isArray(series.rows)) continue;
    const rows = series.rows.map(row => Array.isArray(row)
      ? {strike:row[0], net:row[1], call:row[2], put:row[3]}
      : row).filter(row => row && row.strike > 0 && Number.isFinite(row.strike) && Number.isFinite(row.net));
    if (!rows.length) continue;
    try {
      const restored = mapSeries({...series, rows}, series.target);
      entries[name] = {series:restored, partial:Boolean(entry.partial ?? entry.raw?.partial), progress:entry.progress};
    } catch {}
  }
  return Object.keys(entries).length ? {...record, entries} : null;
}

async function loadProfile(key) {
  const fallback = unpackProfile(readLocal(key, null));
  let stored;
  try { stored = unpackProfile(await profileStore(key)); } catch {}
  const timestamp = record => Number(record?.updatedAt) || Date.parse(record?.savedAt) || 0;
  return !stored || timestamp(fallback) > timestamp(stored) ? fallback : stored;
}

async function saveProfile(key, record) {
  try {
    await profileStore(key, record);
    try { localStorage.removeItem(key); } catch {}
  } catch {
    localStorage.setItem(key, JSON.stringify(record));
  }
}

function packProfile(entries, mode, range, held, keepProgress) {
  return {
    version:3, mode, range, held, updatedAt:Date.now(),
    entries:Object.fromEntries(Object.entries(entries).map(([name, entry]) => {
      const {symbol, greek, unit, spot, snapshotAt, target, rows} = entry.series;
      return [name, {partial:entry.partial, progress:keepProgress ? entry.progress : undefined,
        series:{symbol, greek, unit, spot, snapshotAt, target,
          rows:rows.map(({strike, net, call, put}) => [strike, net, call ?? 0, put ?? 0])}}];
    }))
  };
}

let usageMemory, retryAt = 0;
function readUsage() {
  const day = new Date().toISOString().slice(0, 10);
  const saved = readLocal(USAGE_KEY, null);
  if (saved?.day === day && (saved.attempts ?? 0) >= (usageMemory?.day === day ? usageMemory.attempts : 0)) return saved;
  return usageMemory?.day === day ? usageMemory : {day, attempts:0, accountUsed:null, accountLimit:null};
}
function recordUsage(response) {
  const u = {...readUsage()};
  u.attempts = (Number(u.attempts) || 0) + 1;
  const limit = response?.headers.get('X-RateLimit-Limit-Day');
  const remaining = response?.headers.get('X-RateLimit-Remaining-Day');
  if (limit != null && remaining != null && Number.isFinite(Number(limit)) && Number.isFinite(Number(remaining))) {
    u.accountLimit = Number(limit);
    u.accountUsed = Math.max(0, u.accountLimit - Number(remaining));
  }
  usageMemory = u;
  writeLocal(USAGE_KEY, u);
}
function cooldown() {
  return Math.max(retryAt, Number(readLocal(COOLDOWN_KEY, 0)) || 0);
}
function stamp(value) {
  const time = new Date(value);
  return Number.isFinite(+time) ? time.toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'}) : 'chưa có';
}
function rateLimitMessage() {
  return 'Tradytics HTTP 429 · thử lại sau ' + stamp(cooldown()) + ' giờ Việt Nam.';
}
async function request(path, params, key, label, onResponse) {
  if (Date.now() < cooldown()) throw Error(rateLimitMessage());
  const url = new URL('/api/public/v1/' + path, 'https://tradytics.com');
  url.search = new URLSearchParams({...params, apiKey:key});
  let response;
  try {
    response = await fetch(url, {cache:'no-store', credentials:'omit',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(25000)});
  } catch {
    recordUsage(null);
    onResponse?.(null);
    throw Error('Không kết nối được Tradytics (' + label + ').');
  }
  recordUsage(response);
  onResponse?.(response);
  if (response.status === 429) {
    const header = response.headers.get('Retry-After');
    const seconds = Number(header);
    retryAt = header && seconds > 0 ? Date.now() + seconds * 1000
      : Math.max(Date.now() + 60000, Date.parse(header) || 0);
    writeLocal(COOLDOWN_KEY, retryAt);
    throw Error(rateLimitMessage());
  }
  if (!response.ok) throw Error('Tradytics ' + label + ' HTTP ' + response.status + '.');
  try { return await response.json(); }
  catch { throw Error('Tradytics chưa trả về JSON hợp lệ.'); }
}

function parseTime(value) {
  if (typeof value === 'number') return new Date(value < 1e12 ? value * 1000 : value).getTime();
  return Date.parse(value);
}
function gammaSeries(data, rows, symbol, asOf) {
  const time = parseTime(data.time ?? data.timestamp ?? data.asOf ?? asOf);
  const spot = Number(data.spot ?? data.spotPrice ?? data.underlyingPrice ?? data.underlying?.price);
  if (!Number.isFinite(time)) throw Error('Thiếu mốc thời gian GEX hợp lệ.');
  if (data.symbol !== symbol || (data.greek && data.greek !== 'gamma') ||
      (data.unit && data.unit !== 'usd_per_1pct_move')) throw Error('Nguồn trả sai loại GEX.');
  const byStrike = new Map();
  for (const row of rows) {
    const strike = Number(Array.isArray(row) ? row[0] : row?.strike ?? row?.strikePrice);
    const call = Number(Array.isArray(row) ? row[2] : row?.call ?? row?.callGex ?? 0);
    const put = Number(Array.isArray(row) ? row[3] : row?.put ?? row?.putGex ?? 0);
    const value = Array.isArray(row) ? row[4] : row?.net ?? row?.netGex ?? row?.netGamma ?? row?.gex;
    const net = value == null ? call - put : Number(value);
    if (strike > 0 && Number.isFinite(strike) && Number.isFinite(net)) byStrike.set(strike, {strike, net, call, put});
  }
  if (!byStrike.size) throw Error('Tradytics không trả GEX theo strike.');
  return {symbol, greek:'gamma', unit:'usd_per_1pct_move', spot:spot > 0 ? spot : null,
    snapshotAt:new Date(time).toISOString(), rows:[...byStrike.values()]};
}

async function fetchGamma(name, key, onResponse) {
  const {symbol, label} = PROFILES[name];
  if (name === 'gex') {
    const body = await request('options/exposure/0dte', {symbol, view:'strikes'}, key, label, onResponse);
    const data = body.data ?? body;
    const rows = data.rows ?? data.strikes ?? data.profile ?? data.exposure;
    if (!Array.isArray(rows) || data.next_cursor || body.next_cursor) throw Error('Thiếu phổ SPX 0DTE đầy đủ.');
    return gammaSeries(data, rows, symbol, body.meta?.as_of);
  }

  let first, cursor, asOf;
  const rows = [];
  const cursors = new Set();
  for (let page = 0; page < 6; page++) {
    const params = {symbol, greek:'gamma', by:'strike', dte:5};
    if (cursor) params.cursor = cursor;
    const body = await request('options/exposure', params, key, label, onResponse);
    const data = body.data;
    const pageRows = Array.isArray(data?.rows) ? data.rows : data?.rows?.rows;
    if (data?.symbol !== symbol || data.greek !== 'gamma' || data.unit !== 'usd_per_1pct_move' ||
        !Array.isArray(pageRows)) throw Error('Nguồn trả sai định dạng SPY GEX 5DTE.');
    if (!first) { first = data; asOf = body.meta?.as_of; }
    if ((data.time ?? data.timestamp) !== (first.time ?? first.timestamp)) throw Error('Mốc thời gian giữa các trang GEX khác nhau.');
    rows.push(...pageRows);
    cursor = body.next_cursor ?? data.next_cursor ?? data.rows?.next_cursor;
    if (!cursor) return gammaSeries(first, rows, symbol, asOf);
    if (cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw Error('Phổ SPY GEX 5DTE chưa đủ các trang.');
}

function mapSeries(series, target) {
  const sourceScale = series.symbol === 'SPX' ? 10 : 1;
  const sourceSpot = series.spot ?? (series.symbol === 'SPY' ? target?.price : null);
  if (!(target?.price > 0) || !Number.isFinite(target.price) || !(sourceSpot > 0) || !Number.isFinite(sourceSpot)) {
    throw Error('Thiếu giá tham chiếu để vẽ phổ.');
  }
  return {...series, target, sourceScale, sourceSpot, sourceSpotFallback:!Number.isFinite(series.spot),
    mappedSpot:target.price, rows:series.rows.map(row => ({...row, mapped:target.price + (row.strike - sourceSpot) / sourceScale}))
      .sort((a, b) => a.mapped - b.mapped)};
}

function latestFlowDay(now) {
  const ny = newYorkTime(now);
  if (ny.minute >= 570 && sessionsFor(now).length) return ny.day;
  const noon = Date.parse(ny.day + 'T16:00:00Z');
  for (let days = 1; days <= 10; days++) {
    const probe = noon - days * 86400000;
    if (sessionsFor(probe).length) return newYorkTime(probe).day;
  }
  return ny.day;
}

async function fetchFlow(key, previous, pageLimit, onResponse) {
  const now = Date.now();
  const day = latestFlowDay(now);
  let progress = previous?.progress?.day === day ? {...previous.progress} : null;
  if (progress && !progress.older && day !== newYorkTime(now).day) return previous;
  const bins = Object.fromEntries((progress ? previous.series.rows : []).map(row =>
    [row.strike, {strike:row.strike, call:row.call, put:row.put, net:row.net}]));
  let aggregate = {day, bins, cursor:progress?.newest ?? 0, latestAt:progress ? previous.series.snapshotAt : null};
  const backfill = !progress || Boolean(progress.older);
  const usedCursors = new Set();
  for (let page = 0; page < pageLimit; page++) {
    const params = {symbol:'SPY', dte:0, limit:1000};
    if (backfill) {
      params.date = day;
      if (progress?.older) params.cursor = progress.older;
    } else {
      params.since = aggregate.cursor;
    }
    const body = await request('options/flow', params, key, PROFILES.flow.label, onResponse);
    if (!Array.isArray(body.data)) throw Error('Tradytics không trả danh sách giao dịch SPY.');
    const next = body.next_cursor || null;
    if (backfill) {
      if (next && (next === progress?.older || usedCursors.has(next))) throw Error('Trang Δ Flow bị lặp.');
      if (next) usedCursors.add(next);
      const orders = progress?.oldest
        ? body.data.filter(order => Number(order.id) < progress.oldest)
        : body.data;
      const pageFlow = mergeDeltaFlow(null, {data:orders}, day);
      for (const [strike, row] of Object.entries(pageFlow.bins)) {
        const bin = aggregate.bins[strike] ?? {strike:row.strike, call:0, put:0, net:0};
        bin.call += row.call;
        bin.put += row.put;
        bin.net = bin.call + bin.put;
        aggregate.bins[strike] = bin;
      }
      if (pageFlow.latestAt > (aggregate.latestAt ?? '')) aggregate.latestAt = pageFlow.latestAt;
      const ids = orders.map(order => Number(order.id)).filter(id => Number.isSafeInteger(id) && id > 0);
      aggregate.cursor = Math.max(aggregate.cursor, pageFlow.cursor);
      progress = {day, older:next, newest:aggregate.cursor, pending:Boolean(next),
        oldest:ids.length ? Math.min(...ids, progress?.oldest ?? Infinity) : progress?.oldest};
      if (!next) break;
    } else {
      const lastId = aggregate.cursor;
      aggregate = mergeDeltaFlow(aggregate, body, day);
      progress = {...progress, newest:aggregate.cursor, pending:Boolean(next)};
      if (!next || aggregate.cursor === lastId) break;
    }
  }
  const series = deltaFlowSeries(aggregate);
  if (!series.snapshotAt || !series.rows.length) throw Error('Chưa có giao dịch SPY 0DTE đủ điều kiện cho phiên ' + day + '.');
  return {series, progress, partial:progress.pending};
}

const CREDENTIAL_KEY = STATE_KEY + ':encrypted-key';

async function rememberApiKey(value) {
  const key = await crypto.subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, new TextEncoder().encode(value));
  await profileStore(CREDENTIAL_KEY, {key, iv, ciphertext});
}

async function readApiKey() {
  const record = await profileStore(CREDENTIAL_KEY);
  if (!record?.key) return '';
  const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:record.iv}, record.key, record.ciphertext);
  return new TextDecoder().decode(bytes);
}

export async function mountGex0dteCompare(field, {
  onApiResponse = null, isEnabled = () => true, isLeftEnabled = () => true, enableProfiles = () => {}
} = {}) {
  const section = document.createElement('section');
  section.className = 'gex-0dte-compare';
  section.innerHTML = '<h3>Phổ GEX và Δ Flow</h3>' +
    '<label>Phổ bên phải<select class="profile-mode"><option value="gex">SPX GEX 0DTE</option><option value="flow">SPY Δ Flow 0DTE</option></select></label>' +
    '<label>Phạm vi<select class="profile-range"><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label>' +
    '<small class="profile-left-status"></small><small class="profile-status"></small>' +
    '<button type="button" class="profile-save" disabled>Lưu phổ trái và phải</button><button type="button" class="profile-restore" disabled>Khôi phục phổ đã lưu</button>' +
    '<small class="profile-storage" role="status">Đang đọc dữ liệu trên thiết bị…</small>' +
    '<label>Khóa API Tradytics<input class="manual-api-key" type="password" autocomplete="off" placeholder="Dán khóa API"></label>' +
    '<label class="gex-switch"><input class="profile-remember" type="checkbox" checked>Lưu khóa mã hóa trên thiết bị này</label>' +
    '<small class="profile-key-status" role="status"></small>' +
    '<label>Phổ cần gọi<select class="manual-api-scope"><option value="0">SPX GEX 0DTE</option><option value="5">SPY GEX 5DTE</option><option value="flow">SPY Δ Flow 0DTE</option></select></label>' +
    '<button type="button" class="manual-api-call" disabled>Gọi dữ liệu ngay</button>' +
    '<small class="manual-api-status" role="status"></small><small class="profile-usage" role="status"></small>' +
    '<small class="profile-account-usage" role="status"></small><small class="profile-schedule"></small>';
  const style = document.createElement('style');
  style.textContent = '.gex-0dte-compare{padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27;white-space:normal}.gex-0dte-compare h3{font-size:14px;margin:0 0 8px}.gex-0dte-compare small{display:block;margin:6px 0}.gex-0dte-compare select,.gex-0dte-compare button{width:100%;min-height:36px;margin:4px 0}.gex-0dte-compare .profile-usage,.gex-0dte-compare .profile-account-usage{font-size:13px!important;color:#9be9ff!important;font-weight:700}';
  section.append(style);
  field.prepend(section);

  const find = selector => section.querySelector(selector);
  const select = find('.profile-mode'), rangeSelect = find('.profile-range');
  const saveButton = find('.profile-save'), restoreButton = find('.profile-restore');
  const storageStatus = find('.profile-storage'), keyStatus = find('.profile-key-status');
  const status = find('.profile-status'), leftStatus = find('.profile-left-status');
  const usage = find('.profile-usage'), accountUsage = find('.profile-account-usage'), schedule = find('.profile-schedule');
  const callButton = find('.manual-api-call'), callStatus = find('.manual-api-status');
  const keyInput = find('.manual-api-key'), scopeInput = find('.manual-api-scope');
  const remember = find('.profile-remember');

  let savedKey = '', keyTask = false;
  const keyReady = readApiKey().then(key => {
    savedKey = key;
    showKey();
  }).catch(() => {
    keyStatus.textContent = 'Chưa đọc được kho lưu khóa trên trình duyệt.';
  });
  function showKey() {
    const text = savedKey ? 'Đã lưu khóa mã hóa. Có thể gọi ngay.' : 'Chưa có khóa đã lưu.';
    if (keyStatus.textContent !== text) keyStatus.textContent = text;
    keyInput.placeholder = savedKey ? 'Để trống để dùng khóa đã lưu' : 'Dán khóa API';
  }

  const [live, backup] = await Promise.all([loadProfile(STATE_KEY), loadProfile(SAVED_KEY)]);
  const initial = live ?? backup;
  let entries = initial?.entries ?? {};
  let mode = initial?.held ? initial.mode : readLocal(STATE_KEY + ':mode', initial?.mode);
  let range = initial?.held ? initial.range : readLocal(STATE_KEY + ':range', initial?.range);
  if (!MODES.includes(mode)) mode = 'gex';
  if (!RANGES.includes(range)) range = 5;
  let held = Boolean(initial?.held), revision = 0, apiBusy = false, storageBusy = false;
  let liveWrites = Promise.resolve(), storageStamp = backup?.updatedAt ?? backup?.savedAt;
  let publishedBusy = false, nextPublished = 0, lastAutoSlot = '';
  let localBudget = {day:'', count:0};
  select.value = mode;
  rangeSelect.value = String(range);

  function showUsage() {
    const u = readUsage();
    const localText = 'Thiết bị hôm nay: ' + (u.attempts ?? 0) + ' lượt gọi API (kể cả lượt lỗi)';
    const accountText = u.accountUsed == null ? 'Tài khoản: chưa đọc được tổng từ Tradytics.'
      : 'Tài khoản hôm nay: ' + u.accountUsed + '/' + u.accountLimit + ' lượt đã dùng (phản hồi gần nhất).';
    if (usage.textContent !== localText) usage.textContent = localText;
    if (accountUsage.textContent !== accountText) accountUsage.textContent = accountText;
  }
  function describe(name) {
    const entry = entries[name];
    return PROFILES[name].label + ' · ' + (entry ? stamp(entry.series.snapshotAt) : 'chưa có dữ liệu') +
      (entry?.partial ? ' · Δ Flow còn trang chưa lấy' : '');
  }
  function syncControls() {
    saveButton.disabled = storageBusy || !Object.keys(entries).length;
    restoreButton.disabled = storageBusy || apiBusy;
    callButton.disabled = apiBusy || storageBusy;
  }
  function show() {
    leftStatus.textContent = describe('left');
    status.textContent = describe(mode) + (held ? ' · đang giữ bản khôi phục' : '');
    syncControls();
    globalThis.dispatchEvent(new CustomEvent('netflow:gex-0dte-pair', {detail:{
      pair:{mode, spy5dte:entries.left?.series, spx0dte:entries.gex?.series, spyDeltaFlow:entries.flow?.series}, rangePct:range
    }}));
  }
  function setMode(value) {
    mode = value;
    select.value = value;
    scopeInput.value = value === 'flow' ? 'flow' : '0';
    writeLocal(STATE_KEY + ':mode', mode);
  }
  function setRange(value) {
    range = value;
    rangeSelect.value = String(value);
    writeLocal(STATE_KEY + ':range', range);
  }
  function persistLive() {
    const record = packProfile(entries, mode, range, held, true);
    const write = liveWrites.then(() => saveProfile(STATE_KEY, record));
    liveWrites = write.catch(() => {
      storageStatus.textContent = 'Dữ liệu mới đang hiển thị nhưng thiết bị chưa lưu được.';
    });
    return write;
  }
  function statusSaved(record, verb) {
    const names = Object.keys(record.entries).map(name => PROFILES[name].label).join(', ');
    storageStatus.textContent = verb + ' ' + names + ' · ' + stamp(record.updatedAt ?? record.savedAt);
  }

  select.addEventListener('change', () => {
    setMode(select.value);
    if (held) void persistLive().catch(() => {});
    show();
  });
  rangeSelect.addEventListener('change', () => {
    setRange(Number(rangeSelect.value));
    if (held) void persistLive().catch(() => {});
    show();
  });
  saveButton.addEventListener('click', async () => {
    if (storageBusy || !Object.keys(entries).length) return;
    storageBusy = true;
    syncControls();
    const record = packProfile(entries, mode, range, false, false);
    try {
      await saveProfile(SAVED_KEY, record);
      storageStamp = record.updatedAt;
      statusSaved(record, 'Đã lưu');
    } catch {
      storageStatus.textContent = 'Không lưu được bản phổ. Trình duyệt có thể đang chặn lưu trữ hoặc đã hết dung lượng.';
    } finally {
      storageBusy = false;
      syncControls();
    }
  });
  restoreButton.addEventListener('click', async () => {
    if (storageBusy || apiBusy) return;
    storageBusy = true;
    revision++;
    syncControls();
    try {
      const saved = await loadProfile(SAVED_KEY);
      if (!saved) { storageStatus.textContent = 'Chưa tìm thấy bản phổ đã lưu trên trình duyệt này.'; return; }
      entries = saved.entries;
      held = true;
      const savedMode = MODES.includes(saved.mode) ? saved.mode : mode;
      setMode(entries[savedMode] ? savedMode : entries.gex ? 'gex' : entries.flow ? 'flow' : savedMode);
      if (RANGES.includes(saved.range)) setRange(saved.range);
      enableProfiles({left:Boolean(entries.left), right:Boolean(entries[mode])});
      show();
      await persistLive();
      statusSaved(saved, 'Đã khôi phục');
    } catch {
      storageStatus.textContent = 'Đã mở bản phổ đã lưu. Thiết bị chưa ghi được trạng thái khôi phục.';
    } finally {
      storageBusy = false;
      syncControls();
    }
  });

  remember.addEventListener('change', async () => {
    if (remember.checked || keyTask) return;
    remember.disabled = true;
    try {
      await keyReady;
      await profileStore(CREDENTIAL_KEY, null);
      savedKey = '';
      showKey();
    } catch {
      remember.checked = true;
      keyStatus.textContent = 'Chưa xóa được khóa đã lưu.';
    } finally { remember.disabled = false; }
  });

  function responseHandler(response) {
    showUsage();
    onApiResponse?.(response);
  }
  function dailyBudget(now) {
    const day = newYorkTime(now).day;
    const disk = readLocal(BUDGET_KEY, {});
    const count = Math.max(disk.day === day ? Number(disk.count) || 0 : 0,
      localBudget.day === day ? localBudget.count : 0);
    return {day, count};
  }
  async function exclusive(task) {
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(STATE_KEY + ':batch', {ifAvailable:true}, lock => lock ? task() : false) : task();
  }

  async function fetchProfile(name, key, manual, onResponse) {
    const entry = name === 'flow' ? await fetchFlow(key, entries.flow, manual ? 3 : 1, onResponse)
      : {series:await fetchGamma(name, key, onResponse)};
    const previous = entries[name];
    if (entry === previous) return previous;
    const sourceTime = Date.parse(entry.series.snapshotAt);
    if (previous && sourceTime < Date.parse(previous.series.snapshotAt)) return previous;
    let target = previous?.series.snapshotAt === entry.series.snapshotAt ? previous.series.target : null;
    if (!target) {
      try { target = await fetchTargetReference(entry.series.snapshotAt); }
      catch {
        const left = entries.left?.series;
        const spot = entry.series.spot ?? (left && newYorkTime(Date.parse(left.snapshotAt)).day === newYorkTime(sourceTime).day ? left.spot : null);
        if (!spot) throw Error('Chưa có giá SPYUSDT tham chiếu để vẽ phổ. Giữ dữ liệu hiện có.');
        target = {price:spot / (entry.series.symbol === 'SPX' ? 10 : 1), time:sourceTime, kind:'spot-fallback'};
      }
    }
    return {...entry, series:mapSeries(entry.series, target)};
  }

  async function runApi(name, {slot = ''} = {}) {
    if (apiBusy || storageBusy) return;
    const manual = !slot;
    if (Date.now() < cooldown()) {
      if (manual) callStatus.textContent = rateLimitMessage();
      return;
    }
    apiBusy = true;
    revision++;
    syncControls();
    if (manual) callStatus.textContent = 'Đang gọi ' + PROFILES[name].label + '…';
    const typedKey = keyInput.value.trim();
    let accepted = false;
    try {
      const ran = await exclusive(async () => {
        let key;
        if (manual) {
          await keyReady;
          key = typedKey || savedKey;
          if (!key) throw Error('Dán khóa API Tradytics để gọi dữ liệu.');
        } else {
          if (held || mode !== 'flow' || !isEnabled() || document.hidden ||
              slot === lastAutoSlot || readLocal(AUTO_KEY, '') === slot) return true;
          const budget = dailyBudget(Date.now());
          if (budget.count >= AUTO_LIMIT || Date.now() < cooldown()) return true;
          lastAutoSlot = slot;
          writeLocal(AUTO_KEY, slot);
          key = await loadPublicTradyticsKey();
          localBudget = {...budget, count:budget.count + 1};
          writeLocal(BUDGET_KEY, localBudget);
        }
        const entry = await fetchProfile(name, key, manual, response => {
          accepted ||= Boolean(response?.ok);
          responseHandler(response);
        });
        if (manual) {
          held = false;
          if (name !== 'left') setMode(name);
          enableProfiles({left:name === 'left', right:name !== 'left'});
        }
        const changed = entries[name] !== entry;
        entries = {...entries, [name]:entry};
        show();
        if (manual) callStatus.textContent = (changed ? 'Đã nạp ' : 'Đang hiển thị ') + describe(name) + '.';
        if (changed || manual) {
          try { await persistLive(); }
          catch { if (manual) callStatus.textContent += ' Chưa lưu được dữ liệu trên thiết bị.'; }
        }

        return true;
      });
      if (!ran && manual) callStatus.textContent = 'Tab khác đang gọi API. Hãy chờ lượt đó hoàn tất.';
    } catch (error) {
      callStatus.textContent = (error?.message ?? 'Không gọi được API.') + ' Giữ phổ hiện có.';
    } finally {
      if (manual && accepted && typedKey && remember.checked && typedKey !== savedKey) {
        keyTask = true;
        remember.disabled = true;
        try {
          await rememberApiKey(typedKey);
          savedKey = typedKey;
          showKey();
          if (keyInput.value.trim() === typedKey) keyInput.value = '';
        } catch {
          keyStatus.textContent = 'Trình duyệt chưa lưu được khóa mã hóa. Khóa dán vẫn dùng được trong tab này.';
        } finally { remember.disabled = false; keyTask = false; }
      }
      apiBusy = false;
      syncControls();
      showUsage();
    }
  }

  callButton.addEventListener('click', () => {
    const name = scopeInput.value === '5' ? 'left' : scopeInput.value === 'flow' ? 'flow' : 'gex';
    void runApi(name);
  });

  async function refreshPublished(now) {
    if (publishedBusy || now < nextPublished || apiBusy || storageBusy || held) return;
    if (!isLeftEnabled() && !isEnabled()) return;
    publishedBusy = true;
    nextPublished = now + 60000;
    const ticket = revision;
    const tasks = [];
    if (isLeftEnabled()) tasks.push(['left', 5]);
    if (isEnabled() && mode === 'gex') tasks.push(['gex', 0]);
    let changed = false;
    try {
      await Promise.allSettled(tasks.map(async ([name, dte]) => {
        const source = await fetchPairSnapshot(dte);
        if (revision !== ticket || held || apiBusy || storageBusy) return;
        const previous = entries[name]?.series;
        if (previous && Date.parse(previous.snapshotAt) >= Date.parse(source.snapshotAt)) return;
        const target = {price:source.spot / (source.symbol === 'SPX' ? 10 : 1), time:Date.parse(source.snapshotAt), kind:'published-spot'};
        entries = {...entries, [name]:{series:mapSeries(source, target)}};
        changed = true;
        show();
      }));
      if (changed && revision === ticket && !held) await persistLive().catch(() => {});
    } finally { publishedBusy = false; }
  }

  function tick() {
    showUsage();
    const now = Date.now();
    const budget = dailyBudget(now);
    const note = 'Bản GEX công khai kiểm tra mỗi phút. Δ Flow tự động: ' +
      budget.count + '/' + AUTO_LIMIT + ' lượt trong ngày New York. Tổng Tradytics đặt lại lúc 07:00 giờ Việt Nam.';
    if (schedule.textContent !== note) schedule.textContent = note;
    if (document.hidden || held) return;
    void refreshPublished(now);
    if (mode !== 'flow' || !isEnabled() || Date.now() < cooldown()) return;
    const ny = newYorkTime(now);
    const session = sessionsFor(now).find(item => item.minute === ny.minute);
    const slot = session && ny.day + '/' + session.id;
    if (slot && ny.minute < closeMinute(ny.day) && slot !== lastAutoSlot && readLocal(AUTO_KEY, '') !== slot && budget.count < AUTO_LIMIT) {
      void runApi('flow', {slot});
    }
  }

  if (initial?.held && entries[mode]) enableProfiles({left:Boolean(entries.left), right:true});
  if (storageStamp) statusSaved(backup, held ? 'Đang giữ bản đã lưu' : 'Có bản đã lưu');
  else storageStatus.textContent = initial ? 'Đã mở phổ gần nhất trên thiết bị.' : 'Chưa có bản phổ đã lưu.';
  setMode(mode);
  show();
  tick();
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', tick);
  for (const name of ['pageshow', 'focus', 'online']) globalThis.addEventListener(name, tick);
}
