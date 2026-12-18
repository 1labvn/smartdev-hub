const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  showNotification: (title, body, type) => ipcRenderer.invoke('show-notification', { title, body, type }),
  getVersion: () => ipcRenderer.invoke('get-version'),
  getPlatform: () => ipcRenderer.invoke('get-platform'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  updateConnectionStatus: (connected) => ipcRenderer.send('update-connection-status', connected),
  updateProjects: (projects) => ipcRenderer.send('update-projects', projects),
  openPreferences: () => ipcRenderer.send('open-preferences'),
  navigatePage: (page) => ipcRenderer.send('navigate-page', page),

  onNavigate: (callback) => ipcRenderer.on('navigate', (_event, page) => callback(page)),
  onAction: (callback) => ipcRenderer.on('action', (_event, action) => callback(action)),
  onProjectAction: (callback) => ipcRenderer.on('project-action', (_event, data) => callback(data)),
  onConfigLoaded: (callback) => ipcRenderer.on('config-loaded', (_event, config) => callback(config)),
  onConfigUpdated: (callback) => ipcRenderer.on('config-updated', (_event, config) => callback(config)),

  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});
