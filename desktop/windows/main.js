const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell,
        Notification, globalShortcut, dialog, nativeTheme } = require('electron');
const path = require('path');
const Store = require('electron-store');

const store = new Store({
  defaults: {
    serverUrl: 'http://192.168.68.103:8420',
    apiToken: '',
    minimizeToTray: true,
    autoStart: false,
    startMinimized: false,
    language: 'vi',
    theme: 'dark',
    windowBounds: { width: 1400, height: 900, x: undefined, y: undefined },
    shortcuts: {
      dashboard: 'Ctrl+1',
      projects: 'Ctrl+2',
      logs: 'Ctrl+3',
      aiChat: 'Ctrl+4',
      claudeCode: 'Ctrl+5',
      githubSync: 'Ctrl+6',
      settings: 'Ctrl+7',
      syncAll: 'Ctrl+Shift+S',
      preferences: 'Ctrl+,',
      devtools: 'F12',
      reload: 'Ctrl+R',
      quit: 'Ctrl+Q'
    }
  }
});

let mainWindow = null;
let preferencesWindow = null;
let tray = null;
let isQuitting = false;
let serverConnected = false;
let cachedProjects = [];

function getIconPath(name) {
  return path.join(__dirname, 'assets', name);
}

function getTrayIcon() {
  const iconPath = getIconPath('icon.png');
  try {
    return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  } catch {
    return nativeImage.createEmpty();
  }
}

function createMainWindow() {
  const bounds = store.get('windowBounds');

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 600,
    title: '1LAB SmartDev Hub',
    icon: getIconPath('icon.png'),
    backgroundColor: '#0f172a',
    show: false,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!store.get('startMinimized')) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  mainWindow.on('close', (e) => {
    if (!isQuitting && store.get('minimizeToTray')) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.send('config-loaded', {
      serverUrl: store.get('serverUrl'),
      apiToken: store.get('apiToken'),
      theme: store.get('theme')
    });
  });
}

let boundsTimer = null;
function saveBounds() {
  if (boundsTimer) clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const b = mainWindow.getBounds();
      store.set('windowBounds', { width: b.width, height: b.height, x: b.x, y: b.y });
    }
  }, 500);
}

function createTray() {
  tray = new Tray(getTrayIcon());
  tray.setToolTip('1LAB SmartDev Hub');
  updateTrayMenu();

  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });

  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function updateTrayMenu() {
  const projectsSubmenu = cachedProjects.length > 0
    ? cachedProjects.map(p => ({
        label: `${p.name} [${p.status}]`,
        icon: null,
        submenu: [
          { label: 'Start', click: () => sendProjectAction('start', p.name), enabled: p.status !== 'running' },
          { label: 'Stop', click: () => sendProjectAction('stop', p.name), enabled: p.status === 'running' },
          { label: 'Restart', click: () => sendProjectAction('restart', p.name) },
          { type: 'separator' },
          { label: 'Logs', click: () => sendProjectAction('logs', p.name) },
          { label: 'Sync', click: () => sendProjectAction('sync', p.name) }
        ]
      }))
    : [{ label: 'Không có dự án', enabled: false }];

  const template = [
    {
      label: `Server: ${serverConnected ? 'Kết nối' : 'Mất kết nối'}`,
      icon: null,
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Mở 1LAB SmartDev Hub',
      click: () => { mainWindow.show(); mainWindow.focus(); }
    },
    {
      label: 'Hiện Dashboard',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('navigate', 'dashboard');
      }
    },
    {
      label: 'Đồng bộ nhanh (Tất cả)',
      accelerator: 'Ctrl+Shift+S',
      click: () => mainWindow.webContents.send('action', 'syncAll')
    },
    { type: 'separator' },
    {
      label: 'Dự án',
      submenu: projectsSubmenu
    },
    {
      label: 'Nhật ký gần đây',
      submenu: [
        { label: 'Xem tất cả nhật ký', click: () => {
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('navigate', 'logs');
        }},
        { type: 'separator' },
        { label: 'Chưa có nhật ký', enabled: false }
      ]
    },
    { type: 'separator' },
    {
      label: 'Tùy chọn...',
      accelerator: 'Ctrl+,',
      click: () => openPreferences()
    },
    {
      label: 'Giới thiệu 1LAB...',
      click: () => showAbout()
    },
    { type: 'separator' },
    {
      label: 'Thoát',
      accelerator: 'Ctrl+Q',
      click: () => { isQuitting = true; app.quit(); }
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  tray.setContextMenu(menu);
}

function sendProjectAction(action, project) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('project-action', { action, project });
  }
}

