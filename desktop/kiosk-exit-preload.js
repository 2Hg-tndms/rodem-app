const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kioskExit', {
  info: () => ipcRenderer.invoke('kiosk:exit-info'),
  run: (pw, action) => ipcRenderer.invoke('kiosk:exit', pw, action),
  close: () => ipcRenderer.send('kiosk:exit-close')
});
