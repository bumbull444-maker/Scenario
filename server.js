/* Встроенный сервер синхронизации «Кадра» без внешних зависимостей.
 * Запустите на одном компьютере (или VPS), остальные подключаются по URL + токену:
 *   node server.js --port 8787 --token ваш-секретный-ключ
 * Данные хранятся в локальном JSON-файле; при расхождении правок
 * используется трёхстороннее слияние без потери данных.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const core = require('./sync-core');

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function readLibrary(filePath) {
  try {
    if (!fs.existsSync(filePath)) return core.emptyLibrary();
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return data && Array.isArray(data.scripts) ? data : core.emptyLibrary();
  } catch (err) {
    console.error('[kadr-sync] Ошибка чтения файла данных:', err.message);
    return core.emptyLibrary();
  }
}

function tokenMatches(provided, expected) {
  if (!expected) return true;
  if (typeof provided !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Token');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
}

function send(res, status, payload) {
  setCors(res);
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Слишком большой запрос (лимит ' + Math.round(maxBytes / 1024 / 1024) + ' МБ)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (_) { reject(new Error('Некорректный JSON в запросе')); }
    });
    req.on('error', reject);
  });
}

function saveSnapshot(dir, library, max) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = Date.now() + '-' + crypto.randomBytes(3).toString('hex');
    fs.writeFileSync(path.join(dir, stamp + '.json'), JSON.stringify({ savedAt: Date.now(), library }), 'utf8');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    while (files.length > max) fs.rmSync(path.join(dir, files.shift()), { force: true });
  } catch (err) {
    console.error('[kadr-sync] Не удалось сохранить снимок:', err.message);
  }
}

function listSnapshots(dir) {
  try {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => {
      const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const encrypted = Boolean(data.library && data.library._blob);
      return {
        file: f,
        savedAt: data.savedAt,
        encrypted,
        scripts: encrypted ? null : (data.library && data.library.scripts || []).length
      };
    });
  } catch (_) { return []; }
}

function createSyncServer(options) {
  const opts = options || {};
  const token = opts.token !== undefined ? String(opts.token) : '';
  const dataFile = opts.dataFile || path.join(__dirname, 'sync-data', 'library.json');
  const maxBytes = opts.maxBytes || 10 * 1024 * 1024;
  const host = opts.host || '0.0.0.0';
  const historyDir = path.join(path.dirname(dataFile), 'history');
  const maxHistory = opts.history === undefined ? 30 : Number(opts.history);
  const blobFile = path.join(path.dirname(dataFile), 'encrypted.json');
  const presence = {};

  const readBlob = () => {
    try {
      if (fs.existsSync(blobFile)) return JSON.parse(fs.readFileSync(blobFile, 'utf8'));
    } catch (_) {}
    return { blob: null, version: 0, updatedAt: 0 };
  };

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') { setCors(res); res.statusCode = 204; res.end(); return; }
    const url = (req.url || '/').split('?')[0];

    if (req.method === 'GET' && url === '/api/health') {
      const lib = readLibrary(dataFile);
      send(res, 200, { ok: true, service: 'kadr-sync', version: core.VERSION, scripts: lib.scripts.length, updatedAt: lib.updatedAt || 0 });
      return;
    }

    if (!tokenMatches(req.headers['x-sync-token'], token)) {
      send(res, 401, { ok: false, error: 'Неверный токен синхронизации' });
      return;
    }

    if (req.method === 'GET' && url === '/api/library') {
      send(res, 200, { ok: true, library: readLibrary(dataFile) });
      return;
    }

    if (req.method === 'POST' && url === '/api/sync') {
      try {
        const body = await readBody(req, maxBytes);
        if (!body || !body.library || !Array.isArray(body.library.scripts)) {
          send(res, 400, { ok: false, error: 'Ожидается поле library со списком scripts' });
          return;
        }
        const current = readLibrary(dataFile);
        const merged = core.mergeLibrary(current, body.library, body.base || current);
        if (maxHistory > 0 && !core.equal(current.scripts, merged.library.scripts)) {
          saveSnapshot(historyDir, current, maxHistory);
        }
        writeJsonAtomic(dataFile, merged.library);
        send(res, 200, {
          ok: true,
          library: merged.library,
          stats: merged.stats,
          conflictIds: merged.conflictIds,
          conflictLinks: merged.conflictLinks,
          syncedAt: Date.now()
        });
      } catch (err) {
        send(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    // --- История версий для обычного режима ---
    if (req.method === 'GET' && url === '/api/history') {
      send(res, 200, { ok: true, versions: listSnapshots(historyDir) });
      return;
    }

    if (req.method === 'POST' && url === '/api/restore') {
      try {
        const body = await readBody(req, maxBytes);
        const file = String(body.file || '');
        if (!/^[\w.-]+\.json$/.test(file)) throw new Error('Некорректное имя снимка');
        const snap = JSON.parse(fs.readFileSync(path.join(historyDir, file), 'utf8'));
        if (!snap || !snap.library) throw new Error('Снимок пуст');
        if (snap.library._blob) {
          // Зашифрованный режим: восстанавливаем шифр-блоб, не расшифровывая его на сервере.
          if (maxHistory > 0) {
            const cur = readBlob();
            if (cur.blob) saveSnapshot(historyDir, { version: core.VERSION, scripts: [], _blob: cur.blob }, maxHistory);
          }
          const cur = readBlob();
          writeJsonAtomic(blobFile, { blob: snap.library._blob, version: cur.version + 1, updatedAt: Date.now() });
          send(res, 200, { ok: true, restored: file, encrypted: true, blob: snap.library._blob });
          return;
        }
        if (maxHistory > 0) saveSnapshot(historyDir, readLibrary(dataFile), maxHistory);
        writeJsonAtomic(dataFile, snap.library);
        send(res, 200, { ok: true, library: snap.library, restored: file });
      } catch (err) {
        send(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    // --- Режим сквозного шифрования (E2EE): сервер хранит только шифр-блоб ---
    if (req.method === 'GET' && url === '/api/blob') {
      const b = readBlob();
      send(res, 200, { ok: true, blob: b.blob, version: b.version, updatedAt: b.updatedAt });
      return;
    }

    if (req.method === 'POST' && url === '/api/blob') {
      try {
        const body = await readBody(req, maxBytes);
        if (typeof body.blob !== 'object' || !body.blob || !body.blob.data) throw new Error('Ожидается зашифрованный блоб');
        const cur = readBlob();
        if (Number(body.expectedVersion || 0) !== cur.version) {
          send(res, 409, { ok: false, conflict: true, error: 'Библиотека изменилась на сервере', blob: cur.blob, version: cur.version });
          return;
        }
        if (maxHistory > 0 && cur.blob) saveSnapshot(historyDir, { version: core.VERSION, scripts: [], _blob: cur.blob }, maxHistory);
        const next = { blob: body.blob, version: cur.version + 1, updatedAt: Date.now() };
        writeJsonAtomic(blobFile, next);
        send(res, 200, { ok: true, version: next.version, updatedAt: next.updatedAt });
      } catch (err) {
        send(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    // --- Индикатор присутствия устройств ---
    if (req.method === 'GET' && url === '/api/presence') {
      const cutoff = Date.now() - 30000;
      const active = Object.values(presence).filter((p) => p.lastSeen > cutoff);
      send(res, 200, { ok: true, devices: active });
      return;
    }

    if (req.method === 'POST' && url === '/api/presence') {
      try {
        const body = await readBody(req, maxBytes);
        if (!body.deviceId) throw new Error('Нет deviceId');
        presence[body.deviceId] = {
          deviceId: body.deviceId,
          deviceName: body.deviceName || body.deviceId,
          scriptId: body.scriptId || '',
          scriptTitle: body.scriptTitle || '',
          lastSeen: Date.now()
        };
        send(res, 200, { ok: true });
      } catch (err) {
        send(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    send(res, 404, { ok: false, error: 'Маршрут не найден' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port === undefined ? 8787 : opts.port, host, () => {
      resolve({
        server,
        port: server.address().port,
        token,
        dataFile,
        close: () => new Promise((done) => server.close(() => done()))
      });
    });
  });
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port') out.port = Number(argv[++i]);
    else if (arg === '--token') out.token = argv[++i];
    else if (arg === '--data') out.dataFile = path.resolve(argv[++i]);
    else if (arg === '--history') out.history = Number(argv[++i]);
    else if (arg === '--host') out.host = argv[++i];
  }
  return out;
}

function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((iface) => {
      if (iface.family === 'IPv4' && !iface.internal) out.push(iface.address);
    });
  });
  return out;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  const token = args.token || process.env.KADR_TOKEN || crypto.randomBytes(12).toString('hex');
  createSyncServer({
    port: args.port === undefined ? 8787 : args.port,
    host: args.host || '0.0.0.0',
    token,
    dataFile: args.dataFile,
    history: args.history
  }).then(({ port, dataFile }) => {
    console.log('Кадр · сервер синхронизации запущен');
    console.log('  Порт:  ' + port);
    console.log('  Токен: ' + token);
    console.log('  Файл:  ' + dataFile);
    console.log('  На втором компьютере укажите в настройках синхронизации:');
    lanAddresses().forEach((ip) => console.log('    http://' + ip + ':' + port + '  |  токен: ' + token));
    console.log('  Для остановки: Ctrl+C');
  }).catch((err) => {
    console.error('Не удалось запустить сервер:', err.message);
    process.exit(1);
  });
}

module.exports = { createSyncServer, readLibrary, writeJsonAtomic, tokenMatches, parseArgs, lanAddresses };
