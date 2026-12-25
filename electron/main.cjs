'use strict';

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

const APP_ID = 'com.ahbibi.boitemail';
const APP_NAME = 'Boite Mail';
const DEFAULT_PORT = 8787;

app.setName(APP_NAME);
// Stable per-user folder: %APPDATA%\BoiteMail on Windows.
// It survives app updates and uninstalling/reinstalling the app.
app.setPath('userData', path.join(app.getPath('appData'), 'BoiteMail'));
app.setAppUserModelId(APP_ID);

const userDataDir = app.getPath('userData');
fs.mkdirSync(userDataDir, { recursive: true });

/* --------------------------------- Logging -------------------------------- */

const logFile = path.join(userDataDir, 'main.log');
try {
  if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2 * 1024 * 1024) {
    fs.renameSync(logFile, path.join(userDataDir, 'main.old.log'));
  }
} catch (err) {
  // ignore log rotation errors
}

function formatArg(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function writeLog(level, args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(formatArg).join(' ')}\n`;
  try {
    fs.appendFileSync(logFile, line, 'utf8');
  } catch {
    // ignore log write errors
  }
}

for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    writeLog(level, args);
    original(...args);
  };
}

process.on('uncaughtException', (err) => {
  writeLog('error', ['uncaughtException', err]);
});
process.on('unhandledRejection', (reason) => {
  writeLog('error', ['unhandledRejection', reason]);
});

/* ------------------------------ Runtime config ----------------------------- */

const envDataDir = (process.env.BOITEMEIL_DATA_DIR || '').trim();
const dataDir = envDataDir ? path.resolve(envDataDir) : path.join(userDataDir, 'data');
fs.mkdirSync(dataDir, { recursive: true });
process.env.BOITEMEIL_DATA_DIR = dataDir;

// The embedded Express server only listens on loopback (local machine).
process.env.HOST = '127.0.0.1';

const requestedPort = Number(process.env.BOITEMEIL_PORT) || DEFAULT_PORT;

let mainWindow = null;
let serverPort = 0;

/* --------------------------------- Server ---------------------------------- */

function canListen(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

async function pickPort(startPort) {
  for (let port = startPort; port < startPort + 20 && port <= 65535; port += 1) {
    if (await canListen(port)) return port;
  }
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForHealth(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return true;
    } catch {
      // server still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function startEmbeddedServer() {
  serverPort = await pickPort(requestedPort);
  process.env.PORT = String(serverPort);

  const entry = path.join(__dirname, '..', 'server', 'index.js');
  if (!fs.existsSync(entry)) {
    throw new Error(`Server entry not found: ${entry}`);
  }
  await import(pathToFileURL(entry).href);

  const ready = await waitForHealth(serverPort, 30000);
  if (!ready) {
    throw new Error(`Embedded server did not answer on port ${serverPort}. See ${logFile}`);
  }
  console.log(`[desktop] Server ready at http://127.0.0.1:${serverPort} (data: ${dataDir})`);
}

/* --------------------------------- Window ---------------------------------- */

function isAppUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1' && Number(parsed.port) === serverPort;
  } catch {
    return false;
  }
}

function openExternal(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
      shell.openExternal(rawUrl).catch((err) => writeLog('warn', ['openExternal failed', rawUrl, err]));
    }
  } catch {
    // ignore invalid URLs
  }
}

function createWindow() {
  const devIcon = path.join(__dirname, '..', 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: APP_NAME,
    backgroundColor: '#0f1a2b',
    autoHideMenuBar: true,
    icon: fs.existsSync(devIcon) ? devIcon : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  const appUrl = `http://127.0.0.1:${serverPort}`;

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) return { action: 'allow' };
    openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame) writeLog('error', ['did-fail-load', code, description, url]);
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(appUrl).catch((err) => {
    writeLog('error', ['loadURL failed', appUrl, err]);
  });
}

/* ---------------------------------- Boot ----------------------------------- */

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    try {
      await startEmbeddedServer();
      createWindow();
    } catch (err) {
      const details = formatArg(err);
      writeLog('error', ['Startup failed', details]);
      dialog.showErrorBox(
        'Boite Mail',
        `تعذر تشغيل التطبيق.\n\n${err && err.message ? err.message : details}\n\nالسجل: ${logFile}`,
      );
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('before-quit', () => {
    console.log('[desktop] Quitting application');
  });
}
