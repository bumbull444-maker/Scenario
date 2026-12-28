/* Общий движок трёхстороннего слияния библиотек сценариев.
 * Работает и в Node.js (сервер), и в браузере / Electron (рендерер).
 * Гарантия: при расхождении правок данные не теряются — конфликтующие
 * поля остаются от локальной стороны, а вариант другой стороны
 * сохраняется копией сценария или сцены с пометкой «(конфликт)».
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KadrSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const SCRIPT_FIELDS = ['title', 'format', 'targetDuration', 'status', 'tags', 'pubDate', 'notes', 'characters', 'hooks', 'metrics', 'shootDate', 'shootTime', 'shootNotes', 'translationLang', 'deleted'];
  const SCENE_FIELDS = ['title', 'duration', 'shotType', 'visual', 'voiceover', 'dialogue', 'lines', 'cast', 'location', 'props', 'translation', 'textOnScreen', 'sfx', 'music', 'bpm', 'transition', 'mixNotes', 'image', 'notes', 'deleted'];
  const LIST_FIELDS = ['characters', 'hooks', 'metrics', 'cast', 'lines'];

  function fieldOr(value, field) {
    if (value === undefined || value === '') return LIST_FIELDS.includes(field) ? [] : (value === undefined ? '' : value);
    return value;
  }

  function uid(prefix) {
    const rnd = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    return (prefix || 'id') + '_' + rnd;
  }

  function clone(obj) {
    return obj === undefined || obj === null ? obj : JSON.parse(JSON.stringify(obj));
  }

  function emptyLibrary() {
    return { version: VERSION, scripts: [], updatedAt: Date.now() };
  }

  function canonical(value) {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(canonical);
    const out = {};
    Object.keys(value).sort().forEach((k) => { out[k] = canonical(value[k]); });
    return out;
  }

  function equal(a, b) {
    return JSON.stringify(canonical(a === undefined ? null : a)) === JSON.stringify(canonical(b === undefined ? null : b));
  }

  function sceneSignature(scene) {
    if (!scene) return null;
    const s = {};
    SCENE_FIELDS.forEach((k) => { s[k] = fieldOr(scene[k], k); });
    return canonical(s);
  }

  function scriptSignature(script) {
    if (!script) return null;
    const s = {};
    SCRIPT_FIELDS.forEach((k) => { s[k] = fieldOr(script[k], k); });
    s.scenes = (script.scenes || []).map(sceneSignature);
    return canonical(s);
  }

  function signatureOf(record, kind) {
    return kind === 'scene' ? sceneSignature(record) : scriptSignature(record);
  }

  function mergeField(field, lVal, rVal, bVal) {
    const L = fieldOr(lVal, field);
    const R = fieldOr(rVal, field);
    const B = fieldOr(bVal, field);
    if (equal(L, R)) return { value: clone(L), conflict: false };
    if (equal(L, B)) return { value: clone(R), conflict: false };
    if (equal(R, B)) return { value: clone(L), conflict: false };
    return { value: clone(L), conflict: true };
  }

  function mergeScene(L, R, B) {
    const out = { id: (L && L.id) || (R && R.id) || uid('sc') };
    let conflict = false;
    SCENE_FIELDS.forEach((k) => {
      const m = mergeField(k, L ? L[k] : '', R ? R[k] : '', B ? B[k] : '');
      out[k] = m.value;
      if (m.conflict && k !== 'deleted') conflict = true;
    });
    out.rev = Math.max((L && L.rev) || 0, (R && R.rev) || 0) + 1;
    out.updatedAt = Math.max((L && L.updatedAt) || 0, (R && R.updatedAt) || 0);
    out.deviceId = (L && L.deviceId) || (R && R.deviceId) || '';
    return { scene: out, conflict };
  }

  function mergeScript(L, R, B) {
    const base = B || {};
    const out = { id: (L && L.id) || (R && R.id) || uid('scr') };
    let conflict = false;
    let metaConflict = false;

    SCRIPT_FIELDS.forEach((k) => {
      const m = mergeField(k, L ? L[k] : '', R ? R[k] : '', base[k]);
      out[k] = m.value;
      if (m.conflict && k !== 'deleted') { conflict = true; metaConflict = true; }
    });

    // Если одна сторона удалила сценарий, а другая изменила его содержимое —
    // правки важнее удаления: восстанавливаем сценарий.
    const lAliveChanged = L && !L.deleted && !equal(scriptSignature(L), scriptSignature(base));
    const rAliveChanged = R && !R.deleted && !equal(scriptSignature(R), scriptSignature(base));
    if (L && R && (Boolean(L.deleted) !== Boolean(R.deleted))) {
      if (L.deleted && rAliveChanged) { out.deleted = false; conflict = true; }
      else if (R.deleted && lAliveChanged) { out.deleted = false; conflict = true; }
    }

    const lScenes = (L && Array.isArray(L.scenes)) ? L.scenes : [];
    const rScenes = (R && Array.isArray(R.scenes)) ? R.scenes : [];
    const bScenes = Array.isArray(base.scenes) ? base.scenes : [];
    const byId = (list, id) => list.find((x) => x && x.id === id) || null;
    const ids = [];
    const addId = (id) => { if (id && !ids.includes(id)) ids.push(id); };

    lScenes.forEach((s) => addId(s.id));
    rScenes.forEach((s) => addId(s.id));
    bScenes.forEach((s) => addId(s.id));

    const extraScenes = [];
    const mergedScenes = [];

    ids.forEach((id) => {
      const l = byId(lScenes, id);
      const r = byId(rScenes, id);
      const b = byId(bScenes, id);
      const sl = signatureOf(l, 'scene');
      const sr = signatureOf(r, 'scene');
      const sb = signatureOf(b, 'scene');
      const lChanged = !equal(sl, sb);
      const rChanged = !equal(sr, sb);

      if (lChanged && rChanged && !equal(sl, sr)) {
        const m = mergeScene(l, r, b);
        mergedScenes.push(m.scene);
        if (m.conflict) {
          const copy = clone(r || l);
          copy.id = uid('sc');
          copy.conflictOf = m.scene.id;
          copy.title = ((copy.title || 'Сцена') + ' (конфликт)').trim();
          copy.rev = (copy.rev || 0) + 1;
          copy.updatedAt = Date.now();
          extraScenes.push(copy);
          conflict = true;
        } else if (r && l) {
          mergedScenes[mergedScenes.length - 1] = m.scene;
        }
      } else if (lChanged && !rChanged) {
        if (l) mergedScenes.push(clone(l));
      } else if (!lChanged && rChanged) {
        if (r) mergedScenes.push(clone(r));
      } else if (r || l) {
        mergedScenes.push(clone(r || l));
      }
    });

    out.scenes = mergedScenes.concat(extraScenes);
    out.rev = Math.max((L && L.rev) || 0, (R && R.rev) || 0) + 1;
    out.updatedAt = Math.max((L && L.updatedAt) || 0, (R && R.updatedAt) || 0);
    out.deviceId = (L && L.deviceId) || (R && R.deviceId) || '';

    const scripts = [out];
    // При конфликте метаданных сохраняем вариант удалённой стороны отдельным
    // независимым сценарием, чтобы ни одна правка не пропала.
    if (metaConflict && R && !R.deleted) {
      const copy = clone(R);
      copy.id = uid('scr');
      copy.conflictOf = out.id;
      copy.title = ((copy.title || 'Сценарий') + ' (конфликт)').trim();
      copy.deleted = false;
      copy.rev = 1;
      copy.updatedAt = Date.now();
      (copy.scenes || []).forEach((s) => { s.id = uid('sc'); });
      scripts.push(copy);
    }
    return { scripts, conflict };
  }

  /** Трёхстороннее слияние: local и remote относительно общего base. */
  function mergeLibrary(local, remote, base) {
    const L = local && Array.isArray(local.scripts) ? local : emptyLibrary();
    const R = remote && Array.isArray(remote.scripts) ? remote : emptyLibrary();
    const B = base && Array.isArray(base.scripts) ? base : emptyLibrary();
    const byId = (lib, id) => lib.scripts.find((x) => x && x.id === id) || null;
    const ids = [];
    [L, R, B].forEach((lib) => lib.scripts.forEach((s) => { if (s && s.id && !ids.includes(s.id)) ids.push(s.id); }));

    const result = [];
    const stats = { added: 0, updated: 0, removed: 0, unchanged: 0, conflicts: 0 };
    const conflictIds = [];
    const conflictLinks = [];

    ids.forEach((id) => {
      const l = byId(L, id);
      const r = byId(R, id);
      const b = byId(B, id);
      const sl = signatureOf(l, 'script');
      const sr = signatureOf(r, 'script');
      const sb = signatureOf(b, 'script');
      const lChanged = !equal(sl, sb);
      const rChanged = !equal(sr, sb);

      let output = [];
      if (!lChanged && !rChanged) {
        if (r && !r.deleted) { output = [clone(r)]; stats.unchanged++; }
        else if (l && !l.deleted) { output = [clone(l)]; stats.unchanged++; }
      } else if (lChanged && !rChanged) {
        if (l && !l.deleted) { output = [clone(l)]; stats.added += b ? 0 : 1; if (b) stats.updated++; }
        else stats.removed++;
      } else if (!lChanged && rChanged) {
        if (r && !r.deleted) { output = [clone(r)]; stats.added += b ? 0 : 1; if (b) stats.updated++; }
        else stats.removed++;
      } else if (equal(sl, sr)) {
        if (r && !r.deleted) { output = [clone(r)]; stats.updated++; }
        else stats.removed++;
      } else {
        const m = mergeScript(l, r, b);
        output = m.scripts.filter((s) => !s.deleted);
        if (m.conflict) { stats.conflicts++; conflictIds.push(id); }
        output.forEach((s) => result.push(s));
        stats.updated++;
        return;
      }
      output.forEach((s) => result.push(s));
    });

    result.forEach((s) => {
      if (s.conflictOf) conflictLinks.push({ kind: 'script', originalId: s.conflictOf, copyId: s.id, title: s.title });
      (s.scenes || []).forEach((sc) => {
        if (sc && sc.conflictOf) {
          conflictLinks.push({ kind: 'scene', originalId: sc.conflictOf, copyId: sc.id, scriptId: s.id, title: sc.title });
        }
      });
    });

    return {
      library: { version: VERSION, scripts: result, updatedAt: Date.now() },
      stats,
      conflictIds,
      conflictLinks
    };
  }

  return {
    VERSION,
    SCRIPT_FIELDS,
    SCENE_FIELDS,
    uid,
    clone,
    equal,
    emptyLibrary,
    sceneSignature,
    scriptSignature,
    mergeField,
    mergeScene,
    mergeScript,
    mergeLibrary
  };
});
