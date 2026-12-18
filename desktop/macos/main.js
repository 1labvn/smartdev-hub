const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, Notification, globalShortcut, nativeTheme, dialog } = require('electron');
const path = require('path');
const Store = require('electron-store');

const store = new Store({
  defaults: {
    serverUrl: 'http://192.168.68.103:8420',
    apiToken: '',
    minimizeToTray: true,
    alwaysOnTop: false,
    autoStart: false,
    startMinimized: false,
    language: 'vi',
    theme: 'dark',
    windowBounds: { width: 1400, height: 900, x: undefined, y: undefined },
    prefsWindowBounds: { width: 600, height: 520 },
  }
});

let mainWindow = null;
let prefsWindow = null;
let tray = null;
let isQuitting = false;
let serverConnected = false;

function createMainWindow() {
  const bounds = store.get('windowBounds');

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 600,
    title: '1LAB \u2013 SmartDev Hub',
    backgroundColor: '#0f172a',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    vibrancy: undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!store.get('startMinimized')) {
      mainWindow.show();
    }
  });

  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  mainWindow.on('close', (e) => {
    if (!isQuitting && store.get('minimizeToTray')) {
      e.preventDefault();
      mainWindow.hide();
      if (app.dock) app.dock.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (store.get('alwaysOnTop')) {
    mainWindow.setAlwaysOnTop(true);
  }
}

function saveBounds() {
  if (!mainWindow || mainWindow.isMinimized()) return;
  const bounds = mainWindow.getBounds();
  store.set('windowBounds', bounds);
}

function createPreferencesWindow() {
  if (prefsWindow && !prefsWindow.isDestroyed()) {
    prefsWindow.focus();
    return;
  }

  const prefsBounds = store.get('prefsWindowBounds');

  prefsWindow = new BrowserWindow({
    width: prefsBounds.width,
    height: prefsBounds.height,
    minWidth: 480,
    minHeight: 400,
    title: 'Preferences',
    backgroundColor: '#1e293b',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    minimizable: false,
    maximizable: false,
    resizable: true,
    show: false,
    parent: mainWindow,
    modal: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  prefsWindow.loadFile(path.join(__dirname, 'renderer', 'preferences.html'));

  prefsWindow.once('ready-to-show', () => {
    prefsWindow.show();
  });

  prefsWindow.on('closed', () => {
    prefsWindow = null;
  });
}

function buildAppMenu() {
  const template = [
    {
      label: '1LAB SmartDev Hub',
      submenu: [
        { label: 'V\u1EC1 1LAB SmartDev Hub', role: 'about' },
        { type: 'separator' },
        {
          label: 'T\u00F9y ch\u1ECDn...',
          accelerator: 'CmdOrCtrl+,',
          click: () => createPreferencesWindow(),
        },
        { type: 'separator' },
        { label: '\u1EA8n 1LAB SmartDev Hub', role: 'hide' },
        { label: '\u1EA8n c\u00E1c \u1EE9ng d\u1EE5ng kh\u00E1c', role: 'hideOthers' },
        { label: 'Hi\u1EC7n t\u1EA5t c\u1EA3', role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Tho\u00E1t 1LAB SmartDev Hub',
          accelerator: 'CmdOrCtrl+Q',
          click: () => { isQuitting = true; app.quit(); },
        },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: '\u0110\u1ED3ng b\u1ED9 t\u1EA5t c\u1EA3',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendToRenderer('sync-all'),
        },
        {
          label: 'Th\u00EAm d\u1EF1 \u00E1n',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendToRenderer('add-project'),
        },
        { type: 'separator' },
        { label: '\u0110\u00F3ng c\u1EEDa s\u1ED5', accelerator: 'CmdOrCtrl+W', role: 'close' },
      ],
    },
    {
      label: 'Ch\u1EC9nh s\u1EEDa',
      submenu: [
        { label: 'Ho\u00E0n t\u00E1c', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: 'L\u00E0m l\u1EA1i', accelerator: 'CmdOrCtrl+Shift+Z', role: 'redo' },
        { type: 'separator' },
        { label: 'C\u1EAFt', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: 'Sao ch\u00E9p', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: 'D\u00E1n', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: 'Ch\u1ECDn t\u1EA5t c\u1EA3', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
      ],
    },
    {
      label: 'Xem',
      submenu: [
        {
          label: 'Dashboard',
          accelerator: 'CmdOrCtrl+1',
          click: () => sendToRenderer('navigate', 'dashboard'),
        },
        {
          label: 'D\u1EF1 \u00E1n',
          accelerator: 'CmdOrCtrl+2',
          click: () => sendToRenderer('navigate', 'projects'),
        },
        {
          label: 'Nh\u1EADt k\u00FD & Terminal',
          accelerator: 'CmdOrCtrl+3',
          click: () => sendToRenderer('navigate', 'logs'),
        },
        {
          label: 'Tr\u00F2 chuy\u1EC7n AI',
          accelerator: 'CmdOrCtrl+4',
          click: () => sendToRenderer('navigate', 'ai'),
        },
        {
          label: 'Claude Code',
          accelerator: 'CmdOrCtrl+5',
          click: () => sendToRenderer('navigate', 'claude'),
        },
        { type: 'separator' },
        {
          label: 'L\u00E0m m\u1EDBi',
          accelerator: 'CmdOrCtrl+R',
          click: () => sendToRenderer('refresh'),
        },
        { type: 'separator' },
        { label: 'Thu nh\u1ECF', role: 'minimize' },
        { label: 'Thu ph\u00F3ng', role: 'zoom' },
        { type: 'separator' },
        { label: 'To\u00E0n m\u00E0n h\u00ECnh', role: 'togglefullscreen' },
      ],
    },
    {
      label: 'C\u1EEDa s\u1ED5',
      role: 'windowMenu',
    },
    {
      label: 'Tr\u1EE3 gi\u00FAp',
      submenu: [
        {
          label: 'T\u00E0i li\u1EC7u',
          click: () => shell.openExternal('https://1lab.vn/docs'),
        },
        {
          label: 'B\u00E1o l\u1ED7i',
          click: () => shell.openExternal('https://github.com/1lab-vn/smartdev-hub/issues'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray-icon.png');
  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
    trayIcon.setTemplateImage(true);
  } catch {
    trayIcon = nativeImage.createEmpty();
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('1LAB SmartDev Hub');
  updateTrayMenu();

  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        mainWindow.show();
        if (app.dock) app.dock.show();
      }
    }
  });
}

function updateTrayMenu() {
  const serverLabel = serverConnected ? 'Server: K\u1EBFt n\u1ED1i' : 'Server: M\u1EA5t k\u1EBFt n\u1ED1i';

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '1LAB \u2013 SmartDev Hub',
      enabled: false,
      icon: undefined,
    },
    {
      label: serverLabel,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: 'M\u1EDF 1LAB SmartDev Hub',
      click: () => { mainWindow.show(); if (app.dock) app.dock.show(); mainWindow.focus(); },
    },
    {
      label: 'Hi\u1EC3n th\u1ECB Dashboard',
      click: () => { mainWindow.show(); if (app.dock) app.dock.show(); mainWindow.focus(); sendToRenderer('navigate', 'dashboard'); },
    },
    {
      label: '\u0110\u1ED3ng b\u1ED9 nhanh (T\u1EA5t c\u1EA3)',
      accelerator: 'CmdOrCtrl+Shift+S',
      click: () => sendToRenderer('sync-all'),
    },
    { type: 'separator' },
    {
      label: 'D\u1EF1 \u00E1n',
      submenu: [
        { label: '\u0110ang t\u1EA3i...', enabled: false },
      ],
    },
    {
      label: 'Nh\u1EADt k\u00FD g\u1EA7n \u0111\u00E2y',
      submenu: [
        { label: 'Ch\u01B0a c\u00F3 nh\u1EADt k\u00FD', enabled: false },
      ],
    },
    { type: 'separator' },
    {
      label: 'T\u00F9y ch\u1ECDn...',
      accelerator: 'CmdOrCtrl+,',
      click: () => createPreferencesWindow(),
    },
    {
      label: 'V\u1EC1 1LAB...',
      click: () => showAbout(),
    },
    { type: 'separator' },
    {
      label: 'Tho\u00E1t',
      accelerator: 'CmdOrCtrl+Q',
      click: () => { isQuitting = true; app.quit(); },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function updateTrayProjects(projects) {
  if (!tray) return;
  const projectsSubmenu = Object.entries(projects).map(([name, info]) => {
    const statusIcon = info.status === 'running' ? '\u{1F7E2}' : info.status === 'stopped' ? '\u{1F534}' : '\u{1F7E1}';
    return {
      label: `${statusIcon} ${name}`,
      submenu: [
        { label: `Tr\u1EA1ng th\u00E1i: ${info.status}`, enabled: false },
        { label: `Port: ${info.port || '--'}`, enabled: false },
        { type: 'separator' },
        { label: 'Start', click: () => sendToRenderer('project-action', { action: 'start', project: name }) },
        { label: 'Stop', click: () => sendToRenderer('project-action', { action: 'stop', project: name }) },
        { label: 'Restart', click: () => sendToRenderer('project-action', { action: 'restart', project: name }) },
        { type: 'separator' },
        { label: 'Xem nh\u1EADt k\u00FD', click: () => { mainWindow.show(); sendToRenderer('view-logs', name); } },
      ],
    };
  });

  updateTrayMenu();
  if (tray) {
    const menu = tray.contextMenu || Menu.buildFromTemplate([]);
    const items = menu.items;
    for (const item of items) {
      if (item.label === 'D\u1EF1 \u00E1n' && projectsSubmenu.length > 0) {
        item.submenu = Menu.buildFromTemplate(projectsSubmenu);
      }
    }
  }
}

function showAbout() {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'V\u1EC1 1LAB SmartDev Hub',
    message: '1LAB SmartDev Hub',
    detail: `Phi\u00EAn b\u1EA3n: ${app.getVersion()}\nQu\u1EA3n l\u00FD d\u1EF1 \u00E1n t\u1EEB xa & N\u1EC1n t\u1EA3ng ph\u00E1t tri\u1EC3n AI\n\n\u00A9 2024 1LAB`,
    buttons: ['\u0110\u00F3ng'],
  });
}

function sendToRenderer(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

// IPC Handlers

ipcMain.handle('get-config', () => ({
  serverUrl: store.get('serverUrl'),
  apiToken: store.get('apiToken'),
  minimizeToTray: store.get('minimizeToTray'),
  alwaysOnTop: store.get('alwaysOnTop'),
  autoStart: store.get('autoStart'),
  startMinimized: store.get('startMinimized'),
  language: store.get('language'),
  theme: store.get('theme'),
}));

ipcMain.handle('save-config', (_, config) => {
  if (config.serverUrl !== undefined) store.set('serverUrl', config.serverUrl);
  if (config.apiToken !== undefined) store.set('apiToken', config.apiToken);
  if (config.minimizeToTray !== undefined) store.set('minimizeToTray', config.minimizeToTray);
  if (config.alwaysOnTop !== undefined) {
    store.set('alwaysOnTop', config.alwaysOnTop);
    if (mainWindow) mainWindow.setAlwaysOnTop(config.alwaysOnTop);
  }
  if (config.autoStart !== undefined) {
    store.set('autoStart', config.autoStart);
    app.setLoginItemSettings({ openAtLogin: config.autoStart });
  }
  if (config.startMinimized !== undefined) store.set('startMinimized', config.startMinimized);
  if (config.language !== undefined) store.set('language', config.language);
  if (config.theme !== undefined) store.set('theme', config.theme);
  return true;
});

ipcMain.handle('get-version', () => app.getVersion());

ipcMain.handle('show-notification', (_, { title, body, type }) => {
  if (Notification.isSupported()) {
    const notif = new Notification({
      title,
      body,
      silent: false,
    });
    notif.show();
    notif.on('click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  }
});

ipcMain.on('server-status', (_, connected) => {
  serverConnected = connected;
  updateTrayMenu();
});

ipcMain.on('update-projects', (_, projects) => {
  updateTrayProjects(projects);
});

ipcMain.on('update-activity', (_, activities) => {
  if (!tray) return;
  // Could update recent logs in tray menu
});

ipcMain.handle('open-preferences', () => {
  createPreferencesWindow();
});

ipcMain.handle('open-external', (_, url) => {
  shell.openExternal(url);
});

// App lifecycle

app.whenReady().then(() => {
  if (app.dock) {
    app.dock.setMenu(Menu.buildFromTemplate([
      {
        label: '\u0110\u1ED3ng b\u1ED9 t\u1EA5t c\u1EA3',
        click: () => sendToRenderer('sync-all'),
      },
    ]));
  }

  buildAppMenu();
  createMainWindow();
  createTray();

  app.on('activate', () => {
    if (mainWindow === null || mainWindow.isDestroyed()) {
      createMainWindow();
    } else {
      mainWindow.show();
      if (app.dock) app.dock.show();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.setAboutPanelOptions({
  applicationName: '1LAB SmartDev Hub',
  applicationVersion: '1.0.0',
  version: '1.0.0',
  copyright: '\u00A9 2024 1LAB',
  credits: 'Qu\u1EA3n l\u00FD d\u1EF1 \u00E1n t\u1EEB xa & N\u1EC1n t\u1EA3ng ph\u00E1t tri\u1EC3n AI',
});
