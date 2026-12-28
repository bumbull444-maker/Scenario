const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const http = require('http');
const crypto = require('crypto');
const { createSyncServer } = require('./server');
const updater = require('./updater');
const APP_VERSION = updater.APP_VERSION;

const isSmokeTest = process.argv.includes('--smoke-test');
const screenshotArg = process.argv.includes('--screenshot') ? process.argv[process.argv.indexOf('--screenshot') + 1] : null;
const isScreenshot = Boolean(screenshotArg);
if (isSmokeTest || isScreenshot) {
  app.setPath('userData', path.join(os.tmpdir(), 'kadr-' + (isSmokeTest ? 'smoke' : 'shot') + '-' + process.pid));
}

const stateFile = () => path.join(app.getPath('userData'), 'state.json');
const SYNC_FILENAME = 'kadr-library.json';

let mainWindow = null;
let lastState = null;
let smokeServer = null;
let smokeUpdateManifest = null;
let smokeUpdateDir = null;

const REMOTE_PORT = 8790;
const REMOTE_ACTIONS = ['next', 'prev', 'play', 'pause', 'reset'];
let remoteServer = null;
let remoteToken = '';
let remoteState = { title: '', scenes: [], current: 0, playing: false };

function lanAddress() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return '127.0.0.1';
}

function remoteRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('t') || req.headers['x-remote-token'];
  if (token !== remoteToken) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Нужна ссылка с токеном из приложения «Кадр»');
    return;
  }
  if (url.pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(__dirname, 'remote', 'index.html'), 'utf8'));
    return;
  }
  if (url.pathname === '/api/state' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(remoteState));
    return;
  }
  if (url.pathname === '/api/cmd' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      let action = '';
      try { action = JSON.parse(body).action; } catch (_) {}
      if (!REMOTE_ACTIONS.includes(action)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Неизвестная команда' }));
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('remote:cmd', action);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Не найдено');
}

function startRemote() {
  if (remoteServer) {
    return Promise.resolve(remoteInfo());
  }
  remoteToken = crypto.randomBytes(9).toString('base64url');
  remoteServer = http.createServer(remoteRequest);
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      remoteServer.removeListener('error', onError);
      if (err.code === 'EADDRINUSE') {
        remoteServer.listen(0, '0.0.0.0');
      } else {
        reject(err);
      }
    };
    remoteServer.on('error', onError);
    remoteServer.on('listening', () => resolve(remoteInfo()));
    remoteServer.listen(REMOTE_PORT, '0.0.0.0');
  });
}

function remoteInfo() {
  const port = remoteServer.address().port;
  return {
    url: 'http://' + lanAddress() + ':' + port + '/?t=' + remoteToken,
    localUrl: 'http://127.0.0.1:' + port + '/?t=' + remoteToken
  };
}

function stopRemote() {
  if (remoteServer) remoteServer.close();
  remoteServer = null;
  remoteToken = '';
  remoteState = { title: '', scenes: [], current: 0, playing: false };
  return { ok: true };
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function sendAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('menu:action', action);
}

function createWindow(query) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Кадр — студия сценариев',
    icon: path.join(__dirname, 'icon.ico'),
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    show: !isSmokeTest,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), query ? { query } : undefined);

  mainWindow.webContents.on('console-message', (event) => {
    const message = typeof event === 'object' ? event.message : arguments[1];
    const level = typeof event === 'object' ? event.level : arguments[2];
    if (level === 3 || level === 'error') console.error('[renderer]', message);
  });

  if (isScreenshot) {
    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        await mainWindow.webContents.executeJavaScript(
          'new Promise((resolve) => { const check = () => window.__KADR_READY__ ? resolve(true) : setTimeout(check, 30); check(); })'
        );
        if (process.argv.includes('--light')) {
          await mainWindow.webContents.executeJavaScript("window.__KADR_APP__.setTheme('light')");
        }
        await new Promise((r) => setTimeout(r, 300));
        const target = screenshotArg.startsWith('--') ? path.join(__dirname, 'screenshot.png') : path.resolve(screenshotArg);
        fs.writeFileSync(target, (await mainWindow.webContents.capturePage()).toPNG());
        console.log('SCREENSHOT_SAVED:' + target);
      } catch (err) {
        console.error('SCREENSHOT_ERROR:', err);
      }
      cleanupAndExit(0);
    });
  }

  if (isSmokeTest) {
    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        await mainWindow.webContents.executeJavaScript(
          'new Promise((resolve) => { const check = () => window.__KADR_READY__ ? resolve(true) : setTimeout(check, 30); check(); })'
        );
        const result = await mainWindow.webContents.executeJavaScript(
          'window.__KADR_SMOKE__().catch((e) => ({ ok: false, error: String((e && e.stack) || e), checks: [] }))'
        );
        if (result.error) console.error('SMOKE_INNER_ERROR:', result.error);
        // Проверяем, что состояние действительно записалось на диск.
        const onDisk = fs.existsSync(stateFile()) ? JSON.parse(fs.readFileSync(stateFile(), 'utf8')) : null;
        result.diskSaved = Boolean(onDisk && onDisk.library && Array.isArray(onDisk.library.scripts));
        result.ok = Boolean(result.ok && result.diskSaved);
        console.log('SMOKE_RESULT:' + JSON.stringify(result));
        cleanupAndExit(result.ok ? 0 : 1);
      } catch (err) {
        console.error('SMOKE_ERROR:', err && err.stack ? err.stack : err);
        cleanupAndExit(1);
      }
    });
  }
}

