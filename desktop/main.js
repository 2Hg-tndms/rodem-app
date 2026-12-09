// RODEM 관리자 앱 (Electron)
// 창은 서버의 관리자 화면을 그대로 엶 → 화면 수정은 앱을 다시 설치하지 않아도 바로 반영됨.
const { app, BrowserWindow, ipcMain, shell, dialog, powerSaveBlocker, Menu } = require('electron');
const os = require('os');
const path = require('path');
const printer = require('./printer');
const backup = require('./backup');
const updater = require('./updater');

const ADMIN_URL = process.env.RODEM_URL || 'https://rodem-app.vercel.app/admin/';
const ORIGIN = new URL(ADMIN_URL).origin;

// 부팅 ID: 컴퓨터를 켠 시각(분 단위). 껐다 켜면 바뀌어서 다시 로그인하게 됨.
const BOOT_ID = String(Math.round((Date.now() - os.uptime() * 1000) / 60000));

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;

function offlinePage(reason) {
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>RODEM</title>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#f3ece2;font-family:'Malgun Gothic',sans-serif;color:#3b2a1e">
<div style="text-align:center"><div style="font-size:40px;font-weight:800;letter-spacing:4px">RODEM</div>
<p style="font-size:20px;margin:24px 0 8px">서버에 연결하지 못했어요</p>
<p style="font-size:15px;color:#7a6656;margin:0 0 28px">인터넷 연결을 확인해 주세요 (${reason})</p>
<button onclick="location.href='${ADMIN_URL}'" style="font-size:18px;padding:14px 40px;border:0;border-radius:12px;background:#3b2a1e;color:#fff;cursor:pointer;box-shadow:0 4px 10px rgba(0,0,0,.35)">다시 시도</button>
<p style="font-size:13px;color:#a08c7a;margin-top:18px">10초 뒤 자동으로 다시 시도해요</p></div>
<script>setTimeout(function(){location.href='${ADMIN_URL}'},10000)</script></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600,
    show: false, title: 'RODEM', backgroundColor: '#f3ece2', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, // 창을 내려놔도 4초 확인·자동출력이 멈추지 않게
      spellcheck: false
    }
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL(ADMIN_URL);

  // 서버 연결 실패 → 안내 화면
  win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (isMain && code !== -3) win.loadURL(offlinePage(desc || code));
  });

  // 내려받기 (사용 설명서 PDF 등): 묻지 않고 '다운로드' 폴더에 저장한 뒤 바로 열기
  win.webContents.session.on('will-download', (e, item) => {
    let name = item.getFilename() || '';
    if (item.getMimeType() === 'application/pdf' && !/\.pdf$/i.test(name)) name = 'RODEM 사용설명서.pdf';
    name = name.replace(/[\\/:*?"<>|]/g, '_') || 'download';
    const dir = app.getPath('downloads'), ext = path.extname(name), base = name.slice(0, name.length - ext.length);
    let file = path.join(dir, name);
    for (let i = 1; require('fs').existsSync(file) && i < 100; i++) file = path.join(dir, base + ' (' + i + ')' + ext);
    item.setSavePath(file);
    item.once('done', (ev, state) => { if (state === 'completed') shell.openPath(file); });
  });

  // 다른 사이트 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('data:')) return;
    try { if (new URL(url).origin !== ORIGIN) { e.preventDefault(); shell.openExternal(url); } } catch (_) { e.preventDefault(); }
  });

  // 편집 중 저장 안 하고 닫을 때 (화면의 beforeunload 경고)
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', title: 'RODEM', message: '저장하지 않은 변경 내용이 있어요.',
      detail: '저장하지 않고 나갈까요?', buttons: ['나가기', '취소'], defaultId: 1, cancelId: 1, noLink: true
    });
    if (r === 0) e.preventDefault();
  });

  // 단축키: F5/Ctrl+R 새로고침, Ctrl +/-/0 확대·축소, Ctrl+Shift+I 개발자 도구, F11 전체화면
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const wc = win.webContents, k = input.key.toLowerCase(), ctrl = input.control || input.meta;
    if (k === 'f5' || (ctrl && k === 'r')) { e.preventDefault(); wc.reload(); }
    else if (k === 'f11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (ctrl && input.shift && k === 'i') { e.preventDefault(); wc.toggleDevTools(); }
    else if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() + 0.5); }
    else if (ctrl && k === '-') { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() - 0.5); }
    else if (ctrl && k === '0') { e.preventDefault(); wc.setZoomLevel(0); }
  });

  win.on('closed', () => { win = null; });
}

// 화면 → 앱 (preload 에서 호출)
ipcMain.on('rodem:boot-id', (e) => { e.returnValue = BOOT_ID; });
ipcMain.on('rodem:version', (e) => { e.returnValue = app.getVersion(); });
function fromAdmin(e) {
  let ok = false;
  try { ok = new URL(e.senderFrame.url).origin === ORIGIN; } catch (_) {}
  if (!ok) throw new Error('허용되지 않은 화면');
}
ipcMain.handle('rodem:print', (e, payload) => { fromAdmin(e); return printer.print(payload); });
ipcMain.handle('rodem:print-jobs', (e, jobs) => { fromAdmin(e); return printer.printJobs(jobs); });
ipcMain.handle('rodem:printer-status', (e) => { fromAdmin(e); return printer.status(); });
ipcMain.handle('rodem:printer-select', (e, name) => { fromAdmin(e); return printer.select(typeof name === 'string' ? name : null); });
ipcMain.handle('rodem:printer-test', (e) => { fromAdmin(e); return printer.testPrint(); });
ipcMain.handle('rodem:backup-save', (e, data) => { fromAdmin(e); return backup.save(data); });
ipcMain.handle('rodem:backup-info', (e) => { fromAdmin(e); return backup.info(); });
ipcMain.handle('rodem:backup-open', async (e) => { fromAdmin(e); backup.info(); const err = await shell.openPath(backup.info().dir); if (err) throw new Error(err); return true; });
ipcMain.handle('rodem:update-status', (e) => { fromAdmin(e); return updater.getStatus(); });
ipcMain.handle('rodem:update-check', (e) => { fromAdmin(e); return updater.check(); });
ipcMain.handle('rodem:update-install', (e) => { fromAdmin(e); return updater.install(false); });
ipcMain.handle('rodem:open-driver-page', (e) => { fromAdmin(e); return shell.openExternal(printer.SEWOO_DRIVER_PAGE); });

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  printer.useSettingsFile(path.join(app.getPath('userData'), 'printer.json'));
  printer.useDllPath(path.join(app.getPath('userData'), 'RodemRaw-1.dll'));
  backup.useDir(path.join(app.getPath('userData'), 'backup'));
  powerSaveBlocker.start('prevent-app-suspension'); // 운영 중 앱이 잠들지 않게 (화면 꺼짐은 허용)
  createWindow();
  updater.onStatus((st) => { if (win && !win.isDestroyed()) win.webContents.send('rodem:update-status', st); });
  updater.start();
});

app.on('window-all-closed', () => app.quit());
