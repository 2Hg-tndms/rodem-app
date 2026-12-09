// RODEM KIOSK (Windows PC) — 서버의 키오스크 화면을 전체 화면으로 띄움 (8단계)
// - 키오스크 모드(작업 표시줄 숨김), 화면 꺼짐·절전 방지, Alt+F4 등으로 닫히지 않음
// - 끄기: Ctrl + Shift + Q → 관리자 비밀번호(rodem) → 끄기 / 컴퓨터 켤 때 자동 실행 설정
// - 인터넷이 끊기면 안내 화면 → 10초마다 다시 시도
// - 자동 업데이트: 새 버전을 받아 두었다가, 일요일 운영 시간이 아니고 10분 동안 아무도 안 만지면 다시 시작하며 설치
const { app, BrowserWindow, ipcMain, powerSaveBlocker, powerMonitor, Menu, net, screen } = require('electron');
const path = require('path');
const crypto = require('crypto');
const updater = require('./updater');

const KIOSK_URL = process.env.RODEM_URL || 'https://rodem-app.vercel.app/kiosk/';
const ORIGIN = new URL(KIOSK_URL).origin;
// 서버에 연결이 안 될 때만 쓰는 비밀번호 확인값 (rodem 의 SHA-256)
const OFFLINE_HASH = '33adafbae4b843bdb723cf9c2f93e5bce9a82b34e6a73ac32bb280ab5ebc06ba';

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null, exitWin = null, allowQuit = false;

function offlinePage(reason) {
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>RODEM KIOSK</title>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#F3ECE2;font-family:'Malgun Gothic',sans-serif;color:#3b2a1e;user-select:none">
<div style="text-align:center"><div style="font-size:52px;font-weight:800;letter-spacing:8px">RODEM</div>
<p style="font-size:30px;margin:36px 0 10px;font-weight:700">잠시 연결이 끊겼어요</p>
<p style="font-size:20px;color:#7a6656;margin:0 0 34px">인터넷 연결을 확인해 주세요. 연결되면 자동으로 다시 열려요.</p>
<button onclick="location.href='${KIOSK_URL}'" style="font-size:22px;font-weight:700;padding:18px 56px;border:0;border-radius:999px;background:#D46A4F;color:#fff;box-shadow:0 4px 12px rgba(0,0,0,.3);cursor:pointer">다시 시도</button>
<p id="t" style="font-size:15px;color:#a08c7a;margin-top:20px">10초 뒤 자동으로 다시 시도해요</p></div>
<script>var n=10;setInterval(function(){n--;if(n<=0)location.href='${KIOSK_URL}';else document.getElementById('t').textContent=n+'초 뒤 자동으로 다시 시도해요'},1000);
window.addEventListener('online',function(){location.href='${KIOSK_URL}'});</script></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html) + '#' + encodeURIComponent(String(reason || ''));
}

function createWindow() {
  win = new BrowserWindow({
    kiosk: true, fullscreen: true, frame: false, show: false, title: 'RODEM KIOSK',
    backgroundColor: '#F3ECE2', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'kiosk-icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, spellcheck: false }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.setBounds(screen.getPrimaryDisplay().bounds); win.show(); });
  win.loadURL(KIOSK_URL);
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});   // 손가락으로 확대 막기

  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && code !== -3) win.loadURL(offlinePage(desc || code));
  });
  // 다른 사이트로 나가지 않게 (새 창도 막음)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('data:')) return;
    try { if (new URL(url).origin !== ORIGIN) e.preventDefault(); } catch (_) { e.preventDefault(); }
  });
  // 페이지가 멈추거나 꺼지면 다시 열기
  win.webContents.on('render-process-gone', () => { setTimeout(() => { if (win && !win.isDestroyed()) win.loadURL(KIOSK_URL); }, 2000); });
  win.on('unresponsive', () => { if (win && !win.isDestroyed()) win.webContents.reload(); });

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = input.key.toLowerCase(), ctrl = input.control || input.meta;
    if (ctrl && input.shift && k === 'q') { e.preventDefault(); openExit(); return; }
    if (k === 'f5') { e.preventDefault(); win.webContents.loadURL(KIOSK_URL); return; }
    // 손님이 누를 수 있는 단축키 막기: Alt+F4, Ctrl+W, Ctrl+R, F11, Esc(키오스크 해제), 확대/축소, 개발자 도구, 인쇄 등
    if ((input.alt && k === 'f4') || k === 'f11' || k === 'escape' || k === 'f12' ||
        (ctrl && ['w', 'r', 'p', 'n', 't', 'o', 's', 'f', 'u', '=', '+', '-', '0'].includes(k)) || (ctrl && input.shift && ['i', 'j', 'c'].includes(k))) {
      e.preventDefault();
    }
  });

  win.on('close', (e) => { if (!allowQuit) e.preventDefault(); });
  win.on('leave-full-screen', () => { if (!allowQuit) { win.setKiosk(true); } });
  win.on('blur', () => { if (!allowQuit && !exitWin) setTimeout(() => { if (win && !win.isDestroyed() && !exitWin) win.focus(); }, 300); });
  win.on('closed', () => { win = null; });
}

