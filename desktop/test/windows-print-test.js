// Windows 출력 자동 테스트 (GitHub Actions windows-latest 에서 실행)
// 준비: 워크플로가 "SEWOO Test" 프린터(Generic / Text Only 드라이버, 포트 = 파일)를 만들어 둠
// 확인: 1) 프린터 자동 찾기  2) 주문증 RAW 출력 → 파일 내용이 보낸 데이터와 같은지  3) 테스트 출력
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const iconv = require('iconv-lite');
const printer = require('../printer');
const RECEIPT = require('../../shared/receipt.js');

const OUT = process.env.RODEM_TEST_OUT || 'C:\\rodem-test\\out.prn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (buf) => iconv.decode(buf, 'euc-kr').split('\n').filter((l) => !l.includes('시간')).join('\n'); // 시각 줄만 빼고 비교

async function waitFile(prev) {
  for (let i = 0; i < 40; i++) {
    try { const b = fs.readFileSync(OUT); if (b.length && (!prev || !b.equals(prev))) return b; } catch (e) {}
    await sleep(500);
  }
  throw new Error('출력 파일이 만들어지지 않았어요: ' + OUT);
}

(async () => {
  printer.useSettingsFile(path.join(os.tmpdir(), 'rodem-test-printer.json'));
  printer.useDllPath(path.join(os.tmpdir(), 'RodemRaw-test.dll'));

  const st = await printer.status();
  console.log('status:', JSON.stringify(st, null, 1));
  assert.strictEqual(st.state, 'ready', '프린터를 찾지 못함');
  assert.strictEqual(st.printer, 'SEWOO Test', '엉뚱한 프린터를 고름');

  const order = { mode: 'ticket', orderNumber: 12, bell: 7, total: 8000, cash: true,
    items: [{ name: '아이스 아메리카노', quantity: 2, price: 2500, options: 'ICE · 샷추가' }, { name: '크로플', quantity: 1, price: 3000, options: '' }] };

  try { fs.unlinkSync(OUT); } catch (e) {}
  const t0 = Date.now();
  const r = await printer.print(order);           // 첫 출력: 도우미 DLL 컴파일
  console.log('print 1:', r, (Date.now() - t0) + 'ms');
  const got = await waitFile();
  const want = printer.buildOrderTicket(order);
  assert.strictEqual(got.length, want.length, '바이트 수가 다름 ' + got.length + ' vs ' + want.length);
  assert.strictEqual(strip(got), strip(want), '내용이 다름');
  assert.ok(got.slice(0, 2).equals(Buffer.from([0x1b, 0x40])), 'ESC @ 로 시작하지 않음');
  assert.ok(got.slice(-3).equals(Buffer.from([0x1d, 0x56, 0x00])), '컷 명령으로 끝나지 않음');
  console.log('주문증 RAW 출력 OK (' + got.length + ' bytes)');

  const t1 = Date.now();
  await printer.testPrint();                      // 두 번째: 저장된 DLL 사용
  const got2 = await waitFile(got);
  assert.strictEqual(strip(got2), strip(printer.buildTestPage()), '테스트 출력 내용이 다름');
  console.log('테스트 출력 OK', (Date.now() - t1) + 'ms');

  // v1.2: 화면에서 만든 레이아웃(ops) 출력 — 바꾼 설정(영수증, 금액 오른쪽, 꼬리말)
  const custom = { receipt: { priceStyle: 'right', footer: '감사합니다', nameSize: '3x' } };
  const jobs = RECEIPT.build(order, custom, 'receipt');
  await printer.printJobs(jobs);
  const got3 = await waitFile(got2);
  assert.ok(got3.equals(printer.encodeOps(jobs[0])), 'ops 출력 바이트가 다름');
  assert.ok(iconv.decode(got3, 'euc-kr').includes('감사합니다'), '꼬리말 없음');
  console.log('레이아웃(ops) 출력 OK (' + got3.length + ' bytes)');

  // 직접 고르기 → 없는 프린터면 자동으로 돌아감
  const s2 = await printer.select('없는 프린터');
  assert.strictEqual(s2.printer, 'SEWOO Test');
  await printer.select(null);
  // v1.3: 매출 백업 (앱 내부 사본)
  const backup = require('../backup');
  const bdir = fs.mkdtempSync(path.join(os.tmpdir(), 'rodem-backup-'));
  backup.useDir(bdir);
  const saved = backup.save({ dates: ['2026-12-06'], salesByDate: { '2026-12-06': [{ id: 'a', items: [], total: 2500 }, { id: 'b', items: [], total: 2000 }] }, costs: { '아메리카노': 600 } });
  const bi = backup.info();
  assert.strictEqual(saved.records, 2); assert.strictEqual(bi.count, 1); assert.strictEqual(bi.last.records, 2);
  assert.ok(fs.existsSync(path.join(bdir, 'latest.json')));
  console.log('백업 OK', saved.file);

  console.log('모든 테스트 통과');
})().catch((e) => { console.error('테스트 실패:', e); process.exit(1); });