function openPreferences() {
  if (preferencesWindow && !preferencesWindow.isDestroyed()) {
    preferencesWindow.focus();
    return;
  }

  preferencesWindow = new BrowserWindow({
    width: 600,
    height: 520,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'Tùy chọn - 1LAB SmartDev Hub',
    icon: getIconPath('icon.png'),
    backgroundColor: '#0f172a',
    parent: mainWindow,
    modal: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  preferencesWindow.setMenuBarVisibility(false);
  preferencesWindow.loadFile(path.join(__dirname, 'renderer', 'preferences.html'));

  preferencesWindow.once('ready-to-show', () => {
    preferencesWindow.show();
  });

  preferencesWindow.on('closed', () => {
    preferencesWindow = null;
  });
}

function showAbout() {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'Giới thiệu 1LAB SmartDev Hub',
    message: '1LAB SmartDev Hub',
    detail: `Phiên bản: ${app.getVersion()}\nQuản lý dự án từ xa & Nền tảng phát triển AI\n\nElectron: ${process.versions.electron}\nChrome: ${process.versions.chrome}\nNode.js: ${process.versions.node}\n\n© 2024 1LAB`,
    buttons: ['OK']
  });
}

function registerShortcuts() {
  const shortcuts = store.get('shortcuts');

  if (shortcuts.preferences) {
    globalShortcut.register(shortcuts.preferences, openPreferences);
  }
  if (shortcuts.quit) {
    globalShortcut.register(shortcuts.quit, () => { isQuitting = true; app.quit(); });
  }
  if (shortcuts.syncAll) {
    globalShortcut.register(shortcuts.syncAll, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('action', 'syncAll');
      }
    });
  }
}

function setupAutoStart() {
  const shouldAutoStart = store.get('autoStart');
  app.setLoginItemSettings({
    openAtLogin: shouldAutoStart,
    path: app.getPath('exe'),
    args: shouldAutoStart && store.get('startMinimized') ? ['--minimized'] : []
  });
}

// --- IPC Handlers ---

ipcMain.handle('get-config', () => ({
  serverUrl: store.get('serverUrl'),
  apiToken: store.get('apiToken'),
  theme: store.get('theme'),
  language: store.get('language'),
  minimizeToTray: store.get('minimizeToTray'),
  autoStart: store.get('autoStart'),
  startMinimized: store.get('startMinimized'),
  shortcuts: store.get('shortcuts')
}));

ipcMain.handle('save-config', (_event, config) => {
  if (config.serverUrl !== undefined) store.set('serverUrl', config.serverUrl);
  if (config.apiToken !== undefined) store.set('apiToken', config.apiToken);
  if (config.theme !== undefined) store.set('theme', config.theme);
  if (config.language !== undefined) store.set('language', config.language);
  if (config.minimizeToTray !== undefined) store.set('minimizeToTray', config.minimizeToTray);
  if (config.autoStart !== undefined) {
    store.set('autoStart', config.autoStart);
    setupAutoStart();
  }
  if (config.startMinimized !== undefined) store.set('startMinimized', config.startMinimized);
  if (config.shortcuts !== undefined) {
    store.set('shortcuts', config.shortcuts);
    globalShortcut.unregisterAll();
    registerShortcuts();
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('config-updated', {
      serverUrl: store.get('serverUrl'),
      apiToken: store.get('apiToken'),
      theme: store.get('theme')
    });
  }

  return { success: true };
});

