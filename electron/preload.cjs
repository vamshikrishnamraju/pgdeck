const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pgdeckDesktop', {
  isElectron: true,
  getAppInfo: () => ipcRenderer.invoke('pgdeck:app-info'),
  onMenuAction: (callback) => {
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('pgdeck:menu-action', listener);
    return () => ipcRenderer.removeListener('pgdeck:menu-action', listener);
  },
});