/* ---------- 끄기 창 (관리자 비밀번호) ---------- */
function openExit() {
  if (exitWin) { exitWin.focus(); return; }
  exitWin = new BrowserWindow({
    parent: win, modal: true, width: 460, height: 480, resizable: false, minimizable: false, maximizable: false,
    frame: false, alwaysOnTop: true, show: false, backgroundColor: '#F3ECE2',
    webPreferences: { preload: path.join(__dirname, 'kiosk-exit-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  exitWin.loadFile(path.join(__dirname, 'kiosk-exit.html'));
  exitWin.once('ready-to-show', () => exitWin.show());
  exitWin.on('closed', () => { exitWin = null; if (win && !win.isDestroyed()) win.focus(); });
  setTimeout(() => { if (exitWin && !exitWin.isDestroyed()) exitWin.close(); }, 60000);   // 1분 지나면 닫힘
}

async function checkPassword(pw) {
  pw = String(pw || '');
  if (!pw) return false;
  try {
    const r = await net.fetch(ORIGIN + '/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Password': pw }, body: JSON.stringify({ action: 'login' })
    });
    if (r.status === 200) return true;
    if (r.status === 401 || r.status === 403) return false;
  } catch (e) { /* 연결 안 됨 → 아래 */ }
  return crypto.createHash('sha256').update(pw).digest('hex') === OFFLINE_HASH;
}

ipcMain.handle('kiosk:exit-info', () => ({ version: app.getVersion(), autoStart: app.getLoginItemSettings().openAtLogin, update: updater.getStatus() }));
ipcMain.handle('kiosk:exit', async (e, pw, action) => {
  if (!exitWin || e.sender !== exitWin.webContents) return { ok: false };
  if (!(await checkPassword(pw))) return { ok: false, error: '비밀번호가 맞지 않아요' };
  if (action === 'quit') { allowQuit = true; app.quit(); return { ok: true }; }
  if (action === 'autostart-on' || action === 'autostart-off') {
    app.setLoginItemSettings({ openAtLogin: action === 'autostart-on' });
    return { ok: true, autoStart: app.getLoginItemSettings().openAtLogin };
  }
  if (action === 'reload') { if (exitWin) exitWin.close(); if (win) win.loadURL(KIOSK_URL); return { ok: true }; }
  if (action === 'update') { if (updater.install(true)) { allowQuit = true; return { ok: true }; } return { ok: false, error: '받아 둔 새 버전이 없어요' }; }
  return { ok: false };
});
ipcMain.on('kiosk:exit-close', (e) => { if (exitWin && e.sender === exitWin.webContents) exitWin.close(); });

app.on('second-instance', () => { if (win) win.focus(); });
app.on('before-quit', () => { allowQuit = true; });   // 업데이트 설치·윈도우 종료 때는 그대로 꺼짐
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  powerSaveBlocker.start('prevent-display-sleep');   // 화면 꺼짐·절전 방지
  // 처음 설치했을 때는 컴퓨터 켤 때 자동 실행을 켜 둠 (끄기 창에서 바꿀 수 있음)
  try {
    const fs = require('fs'), flag = path.join(app.getPath('userData'), 'autostart-set');
    if (!fs.existsSync(flag)) { app.setLoginItemSettings({ openAtLogin: true }); fs.writeFileSync(flag, '1'); }
  } catch (e) {}
  createWindow();
  updater.start();
  // 새 버전이 준비되면: 일요일 운영 시간이 아니고 10분 동안 아무 입력이 없을 때 설치하고 다시 시작
  setInterval(() => {
    if (updater.getStatus().state === 'ready' && !updater.inServiceHours() && powerMonitor.getSystemIdleTime() >= 600) {
      allowQuit = true; updater.install(true);
    }
  }, 60000);
});
