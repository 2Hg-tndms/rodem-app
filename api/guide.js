// /api/guide — 사용 설명서 PDF (관리자 비밀번호 필요)
// GET                              PDF 내려받기
// GET  ?meta=1                     올라가 있는지, 크기, 올린 시각
// POST {action:"upload", pdf}      PDF 바꾸기 (base64, 4MB 이하) — 저장소가 공개라서 파일은 서버(Redis)에만 둠
const C = require('../lib/core');
const MAX = 4 * 1024 * 1024;   // Vercel 응답 한도(4.5MB) 안

module.exports = C.handler(async (req, res) => {
  if (!C.requireAdmin(req, res)) return;
  const db = C.db();

  if (req.method === 'GET') {
    if (req.query && req.query.meta) {
      return res.status(200).json({ ok: true, meta: C.parse(await db.get(C.K.guideMeta)) || null });
    }
    const b64 = await db.get(C.K.guide);
    if (!b64 || typeof b64 !== 'string') return res.status(404).json({ error: '아직 가이드 파일이 올라가 있지 않아요' });
    const buf = Buffer.from(b64, 'base64');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Content-Disposition', "attachment; filename=\"RODEM-guide.pdf\"; filename*=UTF-8''" + encodeURIComponent('RODEM 사용설명서.pdf'));
    res.status(200);
    return res.end(buf);
  }

  const body = req.body || {};
  if (req.method === 'POST' && body.action === 'upload') {
    const b64 = String(body.pdf || '').replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
    if (!/^JVBER/.test(b64)) return res.status(400).json({ error: 'PDF 파일이 아니에요' });
    const bytes = Math.floor(b64.length * 3 / 4);
    if (bytes > MAX) return res.status(413).json({ error: '파일이 너무 커요 (4MB 이하)' });
    const meta = { bytes, name: String(body.name || 'RODEM 사용설명서.pdf').slice(0, 120), uploadedAt: Date.now() };
    await db.set(C.K.guide, b64);
    await db.set(C.K.guideMeta, JSON.stringify(meta));
    return res.status(200).json({ ok: true, meta });
  }

  return res.status(405).json({ error: 'method not allowed' });
});
