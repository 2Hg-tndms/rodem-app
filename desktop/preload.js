// 관리자 화면에 window.rodemNative 제공 (shared/rodem.js · admin.js 가 사용)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rodemNative', {
  app: 'RODEM',
  version: ipcRenderer.sendSync('rodem:version'),
  bootId: ipcRenderer.sendSync('rodem:boot-id'),
  print: (payload) => ipcRenderer.invoke('rodem:print', payload),          // v1.0~ 고정 레이아웃
  printJobs: (jobs) => ipcRenderer.invoke('rodem:print-jobs', jobs),      // v1.2~ 화면에서 만든 레이아웃(ops 목록)
  printer: {
    status: () => ipcRenderer.invoke('rodem:printer-status'),   // 드라이버·프린터 확인
    select: (name) => ipcRenderer.invoke('rodem:printer-select', name || null), // null = 자동 선택
    test: () => ipcRenderer.invoke('rodem:printer-test')        // 테스트 출력
  },
  backup: {                                                       // v1.3~ 매출 백업 (앱 내부 사본)
    save: (data) => ipcRenderer.invoke('rodem:backup-save', data),
    info: () => ipcRenderer.invoke('rodem:backup-info'),
    openFolder: () => ipcRenderer.invoke('rodem:backup-open')
  },
  openDriverPage: () => ipcRenderer.invoke('rodem:open-driver-page')
});
