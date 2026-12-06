// 관리자 화면에 window.rodemNative 제공 (shared/rodem.js 가 사용)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rodemNative', {
  app: 'RODEM',
  version: ipcRenderer.sendSync('rodem:version'),
  bootId: ipcRenderer.sendSync('rodem:boot-id'),
  print: (payload) => ipcRenderer.invoke('rodem:print', payload)
});
