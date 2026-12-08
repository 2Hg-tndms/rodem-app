// RODEM 관리자 앱 — 매출 백업 (앱 내부 사본, 6단계)
// 화면이 서버에서 받은 매출 전체를 넘기면 이 컴퓨터의 앱 데이터 폴더에 JSON 파일로 저장.
// 날짜·시각별 파일 + latest.json, 최근 30개만 보관.
const fs = require('fs');
const path = require('path');

const KEEP = 30;
let dir = null;
function useDir(d) { dir = d; }
function ensure() { if (!dir) throw new Error('백업 폴더가 정해지지 않았어요'); fs.mkdirSync(dir, { recursive: true }); return dir; }

function stamp(d) {
  const k = new Date(d.getTime() + 9 * 3600000).toISOString(); // 한국 시각
  return k.slice(0, 10) + '_' + k.slice(11, 13) + k.slice(14, 16) + k.slice(17, 19);
}
function countRecords(data) {
  return Object.values(data.salesByDate || {}).reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0);
}

function save(data) {
  if (!data || typeof data !== 'object' || !data.salesByDate || typeof data.salesByDate !== 'object') throw new Error('백업할 매출 내용이 없어요');
  const d = ensure(), now = new Date();
  const out = { app: 'RODEM', kind: 'sales-backup', v: 1, savedAt: now.getTime(),
    dates: Array.isArray(data.dates) ? data.dates : Object.keys(data.salesByDate).sort(),
    salesByDate: data.salesByDate, costs: data.costs || {} };
  const json = JSON.stringify(out);
  if (json.length > 30 * 1024 * 1024) throw new Error('백업 내용이 너무 커요');
  const name = 'sales-' + stamp(now) + '.json';
  fs.writeFileSync(path.join(d, name + '.tmp'), json);
  fs.renameSync(path.join(d, name + '.tmp'), path.join(d, name));      // 쓰다가 꺼져도 깨진 파일이 남지 않게
  fs.writeFileSync(path.join(d, 'latest.json'), json);
  prune();
  return { file: name, savedAt: out.savedAt, records: countRecords(out), dates: out.dates.length };
}

function list() {
  const d = ensure();
  return fs.readdirSync(d).filter((f) => /^sales-\d{4}-\d{2}-\d{2}_\d{6}\.json$/.test(f)).sort().reverse()
    .map((f) => { const st = fs.statSync(path.join(d, f)); return { name: f, size: st.size, mtime: st.mtimeMs }; });
}
function prune() { list().slice(KEEP).forEach((f) => { try { fs.unlinkSync(path.join(dir, f.name)); } catch (e) {} }); }

function info() {
  const files = list();
  let last = null;
  if (files.length) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, files[0].name), 'utf8'));
      last = { file: files[0].name, savedAt: j.savedAt || files[0].mtime, records: countRecords(j), dates: (j.dates || []).length };
    } catch (e) { last = { file: files[0].name, savedAt: files[0].mtime, records: null }; }
  }
  return { dir, count: files.length, keep: KEEP, last };
}

module.exports = { useDir, save, info, list };
