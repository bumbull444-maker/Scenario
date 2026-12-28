/* Обновление «Кадра» без внешних зависимостей.
 * По умолчанию источник — последний релиз GitHub:
 * https://api.github.com/repos/bumbull444-maker/Scenario/releases/latest
 * Также поддерживаются файл kadr-update.json рядом с папкой приложения,
 * произвольный URL на манифест и установка из локального ZIP-архива.
 * Установка выполняется отдельным отсоединённым процессом после выхода
 * приложения, чтобы не блокировать замену собственных файлов.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFile, spawn } = require('child_process');

const APP_DIR = __dirname;
const APP_VERSION = require('./package.json').version;
const DEFAULT_MANIFEST = path.join(path.dirname(APP_DIR), 'kadr-update.json');
const DEFAULT_UPDATE_SOURCE = 'https://api.github.com/repos/bumbull444-maker/Scenario/releases/latest';

function isUrl(value) {
  return /^https?:\/\//i.test(String(value || ''));
}

function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function request(url, dest, redirects) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, {
      timeout: 20000,
      headers: { 'User-Agent': 'Kadr-Updater/' + APP_VERSION }
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if ((redirects || 0) >= 5) return reject(new Error('Слишком много перенаправлений'));
        return resolve(request(new URL(res.headers.location, url).toString(), dest, (redirects || 0) + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('Сервер обновлений ответил HTTP ' + res.statusCode));
      }
      if (!dest) {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          data += c;
          if (data.length > 2000000) req.destroy(new Error('Файл обновлений слишком большой'));
        });
        res.on('end', () => resolve(data));
      } else {
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve(dest)));
        out.on('error', reject);
        res.on('error', reject);
      }
    });
    req.on('timeout', () => req.destroy(new Error('Превышено время ожидания сервера обновлений')));
    req.on('error', reject);
  });
}

function parseManifest(raw, source) {
  let data;
  try { data = JSON.parse(raw); }
  catch (_) { throw new Error('Файл обновлений не является корректным JSON'); }
  if (data.tag_name) { // GitHub Releases API
    const zips = (data.assets || []).filter((a) => /\.zip$/i.test(a.name || ''));
    const asset = zips.find((a) => /kadr|scenario/i.test(a.name || '')) || zips[0] ||
      (data.assets || [])[0];
    return {
      version: String(data.tag_name).replace(/^v/i, ''),
      url: asset && asset.browser_download_url ? asset.browser_download_url : (data.zipball_url || ''),
      notes: data.body || '',
      publishedAt: data.published_at || '',
      releaseUrl: data.html_url || ''
    };
  }
  const version = data.version || data.latest || '';
  if (!version) throw new Error('В файле обновлений нет поля version');
  const file = data.url || data.zip || data.file || '';
  const url = file && !isUrl(file) ? path.resolve(path.dirname(source), file) : file;
  return {
    version: String(version).replace(/^v/i, ''),
    url,
    notes: data.notes || data.description || '',
    publishedAt: data.publishedAt || ''
  };
}

async function readManifest(src) {
  const raw = isUrl(src) ? await request(src) : fs.readFileSync(src, 'utf8');
  return parseManifest(raw, src);
}

async function checkForUpdate(source) {
  const src = source || DEFAULT_UPDATE_SOURCE;
  try {
    const info = await readManifest(src);
    return Object.assign(info, {
      current: APP_VERSION,
      available: compareVersions(info.version, APP_VERSION) > 0,
      source: src
    });
  } catch (err) {
    // Нет интернета или GitHub недоступен — пробуем локальный файл обновлений.
    if (src !== DEFAULT_MANIFEST && fs.existsSync(DEFAULT_MANIFEST)) {
      const info = await readManifest(DEFAULT_MANIFEST);
      return Object.assign(info, {
        current: APP_VERSION,
        available: compareVersions(info.version, APP_VERSION) > 0,
        source: DEFAULT_MANIFEST,
        offlineFallback: err.message
      });
    }
    throw err;
  }
}

function runTar(args) {
  return new Promise((resolve, reject) => {
    execFile('tar', args, { windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error('Не удалось распаковать архив: ' + String(stderr || err.message).trim()));
      else resolve(stdout);
    });
  });
}

function findAppRoot(dir) {
  const candidates = [dir];
  try {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
      if (ent.isDirectory()) candidates.push(path.join(dir, ent.name));
    });
  } catch (_) { return null; }
  for (const c of candidates) {
    const pkgPath = path.join(c, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const p = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (p.name === 'kadr-script-studio' || p.main === 'main.js') return c;
      } catch (_) {}
    }
  }
  return null;
}

async function prepareZip(zipPath, workDir) {
  const temp = workDir || fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-update-'));
  fs.mkdirSync(temp, { recursive: true });
  await runTar(['-xf', zipPath, '-C', temp]);
  const root = findAppRoot(temp);
  if (!root) throw new Error('В архиве не найдено приложение «Кадр» (package.json и main.js)');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return {
    version: String(pkg.version || ''),
    stageDir: root,
    tempDir: workDir ? path.dirname(temp) : temp,
    current: APP_VERSION,
    available: compareVersions(pkg.version, APP_VERSION) > 0,
    notes: ''
  };
}

async function prepareFromUrl(info) {
  if (!info || !info.url) throw new Error('В источнике обновлений не указан архив');
  const zipUrl = isUrl(info.url)
    ? info.url
    : path.resolve(path.dirname(info.source || DEFAULT_MANIFEST), info.url);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kadr-update-'));
  const zipPath = path.join(temp, 'kadr-update.zip');
  if (isUrl(zipUrl)) await request(zipUrl, zipPath);
  else fs.copyFileSync(zipUrl, zipPath);
  const prepared = await prepareZip(zipPath, path.join(temp, 'extract'));
  return Object.assign({}, info, prepared, { tempDir: temp });
}

async function installPrepared(prepared) {
  if (!prepared || !prepared.stageDir || !fs.existsSync(prepared.stageDir)) {
    throw new Error('Обновление не подготовлено');
  }
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  const config = {
    waitPid: process.pid,
    stageDir: prepared.stageDir,
    appDir: APP_DIR,
    electronExe: process.execPath,
    tempDir: prepared.tempDir || '',
    logFile: path.join(os.tmpdir(), 'kadr-update-error.log'),
    env
  };
  const helper = path.join(os.tmpdir(), 'kadr-update-install-' + process.pid + '-' + Date.now() + '.js');
  fs.writeFileSync(helper, `'use strict';
const fs = require('fs');
const path = require('path');
const cfg = ${JSON.stringify(config, null, 2)};
function waitGone(pid, tries) {
  try { process.kill(pid, 0); } catch (e) { return; }
  if (tries <= 0) return;
  setTimeout(() => waitGone(pid, tries - 1), 250);
}
function copy(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.readdirSync(src, { withFileTypes: true }).forEach((ent) => {
    const from = path.join(src, ent.name);
    const to = path.join(dest, ent.name);
    if (ent.isDirectory()) copy(from, to);
    else fs.copyFileSync(from, to);
  });
}
waitGone(cfg.waitPid, 120);
setTimeout(() => {
  try {
    copy(cfg.stageDir, cfg.appDir);
    if (cfg.tempDir) { try { fs.rmSync(cfg.tempDir, { recursive: true, force: true }); } catch (_) {} }
    const child = require('child_process').spawn(cfg.electronExe, [cfg.appDir], {
      detached: true, stdio: 'ignore', windowsHide: false, env: cfg.env
    });
    child.unref();
  } catch (err) {
    fs.writeFileSync(cfg.logFile, String((err && err.stack) || err));
  }
  try { fs.rmSync(__filename, { force: true }); } catch (_) {}
}, 300);
`, 'utf8');
  spawn(process.execPath, [helper], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' })
  }).unref();
  return { launched: true, version: prepared.version };
}

module.exports = {
  APP_VERSION,
  DEFAULT_MANIFEST,
  DEFAULT_UPDATE_SOURCE,
  isUrl,
  compareVersions,
  parseManifest,
  checkForUpdate,
  prepareZip,
  prepareFromUrl,
  installPrepared
};