function cleanupAndExit(code) {
  const done = () => {
    try { fs.rmSync(app.getPath('userData'), { recursive: true, force: true }); } catch (_) {}
    if (smokeServer) {
      try { fs.rmSync(smokeServer.dataFile, { force: true }); } catch (_) {}
    }
    if (smokeUpdateManifest) {
      try { fs.rmSync(smokeUpdateManifest, { force: true }); } catch (_) {}
    }
    if (smokeUpdateDir) {
      try { fs.rmSync(smokeUpdateDir, { recursive: true, force: true }); } catch (_) {}
    }
    app.exit(code);
  };
  if (smokeServer) smokeServer.close().then(done).catch(done);
  else done();
}

function buildMenu() {
  const template = [
    {
      label: 'Файл',
      submenu: [
        { label: 'Новый сценарий', accelerator: 'CmdOrCtrl+N', click: () => sendAction('script:new') },
        { label: 'Дублировать сценарий', accelerator: 'CmdOrCtrl+D', click: () => sendAction('script:duplicate') },
        { type: 'separator' },
        { label: 'Импорт JSON…', click: () => sendAction('project:import') },
        { label: 'Экспорт сценария (Markdown)…', accelerator: 'CmdOrCtrl+E', click: () => sendAction('export:markdown') },
        { label: 'Экспорт сценария (TXT)…', click: () => sendAction('export:txt') },
        { label: 'Экспорт всей библиотеки (JSON)…', click: () => sendAction('export:json') },
        { type: 'separator' },
        { label: 'Синхронизировать сейчас', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendAction('sync:now') },
        { label: 'Настройки синхронизации…', click: () => sendAction('sync:settings') },
        { type: 'separator' },
        { label: 'Проверить обновления…', click: () => sendAction('app:update') },
        { type: 'separator' },
        { label: 'Выход', role: 'quit' }
      ]
    },
    {
      label: 'Правка',
      submenu: [
        { role: 'undo', label: 'Отменить' },
        { role: 'redo', label: 'Повторить' },
        { type: 'separator' },
        { role: 'cut', label: 'Вырезать' },
        { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' },
        { role: 'selectAll', label: 'Выделить всё' }
      ]
    },
    {
      label: 'Вид',
      submenu: [
        { label: 'Суфлёр', accelerator: 'CmdOrCtrl+P', click: () => sendAction('view:teleprompter') },
        { label: 'Поиск по сценариям', accelerator: 'CmdOrCtrl+K', click: () => sendAction('app:search') },
        { label: 'Светлая / тёмная тема', accelerator: 'CmdOrCtrl+Shift+T', click: () => sendAction('view:theme') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Полный экран' },
        { role: 'resetZoom', label: 'Масштаб 100%' },
        { role: 'zoomIn', label: 'Увеличить' },
        { role: 'zoomOut', label: 'Уменьшить' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('kadr:loadState', () => {
  try {
    if (!fs.existsSync(stateFile())) return null;
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch (err) {
    console.error('Не удалось прочитать состояние:', err);
    return null;
  }
});

ipcMain.handle('kadr:saveState', (_event, state) => {
  lastState = state;
  writeJsonAtomic(stateFile(), state);
  return { ok: true, savedAt: Date.now() };
});

ipcMain.handle('kadr:chooseFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите папку для синхронизации (OneDrive, Google Drive, Syncthing…)',
    properties: ['openDirectory', 'createDirectory']
  });
  return res.canceled ? null : res.filePath;
});

function folderTarget(arg) {
  const folderPath = typeof arg === 'string' ? arg : (arg && arg.folderPath);
  const fileName = (arg && typeof arg === 'object' && arg.fileName) ? path.basename(arg.fileName) : SYNC_FILENAME;
  return folderPath ? path.join(folderPath, fileName) : null;
}

ipcMain.handle('kadr:folderRead', (_event, arg) => {
  try {
    const file = folderTarget(arg);
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('kadr:folderWrite', (_event, { folderPath, fileName, library }) => {
  try {
    const file = folderTarget({ folderPath, fileName });
    writeJsonAtomic(file, library);
    return { ok: true, file };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('kadr:folderPresence', (_event, { folderPath, device }) => {
  try {
    if (!folderPath) return { devices: [] };
    const dir = path.join(folderPath, 'kadr-presence');
    fs.mkdirSync(dir, { recursive: true });
    if (device && device.deviceId) {
      writeJsonAtomic(path.join(dir, path.basename(device.deviceId) + '.json'), Object.assign({ lastSeen: Date.now() }, device));
    }
    const cutoff = Date.now() - 30000;
    const devices = [];
    fs.readdirSync(dir).filter((f) => f.endsWith('.json')).forEach((f) => {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (d.lastSeen >= cutoff) devices.push(d);
      } catch (_) {}
    });
    return { devices };
  } catch (err) {
    return { devices: [], error: err.message };
  }
});

ipcMain.handle('kadr:exportFile', async (_event, { defaultName, content, extension, title }) => {
  const ext = extension || 'md';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: title || 'Экспорт',
    defaultPath: path.join(app.getPath('documents'), (defaultName || 'сценарий') + '.' + ext),
    filters: [
      { name: ext.toUpperCase(), extensions: [ext] },
      { name: 'Все файлы', extensions: ['*'] }
    ]
  });
  if (res.canceled || !res.filePath) return null;
  fs.writeFileSync(res.filePath, content, 'utf8');
  return res.filePath;
});

ipcMain.handle('kadr:exportBinary', async (_event, { defaultName, base64, extension, title }) => {
  const ext = extension || 'png';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: title || 'Экспорт',
    defaultPath: path.join(app.getPath('documents'), (defaultName || 'раскадровка') + '.' + ext),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  if (res.canceled || !res.filePath) return null;
  fs.writeFileSync(res.filePath, Buffer.from(String(base64 || '').replace(/^data:[^;]+;base64,/, ''), 'base64'));
  return res.filePath;
});

ipcMain.handle('kadr:importFile', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Импорт библиотеки сценариев (JSON)',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (res.canceled || !res.filePath) return null;
  try {
    return { path: res.filePath, content: fs.readFileSync(res.filePath, 'utf8') };
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('kadr:quit', () => { app.quit(); return { ok: true }; });

ipcMain.handle('kadr:remoteStart', () => startRemote());
ipcMain.handle('kadr:remoteStop', () => stopRemote());
ipcMain.on('kadr:remoteState', (_event, state) => {
  remoteState = {
    title: String(state.title || ''),
    current: Number(state.current) || 0,
    playing: Boolean(state.playing),
    scenes: Array.isArray(state.scenes) ? state.scenes.slice(0, 200) : []
  };
});

ipcMain.handle('kadr:updateCheck', async (_event, source) => updater.checkForUpdate(source));
ipcMain.handle('kadr:updateFromZip', async (_event, zipPath) => updater.prepareZip(zipPath));
ipcMain.handle('kadr:updatePrepareUrl', async (_event, info) => updater.prepareFromUrl(info));
ipcMain.handle('kadr:updateInstall', async (_event, prepared) => updater.installPrepared(prepared));
ipcMain.handle('kadr:updateDiscard', (_event, tempDir) => {
  if (tempDir && String(tempDir).startsWith(os.tmpdir())) {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) {}
  }
  return { ok: true };
});
ipcMain.handle('kadr:chooseUpdateZip', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Выберите архив обновления «Кадра» (.zip)',
    filters: [{ name: 'ZIP-архив', extensions: ['zip'] }],
    properties: ['openFile']
  });
  return res.canceled ? null : res.filePath;
});

app.whenReady().then(async () => {
  if (!isSmokeTest) buildMenu();
  let query;
  if (isSmokeTest) {
    smokeServer = await createSyncServer({
      port: 0,
      host: '127.0.0.1',
      token: 'smoke-secret',
      dataFile: path.join(os.tmpdir(), 'kadr-smoke-sync-' + process.pid + '.json')
    });
    smokeUpdateManifest = path.join(os.tmpdir(), 'kadr-smoke-update-' + process.pid + '.json');
    fs.writeFileSync(smokeUpdateManifest, JSON.stringify({
      version: '99.0.0', url: 'kadr.zip', notes: 'Проверка механизма обновлений'
    }));
    smokeUpdateDir = path.join(os.tmpdir(), 'kadr-smoke-zip-' + process.pid);
    const testApp = path.join(smokeUpdateDir, 'kadr');
    fs.mkdirSync(testApp, { recursive: true });
    const testPkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    testPkg.version = '99.0.0';
    fs.writeFileSync(path.join(testApp, 'package.json'), JSON.stringify(testPkg));
    fs.writeFileSync(path.join(testApp, 'main.js'), '// test package\n');
    const testZip = path.join(smokeUpdateDir, 'kadr-99.0.0.zip');
    execFileSync('tar', ['-cf', testZip, '-C', smokeUpdateDir, 'kadr'], { windowsHide: true });
    query = {
      smoke: '1',
      serverUrl: 'http://127.0.0.1:' + smokeServer.port,
      token: 'smoke-secret',
      updateManifest: smokeUpdateManifest,
      updateZip: testZip
    };
  }
  createWindow(query);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  stopRemote();
  if (lastState && !isSmokeTest && !isScreenshot) {
    try { writeJsonAtomic(stateFile(), lastState); } catch (err) { console.error(err); }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
