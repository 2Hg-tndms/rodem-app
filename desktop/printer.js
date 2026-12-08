// RODEM 관리자 앱 — 영수증 출력 (기존 print-server/server.js 이식)
// 화면에서 window.rodemNative.print(payload) → 여기서 ESC/POS 로 만들어 설치된 프린터로 바로(RAW) 보냄.
// payload 형식은 기존 프린트 서버 /print 와 같음:
//   { mode: 'ticket'|'receipt'|'both', orderNumber, bell, name, items:[{name, quantity, price, options}], total, cash, coupon }
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const iconv = require('iconv-lite');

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

/* =====================================================
 * Windows 프린터 찾기 · 드라이버 확인 · RAW 출력
 * - 공유 설정 없이, 설치된 프린터에 영수증 명령을 그대로(RAW) 보냄
 * - PowerShell 로 Windows 에 물어봄 (관리자 권한 필요 없음)
 * ===================================================== */
const SEWOO_DRIVER_PAGE = 'https://www.miniprinter.com';
const SEWOO_NAME = /sewoo|slk|lk-t|thermal receipt/i;
const SEWOO_FILE = /lknew4|sewoo|slk/i;   // 세우테크 드라이버 파일 이름 (LKNEW4.GPD 등)
const SEWOO_MONITOR = /swpos/i;           // 세우테크 전용 USB 포트 (SWPOS Port Monitor)

function runPS(script, env, timeout) {
  return new Promise((resolve, reject) => {
    const full = "$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + script;
    const enc = Buffer.from(full, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { windowsHide: true, timeout: timeout || 30000, env: Object.assign({}, process.env, env || {}), maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(String(stderr || err.message).trim().split('\n')[0] || 'PowerShell 실패'));
        resolve(String(stdout).trim());
      });
  });
}

const PS_STATUS = `
$ErrorActionPreference='SilentlyContinue'
$sp = [string](Get-Service -Name Spooler).Status
$p = @(Get-Printer | ForEach-Object { [pscustomobject]@{ name=$_.Name; driver=$_.DriverName; port=$_.PortName; status=[string]$_.PrinterStatus; shared=[bool]$_.Shared; share=$_.ShareName } })
$d = @(Get-PrinterDriver | ForEach-Object { [pscustomobject]@{ name=$_.Name; files=(@($_.DataFile,$_.DriverPath,$_.ConfigFile) -join ' ') } })
$m = @(Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Monitors' | ForEach-Object { $_.PSChildName })
[pscustomobject]@{ spooler=$sp; printers=$p; drivers=$d; monitors=$m } | ConvertTo-Json -Depth 4 -Compress
`;

/** Windows 에서 받은 정보로 상태 정리 (테스트하기 쉽게 따로 분리) */
function analyze(raw, selected) {
  const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const printers = arr(raw.printers).filter((p) => p && p.name);
  const drivers = arr(raw.drivers).filter(Boolean);
  const monitors = arr(raw.monitors).map(String);
  const sewooDrivers = new Set(drivers.filter((d) => SEWOO_NAME.test(d.name || '') || SEWOO_FILE.test(d.files || '')).map((d) => d.name));
  const monitor = monitors.some((m) => SEWOO_MONITOR.test(m));
  const list = printers.map((p) => {
    const sewoo = sewooDrivers.has(p.driver) || SEWOO_NAME.test(p.name) || /^usbpos/i.test(p.port || '');
    let score = 0;
    if (sewoo) score += 10;
    if (/^usb/i.test(p.port || '')) score += 3;          // USB001 · USBPOS0
    if (/offline|error/i.test(p.status || '')) score -= 1;
    return { name: p.name, driver: p.driver || '', port: p.port || '', status: p.status || '', sewoo, score };
  });
  const candidates = list.filter((p) => p.sewoo).sort((a, b) => b.score - a.score);
  const chosen = (selected && list.find((p) => p.name === selected)) || candidates[0] || null;
  const driverInstalled = monitor || sewooDrivers.size > 0;
  let state = 'ready';
  if (!/running/i.test(raw.spooler || 'Running')) state = 'spooler';
  else if (!chosen) state = driverInstalled ? 'no-printer' : 'no-driver';
  return {
    ok: state === 'ready', state, driverInstalled, monitor,
    printer: chosen ? chosen.name : null, port: chosen ? chosen.port : null, printerStatus: chosen ? chosen.status : null,
    manual: !!(selected && chosen && chosen.name === selected),
    printers: list.map(({ score, ...p }) => p),
    driverPage: SEWOO_DRIVER_PAGE
  };
}

