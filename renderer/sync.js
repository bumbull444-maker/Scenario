(function (KDR) {
  'use strict';

  const core = window.KadrSync;
  const statusListeners = [];
  let timer = null;
  let poll = null;
  let running = false;
  let dirty = false;

  const status = {
    state: 'idle',
    message: 'Синхронизация выключена',
    lastSyncAt: 0,
    stats: null,
    conflictIds: [],
    conflictLinks: []
  };

  function emitStatus(patch) {
    Object.assign(status, patch || {});
    statusListeners.forEach((fn) => fn(status));
  }

  function onStatus(fn) {
    statusListeners.push(fn);
    fn(status);
    return () => statusListeners.splice(statusListeners.indexOf(fn), 1);
  }

  function mode() { return KDR.Store.state.settings.syncMode || 'off'; }
  function enabled() { return mode() !== 'off'; }
  function encrypted() { return Boolean(KDR.Store.state.settings.encrypt); }
  function apiHeaders(settings) {
    return { 'Content-Type': 'application/json', 'X-Sync-Token': settings.token || '' };
  }
  function shortDevice(id) { return 'Устройство ' + String(id || '').slice(-4); }

  async function decryptSafe(envelope, passphrase) {
    try {
      return await KDR.Crypto.decryptJson(envelope, passphrase);
    } catch (_) {
      throw new Error('Не удалось расшифровать библиотеку — проверьте пароль шифрования');
    }
  }

  function collectConflictLinks(library) {
    const links = [];
    (library.scripts || []).forEach((s) => {
      if (s.conflictOf) links.push({ kind: 'script', originalId: s.conflictOf, copyId: s.id, title: s.title });
      (s.scenes || []).forEach((sc) => {
        if (sc && sc.conflictOf) links.push({ kind: 'scene', originalId: sc.conflictOf, copyId: sc.id, scriptId: s.id, title: sc.title });
      });
    });
    return links;
  }

  function refreshConflicts() {
    const links = collectConflictLinks(KDR.Store.state.library);
    emitStatus({ conflictLinks: links, conflictIds: links.filter((l) => l.kind === 'script').map((l) => l.originalId) });
    return links;
  }

  function recordLocalHistory(before) {
    if (mode() !== 'folder' || !KDR.Store.state.settings.autoSync) return;
    const s = KDR.Store.state.settings;
    if (core.equal(before.scripts, KDR.Store.state.library.scripts)) return;
    s.folderHistory = s.folderHistory || [];
    s.folderHistory.unshift({ savedAt: Date.now(), library: core.clone(before) });
    s.folderHistory = s.folderHistory.slice(0, 20);
  }

  async function syncEncryptedServer(settings, local, base) {
    const url = settings.serverUrl.replace(/\/+$/, '');
    for (let attempt = 0; attempt < 4; attempt++) {
      const get = await fetch(url + '/api/blob', { headers: apiHeaders(settings) });
      const data = await get.json();
      if (!get.ok || !data.ok) throw new Error(data.error || 'Ошибка чтения зашифрованного блоба');
      let remote = core.emptyLibrary();
      if (data.blob) remote = await decryptSafe(data.blob, settings.passphrase);
      const merged = core.mergeLibrary(local, remote, base);
      const envelope = await KDR.Crypto.encryptJson(merged.library, settings.passphrase);
      const push = await fetch(url + '/api/blob', {
        method: 'POST', headers: apiHeaders(settings),
        body: JSON.stringify({ blob: envelope, expectedVersion: data.version || 0 })
      });
      const res = await push.json().catch(() => ({}));
      if (push.status === 409 && res.conflict) continue;
      if (!push.ok || !res.ok) throw new Error(res.error || 'Ошибка записи зашифрованного блоба');
      return merged;
    }
    throw new Error('Слишком много одновременных правок, повторите синхронизацию');
  }

  async function syncEncryptedFolder(settings, local, base) {
    const file = 'kadr-encrypted.json';
    const remoteEnv = await window.kadrAPI.folderRead({ folderPath: settings.folderPath, fileName: file });
    let remote = core.emptyLibrary();
    if (remoteEnv && remoteEnv.error) throw new Error(remoteEnv.error);
    if (remoteEnv && remoteEnv.encrypted) remote = await decryptSafe(remoteEnv, settings.passphrase);
    const merged = core.mergeLibrary(local, remote, base);
    const envelope = await KDR.Crypto.encryptJson(merged.library, settings.passphrase);
    const w = await window.kadrAPI.folderWrite(settings.folderPath, envelope, file);
    if (!w || !w.ok) throw new Error((w && w.error) || 'Не удалось записать зашифрованный файл');
    return merged;
  }

  async function syncNow(options) {
    const opts = options || {};
    if (running) { dirty = true; return { ok: true, skipped: true }; }
    const s = KDR.Store.state;
    const settings = s.settings;
    if (!enabled()) {
      if (!opts.silent) emitStatus({ state: 'idle', message: 'Синхронизация выключена' });
      return { ok: false, message: 'Синхронизация выключена' };
    }
    if (mode() === 'folder' && !settings.folderPath) {
      emitStatus({ state: 'error', message: 'Не выбрана папка синхронизации' });
      return { ok: false, error: 'Не выбрана папка синхронизации' };
    }
    if (mode() === 'server' && (!settings.serverUrl || !settings.token)) {
      emitStatus({ state: 'error', message: 'Укажите адрес сервера и токен' });
      return { ok: false, error: 'Укажите адрес сервера и токен' };
    }
    if (encrypted() && (!settings.passphrase || !KDR.Crypto.supported())) {
      const msg = KDR.Crypto.supported() ? 'Укажите пароль шифрования' : 'Браузер не поддерживает Web Crypto (нужен localhost/HTTPS)';
      emitStatus({ state: 'error', message: msg });
      return { ok: false, error: msg };
    }

    running = true;
    dirty = false;
    if (!opts.silent) emitStatus({ state: 'syncing', message: 'Синхронизация…' });
    try {
      const local = s.library;
      const before = core.clone(local);
      const base = settings.syncBase || core.emptyLibrary();
      let merged;
      let stats = null;
      let conflictIds = [];
      let conflictLinks = [];

      if (encrypted()) {
        const res = mode() === 'folder'
          ? await syncEncryptedFolder(settings, local, base)
          : await syncEncryptedServer(settings, local, base);
        merged = res.library;
        stats = res.stats;
        conflictIds = res.conflictIds;
        conflictLinks = res.conflictLinks || [];
      } else if (mode() === 'folder') {
        const remote = await window.kadrAPI.folderRead(settings.folderPath);
        if (remote && remote.error) throw new Error(remote.error);
        let result;
        if (!remote || !Array.isArray(remote.scripts)) {
          result = { library: core.clone(local), stats: null, conflictIds: [], conflictLinks: [] };
          const w = await window.kadrAPI.folderWrite(settings.folderPath, result.library);
          if (!w || !w.ok) throw new Error((w && w.error) || 'Не удалось записать файл синхронизации');
        } else {
          result = core.mergeLibrary(local, remote, base);
          const w = await window.kadrAPI.folderWrite(settings.folderPath, result.library);
          if (!w || !w.ok) throw new Error((w && w.error) || 'Не удалось записать файл синхронизации');
        }
        merged = result.library; stats = result.stats; conflictIds = result.conflictIds; conflictLinks = result.conflictLinks || [];
      } else {
        const url = settings.serverUrl.replace(/\/+$/, '') + '/api/sync';
        const res = await fetch(url, {
          method: 'POST', headers: apiHeaders(settings),
          body: JSON.stringify({ library: local, base })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || ('Ошибка сервера ' + res.status));
        merged = data.library;
        stats = data.stats || null;
        conflictIds = data.conflictIds || [];
        conflictLinks = data.conflictLinks || [];
      }

      recordLocalHistory(before);
      KDR.Store.replaceLibrary(merged, merged);
      const conflicts = conflictIds.length;
      const msg = conflicts
        ? 'Синхронизировано · конфликтов: ' + conflicts + ' (сохранены копии)'
        : 'Синхронизировано · ' + merged.scripts.length + ' сценариев' + (encrypted() ? ' · шифрование' : '');
      emitStatus({
        state: 'ok', message: msg, lastSyncAt: Date.now(),
        stats, conflictIds, conflictLinks
      });
      await KDR.Store.saveNow();
      heartbeat();
      return { ok: true, conflicts, conflictLinks, stats, message: msg };
    } catch (err) {
      const msg = 'Ошибка синхронизации: ' + (err.message || String(err));
      emitStatus({ state: 'error', message: msg });
      return { ok: false, error: msg };
    } finally {
      running = false;
      if (dirty) { dirty = false; scheduleSync(600); }
    }
  }

  function scheduleSync(delay) {
    if (!enabled() || !KDR.Store.state.settings.autoSync) return;
    clearTimeout(timer);
    timer = setTimeout(() => { syncNow({ silent: true }); }, delay || 1400);
  }

  async function checkServer() {
    const settings = KDR.Store.state.settings;
    try {
      const base = String(settings.serverUrl || '').replace(/\/+$/, '');
      const res = await fetch(base + '/api/health');
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error('Сервер не отвечает корректно');
      const endpoint = encrypted() ? '/api/blob' : '/api/library';
      const auth = await fetch(base + endpoint, { headers: apiHeaders(settings) });
      if (!auth.ok) {
        const body = await auth.json().catch(() => ({}));
        throw new Error(body.error || 'Токен не принят сервером');
      }
      if (encrypted()) {
        const blobData = await auth.json();
        if (blobData.blob) await decryptSafe(blobData.blob, settings.passphrase);
      }
      return { ok: true, scripts: data.scripts, encrypted: encrypted() };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  }

  async function getHistory() {
    const settings = KDR.Store.state.settings;
    if (mode() === 'server') {
      try {
        const res = await fetch(settings.serverUrl.replace(/\/+$/, '') + '/api/history', { headers: apiHeaders(settings) });
        const data = await res.json();
        return data.ok ? data.versions : [];
      } catch (_) { return []; }
    }
    return (settings.folderHistory || []).map((h, i) => ({ file: 'local-' + i, savedAt: h.savedAt, scripts: h.library.scripts.length }));
  }

  async function restoreVersion(file) {
    const settings = KDR.Store.state.settings;
    if (mode() === 'server') {
      const base = settings.serverUrl.replace(/\/+$/, '');
      const res = await fetch(base + '/api/restore', {
        method: 'POST', headers: apiHeaders(settings), body: JSON.stringify({ file })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Не удалось восстановить версию' };
      let library = data.library;
      if (data.encrypted) {
        let envelope = data.blob;
        if (!envelope) {
          const blobRes = await fetch(base + '/api/blob', { headers: apiHeaders(settings) });
          const blobData = await blobRes.json();
          envelope = blobData.blob;
        }
        if (!envelope) return { ok: false, error: 'Зашифрованный снимок пуст' };
        if (!settings.passphrase) return { ok: false, error: 'Для восстановления зашифрованного снимка укажите пароль шифрования' };
        library = await decryptSafe(envelope, settings.passphrase);
      }
      if (!library) return { ok: false, error: 'Снимок не содержит библиотеку' };
      KDR.Store.replaceLibrary(library, library);
      await KDR.Store.saveNow();
      return { ok: true, restored: file };
    }
    const m = /^local-(\d+)$/.exec(file);
    const snap = m && (settings.folderHistory || [])[Number(m[1])];
    if (!snap) return { ok: false, error: 'Снимок не найден' };
    KDR.Store.replaceLibrary(snap.library, snap.library);
    return syncNow();
  }

  async function heartbeat() {
    if (!enabled()) return;
    const settings = KDR.Store.state.settings;
    const script = KDR.Store.activeScript();
    const device = {
      deviceId: settings.deviceId,
      deviceName: shortDevice(settings.deviceId),
      scriptId: script ? script.id : '',
      scriptTitle: script ? script.title : ''
    };
    try {
      if (mode() === 'server') {
        await fetch(settings.serverUrl.replace(/\/+$/, '') + '/api/presence', {
          method: 'POST', headers: apiHeaders(settings), body: JSON.stringify(device)
        });
      } else if (window.kadrAPI && window.kadrAPI.folderPresence) {
        await window.kadrAPI.folderPresence(settings.folderPath, device);
      }
    } catch (_) {}
  }

  async function getPresence() {
    if (!enabled()) return [];
    const settings = KDR.Store.state.settings;
    try {
      if (mode() === 'server') {
        const res = await fetch(settings.serverUrl.replace(/\/+$/, '') + '/api/presence', { headers: apiHeaders(settings) });
        const data = await res.json();
        return data.ok ? data.devices : [];
      }
      if (window.kadrAPI && window.kadrAPI.folderPresence) {
        const data = await window.kadrAPI.folderPresence(settings.folderPath, null);
        return data.devices || [];
      }
    } catch (_) {}
    return [];
  }

  function start() {
    KDR.Store.onChange((reason) => {
      if (reason === 'sync-status' || reason === 'library') return;
      scheduleSync();
    });
    poll = setInterval(() => {
      if (!enabled()) return;
      heartbeat();
      if (KDR.Store.state.settings.autoSync && !running) syncNow({ silent: true });
    }, 8000);
    window.addEventListener('online', () => { if (enabled()) syncNow({ silent: true }); });
    window.addEventListener('focus', () => { if (enabled()) syncNow({ silent: true }); });
  }

  KDR.Sync = {
    status, onStatus, syncNow, scheduleSync, checkServer, start,
    enabled, mode, encrypted, getHistory, restoreVersion, heartbeat, getPresence, shortDevice,
    refreshConflicts, collectConflictLinks
  };
})(window.KDR = window.KDR || {});
