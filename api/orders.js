// /api/orders
// POST  (키오스크)  새 주문 접수 — 마감·품절이면 거부
// POST  (관리자)    {action:"setOpen"|"clearOverride"|"resetNumber"}
// PUT   (관리자)    {id, status} 완료/대기 · {id, items, total} 내용 수정
// DELETE(관리자)    {id} 카운터 목록에서만 삭제 (매출 기록 유지)
const C = require('../lib/core');
const { addToSales, removeFromSales } = require('../lib/sales');

module.exports = C.handler(async (req, res) => {
  const body = req.body || {};
  const db = C.db();

  if (req.method === 'POST' && body.action) {
    if (!C.requireAdmin(req, res)) return;
    const now = Date.now();
    if (body.action === 'resetNumber') {
      await db.set(C.K.ordernum(C.kstDateStr(now)), 0);
      return res.status(200).json({ ok: true });
    }
    if (body.action === 'setOpen') {
      const until = C.nextBoundary(now);
      const ttl = Math.max(60, Math.ceil((until - now) / 1000));
      await db.set(C.K.override, JSON.stringify({ open: !!body.open, until }), { ex: ttl });
      await C.bump('live');
      return res.status(200).json({ ok: true, open: await C.openState(now) });
    }
    if (body.action === 'clearOverride') {
      await db.del(C.K.override);
      await C.bump('live');
      return res.status(200).json({ ok: true, open: await C.openState(now) });
    }
    return res.status(400).json({ error: 'unknown action' });
  }

  if (req.method === 'POST') {
    if (!body.bell || !Array.isArray(body.items) || !body.items.length) return res.status(400).json({ error: 'invalid order' });
    const now = Date.now();
    const open = await C.openState(now);
    if (!open.isOpen) return res.status(403).json({ error: 'closed' });

    // 품절 확인 + 가격은 서버 메뉴 기준으로 다시 계산 (화면이 오래된 경우 대비)
    const menu = await C.getMenu();
    const so = await C.getSoldout();
    const byId = {};
    menu.categories.forEach(c => c.items.forEach(it => { byId[it.id] = Object.assign({ cat: c.cat }, it); }));
    const items = [];
    const soldout = [];
    for (const x of body.items) {
      const it = byId[x.id];
      if (!it) { soldout.push(x.name || x.id); continue; }
      const temp = x.temp === 'hot' || x.temp === 'ice' ? x.temp : null;
      if (C.isItemSoldout(it, so) || (temp && so.temps[temp])) { soldout.push(it.name + (temp ? ' ' + temp.toUpperCase() : '')); continue; }
      const base = temp === 'hot' ? it.hot : temp === 'ice' ? it.ice : it.single;
      if (base == null) { soldout.push(it.name); continue; }
      const shots = C.canShot(menu, it, it.cat) ? Math.max(0, Math.min(5, Number(x.shots) || 0)) : 0;
      const qty = Math.max(1, Math.min(99, Number(x.qty) || 1));
      items.push({ id: it.id, name: it.name, temp, shot: shots > 0, shots, light: C.canLight(it) && !!x.light, price: base + shots * menu.shotPrice, qty });
    }
    if (soldout.length) return res.status(409).json({ error: 'soldout', soldout });

    const today = C.kstDateStr(now);
    const n = await db.incr(C.K.ordernum(today));
    await db.expire(C.K.ordernum(today), 60 * 60 * 48);
    const order = {
      id: C.uid(), number: n, bell: String(body.bell), items,
      total: items.reduce((s, i) => s + i.price * i.qty, 0),
      cash: !!body.cash, coupon: !!body.coupon, status: 'pending', createdAt: now
    };
    await db.hset(C.K.orders, { [order.id]: JSON.stringify(order) });
    await C.bump('live');
    return res.status(200).json({ order });
  }

  if (req.method === 'PUT') {
    if (!C.requireAdmin(req, res)) return;
    if (!body.id) return res.status(400).json({ error: 'missing id' });
    const order = C.parse(await db.hget(C.K.orders, body.id));
    if (!order) return res.status(404).json({ error: 'not found' });
    if (Array.isArray(body.items)) {
      order.items = body.items;
      order.total = typeof body.total === 'number' ? body.total : body.items.reduce((s, i) => s + (i.price || 0) * (i.qty || 1), 0);
      if (order.status === 'done' && order.saleDate) await addToSales(order);
    }
    if (body.status && body.status !== order.status) {
      if (body.status === 'done') {
        order.status = 'done';
        order.completedAt = Date.now();
        order.saleDate = await addToSales(order);
      } else if (body.status === 'pending') {
        await removeFromSales(order);
        order.status = 'pending';
        delete order.saleDate; delete order.completedAt;
      }
    }
    await db.hset(C.K.orders, { [order.id]: JSON.stringify(order) });
    await C.bump('live');
    return res.status(200).json({ order });
  }

  if (req.method === 'DELETE') {
    if (!C.requireAdmin(req, res)) return;
    if (!body.id) return res.status(400).json({ error: 'missing id' });
    await db.hdel(C.K.orders, body.id);
    await C.bump('live');
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'method not allowed' });
});
