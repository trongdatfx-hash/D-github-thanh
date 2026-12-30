import {fetchTargetReference} from './gex-tradytics.mjs?v=20261219-delta1';
import {isUsMarketTradingDay} from './market-calendar.mjs?v=20261029-price-delta1';
import {mergeDeltaFlow,deltaFlowSeries,addFlowBins,mergeFlowMinutes,recentFlowRows} from './spy-0dte-delta-flow.mjs?v=20261220-flow10';
import {closeMinute,ny as newYorkTime} from './rth-structure.mjs';

const STATE_KEY = 'netflow:0dte-right-profile:v1';
const SAVED_KEY = STATE_KEY + ':saved';
const USAGE_KEY = 'netflow:tradytics:usage:utc:v1';
const COOLDOWN_KEY = STATE_KEY + ':retry-at';
const AUTO_KEY = STATE_KEY + ':paired-auto-slot';
const BUDGET_KEY = STATE_KEY + ':daily-budget';
const FEED_RETRY_KEY = STATE_KEY + ':feed-retry';
const SCHEDULE_ISSUE_KEY = STATE_KEY + ':schedule-issue';
const SOURCE_KEY = STATE_KEY + ':source:';
const sourceMemory = new Map();
const DAILY_LIMIT = 50;
const AUTO_LIMIT = 40;
const FIRST_FLOW_MINUTE = 571;
const MID_FLOW_MINUTE = 631;
const LAST_FLOW_MINUTE = 651;
const STOP_AUTO_MINUTE = 675;
const MODE = 'flow';
const RANGES = [0, 1, 2, 5];
const PROFILES = {flow:{symbol:'SPY', greek:'delta_flow', label:'SPY Δ Flow 0DTE'}};

