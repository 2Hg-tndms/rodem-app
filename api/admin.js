// /api/admin (모두 관리자 비밀번호 필요)
// POST {action:"login"}                       비밀번호 확인
// PUT  {type:"menu", menu}                    메뉴·가격·카테고리·재료 저장
// PUT  {type:"soldout", soldout}              품절 상태 저장
// PUT  {type:"receipt", receipt}              영수증 레이아웃 저장
// POST {action:"photo", id, dataUrl}          메뉴 사진 저장 (webp/png/jpeg data URL, 300KB 이하)
const C = require('../lib/core');

module.exports = C.handler(async (req, res) => {
  if (!C.requireAdmin(req, res)) return;
  const body = req.body || {};
  const db = C.db();

  if (req.method === 'POST' && body.action === 'login') return res.status(200).json({ ok: true });

  if (req.method === 'POST' && body.action === 'photo') {
    const m = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl || '');
    if (!body.id || !/^[a-z0-9_-]{1,40}$/i.test(body.id) || !m) return res.status(400).json({ error: 'invalid photo' });
    if (m[2].length > 400000) return res.status(413).json({ error: 'photo too large' });
    const v = Date.now().toString(36);
    await db.set(C.K.photo(body.id), JSON.stringify({ type: m[1], data: m[2], v }));
    return res.status(200).json({ ok: true, url: '/api/photo?id=' + encodeURIComponent(body.id) + '&v=' + v });
  }

  if (req.method === 'PUT' && body.type === 'menu') {
    const err = validateMenu(body.menu);
    if (err) return res.status(400).json({ error: err });
    const prev = C.parse(await db.get(C.K.menu)) || {};
    body.menu.migrations = prev.migrations || body.menu.migrations || [];
    await db.set(C.K.menu, JSON.stringify(body.menu));
    const ver = await C.bump('menu');
    return res.status(200).json({ ok: true, ver });
  }
  if (req.method === 'PUT' && body.type === 'soldout') {
    const s = body.soldout || {};
    const clean = { items: pickTrue(s.items), temps: pickTrue(s.temps), ingredients: pickTrue(s.ingredients) };
    await db.set(C.K.soldout, JSON.stringify(clean));
    const ver = await C.bump('live');
    return res.status(200).json({ ok: true, soldout: clean, ver });
  }
  if (req.method === 'PUT' && body.type === 'receipt') {
    if (!body.receipt || typeof body.receipt !== 'object' || Array.isArray(body.receipt)) return res.status(400).json({ error: 'invalid receipt' });
    if (JSON.stringify(body.receipt).length > 8000) return res.status(413).json({ error: 'receipt too large' });
    await db.set(C.K.receipt, JSON.stringify(body.receipt));
    const ver = await C.bump('menu');
    return res.status(200).json({ ok: true, ver });
  }
  return res.status(400).json({ error: 'unknown request' });
});

function pickTrue(o) { const r = {}; Object.keys(o || {}).forEach(k => { if (o[k]) r[k] = true; }); return r; }

function validateMenu(m) {
  if (!m || !Array.isArray(m.categories) || !m.categories.length) return 'categories required';
  const ids = new Set();
  for (const c of m.categories) {
    if (!c.cat || !Array.isArray(c.items)) return 'bad category';
    for (const it of c.items) {
      if (!it.id || !/^[a-z0-9_-]{1,40}$/i.test(it.id)) return 'bad item id: ' + it.id;
      if (ids.has(it.id)) return 'duplicate id: ' + it.id;
      ids.add(it.id);
      if (!it.name) return 'missing name: ' + it.id;
      const prices = ['hot', 'ice', 'single'].filter(k => it[k] != null);
      if (!prices.length) return 'missing price: ' + it.name;
      if (prices.some(k => !(Number.isInteger(it[k]) && it[k] >= 0 && it[k] <= 1000000))) return 'bad price: ' + it.name;
      if (it.single != null && (it.hot != null || it.ice != null)) return 'single with hot/ice: ' + it.name;
    }
  }
  if (!Number.isInteger(m.shotPrice)) return 'shotPrice required';
  return null;
}
