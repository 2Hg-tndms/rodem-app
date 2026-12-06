// GET /api/photo?id=<메뉴id>&v=<버전>  — 편집 탭에서 올린 메뉴 사진
const C = require('../lib/core');

module.exports = async (req, res) => {
  try {
    const id = (req.query || {}).id;
    const p = C.parse(await C.db().get(C.K.photo(id)));
    if (!p || !p.data) return res.status(404).end();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'image/' + p.type);
    // 주소에 버전(v)이 들어가므로 오래 캐시해도 안전
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).send(Buffer.from(p.data, 'base64'));
  } catch (e) { return res.status(500).end(); }
};
