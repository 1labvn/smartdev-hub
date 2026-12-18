const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('smartdev', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  getVersion: () => ipcRenderer.invoke('get-version'),
  showNotification: (title, body, type) => ipcRenderer.invoke('show-notification', { title, body, type }),
  openPreferences: () => ipcRenderer.invoke('open-preferences'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),

  updateServerStatus: (connected) => ipcRenderer.send('server-status', connected),
  updateProjects: (projects) => ipcRenderer.send('update-projects', projects),
  updateActivity: (activities) => ipcRenderer.send('update-activity', activities),

  onNavigate: (callback) => ipcRenderer.on('navigate', (_, page) => callback(page)),
  onSyncAll: (callback) => ipcRenderer.on('sync-all', () => callback()),
  onRefresh: (callback) => ipcRenderer.on('refresh', () => callback()),
  onAddProject: (callback) => ipcRenderer.on('add-project', () => callback()),
  onProjectAction: (callback) => ipcRenderer.on('project-action', (_, data) => callback(data)),
  onViewLogs: (callback) => ipcRenderer.on('view-logs', (_, project) => callback(project)),

  platform: process.platform,
});
