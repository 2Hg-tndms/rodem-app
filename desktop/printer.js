// RODEM 관리자 앱 — 영수증 출력 (기존 print-server/server.js 이식)
// 화면에서 window.rodemNative.print(payload) → 여기서 ESC/POS 로 만들어 공유 프린터로 보냄.
// payload 형식은 기존 프린트 서버 /print 와 같음:
//   { mode: 'ticket'|'receipt'|'both', orderNumber, bell, name, items:[{name, quantity, price, options}], total, cash, coupon }
const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec } = require('child_process');
const iconv = require('iconv-lite');

// Windows 에서 프린터를 "공유"할 때 지정한 이름 (기존과 동일)
const PRINTER_SHARE_NAME = 'SEWOO';

const ESC = 0x1b;
const GS = 0x1d;
const LINE = '--------------------------------\n'; // 32칸

const SIZE_NORMAL = 0x00;
const SIZE_DH = 0x01;     // 세로 2배
const SIZE_DWDH = 0x11;   // 가로세로 2배
const SIZE_TRIPLE = 0x22; // 가로세로 3배

function init(c) { c.push(Buffer.from([ESC, 0x40])); }
function align(c, n) { c.push(Buffer.from([ESC, 0x61, n])); } // 0=왼쪽 1=가운데 2=오른쪽
function size(c, n) { c.push(Buffer.from([GS, 0x21, n])); }
function text(c, str) { c.push(iconv.encode(str, 'euc-kr')); }
function cut(c) { c.push(iconv.encode('\n\n\n', 'euc-kr')); c.push(Buffer.from([GS, 0x56, 0x00])); }

function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
function nowStr() { return new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }); }
function bellOf(o) { return o.bell != null && o.bell !== '' ? o.bell : (o.name != null && o.name !== '' ? o.name : '-'); }

// ============ 주문증 (주방용): 메뉴·진동벨 크게, 합계는 맨 아래 작게 ============
function buildOrderTicket(order) {
  const c = [];
  init(c);

  align(c, 1);
  size(c, SIZE_DWDH);
  text(c, '[ 주문증 ]\n');
  size(c, SIZE_NORMAL);
  text(c, LINE);

  align(c, 1);
  text(c, '진동벨\n');
  size(c, SIZE_TRIPLE);
  text(c, `${bellOf(order)}번\n`);
  size(c, SIZE_NORMAL);

  align(c, 0);
  text(c, `주문번호  ${order.orderNumber != null ? order.orderNumber : '-'}번\n`);
  text(c, `시간  ${nowStr()}\n`);
  text(c, LINE);

  (order.items || []).forEach((item) => {
    size(c, SIZE_DWDH);
    text(c, `${item.name || ''} x${item.quantity || 1}\n`);
    if (item.options) {
      size(c, SIZE_DH);
      text(c, `  ${item.options}\n`);
    }
    size(c, SIZE_NORMAL);
  });

  text(c, LINE);
  if (order.cash) text(c, '* 현금결제 예정\n');
  if (order.coupon) text(c, '* 쿠폰 사용 예정\n');
  align(c, 2);
  text(c, `합계  ${won(order.total)}원\n`);
  align(c, 0);

  cut(c);
  return Buffer.concat(c);
}

// ============ 영수증 (고객용): 가격·합계 위주 ============
function buildCustomerReceipt(order) {
  const c = [];
  init(c);

  align(c, 1);
  size(c, SIZE_DWDH);
  text(c, '로뎀카페\n');
  size(c, SIZE_NORMAL);
  text(c, 'RODEM CAFE\n');
  text(c, LINE);

  align(c, 0);
  size(c, SIZE_DH);
  text(c, `진동벨  ${bellOf(order)}번\n`);
  size(c, SIZE_NORMAL);
  text(c, `주문번호  ${order.orderNumber != null ? order.orderNumber : '-'}번\n`);
  text(c, `시간  ${nowStr()}\n`);
  text(c, LINE);

  (order.items || []).forEach((item) => {
    const qty = item.quantity || 1;
    text(c, `${item.name || ''}  x${qty}\n`);
    if (item.options) text(c, `   (${item.options})\n`);
    text(c, `   ${won((item.price || 0) * qty)}원\n`);
  });

  text(c, LINE);
  size(c, SIZE_DH);
  text(c, `합계  ${won(order.total)}원\n`);
  size(c, SIZE_NORMAL);
  if (order.cash) text(c, '* 현금결제 예정\n');
  if (order.coupon) text(c, '* 쿠폰 사용 예정\n');

  cut(c);
  return Buffer.concat(c);
}

function buildJobs(order) {
  const mode = order.mode || 'both';
  if (mode === 'ticket') return [buildOrderTicket(order)];
  if (mode === 'receipt') return [buildCustomerReceipt(order)];
  return [buildOrderTicket(order), buildCustomerReceipt(order)];
}

function sendToPrinter(buffer) {
  // 개발 확인용: RODEM_PRINT_DIR 가 있으면 프린터 대신 그 폴더에 .prn 파일로 저장
  if (process.env.RODEM_PRINT_DIR) {
    const f = path.join(process.env.RODEM_PRINT_DIR, `ticket_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.prn`);
    return fs.promises.writeFile(f, buffer);
  }
  return new Promise((resolve, reject) => {
    const tmp = path.join(os.tmpdir(), `rodem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.prn`);
    fs.writeFile(tmp, buffer, (err) => {
      if (err) return reject(err);
      const cmd = `copy /b "${tmp}" "\\\\localhost\\${PRINTER_SHARE_NAME}"`;
      exec(cmd, { windowsHide: true, timeout: 20000 }, (e) => {
        fs.unlink(tmp, () => {});
        if (e) return reject(new Error('프린터(' + PRINTER_SHARE_NAME + ')로 보내지 못했어요'));
        resolve();
      });
    });
  });
}

// 한 번에 하나씩 순서대로 (자동출력·재출력이 겹쳐도 종이가 섞이지 않게)
let queue = Promise.resolve();
function print(order) {
  if (!order || typeof order !== 'object') return Promise.reject(new Error('주문 정보가 없어요'));
  const jobs = buildJobs(order);
  const run = queue.then(async () => { for (const b of jobs) await sendToPrinter(b); return { success: true }; });
  queue = run.catch(() => {});
  return run;
}

module.exports = { print, buildJobs, buildOrderTicket, buildCustomerReceipt, PRINTER_SHARE_NAME };
