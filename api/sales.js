// /api/sales (모두 관리자 비밀번호 필요)
// GET                                        {dates, salesByDate, costs}
// POST {action:"cost", costs}                원가 저장
// POST {action:"import", source}             기존 rodem-cafe 매출을 읽어와 복사 (기존 데이터는 건드리지 않음)
// PUT  {saleDate, id, items, total}          매출 기록 수정
// DELETE {saleDate, id}                      매출 기록 삭제
const C = require('../lib/core');
const OLD_SITE = 'https://rodem-cafe-navy.vercel.app/api/sales';

module.exports = C.handler(async (req, res) => {
  if (!C.requireAdmin(req, res)) return;
  const body = req.body || {};
  const db = C.db();

  if (req.method === 'GET') {
    const dates = ((await db.smembers(C.K.salesDates)) || []).sort();
    const salesByDate = {};
    for (const d of dates) {
      const h = await db.hgetall(C.K.sales(d));
      salesByDate[d] = (h ? Object.values(h).map(C.parse) : []).sort((a, b) => (a.completedAt || a.createdAt || 0) - (b.completedAt || b.createdAt || 0));
    }
    const costs = C.parse(await db.get(C.K.costs)) || {};
    return res.status(200).json({ dates, salesByDate, costs });
  }

  if (req.method === 'POST' && body.action === 'cost') {
    if (!body.costs || typeof body.costs !== 'object') return res.status(400).json({ error: 'invalid costs' });
    await db.set(C.K.costs, JSON.stringify(body.costs));
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'POST' && body.action === 'import') {
    const r = await fetch(OLD_SITE);
    if (!r.ok) return res.status(502).json({ error: 'old site ' + r.status });
    const old = await r.json();
    let count = 0;
    for (const d of old.dates || []) {
      const list = (old.salesByDate || {})[d] || [];
      if (!list.length) continue;
      const map = {};
      list.forEach(rec => { map[rec.id] = JSON.stringify(Object.assign({}, rec, { saleDate: d, bell: rec.bell || rec.name, imported: true })); count++; });
      await db.hset(C.K.sales(d), map);   // 같은 id 는 덮어쓰기 → 여러 번 눌러도 중복 없음
      await db.sadd(C.K.salesDates, d);
    }
    const existingCosts = C.parse(await db.get(C.K.costs));
    if (!existingCosts && old.costs) await db.set(C.K.costs, JSON.stringify(old.costs));
    return res.status(200).json({ ok: true, dates: (old.dates || []).length, records: count });
  }

  if (req.method === 'PUT') {
    if (!body.saleDate || !body.id) return res.status(400).json({ error: 'missing saleDate or id' });
    const rec = C.parse(await db.hget(C.K.sales(body.saleDate), body.id));
    if (!rec) return res.status(404).json({ error: 'not found' });
    if (Array.isArray(body.items)) rec.items = body.items;
    if (typeof body.total === 'number') rec.total = body.total;
    await db.hset(C.K.sales(body.saleDate), { [body.id]: JSON.stringify(rec) });
    const o = C.parse(await db.hget(C.K.orders, body.id));
    if (o) {
      o.items = rec.items; o.total = rec.total;
      await db.hset(C.K.orders, { [body.id]: JSON.stringify(o) });
      await C.bump('live');
    }
    return res.status(200).json({ ok: true, record: rec });
  }

  if (req.method === 'DELETE') {
    if (!body.saleDate || !body.id) return res.status(400).json({ error: 'missing saleDate or id' });
    await db.hdel(C.K.sales(body.saleDate), body.id);
    if (!(await db.hlen(C.K.sales(body.saleDate)))) await db.srem(C.K.salesDates, body.saleDate);
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'method not allowed' });
});