ipcMain.handle('show-notification', (_event, { title, body, type }) => {
  if (Notification.isSupported()) {
    const notif = new Notification({
      title: title || '1LAB SmartDev Hub',
      body: body || '',
      icon: getIconPath('icon.png'),
      silent: false
    });
    notif.on('click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notif.show();
  }
});

ipcMain.handle('get-version', () => app.getVersion());

ipcMain.handle('get-platform', () => ({
  platform: process.platform,
  arch: process.arch,
  electronVersion: process.versions.electron,
  chromeVersion: process.versions.chrome,
  nodeVersion: process.versions.node
}));

ipcMain.on('update-connection-status', (_event, connected) => {
  serverConnected = connected;
  updateTrayMenu();
});

ipcMain.on('update-projects', (_event, projects) => {
  cachedProjects = projects || [];
  updateTrayMenu();
});

ipcMain.on('open-preferences', () => openPreferences());

ipcMain.on('navigate-page', (_event, page) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('navigate', page);
  }
});

ipcMain.handle('open-external', (_event, url) => {
  shell.openExternal(url);
});

// --- App Menu ---

function createAppMenu() {
  const template = [
    {
      label: 'Tệp',
      submenu: [
        { label: 'Tùy chọn...', accelerator: 'Ctrl+,', click: () => openPreferences() },
        { type: 'separator' },
        { label: 'Thoát', accelerator: 'Ctrl+Q', click: () => { isQuitting = true; app.quit(); } }
      ]
    },
    {
      label: 'Chỉnh sửa',
      submenu: [
        { role: 'undo', label: 'Hoàn tác' },
        { role: 'redo', label: 'Làm lại' },
        { type: 'separator' },
        { role: 'cut', label: 'Cắt' },
        { role: 'copy', label: 'Sao chép' },
        { role: 'paste', label: 'Dán' },
        { role: 'selectAll', label: 'Chọn tất cả' }
      ]
    },
    {
      label: 'Xem',
      submenu: [
        {
          label: 'Dashboard', accelerator: 'Ctrl+1',
          click: () => mainWindow.webContents.send('navigate', 'dashboard')
        },
        {
          label: 'Dự án', accelerator: 'Ctrl+2',
          click: () => mainWindow.webContents.send('navigate', 'projects')
        },
        {
          label: 'Nhật ký & Terminal', accelerator: 'Ctrl+3',
          click: () => mainWindow.webContents.send('navigate', 'logs')
        },
        {
          label: 'Trò chuyện AI', accelerator: 'Ctrl+4',
          click: () => mainWindow.webContents.send('navigate', 'ai')
        },
        {
          label: 'Claude Code', accelerator: 'Ctrl+5',
          click: () => mainWindow.webContents.send('navigate', 'claude')
        },
        {
          label: 'Đồng bộ GitHub', accelerator: 'Ctrl+6',
          click: () => mainWindow.webContents.send('navigate', 'github')
        },
        {
          label: 'Cài đặt', accelerator: 'Ctrl+7',
          click: () => mainWindow.webContents.send('navigate', 'settings')
        },
        { type: 'separator' },
        { role: 'reload', label: 'Tải lại', accelerator: 'Ctrl+R' },
        { role: 'toggleDevTools', label: 'Công cụ phát triển', accelerator: 'F12' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Kích thước thực' },
        { role: 'zoomIn', label: 'Phóng to' },
        { role: 'zoomOut', label: 'Thu nhỏ' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' }
      ]
    },
    {
      label: 'Hành động',
      submenu: [
        {
          label: 'Đồng bộ tất cả', accelerator: 'Ctrl+Shift+S',
          click: () => mainWindow.webContents.send('action', 'syncAll')
        },
        { type: 'separator' },
        {
          label: 'Mở Terminal', accelerator: 'Ctrl+T',
          click: () => {
            mainWindow.webContents.send('navigate', 'logs');
            mainWindow.webContents.send('action', 'openTerminal');
          }
        },
        {
          label: 'Trò chuyện AI', accelerator: 'Ctrl+Shift+A',
          click: () => mainWindow.webContents.send('navigate', 'ai')
        }
      ]
    },
    {
      label: 'Cửa sổ',
      submenu: [
        { role: 'minimize', label: 'Thu nhỏ' },
        { role: 'close', label: 'Đóng' }
      ]
    },
    {
      label: 'Trợ giúp',
      submenu: [
        {
          label: 'Giới thiệu 1LAB SmartDev Hub',
          click: () => showAbout()
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// --- App Lifecycle ---

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createAppMenu();
    createMainWindow();
    createTray();
    registerShortcuts();
    setupAutoStart();
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  } else if (mainWindow) {
    mainWindow.show();
  }
});