export function flowAutoSlot(now) {
  const {day,minute} = newYorkTime(now);
  if (minute < FIRST_FLOW_MINUTE || minute >= Math.min(STOP_AUTO_MINUTE, closeMinute(day)) || !isUsMarketTradingDay(day)) return '';
  const start = minute < MID_FLOW_MINUTE ? FIRST_FLOW_MINUTE : minute < LAST_FLOW_MINUTE ? MID_FLOW_MINUTE : LAST_FLOW_MINUTE;
  const interval = start === FIRST_FLOW_MINUTE ? 2 : start === MID_FLOW_MINUTE ? 4 : 5;
  return day + '/flow-' + (start + Math.floor((minute - start) / interval) * interval);
}

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let profileDb;
export function openProfileDb() {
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

export async function profileStore(key, value) {
  const db = await openProfileDb();
  const writing = value !== undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('profiles', writing ? 'readwrite' : 'readonly');
    const store = tx.objectStore('profiles');
    const req = writing ? store.put(value, key) : store.get(key);
    const timer = setTimeout(() => { try { tx.abort(); } catch(error) { if(error?.name !== 'InvalidStateError') reject(error); } }, 3000);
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
      entries[name] = {series:restored, partial:Boolean(entry.partial ?? entry.raw?.partial), progress:entry.progress, minutes:entry.minutes,fetchedAt:entry.fetchedAt,source:entry.source};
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

function packProfile(entries, range, held, keepProgress, windowMode, flowView) {
  return {
    version:4, mode:MODE, range, held, windowMode, flowView, updatedAt:Date.now(),
    entries:Object.fromEntries(Object.entries(entries).map(([name, entry]) => {
      const {symbol, greek, unit, spot, snapshotAt, target, rows} = entry.series;
      return [name, {partial:entry.partial, progress:keepProgress ? entry.progress : undefined, minutes:entry.minutes,fetchedAt:entry.fetchedAt,source:entry.source,
        series:{symbol, greek, unit, spot, snapshotAt, target,
          rows:rows.map(({strike, net, call, put}) => [strike, net, call ?? 0, put ?? 0])}}];
    }))
  };
}

let usageMemory, retryAt = 0;
export function readUsage() {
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
export function cooldown() {
  return Math.max(retryAt, Number(readLocal(COOLDOWN_KEY, 0)) || 0);
}
function stamp(value) {
  const time = new Date(value);
  return Number.isFinite(+time) ? time.toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'}) : 'chưa có';
}
function rateLimitMessage() {
  return 'Tradytics HTTP 429 · thử lại sau ' + stamp(cooldown()) + ' giờ Việt Nam.';
}
export async function request(path, params, key, label, onResponse, charge) {
  if (Date.now() < cooldown()) throw Error(rateLimitMessage());
  if (readUsage().attempts >= DAILY_LIMIT) throw Error('Thiết bị đã dùng đủ ' + DAILY_LIMIT + ' lượt API hôm nay.');
  charge?.();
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
  if (!response.ok) {
    throw Object.assign(Error('Tradytics ' + label + ' HTTP ' + response.status + '.'), {status:response.status});
  }
  try { return await response.json(); }
  catch { throw Error('Tradytics chưa trả về JSON hợp lệ.'); }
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
  if (ny.minute >= 570 && isUsMarketTradingDay(ny.day)) return ny.day;
  const noon = Date.parse(ny.day + 'T16:00:00Z');
  for (let days = 1; days <= 10; days++) {
    const probe = noon - days * 86400000;
    if (isUsMarketTradingDay(newYorkTime(probe).day)) return newYorkTime(probe).day;
  }
  return ny.day;
}

export function flowSessionQuery(now) {
  const day = latestFlowDay(now);
  const ny = newYorkTime(now);
  const live = day === ny.day && ny.minute < closeMinute(day);
  if (!live) return {day, live, params:{date:day, expiry:day}};
  // Historical date filters can require different plan access.
  return {day, live, params:{expiry:day}};
}

function flowWait(message) {
  return Object.assign(Error(message), {code:'SPY_FLOW_WAIT'});
}

export function readFlowSource(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(meta.date ?? '') ? meta.date : null;
  const delayed = meta.delayed === true ? true : meta.delayed === false ? false : null;
  if (!date && delayed === null) return null;
  const note = typeof meta.note === 'string' ? meta.note : '';
  return {date, delayed, freePreviousSession:delayed === true && /\bfree plan\b/i.test(note) && /\bprevious\b/i.test(note)};
}

function sourceState(keyId) {
  if (!keyId) return null;
  return readLocal(SOURCE_KEY + keyId, sourceMemory.get(keyId) ?? null);
}

export function nextFlowSourceState(prior, source, request) {
  const fresh = request.live && source.delayed !== true && source.date === request.day;
  return {source, pauseFree:source.freePreviousSession || (Boolean(prior?.pauseFree) && !fresh)};
}

function rememberSource(keyId, source, request) {
  if (!keyId || !source) return;
  const state = nextFlowSourceState(sourceState(keyId), source, request);
  sourceMemory.set(keyId, state);
  writeLocal(SOURCE_KEY + keyId, state);
}

async function flowKeyId(key) {
  if (!key) return '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function cursorMatchesDay(cursor, day) {
  // Cursors are opaque. When they expose a YYYY-MM-DD prefix, reject a different session.
  return !/^\d{4}-\d{2}-\d{2}/.test(cursor) || cursor.startsWith(day);
}

export async function fetchFlow(key, previous, pageLimit, onResponse, charge, {now=Date.now(), get=request, onSource} = {}) {
  const {day, live, params:scope} = flowSessionQuery(now);
  // Drop legacy or mismatched cursors. Retain the displayed snapshot until a scoped fetch succeeds.
  let progress = previous?.progress?.day === day && previous.progress.scoped && previous.minutes
    ? {...previous.progress} : null;
  if (!live && progress?.archiveComplete && !progress.older && !progress.pending) return previous;
  const bins = Object.fromEntries((progress ? previous.series.rows : []).map(row =>
    [row.strike, {strike:row.strike, call:row.call, put:row.put, net:row.net}]));
  let aggregate = {day, bins, cursor:progress?.newest ?? 0, latestAt:progress ? previous.series.snapshotAt : null};
  let minutes = progress ? previous.minutes : {};
  const backfill = !progress || Boolean(progress.older && (!progress.newest || progress.backfillNext || (!live && progress.archiveComplete)));
  const usedCursors = new Set();
  let newTrades = false, source = null;
  for (let page = 0; page < pageLimit; page++) {
    const params = {symbol:'SPY', dte:0, limit:1000, ...scope};
    if (backfill && progress?.older) params.cursor = progress.older;
    if (!backfill) params.since = aggregate.cursor;
    const body = await get('options/flow', params, key, PROFILES.flow.label, onResponse, charge);
    const metadata = readFlowSource(body?.meta);
    if (metadata) {
      source = metadata;
      onSource?.(metadata, {day, live});
      if (metadata.date && metadata.date !== day) {
        if (newTrades) break;
        if (metadata.freePreviousSession) {
          throw Object.assign(Error('Tradytics Free đang trả phiên ' + metadata.date + ' New York. Đã dừng lịch tự động.'), {code:'SPY_FLOW_FREE_DELAYED'});
        }
        throw flowWait('Tradytics đang trả phiên ' + metadata.date + ', chưa có phiên ' + day + '.');
      }
    }
    if (!Array.isArray(body?.data)) throw Error('Tradytics không trả danh sách giao dịch SPY.');
    const next = typeof body.next_cursor === 'string' ? body.next_cursor : null;
    const sessionOrders = body.data.filter(order => {
      if (order?.symbol !== 'SPY' || order.expiry !== day || order.dte !== 0) return false;
      const time = Date.parse(order.time);
      if (!Number.isFinite(time)) return false;
      const ny = newYorkTime(time);
      return ny.day === day && ny.minute >= 570 && ny.minute < closeMinute(day);
    });
    if ((!sessionOrders.length && (body.data.length || next)) || (next && !cursorMatchesDay(next, day))) {
      if (!newTrades) throw flowWait('Tradytics chưa trả đúng phiên SPY 0DTE ' + day + '.');
      break;
    }
    if (backfill) {
      if (next && (next === progress?.older || usedCursors.has(next))) throw Error('Trang Δ Flow bị lặp.');
      if (next) usedCursors.add(next);
      const orders = progress?.oldest ? sessionOrders.filter(order => Number(order.id) < progress.oldest) : sessionOrders;
      const pageFlow = mergeDeltaFlow(null, {data:orders}, day, {collectMinutes:true, close:closeMinute(day)});
      addFlowBins(aggregate.bins, pageFlow.bins);
      minutes = mergeFlowMinutes(minutes, pageFlow.minutes);
      if (pageFlow.latestAt > (aggregate.latestAt ?? '')) aggregate.latestAt = pageFlow.latestAt;
      newTrades ||= Boolean(pageFlow.latestAt);
      const ids = orders.map(order => Number(order.id)).filter(id => Number.isSafeInteger(id) && id > 0);
      aggregate.cursor = Math.max(aggregate.cursor, pageFlow.cursor);
      progress = {day, scoped:true, older:next, newest:aggregate.cursor, pending:Boolean(next), backfillNext:false,
        archiveComplete:!live && (!progress || Boolean(progress.archiveComplete)),
        oldest:ids.length ? Math.min(...ids, progress?.oldest ?? Infinity) : progress?.oldest};
      if (!next || source?.freePreviousSession) break;
    } else {
      const lastId = aggregate.cursor;
      const pageFlow = mergeDeltaFlow(aggregate, {data:sessionOrders}, day, {collectMinutes:true, close:closeMinute(day)});
      newTrades ||= Boolean(Object.keys(pageFlow.minutes).length);
      minutes = mergeFlowMinutes(minutes, pageFlow.minutes);
      aggregate = pageFlow;
      progress = {...progress, newest:aggregate.cursor, pending:Boolean(next || progress.older), backfillNext:!next,
        archiveComplete:!live && !next};
      if (!next || source?.freePreviousSession || aggregate.cursor === lastId) break;
    }
  }
  const series = deltaFlowSeries(aggregate);
  if (!series.snapshotAt || !series.rows.length) throw flowWait('Chưa có giao dịch SPY 0DTE đủ điều kiện cho phiên ' + day + '.');
  return {series, minutes, progress, partial:progress.pending, newTrades, source:source?.date === day ? source : previous?.source?.date === day ? previous.source : null};
}

const CREDENTIAL_KEY = STATE_KEY + ':encrypted-key';

export async function rememberApiKey(value) {
  const key = await crypto.subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, new TextEncoder().encode(value));
  await profileStore(CREDENTIAL_KEY, {key, iv, ciphertext});
}

export async function readApiKey() {
  const record = await profileStore(CREDENTIAL_KEY);
  if (!record?.key) return '';
  const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:record.iv}, record.key, record.ciphertext);
  return new TextDecoder().decode(bytes);
}

