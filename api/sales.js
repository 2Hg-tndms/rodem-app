// /api/sales (모두 관리자 비밀번호 필요)
// GET                                        {dates, salesByDate, costs}
// POST {action:"cost", costs}                원가 저장
// POST {action:"import"}                     기존 rodem-cafe 매출을 읽어와 복사 (기존 사이트 데이터는 건드리지 않음)
//                                            이미 있는 기록·이 앱에서 지운 기록은 건너뜀 → 여러 번 눌러도 안전
// POST {action:"restore", salesByDate, costs} 백업 파일에서 되살리기 (없는 기록만 추가)
// PUT  {saleDate, id, items, total}          매출 기록 수정
// DELETE {saleDate, id}                      매출 기록 삭제
const C = require('../lib/core');
const OLD_SITE = process.env.OLD_SALES_URL || 'https://rodem-cafe-navy.vercel.app/api/sales';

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
    let old;
    try {
      const r = await fetch(OLD_SITE);
      if (!r.ok) return res.status(502).json({ error: '기존 사이트 응답 ' + r.status });
      old = await r.json();
    } catch (e) { return res.status(502).json({ error: '기존 사이트에 연결하지 못했어요' }); }
    const skip = new Set((await db.smembers(C.K.importSkip)) || []);
    const toRec = (rec, d) => Object.assign({}, rec, { saleDate: d, bell: rec.bell || rec.name, imported: true });
    const result = await mergeSales(db, old.salesByDate || {}, (rec) => !skip.has(rec.id), toRec);
    const existingCosts = C.parse(await db.get(C.K.costs));
    let costsCopied = false;
    if ((!existingCosts || !Object.keys(existingCosts).length) && old.costs && Object.keys(old.costs).length) {
      await db.set(C.K.costs, JSON.stringify(old.costs)); costsCopied = true;
    }
    return res.status(200).json(Object.assign({ ok: true, oldDates: (old.dates || []).length, costsCopied }, result));
  }

  if (req.method === 'POST' && body.action === 'restore') {
    if (!body.salesByDate || typeof body.salesByDate !== 'object' || Array.isArray(body.salesByDate)) return res.status(400).json({ error: '백업 파일 내용이 올바르지 않아요' });
    const result = await mergeSales(db, body.salesByDate, () => true, (rec, d) => Object.assign({}, rec, { saleDate: d }));
    let costsRestored = false;
    const existingCosts = C.parse(await db.get(C.K.costs));
    if ((!existingCosts || !Object.keys(existingCosts).length) && body.costs && typeof body.costs === 'object' && Object.keys(body.costs).length) {
      await db.set(C.K.costs, JSON.stringify(body.costs)); costsRestored = true;
    }
    return res.status(200).json(Object.assign({ ok: true, costsRestored }, result));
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
    const gone = C.parse(await db.hget(C.K.sales(body.saleDate), body.id));
    await db.hdel(C.K.sales(body.saleDate), body.id);
    if (gone && gone.imported) await db.sadd(C.K.importSkip, body.id);   // 다시 가져오기 해도 되살아나지 않게
    if (!(await db.hlen(C.K.sales(body.saleDate)))) await db.srem(C.K.salesDates, body.saleDate);
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'method not allowed' });
});

/** 날짜별 기록을 합치기: 이미 있는 id 는 그대로 두고 없는 기록만 추가 */
async function mergeSales(db, salesByDate, allow, toRec) {
  let added = 0, kept = 0, skipped = 0, bad = 0, dates = 0;
  for (const d of Object.keys(salesByDate)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { bad++; continue; }
    const list = Array.isArray(salesByDate[d]) ? salesByDate[d] : [];
    if (!list.length) continue;
    const have = (await db.hgetall(C.K.sales(d))) || {};
    const map = {};
    for (const rec of list) {
      if (!rec || typeof rec.id !== 'string' || !rec.id || rec.id.length > 80 || !Array.isArray(rec.items) || typeof rec.total !== 'number') { bad++; continue; }
      if (have[rec.id] != null || map[rec.id]) { kept++; continue; }
      if (!allow(rec)) { skipped++; continue; }
      map[rec.id] = JSON.stringify(toRec(rec, d)); added++;
    }
    if (Object.keys(map).length) { await db.hset(C.K.sales(d), map); await db.sadd(C.K.salesDates, d); dates++; }
  }
  return { added, kept, skipped, bad, dates };
}
