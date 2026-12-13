'use strict';
/**
 * Electron main process.
 *
 * Security posture:
 *   - contextIsolation, sandbox, no nodeIntegration, typed preload only
 *   - packaged UI is served from a custom app:// scheme, never remote code
 *   - a strict CSP header is attached to every app:// response
 *   - navigation and window.open are denied; external links go through a
 *     YouTube-only allowlist
 */

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, protocol, net, session } = require('electron');

const env = require('./lib/env');
const logModule = require('./lib/log');
const log = logModule.createLogger('main');
const { openDatabase, closeDatabase } = require('./lib/db');
const build = require('./lib/build');
const { registerIpc } = require('./ipc');
const { startEmbedHost } = require('./lib/embed-host');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const SMOKE = process.env.STUDYFORGE_SMOKE === '1';
const DEV_URL = process.env.STUDYFORGE_DEV_URL || '';
const APP_SCHEME_URL = 'app://bundle/index.html';

let mainWindow = null;
let db = null;
let paths = null;
let started = false;
let embedHost = null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const CSP = [
  "default-src 'self'",
  // Next's static export bootstraps with inline JSON/flight scripts; they are
  // generated locally at build time and no remote script is ever allowed.
  "script-src 'self' 'unsafe-inline' https://www.youtube.com https://www.youtube-nocookie.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://i.ytimg.com https://img.youtube.com https://*.ytimg.com data:",
  "font-src 'self' data:",
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://*.ytimg.com http://localhost:* http://127.0.0.1:*",
  "connect-src 'self'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function registerAppProtocol() {
  const root = app.isPackaged ? path.join(app.getAppPath(), 'out') : path.join(__dirname, '..', 'out');
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const resolved = path.normalize(path.join(root, relative));
    if (!resolved.startsWith(root)) return new Response('Forbidden', { status: 403 });
    let filePath = resolved;
    if (!fs.existsSync(filePath)) {
      if (!path.extname(relative)) filePath = path.join(root, 'index.html');
      else return new Response('Not found', { status: 404 });
    }
    let response;
    try {
      response = await net.fetch(pathToFileURL(filePath).toString());
    } catch (error) {
      log.error('asset read failed', { filePath, error: String(error) });
      return new Response('Not found', { status: 404 });
    }
    const headers = new Headers(response.headers);
    headers.set('content-type', MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
    headers.set('content-security-policy', CSP);
    headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    headers.set('x-content-type-options', 'nosniff');
    return new Response(response.body, { status: response.status, headers });
  });
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1040,
    minHeight: 680,
    show: false,
    backgroundColor: '#fcfcfa',
    title: 'Studyforge',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('will-navigate', (event, target) => {
    const allowed = DEV_URL && target.startsWith(DEV_URL);
    if (!allowed) {
      event.preventDefault();
      log.warn('blocked navigation', { target });
    }
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log.error('renderer gone', details);
  });

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE) mainWindow.show();
  });

  if (DEV_URL) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadURL(APP_SCHEME_URL);
  }

  if (SMOKE) {
    mainWindow.webContents.on('console-message', (_event, level, message) => {
      // eslint-disable-next-line no-console
      console.log('RENDERER_CONSOLE', level, String(message).slice(0, 300));
    });
    mainWindow.webContents.once('did-finish-load', () => {
      // eslint-disable-next-line no-console
      console.log('SMOKE_READY');
      setTimeout(async () => {
        try {
          const state = await mainWindow.webContents.executeJavaScript(
            `({ title: document.title, hasApi: Boolean(window.api), htmlLength: document.body.innerHTML.length, text: document.body.innerText.slice(0, 120), nav: Boolean(document.querySelector('aside')), dark: document.documentElement.classList.contains('dark') })`,
          );
          // eslint-disable-next-line no-console
          console.log('SMOKE_STATE', JSON.stringify(state));
        } catch (error) {
          // eslint-disable-next-line no-console
          console.error('SMOKE_EVAL_FAIL', String(error));
        }
        app.quit();
      }, 1800);
    });
    mainWindow.webContents.once('did-fail-load', (_e, code, description) => {
      // eslint-disable-next-line no-console
      console.error('SMOKE_FAIL', code, description);
      app.exit(1);
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function bootstrap() {
  if (started) return;
  started = true;
  paths = env.ensureLayout(env.paths());
  logModule.configure(paths.logFile);
  log.info('starting Studyforge', { version: app.getVersion(), root: paths.root });
  db = openDatabase(paths.db);
  const reconciled = build.reconcile(db);
  if (reconciled) log.warn('reconciled interrupted jobs', { count: reconciled });

  // The loopback embed host gives the YouTube player a real http origin.
  // On modern Electron a Referer stamped through onBeforeSendHeaders is
  // silently dropped, so the renderer cannot fix error 153 by itself.
  try {
    embedHost = await startEmbedHost();
    log.info('embed host started', { origin: embedHost.origin });
  } catch (error) {
    log.error('embed host failed to start', { error: String(error) });
  }

  registerAppProtocol();
  registerIpc({
    ipcMain: require('electron').ipcMain,
    db,
    paths,
    app,
    dialog: require('electron').dialog,
    shell: require('electron').shell,
    getWindow: () => mainWindow,
    emit: broadcast,
    getEmbedOrigin: () => (embedHost ? embedHost.origin : null),
  });
  createWindow();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(bootstrap).catch((error) => {
    // eslint-disable-next-line no-console
    console.error('Startup failed:', error);
    app.exit(1);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (embedHost) {
      embedHost.close().catch(() => {});
      embedHost = null;
    }
    if (db) {
      try {
        db.close();
      } catch {
        /* closing best effort */
      }
      db = null;
    }
  });
}

if (SMOKE) {
  app.on('ready', () => {
    // eslint-disable-next-line no-console
    console.log('SMOKE_APP_READY');
  });
}