export async function mountGex0dteCompare(field, {
  enableProfile = () => {}, onScheduleStatus = () => {}, savedSetup = null, setupTime = 0, restoreVisibility = true
} = {}) {
  const section = document.createElement('section');
  section.className = 'gex-0dte-compare';
  section.innerHTML = '<h3>SPY Δ Flow 0DTE</h3>' +
    '<label>Cửa sổ Δ Flow<select class="profile-window"><option value="session">Từ mở phiên</option><option value="recent">15 phút gần nhất</option></select></label>' +
    '<label>Thanh Δ Flow<select class="profile-flow-view"><option value="net">Net Delta</option><option value="split">Tách Call / Put</option></select></label>' +
    '<label>Phạm vi<select class="profile-range"><option value="1">±1%</option><option value="2">±2%</option><option value="5">±5%</option><option value="0">Toàn bộ</option></select></label>' +
    '<small class="profile-status"></small><small class="profile-source" role="status"></small>' +
    '<details class="profile-strikes"><summary>Giá trị Δ theo strike</summary><div class="profile-strike-list" style="max-height:13em;overflow:auto"></div></details>' +
    '<button type="button" class="profile-save" disabled>Lưu phổ Δ Flow</button><button type="button" class="profile-restore" disabled>Khôi phục phổ đã lưu</button>' +
    '<small class="profile-storage" role="status">Đang đọc dữ liệu trên thiết bị…</small>' +
    '<label>Khóa API Tradytics<input class="manual-api-key" type="password" autocomplete="off" placeholder="Dán khóa API"></label>' +
    '<label class="gex-switch"><input class="profile-remember" type="checkbox" checked>Lưu khóa mã hóa trên thiết bị này</label>' +
    '<small class="profile-key-status" role="status"></small>' +
    '<button type="button" class="manual-api-call" disabled>Gọi dữ liệu ngay</button>' +
    '<small class="manual-api-status" role="status"></small><small class="profile-usage" role="status"></small>' +
    '<small class="profile-account-usage" role="status"></small><small class="profile-schedule"></small>';
  const style = document.createElement('style');
  style.textContent = '.gex-0dte-compare{padding:10px;border:1px solid #496178;border-radius:7px;background:#101a27;white-space:normal}.gex-0dte-compare h3{font-size:14px;margin:0 0 8px}.gex-0dte-compare small{display:block;margin:6px 0}.gex-0dte-compare select,.gex-0dte-compare button{width:100%;min-height:36px;margin:4px 0}.gex-0dte-compare .profile-usage,.gex-0dte-compare .profile-account-usage{font-size:13px!important;color:#9be9ff!important;font-weight:700}';
  section.append(style);
  field.prepend(section);

  const find = selector => section.querySelector(selector);
  const rangeSelect = find('.profile-range'), windowSelect = find('.profile-window'), viewSelect = find('.profile-flow-view');
  const strikeDetails = find('.profile-strikes'), strikeList = find('.profile-strike-list');
  const saveButton = find('.profile-save'), restoreButton = find('.profile-restore');
  const storageStatus = find('.profile-storage'), keyStatus = find('.profile-key-status');
  const status = find('.profile-status'), sourceStatus = find('.profile-source');
  const usage = find('.profile-usage'), accountUsage = find('.profile-account-usage'), schedule = find('.profile-schedule');
  const callButton = find('.manual-api-call'), callStatus = find('.manual-api-status');
  const keyInput = find('.manual-api-key');
  const remember = find('.profile-remember');

  let savedKey = '', savedKeyId = '', lastSource = null, keyTask = false;
  const keyReady = readApiKey().then(async key => {
    savedKeyId = await flowKeyId(key);
    savedKey = key;
    showKey();
  }).catch(() => {
    keyStatus.textContent = 'Chưa đọc được kho lưu khóa trên trình duyệt.';
  });
  function showKey() {
    const text = savedKey ? 'Đã lưu khóa mã hóa. Dùng khóa này khi chạy theo lịch.' : 'Chưa có khóa đã lưu.';
    if (keyStatus.textContent !== text) keyStatus.textContent = text;
    keyInput.placeholder = savedKey ? 'Để trống để dùng khóa đã lưu' : 'Dán khóa API';
  }

  const [live, backup] = await Promise.all([loadProfile(STATE_KEY), loadProfile(SAVED_KEY)]);
  const initial = live ?? backup;
  const matchingEntries = record => Object.fromEntries(Object.entries(record?.entries ?? {}).filter(([name]) => name === MODE));
  let entries = matchingEntries(initial);
  let range = initial?.held ? initial.range : readLocal(STATE_KEY + ':range', initial?.range);
  let windowMode = initial?.held ? initial.windowMode : readLocal(STATE_KEY + ':window', initial?.windowMode);
  let flowView = initial?.held ? initial.flowView : readLocal(STATE_KEY + ':flow-view', initial?.flowView);
  if (!RANGES.includes(range)) range = 5;
  if (windowMode !== 'recent') windowMode = 'session';
  if (flowView !== 'split') flowView = 'net';
  let held = Boolean(initial?.held), apiBusy = false, storageBusy = false;
  let liveWrites = Promise.resolve(), storageStamp = backup?.updatedAt ?? backup?.savedAt;
  let lastAutoSlot = '';
  let localBudget = {day:'', count:0};
  windowSelect.value = windowMode;
  viewSelect.value = flowView;
  if (RANGES.includes(savedSetup?.range)) range = savedSetup.range;
  const windowChangedAt = Number(readLocal(STATE_KEY + ':window-changed-at', 0));
  if (windowChangedAt <= setupTime && ['session', 'recent'].includes(savedSetup?.windowMode)) windowMode = savedSetup.windowMode;
  windowSelect.value = windowMode;
  if (['net', 'split'].includes(savedSetup?.flowView)) flowView = savedSetup.flowView;
  if (typeof savedSetup?.strikeDetailsOpen === 'boolean') strikeDetails.open = savedSetup.strikeDetailsOpen;
  rangeSelect.value = String(range);

  function updateScheduleStatus(now = Date.now()) {
    const ny = newYorkTime(now);
    const day = latestFlowDay(now);
    const snapshot = Date.parse(entries.flow?.series.snapshotAt);
    const hasSessionData = Number.isFinite(snapshot) && newYorkTime(snapshot).day === day;
    const started = ny.day === day && ny.minute >= FIRST_FLOW_MINUTE && isUsMarketTradingDay(day);
    const shownDay = Number.isFinite(snapshot) ? newYorkTime(snapshot).day : null;
    const previous = Boolean(shownDay && shownDay < ny.day);
    const active = sourceState(savedKeyId);
    const source = lastSource ?? active?.source;
    const issue = readLocal(SCHEDULE_ISSUE_KEY, null);
    const message = previous ? 'Đang hiển thị dữ liệu phiên ' + shownDay + ' New York'
      : active?.pauseFree && !hasSessionData ? 'Tradytics Free chỉ trả phiên đã hoàn tất'
      : started && !hasSessionData ? 'Chưa có Δ Flow phiên ' + day
      : issue?.day === day ? 'Lượt Δ Flow theo lịch chưa cập nhật' : '';
    const text = source?.date ? 'Phiên Tradytics trả về ' + source.date + ' New York' +
      (source.delayed === true ? ' · dữ liệu trễ' : '') : '';
    if (sourceStatus.textContent !== text) sourceStatus.textContent = text;
    onScheduleStatus({message, previous, shownDay});
  }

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
    return PROFILES[name].label + ' · ' + (entry ? 'GD mới nhất ' + stamp(entry.series.snapshotAt) : 'chưa có dữ liệu') +
      (entry?.partial ? ' · Δ Flow còn trang chưa lấy' : '');
  }
  function syncControls() {
    saveButton.disabled = storageBusy || !Object.keys(entries).length;
    restoreButton.disabled = storageBusy || apiBusy;
    callButton.disabled = apiBusy || storageBusy;
  }
  function visibleFlow() {
    const entry = entries.flow;
    if (windowMode !== 'recent') return entry?.series;
    if (!entry?.minutes) return null;
    const rows = recentFlowRows(entry.minutes, entry.series.snapshotAt);
    return mapSeries({...entry.series, rows}, entry.series.target);
  }
  const displayNumber = new Intl.NumberFormat('vi-VN', {maximumFractionDigits:2, signDisplay:'exceptZero'});
  function showStrikeValues(series = visibleFlow()) {
    if (!strikeDetails.open) return;
    const rows = series?.rows.filter(row => !range ||
      Math.abs(row.mapped - series.mappedSpot) <= series.mappedSpot * range / 100) ?? [];
    strikeList.textContent = '';
    if (!rows.length) { strikeList.textContent = 'Chưa có dữ liệu trong phạm vi này.'; return; }
    const table = document.createElement('table');
    const columns = flowView === 'split' ? ['Strike', 'Call Δ', 'Put Δ'] : ['Strike', 'Net Δ'];
    const head = table.createTHead().insertRow();
    for (const label of columns) {
      const cell = document.createElement('th');
      cell.textContent = label;
      head.append(cell);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const line = body.insertRow();
      line.insertCell().textContent = String(row.strike);
      for (const value of flowView === 'split' ? [row.call, row.put] : [row.net]) {
        line.insertCell().textContent = displayNumber.format(value);
      }
    }
    strikeList.append(table);
  }
  function show() {
    const flow = visibleFlow();
    const fetchedAt = entries.flow?.fetchedAt;
    status.textContent = describe('flow') + (fetchedAt ? ' · nạp lúc ' + stamp(fetchedAt) + ' giờ VN' : '') + (held ? ' · đang giữ bản khôi phục' : '') +
      (windowMode === 'recent' && !entries.flow?.minutes ? ' · chưa có dữ liệu theo phút' : '') +
      (windowMode === 'recent' && flow && !flow.rows.length ? ' · không có Delta trong cửa sổ 15 phút' : '') +
      ' · đơn vị cổ phiếu SPY tương đương';
    syncControls();
    showStrikeValues(flow);
    globalThis.dispatchEvent(new CustomEvent('netflow:gex-0dte-pair', {detail:{
      pair:{mode:MODE, spyDeltaFlow:flow, sessionDeltaFlow:entries.flow?.series, fetchedAt, flowView, flowWindow:windowMode}, rangePct:range
    }}));
    updateScheduleStatus();
  }
  function setRange(value) {
    range = value;
    rangeSelect.value = String(value);
    writeLocal(STATE_KEY + ':range', range);
  }
  function persistLive() {
    const record = packProfile(entries, range, held, true, windowMode, flowView);
    const write = liveWrites.then(() => saveProfile(STATE_KEY, record));
    liveWrites = write.catch(() => {
      storageStatus.textContent = 'Dữ liệu mới đang hiển thị nhưng thiết bị chưa lưu được.';
    });
    return write;
  }
  function statusSaved(record, verb) {
    const names = Object.keys(matchingEntries(record)).map(name => PROFILES[name].label).join(', ');
    storageStatus.textContent = verb + ' ' + names + ' · ' + stamp(record.updatedAt ?? record.savedAt);
  }

  strikeDetails.addEventListener('toggle', () => showStrikeValues());
  function setWindow(value) {
    windowSelect.value = windowMode = value;
    writeLocal(STATE_KEY + ':window', value);
    writeLocal(STATE_KEY + ':window-changed-at', Date.now());
    if (held) void persistLive().catch(() => {});
    show();
  }
  windowSelect.addEventListener('change', () => setWindow(windowSelect.value));
  viewSelect.addEventListener('change', () => {
    flowView = viewSelect.value;
    writeLocal(STATE_KEY + ':flow-view', flowView);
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
    const record = packProfile(entries, range, false, false, windowMode, flowView);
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
    syncControls();
    try {
      const saved = await loadProfile(SAVED_KEY);
      if (!saved) { storageStatus.textContent = 'Chưa tìm thấy bản phổ đã lưu trên trình duyệt này.'; return; }
      const restored = matchingEntries(saved);
      if (!Object.keys(restored).length) { storageStatus.textContent = 'Bản lưu cũ chưa có phổ SPY Δ Flow.'; return; }
      entries = restored;
      held = true;
      if (RANGES.includes(saved.range)) setRange(saved.range);
      windowSelect.value = windowMode = saved.windowMode === 'recent' ? 'recent' : 'session';
      viewSelect.value = flowView = saved.flowView === 'split' ? 'split' : 'net';
      enableProfile();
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
      savedKeyId = '';
      lastSource = null;
      showKey();
    } catch {
      remember.checked = true;
      keyStatus.textContent = 'Chưa xóa được khóa đã lưu.';
    } finally { remember.disabled = false; }
  });

  function dailyBudget(now) {
    const day = newYorkTime(now).day;
    const disk = readLocal(BUDGET_KEY, {});
    const count = Math.max(disk.day === day ? Number(disk.count) || 0 : 0,
      localBudget.day === day ? localBudget.count : 0);
    return {day, count};
  }
  function accountExhausted() {
    const {accountLimit,accountUsed} = readUsage();
    return accountLimit > 0 && accountUsed >= accountLimit;
  }
  async function exclusive(task) {
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(STATE_KEY + ':batch', {ifAvailable:true}, lock => lock ? task() : false) : task();
  }

  async function fetchProfile(key, keyId, manual, onResponse, charge) {
    const previous = entries.flow;
    const pages = manual && !sourceState(keyId)?.pauseFree ? Math.max(1, Math.min(3, DAILY_LIMIT - readUsage().attempts)) : 1;
    const entry = await fetchFlow(key, previous, pages, onResponse, charge, {
      onSource(source, request) {
        lastSource = source;
        rememberSource(keyId, source, request);
      }
    });
    if (entry === previous) return previous;
    const sourceTime = Date.parse(entry.series.snapshotAt);
    if (sourceTime < Date.parse(previous?.series.snapshotAt)) return previous;
    let target = previous?.series.snapshotAt === entry.series.snapshotAt ? previous.series.target : null;
    if (!target) target = await fetchTargetReference(entry.series.snapshotAt);
    return {...entry, fetchedAt:Date.now(), series:mapSeries(entry.series, target)};
  }

  function chargeScheduledRequest() {
    const budget = dailyBudget(Date.now());
    if (budget.count >= AUTO_LIMIT || accountExhausted()) throw Error('Đã hết lượt gọi tự động hôm nay.');
    localBudget = {...budget, count:budget.count + 1};
    writeLocal(BUDGET_KEY, localBudget);
  }

  async function runApi(slot = '') {
    if (apiBusy || storageBusy) return;
    const manual = !slot;
    if (Date.now() < cooldown()) {
      if (manual) callStatus.textContent = rateLimitMessage();
      return;
    }
    apiBusy = true;
    syncControls();
    const typedKey = manual ? keyInput.value.trim() : '';
    let accepted = false;
    try {
      const ran = await exclusive(async () => {
        await keyReady;
        const key = typedKey || savedKey;
        if (!key) {
          if (manual) throw Error('Dán khóa API Tradytics để gọi SPY Δ Flow.');
          return true;
        }
        const keyId = typedKey && typedKey !== savedKey ? await flowKeyId(key) : savedKeyId;
        if (!manual) {
          if (sourceState(keyId)?.pauseFree || held || document.hidden || flowAutoSlot(Date.now()) !== slot || slot === lastAutoSlot || readLocal(AUTO_KEY, '') === slot ||
              dailyBudget(Date.now()).count >= AUTO_LIMIT || readUsage().attempts >= DAILY_LIMIT || accountExhausted() || Date.now() < cooldown()) return true;
          lastAutoSlot = slot;
          writeLocal(AUTO_KEY, slot);
        }
        callStatus.textContent = (manual ? 'Đang gọi ' : 'Đang cập nhật theo lịch ') + PROFILES.flow.label + '…';
        const previous = entries.flow;
        const entry = await fetchProfile(key, keyId, manual, response => {
          accepted ||= Boolean(response?.ok);
          showUsage();
        }, manual ? undefined : chargeScheduledRequest);
        entries = {flow:entry};
        writeLocal(FEED_RETRY_KEY, null);
        writeLocal(SCHEDULE_ISSUE_KEY, null);
        if (manual) {
          held = false;
        }
        show();
        const result = entry.partial ? 'chưa tải hết phiên' :
          (entry !== previous && entry.newTrades ? 'có giao dịch mới' : 'chưa có giao dịch mới');
        callStatus.textContent = PROFILES.flow.label + ' · ' + result;
        await persistLive().catch(() => {});
        return true;
      });
      if (!ran && manual) callStatus.textContent = 'Tab khác đang gọi API. Hãy chờ lượt đó hoàn tất.';
    } catch (error) {
      const now = Date.now();
      const day = latestFlowDay(now);
      const retry = readLocal(FEED_RETRY_KEY, null);
      if (error?.code === 'SPY_FLOW_WAIT' || [401, 403].includes(error?.status)) {
        const consecutive = retry?.day === day ? (Number(retry.consecutive) || 0) + 1 : 1;
        const minutes = [401, 403].includes(error?.status) ? 30 : Math.min(30, 5 * 2 ** Math.min(3, consecutive - 1));
        writeLocal(FEED_RETRY_KEY, {day, consecutive, until:now + minutes * 60000});
      }
      if (!manual) writeLocal(SCHEDULE_ISSUE_KEY, {day});
      callStatus.textContent = (error?.message ?? 'Không gọi được API.') + ' Giữ phổ hiện có.';
    } finally {
      updateScheduleStatus();
      if (manual && accepted && typedKey && remember.checked && typedKey !== savedKey) {
        keyTask = true;
        remember.disabled = true;
        try {
          await rememberApiKey(typedKey);
          savedKeyId = await flowKeyId(typedKey);
          savedKey = typedKey;
          showKey();
          updateScheduleStatus();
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

  callButton.addEventListener('click', () => { void runApi(); });

  function tick() {
    showUsage();
    const now = Date.now();
    const budget = dailyBudget(now);
    const used = readUsage().attempts;
    const retry = readLocal(FEED_RETRY_KEY, null);
    const waitingForFeed = retry?.day === budget.day && now < retry.until;
    const pauseFree = sourceState(savedKeyId)?.pauseFree === true;
    updateScheduleStatus(now);
    const note = pauseFree ? 'Tự động đã dừng · Tradytics Free chỉ có phiên trước. Nếu quyền live thay đổi, bấm Gọi dữ liệu ngay để kiểm tra một lượt.'
      : 'New York · 09:31–10:30 mỗi 2 phút · 10:31–11:14 mỗi 4–5 phút · từ 11:15 gọi tay · tự động ' + budget.count + '/' + AUTO_LIMIT + ' · tổng ' + used + '/' +
      DAILY_LIMIT + ' lượt trên thiết bị, gồm gọi tay. Tự động khi mở tab và có khóa đã lưu.' +
      (held ? ' Đang giữ phổ đã khôi phục. Bấm Gọi dữ liệu ngay để tiếp tục lịch.' : accountExhausted() ? ' Tài khoản đã hết lượt theo phản hồi gần nhất.' :
        waitingForFeed ? ' Tạm dừng theo lịch. Tự thử lại từ ' + stamp(retry.until) + ' giờ VN.' : '');
    if (schedule.textContent !== note) schedule.textContent = note;
    if (pauseFree || document.hidden || held || apiBusy || storageBusy || waitingForFeed) return;
    const slot = flowAutoSlot(now);
    if (savedKey && slot && Date.now() >= cooldown() && slot !== lastAutoSlot &&
        readLocal(AUTO_KEY, '') !== slot && budget.count < AUTO_LIMIT && used < DAILY_LIMIT && !accountExhausted()) {
      void runApi(slot);
    }
  }

  if (restoreVisibility && held && Object.keys(entries).length) enableProfile();
  if (storageStamp && Object.keys(matchingEntries(backup)).length) statusSaved(backup, held ? 'Đang giữ bản đã lưu' : 'Có bản đã lưu');
  else storageStatus.textContent = Object.keys(entries).length ? 'Đã mở phổ gần nhất trên thiết bị.' : 'Chưa có bản phổ đã lưu.';
  show();
  tick();
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', tick);
  for (const name of ['pageshow', 'focus', 'online']) globalThis.addEventListener(name, tick);
  return {captureSetup: () => ({range, windowMode, flowView, strikeDetailsOpen:strikeDetails.open})};
}
