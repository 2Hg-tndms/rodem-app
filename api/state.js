// GET /api/state?live=<n>&menu=<n>[&orders=1]
// 앱들이 몇 초마다 부르는 "확인" 주소. 바뀐 게 없으면 Redis 명령 1회(MGET)로 끝남.
// - 키오스크: 영업 상태·품절·메뉴
// - 관리자(X-Admin-Password): + 주문 목록 (orders=1)
const C = require('../lib/core');

module.exports = C.handler(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method not allowed' });
  const q = req.query || {};
  const [lv, mv] = await C.db().mget(C.K.verLive, C.K.verMenu);
  const ver = { live: Number(lv || 0), menu: Number(mv || 0) };
  const wantOrders = q.orders === '1';
  const liveSame = q.live !== undefined && Number(q.live) === ver.live;
  const menuSame = q.menu !== undefined && Number(q.menu) === ver.menu;
  if (liveSame && menuSame) return res.status(200).json({ changed: false, ver });

  if (wantOrders && !C.isAdmin(req)) return res.status(401).json({ error: 'unauthorized' });

  const now = Date.now();
  const out = { changed: true, ver, now, schedule: C.SCHEDULE };
  out.open = await C.openState(now);
  out.soldout = await C.getSoldout();
  if (!menuSame) {
    out.menu = await C.getMenu();
    out.receipt = C.parse(await C.db().get(C.K.receipt));
  }
  if (wantOrders) out.orders = await loadOrders(now);
  return res.status(200).json(out);
});

async function loadOrders(now) {
  const all = await C.db().hgetall(C.K.orders);
  let orders = all ? Object.values(all).map(C.parse) : [];
  // 지난 날짜에 완료된 주문은 카운터 목록에서 정리 (매출 기록은 그대로)
  const today = C.kstDateStr(now);
  const stale = orders.filter(o => o.status === 'done' && C.kstDateStr(o.completedAt || o.createdAt) !== today).map(o => o.id);
  if (stale.length) {
    await C.db().hdel(C.K.orders, ...stale);
    const s = new Set(stale);
    orders = orders.filter(o => !s.has(o.id));
  }
  return orders.sort((a, b) => b.createdAt - a.createdAt);
}
