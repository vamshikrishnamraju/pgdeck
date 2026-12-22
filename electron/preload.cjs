const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pgdeckDesktop', {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getAppInfo: () => ipcRenderer.invoke('pgdeck:app-info'),
});
