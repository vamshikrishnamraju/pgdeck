const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

// Keep single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let fastifyApp = null;
let serverUrl = null;

async function startEmbeddedServer() {
  const serverEntry = path.resolve(__dirname, '..', 'server', 'dist', 'app.js');
  const mod = await import(pathToFileURL(serverEntry).href);

  const userDataDir = app.getPath('userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  const dbPath = path.join(userDataDir, 'pgdeck.db');

  fastifyApp = await mod.createApp({
    dbPath,
    demoPgUrl: process.env.PGDECK_DEMO_PG_URL ?? (app.isPackaged ? undefined : 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo'),
    serveStatic: true,
    staticDir: path.join(app.getAppPath(), 'client', 'dist'),
    logger: false,
  });

  const address = await fastifyApp.listen({ port: 0, host: '127.0.0.1' });
  serverUrl = address;
  return address;
}

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pgdeck:menu-action', action);
  }
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Query Tab',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('new-query'),
        },
        {
          label: 'Save Query',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenuAction('save-query'),
        },
        { type: 'separator' },
        {
          label: 'Reload Workbench',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.reload(),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Query',
      submenu: [
        {
          label: 'Run Query',
          accelerator: 'CmdOrCtrl+Enter',
          click: () => sendMenuAction('run-query'),
        },
        {
          label: 'Command Palette',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendMenuAction('command-palette'),
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  const url = serverUrl ?? (await startEmbeddedServer());
  const iconPath = path.resolve(__dirname, '..', 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'PgDeck — PostgreSQL Workbench',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    backgroundColor: '#0f141a',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Open external links in OS browser safely
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
      shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(url);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('pgdeck:app-info', () => ({
  version: app.getVersion(),
  userData: app.getPath('userData'),
  serverUrl,
  platform: process.platform,
}));

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  buildAppMenu();
  try {
    await createMainWindow();
  } catch (err) {
    console.error('Failed to boot PgDeck Electron app:', err);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (fastifyApp) {
    try {
      await fastifyApp.close();
    } catch {
      // ignore cleanup error on quit
    }
    fastifyApp = null;
  }
});
