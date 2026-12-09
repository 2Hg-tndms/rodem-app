// RODEM 서버 공통 도구
// - 데이터는 기존 rodem-cafe 와 같은 Upstash Redis 를 쓰지만, 모든 키를 "app:" 로 시작해서 섞이지 않게 함
// - 기존 키(orders, saleslog:*, cafe:open 등)는 이 앱에서 절대 쓰지 않음
const DEFAULT_MENU = require('./default-menu');

let redis = null;
function db() {
  if (!redis) {
    const { Redis } = require('@upstash/redis');
    redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });
  }
  return redis;
}
/** 테스트용: 가짜 Redis 주입 */
function _setDb(r) { redis = r; }

const K = {
  verLive: 'app:ver:live',     // 주문·영업상태·품절이 바뀔 때마다 +1
  verMenu: 'app:ver:menu',     // 메뉴·가격·사진·영수증 설정이 바뀔 때마다 +1
  orders: 'app:orders',        // hash id → 주문
  ordernum: (d) => 'app:ordernum:' + d,
  override: 'app:override',    // 수동 오픈/마감 {open, until}
  menu: 'app:menu',
  soldout: 'app:soldout',      // {items:{id:true}, temps:{ice:true,hot:true}, ingredients:{우유:true}}
  receipt: 'app:receipt',      // 영수증 레이아웃 (5단계)
  photo: (id) => 'app:photo:' + id,
  sales: (d) => 'app:sales:' + d,  // hash id → 매출 기록
  salesDates: 'app:sales:dates',
  importSkip: 'app:sales:import-skip', // 가져온 뒤 이 앱에서 지운 기존 매출 id (다시 가져오지 않음)
  costs: 'app:costs',
  guide: 'app:guide',          // 사용 설명서 PDF (base64). 공개 저장소에 두지 않고 여기에 보관
  guideMeta: 'app:guide:meta'  // {bytes, name, uploadedAt}
};

/* ---------- 운영 시간 (일요일 09:30~10:35, 13:00~13:40, 한국시간) ---------- */
const KST = 9 * 60 * 60 * 1000;
const SCHEDULE = { weekday: 0, windows: [{ start: 9 * 60 + 30, end: 10 * 60 + 35 }, { start: 13 * 60, end: 13 * 60 + 40 }] };

function kstDateStr(ts) { return new Date(ts + KST).toISOString().slice(0, 10); }
function kstParts(ts) { const d = new Date(ts + KST); return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
function scheduleOpen(ts) {
  const p = kstParts(ts);
  return p.day === SCHEDULE.weekday && SCHEDULE.windows.some(w => p.min >= w.start && p.min < w.end);
}
/** 다음으로 열림/닫힘이 바뀔 수 있는 시각 (자정 포함) */
function nextBoundary(ts) {
  const p = kstParts(ts);
  const marks = [];
  SCHEDULE.windows.forEach(w => { marks.push(w.start, w.end); });
  marks.push(24 * 60);
  const next = marks.filter(m => m > p.min).sort((a, b) => a - b)[0];
  const startOfMin = ts - (ts % 60000);
  return startOfMin + (next - p.min) * 60000;
}
function parse(v) {
  if (v == null) return null;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch (_) { return v; } }
  return v;
}
async function openState(now = Date.now()) {
  const scheduled = scheduleOpen(now);
  const ov = parse(await db().get(K.override));
  if (ov && typeof ov.open === 'boolean' && ov.until && now < ov.until) {
    return { isOpen: ov.open, manual: true, until: ov.until, scheduled };
  }
  return { isOpen: scheduled, manual: false, until: nextBoundary(now), scheduled };
}

async function bump(which) { return db().incr(which === 'menu' ? K.verMenu : K.verLive); }

// 한 번만 실행되는 메뉴 변경 (이미 저장된 서버 메뉴에 적용)
const MIGRATIONS = {
  // 2026-12-07 에이드류는 모두 ICE 전용
  'ade-ice': (m) => m.categories.filter(c => c.cat === 'ADE').forEach(c => c.items.forEach(it => {
    if (it.single != null && it.hot == null && it.ice == null) { it.ice = it.single; delete it.single; }
  })),
  // 2026-12-07 옵션을 메뉴마다 켜고 끄기: 샷 추가(기존: 분류 기준), 연하게(음료만)
  'item-options': (m) => m.categories.forEach(c => c.items.forEach(it => {
    if (it.shotOk == null) it.shotOk = (m.shotCats || []).includes(c.cat);
    if (it.lightOk == null) it.lightOk = c.cat !== 'DESSERT';
  })),
  // 2026-12-10 주문 완료 화면 → 5초 뒤 처음 화면으로 (기존 20초)
  'done-5s': (m) => { if (m.doneReturnSec == null || m.doneReturnSec === 20) m.doneReturnSec = 5; }
};
function canShot(menu, item, cat) { return item.shotOk != null ? !!item.shotOk : (menu.shotCats || []).includes(cat || item.cat); }
function canLight(item) { return item.lightOk != null ? !!item.lightOk : true; }
async function getMenu() {
  let m = parse(await db().get(K.menu));
  if (!m) { m = JSON.parse(JSON.stringify(DEFAULT_MENU)); Object.values(MIGRATIONS).forEach(f => f(m)); m.migrations = Object.keys(MIGRATIONS); await db().set(K.menu, JSON.stringify(m)); return m; }
  const todo = Object.keys(MIGRATIONS).filter(k => !(m.migrations || []).includes(k));
  if (todo.length) {
    todo.forEach(k => MIGRATIONS[k](m));
    m.migrations = (m.migrations || []).concat(todo);
    await db().set(K.menu, JSON.stringify(m));
    await bump('menu');
  }
  return m;
}
async function getSoldout() {
  const s = parse(await db().get(K.soldout)) || {};
  return { items: s.items || {}, temps: s.temps || {}, ingredients: s.ingredients || {} };
}

/* ---------- 품절 판정 (서버·화면 공통 규칙) ---------- */
function isItemSoldout(item, so) {
  if (so.items[item.id]) return true;
  if ((item.ing || []).some(i => so.ingredients[i])) return true;
  // HOT/ICE 둘 다 막히면 메뉴 전체 품절
  const temps = [];
  if (item.hot != null) temps.push('hot');
  if (item.ice != null) temps.push('ice');
  if (temps.length && temps.every(t => so.temps[t])) return true;
  return false;
}

/* ---------- HTTP 도우미 ---------- */
function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Password');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}
function isAdmin(req) {
  const pw = process.env.ADMIN_PASSWORD;
  const got = req.headers['x-admin-password'] || (req.body && req.body.password);
  return !!pw && got === pw;
}
function requireAdmin(req, res) {
  if (isAdmin(req)) return true;
  res.status(401).json({ error: 'unauthorized' });
  return false;
}
function handler(fn) {
  return async (req, res) => {
    if (cors(req, res)) return;
    try { await fn(req, res); }
    catch (err) { res.status(500).json({ error: String((err && err.message) || err) }); }
  };
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

module.exports = {
  db, _setDb, K, SCHEDULE, kstDateStr, scheduleOpen, nextBoundary, openState, parse,
  bump, getMenu, getSoldout, canShot, canLight, isItemSoldout, isAdmin, requireAdmin, handler, uid, DEFAULT_MENU
};
