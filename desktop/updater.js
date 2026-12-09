// RODEM Windows 앱 자동 업데이트 (8단계) — 관리자 앱·PC 키오스크 공용
// - GitHub Releases 의 고정 릴리스(admin-latest / kioskpc-latest)에 올라간 latest.yml 을 보고 새 버전을 받음
//   (주소는 빌드 설정의 publish.url → 앱 안의 app-update.yml)
// - 켜고 15초 뒤, 그다음 4시간마다 확인. 새 버전은 뒤에서 받아 두고, 앱을 끌 때 또는 install() 때 설치
const { app } = require('electron');

let autoUpdater = null;
let status = { state: 'idle', version: null, percent: 0, error: null, current: app.getVersion() };
const listeners = new Set();

function set(patch) {
  status = Object.assign({}, status, patch);
  listeners.forEach((fn) => { try { fn(status); } catch (e) {} });
}

function start() {
  // 개발 확인용: RODEM_FAKE_UPDATE=1.9.9 → '새 버전 준비됨' 상태 흉내
  if (process.env.RODEM_FAKE_UPDATE) { setTimeout(() => set({ state: 'ready', version: process.env.RODEM_FAKE_UPDATE, percent: 100 }), 3000); return; }
  if (!app.isPackaged || process.env.RODEM_NO_UPDATE) { set({ state: 'off' }); return; }
  try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { set({ state: 'off', error: String(e.message || e) }); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: null }));
  autoUpdater.on('update-available', (i) => set({ state: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => set({ state: 'none', version: null }));
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (i) => set({ state: 'ready', version: i.version, percent: 100 }));
  autoUpdater.on('error', (e) => set({ state: 'error', error: String((e && e.message) || e).split('\n')[0] }));
  const check = () => { autoUpdater.checkForUpdates().catch((e) => set({ state: 'error', error: String(e.message || e).split('\n')[0] })); };
  setTimeout(check, 15000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

/** 받아 둔 새 버전 설치 후 다시 실행 (silent: 설치 화면 없이) */
function install(silent) {
  if (process.env.RODEM_FAKE_UPDATE) { console.log('FAKE-INSTALL silent=' + !!silent); return true; }
  if (!autoUpdater || status.state !== 'ready') return false;
  setImmediate(() => autoUpdater.quitAndInstall(!!silent, true));
  return true;
}

function check() { if (autoUpdater) return autoUpdater.checkForUpdates().then(() => status).catch(() => status); return Promise.resolve(status); }
function getStatus() { return status; }
function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** 일요일 운영 시간(한국 시각 9:00~14:00)인지 — 이때는 저절로 다시 시작하지 않음 */
function inServiceHours(now) {
  const k = new Date((now || Date.now()) + 9 * 3600000);
  const h = k.getUTCHours();
  return k.getUTCDay() === 0 && h >= 9 && h < 14;
}

module.exports = { start, install, check, getStatus, onStatus, inServiceHours };
