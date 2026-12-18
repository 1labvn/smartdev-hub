const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('smartdev', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  showNotification: (title, body) => ipcRenderer.invoke('show-notification', { title, body }),
  getVersion: () => ipcRenderer.invoke('get-version'),
});