let settings = { printer: null };
let settingsFile = null;
function useSettingsFile(file) {
  settingsFile = file;
  try { settings = Object.assign(settings, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) {}
}
function saveSettings() { if (settingsFile) try { fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); } catch (e) {} }

let lastStatus = null;
async function status() {
  if (process.env.RODEM_FAKE_PRINTERS) {   // 개발 확인용: 가짜 Windows 프린터 정보(JSON 파일)로 화면 확인
    lastStatus = analyze(JSON.parse(fs.readFileSync(process.env.RODEM_FAKE_PRINTERS, 'utf8')), settings.printer);
    return lastStatus;
  }
  if (process.env.RODEM_PRINT_DIR) {   // 개발 확인용
    lastStatus = { ok: true, state: 'ready', driverInstalled: true, monitor: false, printer: '파일로 저장 (' + process.env.RODEM_PRINT_DIR + ')', port: 'FILE', printerStatus: 'Normal', manual: false, printers: [], driverPage: SEWOO_DRIVER_PAGE, dev: true };
    return lastStatus;
  }
  if (process.platform !== 'win32') return { ok: false, state: 'unsupported', printers: [], driverPage: SEWOO_DRIVER_PAGE };
  const out = await runPS(PS_STATUS);
  lastStatus = analyze(JSON.parse(out || '{}'), settings.printer);
  return lastStatus;
}
async function select(name) {
  settings.printer = name || null; saveSettings();
  return status();
}

// RAW 출력 도우미 (winspool). 한 번 컴파일한 DLL 은 저장해 두고 다시 씀
const RAW_CS = `
using System; using System.Runtime.InteropServices;
public static class RodemRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static void Send(string printer, string doc, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("OpenPrinter " + Marshal.GetLastWin32Error());
    try {
      DOCINFO di = new DOCINFO(); di.pDocName = doc; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) throw new Exception("StartDocPrinter " + Marshal.GetLastWin32Error());
      try {
        StartPagePrinter(h);
        int w; if (!WritePrinter(h, data, data.Length, out w) || w != data.Length) throw new Exception("WritePrinter " + Marshal.GetLastWin32Error());
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}`;
const PS_PRINT = `
$ErrorActionPreference='Stop'
$dll = $env:RODEM_DLL
if ($dll -and (Test-Path $dll)) { Add-Type -Path $dll }
elseif ($dll) { Add-Type -TypeDefinition $env:RODEM_CS -OutputAssembly $dll; Add-Type -Path $dll }
else { Add-Type -TypeDefinition $env:RODEM_CS }
foreach ($f in ($env:RODEM_FILES -split '\\|')) { [RodemRaw]::Send($env:RODEM_PRINTER, 'RODEM', [IO.File]::ReadAllBytes($f)) }
'OK'
`;
let dllPath = null;
function useDllPath(p) { dllPath = p; }

async function sendRaw(printerName, buffers) {
  if (process.env.RODEM_PRINT_DIR) {   // 개발 확인용: 프린터 대신 파일로
    for (const b of buffers) {
      const f = path.join(process.env.RODEM_PRINT_DIR, `ticket_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.prn`);
      await fs.promises.writeFile(f, b);
    }
    return;
  }
  if (process.platform !== 'win32') throw new Error('Windows 에서만 출력할 수 있어요');
  const files = buffers.map((b, i) => {
    const f = path.join(os.tmpdir(), `rodem_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}.prn`);
    fs.writeFileSync(f, b); return f;
  });
  try {
    await runPS(PS_PRINT, { RODEM_PRINTER: printerName, RODEM_FILES: files.join('|'), RODEM_CS: RAW_CS, RODEM_DLL: dllPath || '' }, 60000);
  } catch (e) {
    if (dllPath) try { fs.unlinkSync(dllPath); } catch (_) {}   // 다음엔 새로 만들기
    throw new Error('프린터(' + printerName + ')로 보내지 못했어요: ' + e.message);
  } finally {
    files.forEach((f) => fs.unlink(f, () => {}));
  }
}

async function targetPrinter() {
  let st = lastStatus;
  if (!st || !st.ok) st = await status();
  if (!st.ok) {
    if (st.state === 'no-driver') throw new Error('프린터 드라이버가 설치되지 않았어요');
    if (st.state === 'no-printer') throw new Error('연결된 SEWOO 프린터를 찾지 못했어요');
    if (st.state === 'spooler') throw new Error('Windows 인쇄 기능(Print Spooler)이 꺼져 있어요');
    throw new Error('출력할 수 없어요');
  }
  return st.printer;
}

// 한 번에 하나씩 순서대로 (자동출력·재출력이 겹쳐도 종이가 섞이지 않게)
let queue = Promise.resolve();
function enqueue(fn) { const run = queue.then(fn); queue = run.catch(() => {}); return run; }

function print(order) {
  if (!order || typeof order !== 'object') return Promise.reject(new Error('주문 정보가 없어요'));
  const jobs = buildJobs(order);
  return enqueue(async () => {
    const name = await targetPrinter();
    try { await sendRaw(name, jobs); }
    catch (e) { lastStatus = null; throw e; }   // 다음 출력 때 프린터를 다시 찾음
    return { success: true, printer: name };
  });
}

/* ---------- 화면에서 만든 출력 명령(ops) → ESC/POS (v1.2.0~) ----------
 * ops = [['init'], ['align', n], ['size', n], ['text', s], ['cut', 줄수]] — shared/receipt.js 가 만듦 */
const OK_SIZES = new Set([0x00, 0x01, 0x10, 0x11, 0x22]);
function encodeOps(ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 3000) throw new Error('출력 내용이 올바르지 않아요');
  const c = [];
  let textLen = 0;
  for (const op of ops) {
    if (!Array.isArray(op)) throw new Error('출력 내용이 올바르지 않아요');
    const [a, v] = op;
    if (a === 'init') init(c);
    else if (a === 'align') { if (![0, 1, 2].includes(v)) throw new Error('정렬 값이 이상해요'); align(c, v); }
    else if (a === 'size') { if (!OK_SIZES.has(v)) throw new Error('글자 크기 값이 이상해요'); size(c, v); }
    else if (a === 'text') {
      if (typeof v !== 'string') throw new Error('글자가 이상해요');
      textLen += v.length; if (textLen > 20000) throw new Error('출력 내용이 너무 길어요');
      text(c, v.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ''));   // 줄바꿈 말고 제어 문자는 빼기
    }
    else if (a === 'cut') {
      const n = Number.isInteger(v) ? Math.max(0, Math.min(10, v)) : 3;
      c.push(iconv.encode('\n'.repeat(n), 'euc-kr')); c.push(Buffer.from([GS, 0x56, 0x00]));
    }
    else throw new Error('모르는 출력 명령: ' + a);
  }
  return Buffer.concat(c);
}
function printJobs(jobs) {
  if (!Array.isArray(jobs) || !jobs.length || jobs.length > 4) return Promise.reject(new Error('출력 내용이 없어요'));
  let bufs;
  try { bufs = jobs.map(encodeOps); } catch (e) { return Promise.reject(e); }
  return enqueue(async () => {
    const name = await targetPrinter();
    try { await sendRaw(name, bufs); }
    catch (e) { lastStatus = null; throw e; }
    return { success: true, printer: name };
  });
}

function buildTestPage() {
  const c = [];
  init(c);
  align(c, 1);
  size(c, SIZE_DWDH); text(c, 'RODEM\n');
  size(c, SIZE_NORMAL); text(c, '프린터 연결 테스트\n'); text(c, LINE);
  align(c, 0);
  text(c, `시간  ${nowStr()}\n`);
  text(c, '한글 English 1234567890\n');
  size(c, SIZE_DH); text(c, '세로 2배 글씨\n');
  size(c, SIZE_DWDH); text(c, '2배 글씨\n');
  size(c, SIZE_NORMAL); text(c, LINE);
  align(c, 1); text(c, '이 종이가 나오면 정상이에요\n');
  cut(c);
  return Buffer.concat(c);
}
function testPrint() {
  return enqueue(async () => { const name = await targetPrinter(); await sendRaw(name, [buildTestPage()]); return { success: true, printer: name }; });
}

module.exports = { print, printJobs, encodeOps, testPrint, status, select, analyze, useSettingsFile, useDllPath, buildJobs, buildOrderTicket, buildCustomerReceipt, buildTestPage, SEWOO_DRIVER_PAGE };
