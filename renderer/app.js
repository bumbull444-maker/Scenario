(function (KDR) {
  'use strict';

  const core = window.KadrSync;
  const $ = (id) => document.getElementById(id);
  let searchQuery = '';
  let modalClose = null;
  let draggingSceneId = null;
  let showChecklist = true;
  let showReplace = false;
  let presenceDevices = [];
  let presenceAt = 0;
  let updatePrepared = null;
  const tele = { open: false, playing: false, elapsed: 0, font: 34, timer: null, current: 0 };

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(message, kind) {
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = message;
    $('toast-root').appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function openModal(title, bodyHtml, width, onMount) {
    closeModal();
    const root = $('modal-root');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal" style="max-width:' + (width || 600) + 'px">' +
      '<div class="modal-head"><span>' + esc(title) + '</span><button data-modal-close title="Закрыть">×</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div></div></div>';
    const backdrop = root.querySelector('.modal-backdrop');
    const close = () => { root.innerHTML = ''; modalClose = null; };
    modalClose = close;
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop || e.target.closest('[data-modal-close]')) close(); });
    if (onMount) onMount(root.querySelector('.modal'), close);
    return close;
  }

  function closeModal() { if (modalClose) modalClose(); }

  function confirmDialog(title, text) {
    return new Promise((resolve) => {
      openModal(title, '<p style="margin:0 0 16px">' + esc(text) + '</p>' +
        '<div class="row-actions" style="justify-content:flex-end"><button class="btn" data-no>Отмена</button>' +
        '<button class="btn primary" data-yes>Продолжить</button></div>', 440, (modal, close) => {
        modal.querySelector('[data-no]').onclick = () => { close(); resolve(false); };
        modal.querySelector('[data-yes]').onclick = () => { close(); resolve(true); };
      });
    });
  }

  // --- Отрисовка ---
  function renderHeader() {
    const script = KDR.Store.activeScript();
    const titleInput = $('script-title');
    if (titleInput.value !== (script ? script.title : '')) titleInput.value = script ? script.title : '';
    if (!script) { $('header-stats').innerHTML = ''; return; }
    const st = KDR.scriptStats(script);
    $('header-stats').innerHTML =
      '<span class="chip"><b>' + st.duration + ' с</b> / цель ' + st.target + ' с</span>' +
      '<span class="chip">' + st.words + ' слов · ' + st.pace + ' сл/с</span>' +
      '<span class="chip' + (st.warnings.length ? ' warn' : '') + '">' +
      (st.warnings.length ? '⚠ ' + st.warnings.length + ' замет.' : '✓ темп ок') + '</span>';
  }

  function renderSidebar() {
    const s = KDR.Store.state;
    const q = searchQuery.trim().toLowerCase();
    const list = s.library.scripts.filter((sc) => !q ||
      (sc.title + ' ' + (sc.tags || '') + ' ' + (sc.status || '')).toLowerCase().includes(q));
    $('script-list').innerHTML = list.length ? list.map((sc) => {
      const d = KDR.totalDuration(sc);
      const active = sc.id === s.settings.activeScriptId ? ' active' : '';
      return '<div class="script-item' + active + '" data-script="' + esc(sc.id) + '">' +
        '<div class="si-title">' + esc(sc.title || 'Без названия') + '</div>' +
        '<div class="si-meta"><span>' + d + ' с</span><span>' + esc(sc.format || '9:16') + '</span>' +
        '<span>' + esc(sc.status || 'Черновик') + '</span><span>' + (sc.scenes || []).length + ' сцен</span></div>' +
        '<div class="si-actions">' +
          '<button data-act="duplicate" title="Дублировать">⧉</button>' +
          '<button data-act="delete" class="danger" title="Удалить">✕</button>' +
        '</div></div>';
    }).join('') : '<div class="hint" style="padding:16px 10px;text-align:center">Сценарии не найдены</div>';
    renderSyncFooter();
  }

  function renderSyncFooter() {
    const st = KDR.Sync.status;
    const modeName = { off: 'Выключена', folder: 'Общая папка', server: 'Сервер' }[KDR.Sync.mode()] || 'Выключена';
    const last = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : 'ещё не было';
    const conflicts = (st.conflictLinks || KDR.Sync.collectConflictLinks(KDR.Store.state.library)).length;
    $('sidebar-sync').innerHTML =
      '<div style="display:flex;align-items:center;gap:7px"><span class="dot ' + esc(st.state) + '"></span>' +
      '<b>Синхронизация: ' + esc(modeName) + '</b>' + (KDR.Sync.encrypted() ? '<span title="Сквозное шифрование">🔒</span>' : '') + '</div>' +
      '<div style="margin-top:3px">' + esc(st.message) + (st.lastSyncAt ? ' · ' + last : '') + '</div>' +
      (conflicts ? '<div class="sync-alert" id="btn-conflict-alert">⚠ Конфликтов: ' + conflicts + ' — разобрать →</div>' : '') +
      (presenceDevices.length > 1 ? '<div class="hint" style="margin-top:3px">● Устройств в работе: ' + presenceDevices.length + '</div>' : '');
  }

  function renderMeta() {
    const script = KDR.Store.activeScript();
    if (!script) { $('script-meta').innerHTML = ''; $('warnings').innerHTML = ''; return; }
    $('script-meta').innerHTML =
      '<div class="meta-field">Формат <select data-meta="format">' +
        Object.keys(KDR.FORMATS).map((f) => '<option value="' + esc(f) + '"' + (script.format === f ? ' selected' : '') + '>' + esc(KDR.FORMATS[f]) + '</option>').join('') +
      '</select></div>' +
      '<div class="meta-field">Цель <input type="number" min="5" max="600" data-meta="targetDuration" value="' + esc(script.targetDuration) + '" /> с</div>' +
      '<div class="meta-field">' + [15, 30, 60, 90].map((v) =>
        '<button class="preset-chip" data-preset="' + v + '" title="Цель ' + v + ' с">' + v + 'с</button>').join('') + '</div>' +
      '<div class="meta-field">Статус <select data-meta="status">' +
        KDR.STATUSES.map((x) => '<option' + (script.status === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') +
      '</select></div>' +
      '<div class="meta-sep"></div>' +
      '<div class="meta-field">Теги <input type="text" data-meta="tags" placeholder="хуки, съёмка…" value="' + esc(script.tags) + '" /></div>' +
      '<div class="meta-field">Публикация <input type="date" data-meta="pubDate" value="' + esc(script.pubDate || '') + '" /></div>' +
      '<div class="meta-note"><div class="meta-field" style="width:100%">Заметки <input type="text" data-meta="notes" placeholder="Общие заметки к сценарию…" value="' + esc(script.notes) + '" /></div></div>';
    renderWarnings();
  }

  function renderWarnings() {
    const script = KDR.Store.activeScript();
    if (!script) { $('warnings').innerHTML = ''; return; }
    const warns = KDR.scriptStats(script).warnings;
    $('warnings').innerHTML = warns.map((w) => '<div class="warning">⚠ ' + esc(w) + '</div>').join('');
  }

  function renderTimeline() {
    const script = KDR.Store.activeScript();
    if (!script) { $('timeline').innerHTML = ''; return; }
    const stats = KDR.scriptStats(script);
    const total = Math.max(1, stats.duration);
    const pxPerSec = Math.max(6, Math.min(22, ($('timeline').clientWidth - 40) / total));
    const width = Math.round(Math.max(total * pxPerSec, 120));
    const hookPos = Math.min(width - 2, Math.round(3 * pxPerSec));
    $('timeline').innerHTML =
      '<div class="tl-head"><b>Лента хронометража</b>' +
        '<span>' + stats.timings.length + ' сцен · ' + stats.duration + ' с / цель ' + stats.target + ' с</span>' +
        '<span class="hint">Тяните правый край сцены, чтобы изменить длительность</span>' +
        '<div class="tl-actions"><button class="btn small" data-tl="fit">⟳ Подогнать под текст</button>' +
        '<button class="btn small" data-tl="replace">⌕ Найти / заменить</button></div></div>' +
      '<div class="tl-track" style="max-width:' + width + 'px">' +
        stats.timings.map((t) => {
          const w = Math.max(18, Math.round(t.scene.duration * pxPerSec));
          const need = KDR.speakSeconds(t.scene.voiceover) + KDR.speakSeconds(t.scene.dialogue);
          const cls = (t.index === 0 ? ' hook' : '') + (need > t.scene.duration + 0.5 ? ' overload' : '');
          return '<div class="tl-seg' + cls + '" data-tl-scene="' + esc(t.scene.id) + '" style="width:' + w + 'px" title="' +
            esc((t.index + 1) + '. ' + (t.scene.title || 'Сцена') + ' · ' + t.scene.duration + ' с · ' + KDR.timecode(t.start) + '–' + KDR.timecode(t.end)) + '">' +
            '<span class="tl-num">' + (t.index + 1) + ' · ' + t.scene.duration + 'с</span>' +
            '<span class="tl-lbl">' + esc(t.scene.title || 'Сцена') + '</span>' +
            '<span class="tl-resize" data-tl-resize="' + esc(t.scene.id) + '" title="Изменить длительность"></span></div>';
        }).join('') +
        '<div class="tl-zone" style="left:' + hookPos + 'px" title="Хук: первые 3 секунды"></div>' +
      '</div>' +
      '<div class="tl-foot"><span>00:00 · хук до 3 с</span><span>' + KDR.timecode(stats.duration) + ' · темп: ' + stats.pace + ' слов/с</span></div>';
    bindTimelineDrag(pxPerSec);
  }

  function bindTimelineDrag(pxPerSec) {
    const tl = $('timeline');
    tl.querySelectorAll('[data-tl="fit"]').forEach((b) => b.onclick = () => {
      const script = KDR.Store.activeScript();
      if (!script) return;
      const changed = KDR.fitDurations(script);
      KDR.Store.update(() => {}, 'scene-fit');
      renderAll();
      toast(changed ? ('Длительность подогнана для ' + changed + ' сцен') : 'Все сцены уже соответствуют тексту', 'ok');
    });
    tl.querySelectorAll('[data-tl="replace"]').forEach((b) => b.onclick = () => { showReplace = !showReplace; renderReplaceBar(); });
    tl.querySelectorAll('[data-tl-scene]').forEach((seg) => {
      seg.onclick = (e) => {
        if (e.target.closest('[data-tl-resize]')) return;
        const card = $('scenes').querySelector('[data-scene-id="' + seg.dataset.tlScene + '"]');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });
    const handle = tl.querySelector('[data-tl-resize]');
    if (!handle) return;
    handle.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = handle.dataset.tlResize;
      const script = KDR.Store.activeScript();
      const sc = script && script.scenes.find((x) => x.id === id);
      if (!sc) return;
      const startX = e.clientX;
      const startDur = Number(sc.duration) || 1;
      document.body.style.cursor = 'ew-resize';
      const onMove = (ev) => {
        const delta = Math.round((ev.clientX - startX) / pxPerSec);
        const nd = Math.min(600, Math.max(1, startDur + delta));
        if (nd !== Number(sc.duration)) {
          sc.duration = nd;
          KDR.Store.touchScene(sc);
          KDR.Store.touchScript(script);
          KDR.Store.update(() => {}, 'scene-resize');
          refreshDerived();
        }
      };
      const onUp = () => {
        document.body.style.cursor = '';
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        renderScenes();
        renderSidebar();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };
  }

  function renderChecklist() {
    const script = KDR.Store.activeScript();
    if (!script) { $('checklist-bar').innerHTML = ''; return; }
    const cl = KDR.checklist(script);
    $('checklist-bar').innerHTML =
      '<div class="checklist-head" data-cl-toggle><span>✓ Чек-лист перед публикацией:</span>' +
        '<b>' + cl.passed + ' / ' + cl.total + '</b>' +
        '<span class="hint">' + (cl.passed === cl.total ? 'Готово к съёмке' : 'Есть что поправить') + '</span>' +
        '<span class="cl-toggle">' + (showChecklist ? 'свернуть ▲' : 'показать ▼') + '</span></div>' +
      (showChecklist ? '<div class="checklist-items">' + cl.items.map((i) =>
        '<div class="cl-item' + (i.ok ? '' : ' bad') + '"><span class="cl-mark">' + (i.ok ? '✓' : '⚠') + '</span>' +
        '<div>' + esc(i.label) + (i.ok ? '' : '<div class="cl-hint">' + esc(i.hint) + '</div>') + '</div></div>'
      ).join('') + '</div>' : '');
    $('checklist-bar').querySelector('[data-cl-toggle]').onclick = () => {
      showChecklist = !showChecklist;
      renderChecklist();
    };
  }

  function renderReplaceBar() {
    const slot = $('replace-slot');
    if (!showReplace) { slot.innerHTML = ''; return; }
    slot.innerHTML = '<div class="replace-bar"><b>Найти / заменить в сценарии</b>' +
      '<input id="rep-find" placeholder="что найти" />' +
      '<input id="rep-with" placeholder="на что заменить" />' +
      '<button class="btn primary small" id="rep-apply">Заменить все</button>' +
      '<button class="btn small" id="rep-close">Закрыть</button>' +
      '<span class="hint" id="rep-count"></span></div>';
    const find = slot.querySelector('#rep-find');
    const count = () => {
      const q = find.value.trim().toLowerCase();
      const script = KDR.Store.activeScript();
      let n = 0;
      if (q && script) script.scenes.forEach((sc) => ['title', 'visual', 'voiceover', 'dialogue', 'textOnScreen', 'sfx', 'music', 'transition', 'mixNotes', 'notes']
        .forEach((f) => { if (String(sc[f] || '').toLowerCase().includes(q)) n++; }));
      slot.querySelector('#rep-count').textContent = q ? ('совпадений в полях: ' + n) : '';
    };
    find.oninput = count;
    slot.querySelector('#rep-apply').onclick = () => {
      const q = find.value.trim();
      if (!q) return;
      const to = slot.querySelector('#rep-with').value;
      const script = KDR.Store.activeScript();
      if (!script) return;
      let n = 0;
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      script.scenes.forEach((sc) => {
        ['title', 'visual', 'voiceover', 'dialogue', 'textOnScreen', 'sfx', 'music', 'transition', 'mixNotes', 'notes'].forEach((f) => {
          if (typeof sc[f] === 'string' && re.test(sc[f])) {
            sc[f] = sc[f].replace(re, to);
            sc.rev = (sc.rev || 0) + 1;
            sc.updatedAt = Date.now();
            n++;
          }
        });
      });
      if (n) {
        KDR.Store.touchScript(script);
        KDR.Store.update(() => {}, 'replace');
        renderAll();
        toast('Заменено в ' + n + ' полях', 'ok');
      } else toast('Совпадений не найдено');
    };
    slot.querySelector('#rep-close').onclick = () => { showReplace = false; renderReplaceBar(); };
    find.focus();
  }

  function openTemplatesModal() {
    const body = '<div class="hint" style="margin-bottom:12px">Выберите готовую структуру — сценарий создастся с заполненными сценами и таймкодами.</div>' +
      KDR.TEMPLATES.map((t) => '<div class="tpl-card" data-tpl="' + esc(t.id) + '"><b>' + esc(t.name) + '</b>' +
        '<div class="hint">' + esc(t.desc) + ' · ' + t.scenes.length + ' сцен · ' + t.targetDuration + ' с</div></div>').join('');
    openModal('Шаблоны сценариев', body, 560, (modal, close) => {
      modal.querySelectorAll('[data-tpl]').forEach((el) => {
        el.onclick = () => {
          const tpl = KDR.TEMPLATES.find((x) => x.id === el.dataset.tpl);
          if (!tpl) return;
          const script = KDR.createFromTemplate(tpl);
          KDR.Store.update((s) => { s.library.scripts.unshift(script); s.settings.activeScriptId = script.id; }, 'script-template');
          close();
          renderAll();
          toast('Создан сценарий по шаблону «' + tpl.name + '»', 'ok');
        };
      });
    });
  }

  function sceneHtml(t) {
    const sc = t.scene;
    const voiceWords = KDR.words(sc.voiceover);
    const read = KDR.speakSeconds(sc.voiceover) + KDR.speakSeconds(sc.dialogue);
    return '<div class="scene-card" data-scene-id="' + esc(sc.id) + '" draggable="true">' +
      '<div class="scene-head">' +
        '<span class="drag-handle" title="Перетащить для изменения порядка">⋮⋮</span>' +
        '<span class="scene-num">' + (t.index + 1) + '</span>' +
        '<span class="scene-tc" data-tc>' + KDR.timecode(t.start) + ' → ' + KDR.timecode(t.end) + '</span>' +
        (read > Number(sc.duration || 0) + 0.5 ? '<span class="chip warn" title="Текст не успевается">перегруз</span>' : '') +
        '<input class="scene-title" data-field="title" value="' + esc(sc.title) + '" placeholder="Название сцены" />' +
        '<div class="scene-dur"><input type="number" min="1" max="600" data-field="duration" value="' + esc(sc.duration) + '" /> с</div>' +
        '<select data-field="shotType" title="План">' +
          KDR.SHOT_TYPES.map((x) => '<option' + (sc.shotType === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') +
        '</select>' +
        '<div class="scene-tools">' +
          '<button data-act="fit" title="Подогнать длительность по тексту">⟳</button>' +
          '<button data-act="up" title="Выше">↑</button>' +
          '<button data-act="down" title="Ниже">↓</button>' +
          '<button data-act="duplicate" title="Дублировать сцену">⧉</button>' +
          '<button data-act="delete" class="danger" title="Удалить сцену">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="scene-body">' +
        '<div class="field"><label>Визуал / что в кадре <button class="btn small" data-act="image" style="padding:1px 6px;font-size:11px">' +
          (sc.image ? '🖼 Заменить референс' : '+ Референс') + '</button></label>' +
          '<textarea data-field="visual" placeholder="Опишите действие, план, движение камеры…">' + esc(sc.visual) + '</textarea>' +
          (sc.image ? '<img class="scene-thumb" src="' + esc(sc.image) + '" alt="Референс сцены" />' : '') + '</div>' +
        '<div class="field"><label>Закадровый текст <span data-words>' + voiceWords + ' слов · ~' + read + ' с чтения</span></label>' +
          '<textarea class="big" data-field="voiceover" placeholder="Текст, который звучит за кадром…">' + esc(sc.voiceover) + '</textarea></div>' +
        '<details class="field extra">' +
          '<summary>Текст на экране · реплики · звук · технический лист · примечание</summary>' +
          '<div class="extra-grid">' +
            '<div class="field"><label>Текст на экране</label><textarea data-field="textOnScreen" placeholder="Титр, подпись, оверлей…">' + esc(sc.textOnScreen) + '</textarea></div>' +
            '<div class="field"><label>Реплики / диалог</label><textarea data-field="dialogue" placeholder="Слова героев в кадре…">' + esc(sc.dialogue) + '</textarea></div>' +
            '<div class="field"><label>Звук / эффекты</label><textarea data-field="sfx" placeholder="Эффекты, паузы, акценты…">' + esc(sc.sfx) + '</textarea></div>' +
          '</div>' +
          '<div class="extra-grid two" style="margin-top:12px">' +
            '<div class="field"><label>Музыка / трек</label><textarea style="min-height:44px" data-field="music" placeholder="Композиция или настроение…">' + esc(sc.music) + '</textarea></div>' +
            '<div class="field"><label>BPM</label><input type="text" data-field="bpm" value="' + esc(sc.bpm) + '" placeholder="напр. 110" style="padding:7px 9px;border-radius:7px;border:1px solid var(--border);background:var(--bg)" /></div>' +
            '<div class="field"><label>Переход</label><input type="text" data-field="transition" value="' + esc(sc.transition) + '" placeholder="Склейка, взмах, затемнение…" style="padding:7px 9px;border-radius:7px;border:1px solid var(--border);background:var(--bg)" /></div>' +
            '<div class="field"><label>Сведение / микс</label><input type="text" data-field="mixNotes" value="' + esc(sc.mixNotes) + '" placeholder="Громкость голоса, приглушить музыку…" style="padding:7px 9px;border-radius:7px;border:1px solid var(--border);background:var(--bg)" /></div>' +
          '</div>' +
          '<div class="field" style="margin-top:12px"><label>Примечание</label>' +
            '<textarea style="min-height:44px" data-field="notes" placeholder="Для оператора, монтажёра или себя…">' + esc(sc.notes) + '</textarea></div>' +
        '</details>' +
      '</div></div>';
  }

  function renderScenes() {
    const script = KDR.Store.activeScript();
    if (!script) { $('scenes').innerHTML = ''; return; }
    const stats = KDR.scriptStats(script);
    $('scenes').innerHTML = stats.timings.map(sceneHtml).join('');
    $('btn-add-scene').disabled = false;
  }

  function refreshDerived() {
    renderHeader();
    renderWarnings();
    renderChecklist();
    renderTimeline();
    const script = KDR.Store.activeScript();
    if (!script) return;
    KDR.sceneTimings(script).forEach((t) => {
      const el = $('scenes').querySelector('[data-scene-id="' + t.scene.id + '"]');
      if (!el) return;
      const tc = el.querySelector('[data-tc]');
      if (tc) tc.textContent = KDR.timecode(t.start) + ' → ' + KDR.timecode(t.end);
      const dur = el.querySelector('[data-field="duration"]');
      if (dur && Number(dur.value) !== Number(t.scene.duration)) dur.value = t.scene.duration;
      const words = el.querySelector('[data-words]');
      const read = KDR.speakSeconds(t.scene.voiceover) + KDR.speakSeconds(t.scene.dialogue);
      if (words) words.textContent = KDR.words(t.scene.voiceover) + ' слов · ~' + read + ' с чтения';
      const head = el.querySelector('.scene-head');
      if (head) {
        const old = head.querySelector('.chip.warn');
        const overloaded = read > Number(t.scene.duration || 0) + 0.5;
        if (overloaded && !old) {
          const badge = document.createElement('span');
          badge.className = 'chip warn';
          badge.title = 'Текст не успевается';
          badge.textContent = 'перегруз';
          head.insertBefore(badge, head.querySelector('.scene-title'));
        } else if (!overloaded && old) old.remove();
      }
    });
  }

  function renderAll() {
    renderSidebar();
    renderHeader();
    renderMeta();
    renderTimeline();
    renderChecklist();
    renderReplaceBar();
    renderScenes();
    renderSyncFooter();
  }

  // --- Действия со сценариями и сценами ---
  function selectScript(id) {
    KDR.Store.update((s) => { s.settings.activeScriptId = id; }, 'select');
    renderAll();
  }

  function newScript() {
    const sc = KDR.makeScript();
    KDR.Store.update((s) => {
      s.library.scripts.unshift(sc);
      s.settings.activeScriptId = sc.id;
    }, 'script-new');
    renderAll();
    $('script-title').focus();
    $('script-title').select();
    toast('Новый сценарий создан');
  }

  async function duplicateScript(id) {
    const src = KDR.Store.getScript(id);
    if (!src) return;
    const copy = KDR.clone(src);
    copy.id = KDR.uid('scr');
    copy.title = (src.title || 'Без названия') + ' (копия)';
    copy.rev = 1;
    copy.updatedAt = Date.now();
    (copy.scenes || []).forEach((sc) => { sc.id = KDR.uid('sc'); sc.rev = 1; });
    KDR.Store.update((s) => {
      const idx = s.library.scripts.findIndex((x) => x.id === id);
      s.library.scripts.splice(idx + 1, 0, copy);
      s.settings.activeScriptId = copy.id;
    }, 'script-duplicate');
    renderAll();
    toast('Сценарий дублирован');
  }

  async function deleteScript(id) {
    const src = KDR.Store.getScript(id);
    if (!src) return;
    const ok = await confirmDialog('Удалить сценарий?', '«' + (src.title || 'Без названия') + '» будет удалён. При включённой синхронизации удаление распространится на другие компьютеры.');
    if (!ok) return;
    KDR.Store.update((s) => {
      s.library.scripts = s.library.scripts.filter((x) => x.id !== id);
      if (s.settings.activeScriptId === id) s.settings.activeScriptId = s.library.scripts[0] ? s.library.scripts[0].id : null;
    }, 'script-delete');
    renderAll();
    toast('Сценарий удалён');
  }

  function addScene() {
    const script = KDR.Store.activeScript();
    if (!script) return;
    const sc = KDR.makeScene({ title: 'Сцена ' + ((script.scenes || []).length + 1) });
    KDR.Store.update(() => {
      script.scenes.push(sc);
      KDR.Store.touchScript(script);
    }, 'scene-add');
    renderScenes();
    refreshDerived();
    renderSidebar();
    const el = $('scenes').querySelector('[data-scene-id="' + sc.id + '"]');
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.querySelector('[data-field="title"]').focus(); }
  }

  function sceneAction(action, sceneId) {
    const script = KDR.Store.activeScript();
    if (!script) return;
    const idx = script.scenes.findIndex((x) => x.id === sceneId);
    if (idx < 0) return;
    if (action === 'up' && idx > 0) {
      const tmp = script.scenes[idx - 1]; script.scenes[idx - 1] = script.scenes[idx]; script.scenes[idx] = tmp;
    } else if (action === 'down' && idx < script.scenes.length - 1) {
      const tmp = script.scenes[idx + 1]; script.scenes[idx + 1] = script.scenes[idx]; script.scenes[idx] = tmp;
    } else if (action === 'duplicate') {
      const copy = KDR.clone(script.scenes[idx]);
      copy.id = KDR.uid('sc'); copy.rev = 1; copy.updatedAt = Date.now();
      script.scenes.splice(idx + 1, 0, copy);
    } else if (action === 'delete') {
      if (script.scenes.length <= 1) { toast('В сценарии должна остаться хотя бы одна сцена', 'error'); return; }
      script.scenes.splice(idx, 1);
    } else if (action === 'fit') {
      const sc = script.scenes[idx];
      const d = KDR.suggestDuration([sc.voiceover, sc.dialogue].filter(Boolean).join(' '));
      if (!d) { toast('Сначала добавьте закадровый текст или реплики'); return; }
      sc.duration = d;
      KDR.Store.touchScene(sc);
    } else if (action === 'image') {
      pickSceneImage(script.scenes[idx]);
      return;
    } else return;
    KDR.Store.touchScript(script);
    KDR.Store.update(() => {}, 'scene-' + action);
    renderScenes();
    refreshDerived();
    renderSidebar();
  }

  function pickSceneImage(scene) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, 640 / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          scene.image = canvas.toDataURL('image/jpeg', 0.8);
          KDR.Store.touchScene(scene);
          KDR.Store.update(() => {}, 'scene-image');
          renderScenes();
          refreshDerived();
          toast('Референс добавлен к сцене', 'ok');
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }

  function reorderScene(fromId, toId) {
    const script = KDR.Store.activeScript();
    if (!script || fromId === toId) return;
    const from = script.scenes.findIndex((x) => x.id === fromId);
    const to = script.scenes.findIndex((x) => x.id === toId);
    if (from < 0 || to < 0) return;
    const [item] = script.scenes.splice(from, 1);
    script.scenes.splice(to, 0, item);
    KDR.Store.touchScript(script);
    KDR.Store.update(() => {}, 'scene-reorder');
    renderScenes();
    refreshDerived();
  }

  // --- Экспорт / импорт ---
  function downloadText(name, text) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function safeName(title) {
    return (title || 'сценарий').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  }

  const EXPORT_EXTS = { md: 'md', txt: 'txt', srt: 'srt', vtt: 'vtt', tech: 'txt', json: 'json' };

  async function saveExport(format, text) {
    const ext = EXPORT_EXTS[format] || 'txt';
    const base = safeName(KDR.Store.activeScript() ? KDR.Store.activeScript().title : 'сценарии');
    if (window.kadrAPI && window.kadrAPI.exportFile) {
      const path = await window.kadrAPI.exportFile({ defaultName: base, content: text, extension: ext, title: 'Экспорт сценария' });
      if (path) toast('Сохранено: ' + path, 'ok');
    } else {
      downloadText(base + '.' + ext, text);
      toast('Файл загружен: ' + base + '.' + ext, 'ok');
    }
  }

  function buildExportText(format) {
    const script = KDR.Store.activeScript();
    if (format === 'json') return JSON.stringify(KDR.Store.state.library, null, 2);
    if (!script) return '';
    if (format === 'srt') return KDR.toSrt(script);
    if (format === 'vtt') return KDR.toVtt(script);
    if (format === 'tech') return KDR.toTechList(script);
    if (format === 'txt') return KDR.toPlainText(script);
    return KDR.toMarkdown(script);
  }

  function downloadDataUrl(name, dataUrl) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function exportStoryboard() {
    const script = KDR.Store.activeScript();
    if (!script) return;
    const timings = KDR.sceneTimings(script);
    const cols = 2, cw = 520, ch = 300, gap = 18, headH = 100, pad = 28;
    const rows = Math.ceil(timings.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = pad * 2 + cols * cw + (cols - 1) * gap;
    canvas.height = headH + pad + rows * ch + (rows - 1) * gap + pad;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#14161c'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#e8a45c'; ctx.font = 'bold 30px Segoe UI, sans-serif';
    ctx.fillText('РАСКАДРОВКА · ' + (script.title || 'Без названия'), pad, 52);
    ctx.fillStyle = '#98a1b3'; ctx.font = '15px Segoe UI, sans-serif';
    ctx.fillText(KDR.FORMATS[script.format] + '  ·  ' + KDR.totalDuration(script) + ' с  ·  ' + timings.length + ' сцен', pad, 80);

    const wrap = (text, x, y, maxW, lineH, maxLines) => {
      const words = String(text || '').split(/\s+/).filter(Boolean);
      let line = '', yy = y, n = 0;
      words.forEach((w) => {
        const test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width > maxW && line) {
          ctx.fillText(line, x, yy); yy += lineH; n++; line = w;
        } else line = test;
      });
      if (line && n < maxLines) { ctx.fillText(line, x, yy); n++; }
      return yy + lineH;
    };

    await Promise.all(timings.map((t) => new Promise((resolve) => {
      if (!t.scene.image) return resolve();
      const img = new Image();
      img.onload = () => { t._img = img; resolve(); };
      img.onerror = resolve;
      img.src = t.scene.image;
    })));

    timings.forEach((t, i) => {
      const x = pad + (i % cols) * (cw + gap);
      const y = headH + pad + Math.floor(i / cols) * (ch + gap);
      ctx.fillStyle = '#1b1e26'; ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = '#323845'; ctx.strokeRect(x, y, cw, ch);
      let tx = x + 16, ty = y + 28;
      if (t._img) {
        const ratio = Math.min(150 / t._img.width, 150 / t._img.height);
        ctx.drawImage(t._img, x + 16, y + 16, t._img.width * ratio, t._img.height * ratio);
        tx = x + 190; ty = y + 28;
      } else {
        ctx.fillStyle = '#222630'; ctx.fillRect(x + 16, y + 16, 150, 110);
        ctx.fillStyle = '#6f788b'; ctx.font = '13px Segoe UI, sans-serif';
        ctx.fillText('Референс', x + 62, y + 76);
        tx = x + 190;
      }
      const maxW = x + cw - 16 - tx;
      ctx.fillStyle = '#e8a45c'; ctx.font = 'bold 14px Consolas, monospace';
      ctx.fillText((i + 1) + '. ' + KDR.timecode(t.start) + '–' + KDR.timecode(t.end) + ' (' + t.scene.duration + ' с)', tx, ty);
      ty += 24;
      ctx.fillStyle = '#e8eaf0'; ctx.font = 'bold 15px Segoe UI, sans-serif';
      ty = wrap(t.scene.title, tx, ty, maxW, 20, 1) + 4;
      ctx.fillStyle = '#b8c0d0'; ctx.font = '13px Segoe UI, sans-serif';
      ctx.fillText('Визуал:', tx, ty); ty += 18;
      ty = wrap(t.scene.visual || '—', tx, ty, maxW, 17, 4) + 6;
      ctx.fillStyle = '#98a1b3'; ctx.fillText('Текст:', tx, ty); ty += 18;
      wrap(t.scene.voiceover || '—', tx, ty, maxW, 17, 5);
    });

    const dataUrl = canvas.toDataURL('image/png');
    const base = safeName(script.title);
    if (window.kadrAPI && window.kadrAPI.exportBinary) {
      const path = await window.kadrAPI.exportBinary({ defaultName: base + '-раскадровка', base64: dataUrl, extension: 'png', title: 'Экспорт раскадровки' });
      if (path) toast('Раскадровка сохранена: ' + path, 'ok');
    } else {
      downloadDataUrl(base + '-раскадровка.png', dataUrl);
      toast('Раскадровка загружена', 'ok');
    }
  }

  function openExportModal(initialFormat) {
    let fmt = initialFormat || 'md';
    const body = '<div class="export-tabs">' +
      '<button class="btn" data-fmt="md">Markdown (.md)</button>' +
      '<button class="btn" data-fmt="txt">Текст / суфлёр (.txt)</button>' +
      '<button class="btn" data-fmt="srt">Субтитры (.srt)</button>' +
      '<button class="btn" data-fmt="vtt">Субтитры (.vtt)</button>' +
      '<button class="btn" data-fmt="tech">Техлист (.txt)</button>' +
      '<button class="btn" data-fmt="json">Библиотека (.json)</button>' +
      '<button class="btn" data-board>🖼 Раскадровка PNG</button>' +
      '</div>' +
      '<textarea id="export-preview" readonly></textarea>' +
      '<div class="row-actions">' +
        '<button class="btn" data-import-sub>Импорт SRT/VTT в сцены…</button>' +
        '<button class="btn" data-import style="margin-right:auto">Импорт JSON…</button>' +
        '<button class="btn primary" id="btn-export-save">Сохранить файл</button></div>';
    openModal('Экспорт и импорт', body, 820, (modal) => {
      const preview = modal.querySelector('#export-preview');
      const draw = () => {
        preview.value = buildExportText(fmt);
        modal.querySelectorAll('[data-fmt]').forEach((b) => b.classList.toggle('primary', b.dataset.fmt === fmt));
      };
      modal.querySelectorAll('[data-fmt]').forEach((b) => b.onclick = () => { fmt = b.dataset.fmt; draw(); });
      modal.querySelector('#btn-export-save').onclick = () => saveExport(fmt, buildExportText(fmt));
      modal.querySelector('[data-board]').onclick = exportStoryboard;
      modal.querySelector('[data-import]').onclick = () => { closeModal(); importJson(); };
      modal.querySelector('[data-import-sub]').onclick = () => { closeModal(); importSubtitlesFile(); };
      draw();
    });
  }

  async function importSubtitlesFile() {
    let raw = null;
    if (window.kadrAPI && window.kadrAPI.importFile) {
      const res = await window.kadrAPI.importFile();
      if (!res) return;
      if (res.error) { toast('Ошибка чтения: ' + res.error, 'error'); return; }
      raw = res.content;
    } else {
      raw = await new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.srt,.vtt,text/plain';
        inp.onchange = () => { if (inp.files[0]) inp.files[0].text().then(resolve); else resolve(null); };
        inp.click();
      });
      if (!raw) return;
    }
    const cues = KDR.parseSubtitles(raw);
    const script = KDR.Store.activeScript();
    if (!cues.length || !script) { toast('В файле не найдено субтитров', 'error'); return; }
    const n = KDR.importSubtitles(script, cues);
    KDR.Store.update(() => {}, 'import-subs');
    renderAll();
    toast('Субтитры добавлены в ' + n + ' сцен', 'ok');
    KDR.Sync.scheduleSync(100);
  }

  async function importJson() {
    let raw = null;
    if (window.kadrAPI && window.kadrAPI.importFile) {
      const res = await window.kadrAPI.importFile();
      if (!res) return;
      if (res.error) { toast('Ошибка чтения: ' + res.error, 'error'); return; }
      raw = res.content;
    } else {
      raw = await new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = () => { if (inp.files[0]) inp.files[0].text().then(resolve); else resolve(null); };
        inp.click();
      });
      if (!raw) return;
    }
    try {
      const data = JSON.parse(raw);
      const imported = Array.isArray(data) ? { version: 1, scripts: data }
        : (Array.isArray(data.scripts) ? data : { version: 1, scripts: [data] });
      if (!imported.scripts.length || !imported.scripts[0].title) throw new Error('Не похоже на файл сценариев «Кадра»');
      const res = core.mergeLibrary(KDR.Store.state.library, imported, core.emptyLibrary());
      KDR.Store.replaceLibrary(res.library, KDR.Store.state.settings.syncBase);
      renderAll();
      toast('Импортировано сценариев: ' + imported.scripts.length + (res.stats.conflicts ? ' (конфликтов: ' + res.stats.conflicts + ')' : ''), 'ok');
      KDR.Sync.scheduleSync(100);
    } catch (err) {
      toast('Не удалось импортировать JSON: ' + err.message, 'error');
    }
  }

  function applyTheme() {
    document.body.classList.toggle('light', KDR.Store.state.settings.theme === 'light');
  }

  function openOverviewModal() {
    const scripts = KDR.Store.state.library.scripts;
    const byStatus = {};
    let totalSec = 0, totalScenes = 0;
    const tags = {};
    scripts.forEach((s) => {
      byStatus[s.status || 'Черновик'] = (byStatus[s.status || 'Черновик'] || 0) + 1;
      totalSec += KDR.totalDuration(s);
      totalScenes += (s.scenes || []).length;
      String(s.tags || '').split(',').map((x) => x.trim()).filter(Boolean).forEach((t) => { tags[t] = (tags[t] || 0) + 1; });
    });
    const planned = scripts.filter((s) => s.pubDate).sort((a, b) => a.pubDate.localeCompare(b.pubDate));
    const body =
      '<div class="setting-group"><div class="setting-title">Библиотека</div>' +
        '<div>Сценариев: <b>' + scripts.length + '</b> · сцен: <b>' + totalScenes + '</b> · всего хронометража: <b>' +
        Math.floor(totalSec / 60) + ' мин ' + (totalSec % 60) + ' с</b></div>' +
        '<div style="margin-top:8px">' + Object.keys(byStatus).map((k) =>
          '<span class="chip" style="margin-right:6px">' + esc(k) + ': <b>' + byStatus[k] + '</b></span>').join('') + '</div>' +
      '</div>' +
      '<div class="setting-group"><div class="setting-title">План публикаций</div>' +
        (planned.length ? planned.map((s) => '<div style="margin:4px 0"><span class="chip">' + esc(s.pubDate) + '</span> ' + esc(s.title) + '</div>').join('')
          : '<div class="hint">Укажите дату публикации в параметрах сценария</div>') +
      '</div>' +
      '<div class="setting-group"><div class="setting-title">Частые теги</div>' +
        (Object.keys(tags).length ? Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, n]) =>
          '<span class="chip" style="margin:0 5px 5px 0">' + esc(t) + ': <b>' + n + '</b></span>').join('')
          : '<div class="hint">Теги пока не добавлены</div>') +
      '</div>' +
      '<div class="setting-group"><div class="setting-title">Оформление</div>' +
        '<button class="btn" id="btn-theme">' + (KDR.Store.state.settings.theme === 'light' ? '☀ Светлая тема (переключить)' : '☾ Тёмная тема (переключить)') + '</button>' +
      '</div>';
    openModal('Обзор библиотеки', body, 620, (modal, close) => {
      modal.querySelector('#btn-theme').onclick = () => {
        KDR.Store.update((s) => { s.settings.theme = s.settings.theme === 'light' ? 'dark' : 'light'; }, 'theme');
        applyTheme();
        close();
        openOverviewModal();
      };
    });
  }

  // --- Синхронизация: интерфейс ---
  function updateSyncStatus(st) {
    const dot = $('sync-dot');
    dot.className = 'dot ' + st.state;
    $('sync-label').textContent = {
      idle: 'Синхронизация', syncing: 'Синхронизирую…', ok: 'Синхронизировано', error: 'Ошибка синхр.'
    }[st.state] || 'Синхронизация';
    renderSyncFooter();
    const modalStatus = $('sync-status-box');
    if (modalStatus) {
      modalStatus.className = 'status-box ' + (st.state === 'error' ? 'error' : (st.state === 'ok' ? 'ok' : ''));
      modalStatus.innerHTML = '<span class="dot ' + st.state + '"></span><span>' + esc(st.message) + '</span>';
    }
    refreshPresence();
  }

  async function refreshPresence(force) {
    if (!KDR.Sync.enabled()) { presenceDevices = []; renderPresenceBox(); renderSyncFooter(); return; }
    if (!force && Date.now() - presenceAt < 4000) return;
    presenceAt = Date.now();
    presenceDevices = await KDR.Sync.getPresence();
    renderPresenceBox();
    renderSyncFooter();
  }

  function renderPresenceBox() {
    const box = $('sync-presence');
    if (!box) return;
    if (!KDR.Sync.enabled()) { box.innerHTML = '<span class="hint">Доступно при включённой синхронизации</span>'; return; }
    box.innerHTML = presenceDevices.length
      ? presenceDevices.map((d) => '<span class="chip" style="margin-right:6px">' + esc(d.deviceName) +
        (d.scriptTitle ? ' · ' + esc(d.scriptTitle) : '') +
        (d.deviceId === KDR.Store.state.settings.deviceId ? ' (этот компьютер)' : '') + '</span>').join('')
      : '<span class="hint">Активных устройств нет</span>';
  }

  function syncModalHtml() {
    const s = KDR.Store.state.settings;
    const isFolder = s.syncMode === 'folder';
    const isServer = s.syncMode === 'server';
    const conflicts = (KDR.Sync.status.conflictLinks || KDR.Sync.collectConflictLinks(KDR.Store.state.library)).length;
    return '<div class="setting-group">' +
        '<div class="setting-title">Способ синхронизации</div>' +
        '<div class="radio-row">' +
          '<label><input type="radio" name="sync-mode" value="off"' + (!isFolder && !isServer ? ' checked' : '') + ' /> Выключена</label>' +
          '<label><input type="radio" name="sync-mode" value="folder"' + (isFolder ? ' checked' : '') + ' /> Общая папка</label>' +
          '<label><input type="radio" name="sync-mode" value="server"' + (isServer ? ' checked' : '') + ' /> Свой сервер</label>' +
        '</div>' +
        '<label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="sync-auto"' + (s.autoSync ? ' checked' : '') + ' /> Автоматически при правках и каждые 8 секунд</label>' +
      '</div>' +
      '<div class="setting-group" id="folder-settings"' + (isFolder ? '' : ' style="display:none"') + '>' +
        '<div class="setting-title">Общая папка (OneDrive / Google Drive / Dropbox / Syncthing)</div>' +
        '<div class="hint">Выберите папку, которая синхронизируется между компьютерами. Приложение хранит там файл <code>' + KDR.SYNC_FILE + '</code> (или <code>kadr-encrypted.json</code> при шифровании) и объединяет правки с обоих компьютеров.</div>' +
        '<div class="row-actions"><button class="btn" id="btn-choose-folder">Выбрать папку…</button></div>' +
        '<div id="folder-path" class="hint" style="margin-top:8px">' + (s.folderPath ? '<b>' + esc(s.folderPath) + '</b>' : 'Папка не выбрана') + '</div>' +
        (window.kadrAPI ? '' : '<div class="hint" style="margin-top:8px">В браузере выбор папки недоступен — используйте режим «Свой сервер».</div>') +
      '</div>' +
      '<div class="setting-group" id="server-settings"' + (isServer ? '' : ' style="display:none"') + '>' +
        '<div class="setting-title">Синхронизационный сервер</div>' +
        '<div class="hint">Запустите <code>node server.js --port 8787 --token ваш-ключ</code> на одном компьютере (или VPS), а на остальных укажите его адрес и тот же ключ.</div>' +
        '<div style="margin-top:10px">Адрес сервера<input class="input" id="server-url" placeholder="http://192.168.1.10:8787" value="' + esc(s.serverUrl) + '" /></div>' +
        '<div style="margin-top:10px">Токен (секретный ключ)<input class="input" id="server-token" type="text" placeholder="ваш-ключ" value="' + esc(s.token) + '" /></div>' +
        '<div class="row-actions"><button class="btn" id="btn-check-server">Проверить соединение</button>' +
        '<button class="btn" id="btn-copy-cmd">Скопировать команду запуска</button></div>' +
        '<div id="server-check" class="hint" style="margin-top:8px"></div>' +
      '</div>' +
      '<div class="setting-group">' +
        '<div class="setting-title">Сквозное шифрование (E2EE)</div>' +
        '<label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="sync-encrypt"' + (s.encrypt ? ' checked' : '') + ' /> Шифровать библиотеку перед отправкой</label>' +
        '<div style="margin-top:10px">Пароль шифрования (одинаковый на всех компьютерах)<input class="input" id="sync-passphrase" type="password" value="' + esc(s.passphrase || '') + '" placeholder="Надёжный пароль" autocomplete="new-password" /></div>' +
        '<div class="hint" style="margin-top:8px">Сервер и облачная папка хранят только шифр-блоб (AES-GCM). <b>Пароль не восстанавливается</b> — сохраните его отдельно. На всех устройствах должен быть один и тот же пароль.</div>' +
      '</div>' +
      '<div class="setting-group">' +
        '<div class="setting-title">Состояние и устройства</div>' +
        '<div class="status-box" id="sync-status-box"><span class="dot ' + KDR.Sync.status.state + '"></span><span>' + esc(KDR.Sync.status.message) + '</span></div>' +
        '<div style="margin-top:10px" class="hint">Присутствие:</div><div id="sync-presence" style="margin-top:5px"></div>' +
      '</div>' +
      '<div class="row-actions">' +
        '<button class="btn primary" id="btn-sync-now">Синхронизировать сейчас</button>' +
        '<button class="btn" id="btn-history">История и журнал…</button>' +
        (conflicts ? '<button class="btn" id="btn-conflicts" style="border-color:var(--accent);color:var(--accent)">⚠ Конфликты: ' + conflicts + '</button>' : '') +
      '</div>';
  }

  function openSyncModal() {
    openModal('Синхронизация между компьютерами', syncModalHtml(), 660, (modal) => {
      const commitInputs = (m) => {
        const urlInp = m.querySelector('#server-url');
        const tokenInp = m.querySelector('#server-token');
        if (urlInp || tokenInp) KDR.Store.update((s) => {
          if (urlInp) s.settings.serverUrl = urlInp.value.trim();
          if (tokenInp) s.settings.token = tokenInp.value.trim();
        }, 'sync-settings');
        const enc = m.querySelector('#sync-encrypt');
        const pass = m.querySelector('#sync-passphrase');
        if (enc || pass) KDR.Store.update((s) => {
          const want = enc ? enc.checked : Boolean(s.settings.encrypt);
          const value = pass ? pass.value : (s.settings.passphrase || '');
          if (want !== Boolean(s.settings.encrypt) || value !== (s.settings.passphrase || '')) s.settings.syncBase = null;
          s.settings.encrypt = want;
          s.settings.passphrase = value;
        }, 'sync-settings');
      };
      const redraw = (m) => {
        commitInputs(m);
        const oldBody = m.parentElement.querySelector('.modal-body');
        const holder = document.createElement('div');
        holder.innerHTML = syncModalHtml();
        oldBody.innerHTML = holder.innerHTML;
        bind(m);
      };
      const bind = (m) => {
        m.querySelectorAll('input[name="sync-mode"]').forEach((r) => {
          r.onchange = () => {
            KDR.Store.update((s) => {
              s.settings.syncMode = r.value;
              s.settings.syncBase = null; // смена способа — новая точка отсчёта
            }, 'sync-settings');
            redraw(m);
          };
        });
        const auto = m.querySelector('#sync-auto');
        if (auto) auto.onchange = () => KDR.Store.update((s) => { s.settings.autoSync = auto.checked; }, 'sync-settings');
        const enc = m.querySelector('#sync-encrypt');
        if (enc) enc.onchange = () => redraw(m);
        const pass = m.querySelector('#sync-passphrase');
        if (pass) pass.onchange = () => commitInputs(m);

        const folderBtn = m.querySelector('#btn-choose-folder');
        if (folderBtn) folderBtn.onclick = async () => {
          if (!window.kadrAPI || !window.kadrAPI.chooseFolder) { toast('Выбор папки доступен только в приложении', 'error'); return; }
          const path = await window.kadrAPI.chooseFolder();
          if (path) {
            KDR.Store.update((s) => { s.settings.folderPath = path; s.settings.syncBase = null; }, 'sync-settings');
            redraw(m);
          }
        };

        const urlInp = m.querySelector('#server-url');
        const tokenInp = m.querySelector('#server-token');
        const saveServer = () => {
          if (urlInp || tokenInp) KDR.Store.update((s) => {
            if (urlInp) s.settings.serverUrl = urlInp.value.trim();
            if (tokenInp) s.settings.token = tokenInp.value.trim();
          }, 'sync-settings');
        };
        if (urlInp) urlInp.onchange = saveServer;
        if (tokenInp) tokenInp.onchange = saveServer;

        const checkBtn = m.querySelector('#btn-check-server');
        if (checkBtn) checkBtn.onclick = async () => {
          commitInputs(m);
          const out = m.querySelector('#server-check');
          out.textContent = 'Проверка…';
          const r = await KDR.Sync.checkServer();
          out.textContent = r.ok ? '✓ Сервер доступен' + (r.encrypted ? ' (шифрование подтверждено)' : ', сценариев: ' + r.scripts) : '✕ ' + r.error;
          out.style.color = r.ok ? 'var(--green)' : 'var(--red)';
        };
        const copyBtn = m.querySelector('#btn-copy-cmd');
        if (copyBtn) copyBtn.onclick = () => {
          const token = (tokenInp && tokenInp.value.trim()) || 'ваш-ключ';
          const cmd = 'node server.js --port 8787 --token ' + token;
          if (navigator.clipboard) navigator.clipboard.writeText(cmd).then(() => toast('Команда скопирована', 'ok'));
          else toast(cmd);
          saveServer();
        };
        m.querySelector('#btn-sync-now').onclick = async () => {
          commitInputs(m);
          const r = await KDR.Sync.syncNow();
          if (r.ok) {
            toast(r.message || 'Синхронизировано', r.conflicts ? '' : 'ok');
            if (r.conflicts) openConflictsModal();
            else redraw(m);
          } else toast(r.error || 'Ошибка синхронизации', 'error');
        };
        const histBtn = m.querySelector('#btn-history');
        if (histBtn) histBtn.onclick = () => { commitInputs(m); openHistoryModal(); };
        const confBtn = m.querySelector('#btn-conflicts');
        if (confBtn) confBtn.onclick = () => { commitInputs(m); openConflictsModal(); };
        renderPresenceBox();
      };
      bind(modal);
      refreshPresence(true);
    });
  }

  // --- Конфликты, история версий, журнал правок ---
  const REASON_LABELS = {
    'script-new': 'Новый сценарий', 'script-duplicate': 'Дублирование', 'script-delete': 'Удаление сценария',
    'script-template': 'Шаблон', 'scene-add': 'Новая сцена', 'scene-edit': 'Правка сцены',
    'scene-fit': 'Подгонка длительности', 'scene-resize': 'Хронометраж', 'scene-up': 'Порядок сцен',
    'scene-down': 'Порядок сцен', 'scene-duplicate': 'Дублирование сцены', 'scene-delete': 'Удаление сцены',
    'scene-image': 'Референс', 'scene-reorder': 'Перестановка сцен', 'replace': 'Найти / заменить',
    'meta': 'Параметры сценария', 'import-subs': 'Импорт субтитров', 'conflict': 'Разрешение конфликта',
    'theme': 'Тема оформления'
  };

  function cleanConflictTitle(t) {
    return String(t || '').replace(/\s*\(конфликт\)\s*$/i, '').trim();
  }

  function resolveConflict(link, action) {
    if (!link) return false;
    const scripts = KDR.Store.state.library.scripts;
    if (link.kind === 'scene') {
      let script = scripts.find((x) => x.id === link.scriptId);
      if (!script) script = scripts.find((x) => (x.scenes || []).some((sc) => sc.id === link.copyId));
      if (!script) return false;
      const copyIdx = (script.scenes || []).findIndex((x) => x.id === link.copyId);
      if (copyIdx < 0) return false;
      const copy = KDR.clone(script.scenes[copyIdx]);
      const origIdx = (script.scenes || []).findIndex((x) => x.id === link.originalId);
      delete copy.conflictOf;
      copy.title = cleanConflictTitle(copy.title);
      if (action === 'accept' && origIdx >= 0) {
        copy.id = link.originalId;
        script.scenes[origIdx] = copy;
        const dupIdx = script.scenes.findIndex((x) => x.id === link.copyId);
        if (dupIdx >= 0) script.scenes.splice(dupIdx, 1);
      } else if (action === 'detach') {
        script.scenes[copyIdx] = copy;
      } else {
        script.scenes.splice(copyIdx, 1);
      }
      KDR.Store.touchScript(script);
    } else {
      const copyIdx = scripts.findIndex((x) => x.id === link.copyId);
      if (copyIdx < 0) return false;
      const copy = KDR.clone(scripts[copyIdx]);
      const origIdx = scripts.findIndex((x) => x.id === link.originalId);
      delete copy.conflictOf;
      copy.title = cleanConflictTitle(copy.title);
      if (action === 'accept' && origIdx >= 0) {
        copy.id = link.originalId;
        (copy.scenes || []).forEach((sc) => { delete sc.conflictOf; sc.title = cleanConflictTitle(sc.title); });
        scripts[origIdx] = copy;
        const dupIdx = scripts.findIndex((x) => x.id === link.copyId);
        if (dupIdx >= 0) scripts.splice(dupIdx, 1);
      } else if (action === 'detach') {
        scripts[copyIdx] = copy;
      } else {
        scripts.splice(copyIdx, 1);
      }
    }
    KDR.Store.update(() => {}, 'conflict');
    KDR.Sync.refreshConflicts();
    renderAll();
    toast('Конфликт разрешён', 'ok');
    return true;
  }

  function openConflictsModal() {
    const links = KDR.Sync.collectConflictLinks(KDR.Store.state.library);
    if (!links.length) { toast('Неразрешённых конфликтов нет', 'ok'); return; }
    const body = '<div class="hint" style="margin-bottom:12px">При расхождении правок локальный вариант остался в основном объекте, а вариант другой стороны сохранён копией. Выберите решение для каждой пары.</div>' +
      links.map((l, i) => '<div class="conflict-card"><div><b>' + (l.kind === 'scene' ? 'Сцена' : 'Сценарий') + ':</b> ' + esc(l.title || 'Без названия') + '</div>' +
        '<div class="row-actions">' +
          '<button class="btn primary small" data-resolve="accept" data-i="' + i + '">Принять копию</button>' +
          '<button class="btn small" data-resolve="keep" data-i="' + i + '">Оставить основной</button>' +
          '<button class="btn small" data-resolve="detach" data-i="' + i + '">Оставить оба</button>' +
        '</div></div>').join('');
    openModal('Разрешение конфликтов (' + links.length + ')', body, 640, (modal, close) => {
      modal.querySelectorAll('[data-resolve]').forEach((b) => b.onclick = () => {
        resolveConflict(links[Number(b.dataset.i)], b.dataset.resolve);
        close();
        openConflictsModal();
      });
    });
  }

  async function openHistoryModal() {
    const versions = await KDR.Sync.getHistory();
    const log = (KDR.Store.state.settings.changeLog || []).slice(0, 30);
    const body =
      '<div class="setting-group"><div class="setting-title">Снимки библиотеки</div>' +
        (versions.length ? versions.map((v) => '<div class="hist-row"><span>' + esc(new Date(v.savedAt).toLocaleString('ru-RU')) +
          (v.encrypted ? ' · 🔒 зашифрованный снимок' : ' · ' + (v.scripts || 0) + ' сценариев') + '</span>' +
          '<button class="btn small" data-restore="' + esc(v.file) + '">Восстановить</button></div>').join('')
          : '<div class="hint">Снимков пока нет — они создаются при синхронизации, когда библиотека меняется.</div>') +
      '</div>' +
      '<div class="setting-group"><div class="setting-title">Журнал правок на этом компьютере</div>' +
        (log.length ? log.map((e) => '<div class="hist-row"><span>' + esc(new Date(e.at).toLocaleTimeString('ru-RU')) +
          ' · ' + esc(REASON_LABELS[e.reason] || e.reason) + (e.title ? ' · ' + esc(e.title) : '') +
          (e.device ? ' · ' + esc(e.device) : '') + '</span></div>').join('')
          : '<div class="hint">Правки ещё не записаны</div>') +
      '</div>' +
      '<div class="hint">Восстановление заменяет текущую библиотеку снимком и затем синхронизирует результат.</div>';
    openModal('История версий и журнал правок', body, 660, (modal) => {
      modal.querySelectorAll('[data-restore]').forEach((b) => b.onclick = async () => {
        const ok = await confirmDialog('Восстановить версию?', 'Текущая библиотека будет заменена выбранным снимком. Перед заменой сохранится точка отката.');
        if (!ok) return;
        const r = await KDR.Sync.restoreVersion(b.dataset.restore);
        toast(r.ok ? 'Версия восстановлена' : (r.error || 'Не удалось восстановить'), r.ok ? 'ok' : 'error');
        renderAll();
        openHistoryModal();
      });
    });
  }

  // --- Обновление приложения ---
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

  async function applyUpdate(prepared, modal) {
    const api = window.kadrAPI;
    if (!api || !api.updateInstall) { toast('Установка обновлений доступна только в приложении', 'error'); return; }
    try {
      const res = await api.updateInstall(prepared);
      if (res && res.launched) {
        toast('Установка версии ' + res.version + ' началась, приложение перезапустится…', 'ok');
        if (api.quit) setTimeout(() => api.quit(), 800);
      }
    } catch (err) {
      if (modal) {
        const out = modal.querySelector('#update-result');
        if (out) { out.className = 'status-box error'; out.textContent = '✕ ' + err.message; }
      }
      toast('Не удалось установить обновление: ' + err.message, 'error');
    }
  }

  function openUpdateModal() {
    const api = window.kadrAPI;
    const version = (api && api.appVersion) || '1.0.0';
    const source = KDR.Store.state.settings.updateUrl || '';
    const body = '<div class="setting-group">' +
        '<div class="setting-title">Обновление «Кадра»</div>' +
        '<div>Установленная версия: <b>' + esc(version) + '</b></div>' +
        '<div style="margin-top:10px">Источник обновлений (по умолчанию — релизы GitHub <code>bumbull444-maker/Scenario</code>, можно указать свой URL или путь к JSON)' +
        '<input class="input" id="update-source" value="' + esc(source) + '" placeholder="https://api.github.com/repos/bumbull444-maker/Scenario/releases/latest" /></div>' +
        '<div class="row-actions"><button class="btn primary" id="btn-update-check">Проверить обновления</button>' +
        '<button class="btn" id="btn-update-zip">Установить из ZIP…</button></div>' +
        '<div id="update-result" class="status-box"><span class="hint">Нажмите «Проверить обновления», чтобы узнать о новой версии.</span></div>' +
      '</div>' +
      '<div class="hint">Обновление скачивается, распаковывается и устанавливается после закрытия окна, затем приложение запускается автоматически. Ваши сценарии хранятся отдельно от файлов приложения и при обновлении не затрагиваются.</div>';
    openModal('Обновление приложения', body, 660, (modal) => {
      const result = modal.querySelector('#update-result');
      const show = (text, kind) => {
        result.className = 'status-box' + (kind ? ' ' + kind : '');
        result.innerHTML = text;
        let installBtn = result.querySelector('#btn-update-install');
        if (installBtn) installBtn.onclick = async () => {
          installBtn.disabled = true;
          installBtn.textContent = 'Подготовка…';
          try {
            const prepared = updatePrepared || (api.updatePrepareUrl
              ? await api.updatePrepareUrl(updateInfo)
              : null);
            if (!prepared) throw new Error('Нет подготовленного архива обновления');
            if (prepared.available === false) { show('✕ Архив не новее установленной версии', 'error'); return; }
            await applyUpdate(prepared, modal);
          } catch (err) {
            installBtn.disabled = false;
            installBtn.textContent = 'Скачать и установить';
            show('✕ ' + esc(err.message), 'error');
          }
        };
      };
      let updateInfo = null;
      updatePrepared = null;
      const saveSource = () => KDR.Store.update((s) => { s.settings.updateUrl = modal.querySelector('#update-source').value.trim(); }, 'update-settings');
      modal.querySelector('#btn-update-check').onclick = async () => {
        saveSource();
        if (!api || !api.updateCheck) { show('✕ Проверка доступна только в приложении', 'error'); return; }
        show('<span class="hint">Проверка…</span>');
        try {
          const info = await api.updateCheck(modal.querySelector('#update-source').value.trim() || undefined);
          updateInfo = info;
          updatePrepared = null;
          if (info.error) show('✕ ' + esc(info.error), 'error');
          else if (info.noFeed) show('Нет файла обновлений. Создайте <code>kadr-update.json</code> рядом с папкой приложения, укажите URL выше или воспользуйтесь кнопкой «Установить из ZIP».');
          else if (!info.available) show('<span class="dot ok"></span> Установлена актуальная версия <b>' + esc(info.current) + '</b>', 'ok');
          else show('<div><b>Доступна версия ' + esc(info.version) + '</b>' +
            (info.notes ? '<div class="hint" style="margin-top:5px;white-space:pre-wrap">' + esc(info.notes) + '</div>' : '') +
            '<div class="row-actions"><button class="btn primary" id="btn-update-install">Скачать и установить</button></div></div>');
        } catch (err) {
          show('✕ ' + esc(err.message), 'error');
        }
      };
      modal.querySelector('#btn-update-zip').onclick = async () => {
        if (!api || !api.chooseUpdateZip) { toast('Доступно только в приложении', 'error'); return; }
        const zipPath = await api.chooseUpdateZip();
        if (!zipPath) return;
        show('<span class="hint">Проверка архива…</span>');
        try {
          const info = await api.updateFromZip(zipPath);
          updatePrepared = info;
          updateInfo = info;
          if (info.available) {
            show('<div><b>В архиве версия ' + esc(info.version) + '</b>' +
              '<div class="row-actions"><button class="btn primary" id="btn-update-install">Установить и перезапустить</button></div></div>');
          } else show('✕ Архив содержит версию ' + esc(info.version) + ', она не новее текущей ' + esc(info.current), 'error');
        } catch (err) {
          show('✕ ' + esc(err.message), 'error');
        }
      };
    });
  }

  // --- Суфлёр ---
  function openTeleprompter() {
    const script = KDR.Store.activeScript();
    if (!script) return;
    tele.open = true;
    tele.elapsed = 0;
    tele.current = 0;
    tele.playing = false;
    $('teleprompter').classList.remove('hidden');
    drawTeleprompter();
    startTeleTimer();
  }

  function closeTeleprompter() {
    tele.open = false;
    tele.playing = false;
    clearInterval(tele.timer);
    $('teleprompter').classList.add('hidden');
  }

  function drawTeleprompter() {
    const script = KDR.Store.activeScript();
    if (!script) return;
    const timings = KDR.sceneTimings(script);
    const total = KDR.totalDuration(script);
    $('teleprompter').innerHTML =
      '<div class="tp-bar">' +
        '<span class="tp-title">◉ Суфлёр · ' + esc(script.title) + '</span>' +
        '<span class="chip"><b>' + KDR.timecode(tele.elapsed) + '</b> / ' + KDR.timecode(total) + '</span>' +
        '<button class="btn" data-tp="prev">← Сцена</button>' +
        '<button class="btn primary" data-tp="play">' + (tele.playing ? '⏸ Пауза' : '▶ Запись') + '</button>' +
        '<button class="btn" data-tp="next">Сцена →</button>' +
        '<button class="btn" data-tp="smaller">A−</button><button class="btn" data-tp="bigger">A+</button>' +
        '<button class="btn" data-tp="close">Выход (Esc)</button>' +
      '</div>' +
      '<div class="tp-content" id="tp-content">' + timings.map((t, i) => {
        const text = [t.scene.voiceover, t.scene.dialogue ? 'Реплики: ' + t.scene.dialogue : ''].filter(Boolean).join('\n');
        return '<div class="tp-scene' + (i === tele.current ? ' current' : '') + '" data-tp-scene="' + i + '">' +
          '<div class="tp-tc">' + KDR.timecode(t.start) + '–' + KDR.timecode(t.end) + ' · ' + (t.index + 1) + '. ' + esc(t.scene.title) + '</div>' +
          '<div class="tp-text" style="font-size:' + tele.font + 'px">' + (text ? esc(text) : '<span style="color:var(--dim)">(нет текста)</span>') + '</div>' +
        '</div>';
      }).join('') + '</div>' +
      '<div class="tp-progress"><div class="tp-progress-fill" id="tp-fill" style="width:' +
        (total > 0 ? Math.min(100, tele.elapsed / total * 100) : 0) + '%"></div></div>';
    const root = $('teleprompter');
    root.querySelectorAll('[data-tp]').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.tp;
        if (a === 'close') closeTeleprompter();
        else if (a === 'play') { tele.playing = !tele.playing; drawTeleprompter(); }
        else if (a === 'bigger') { tele.font = Math.min(72, tele.font + 6); drawTeleprompter(); }
        else if (a === 'smaller') { tele.font = Math.max(20, tele.font - 6); drawTeleprompter(); }
        else if (a === 'prev') { tele.current = Math.max(0, tele.current - 1); jumpTeleScene(); }
        else if (a === 'next') { tele.current = Math.min(timings.length - 1, tele.current + 1); jumpTeleScene(); }
      };
    });
    const active = root.querySelector('.tp-scene.current');
    if (active) active.scrollIntoView({ block: 'center' });
  }

  function jumpTeleScene() {
    const script = KDR.Store.activeScript();
    if (!script) return;
    const timings = KDR.sceneTimings(script);
    tele.elapsed = timings[tele.current] ? timings[tele.current].start : 0;
    drawTeleprompter();
  }

  function startTeleTimer() {
    clearInterval(tele.timer);
    tele.timer = setInterval(() => {
      if (!tele.open || !tele.playing) return;
      const script = KDR.Store.activeScript();
      if (!script) return;
      const total = KDR.totalDuration(script);
      tele.elapsed = Math.min(total, tele.elapsed + 0.2);
      const timings = KDR.sceneTimings(script);
      let idx = 0;
      timings.forEach((t, i) => { if (tele.elapsed >= t.start) idx = i; });
      if (idx !== tele.current) { tele.current = idx; drawTeleprompter(); }
      else {
        const fill = $('tp-fill');
        if (fill) fill.style.width = (total > 0 ? Math.min(100, tele.elapsed / total * 100) : 0) + '%';
      }
      if (tele.elapsed >= total && total > 0) tele.playing = false;
    }, 200);
  }

  // --- Привязка событий ---
  function bindEvents() {
    $('script-title').addEventListener('input', (e) => {
      const script = KDR.Store.activeScript();
      if (!script) return;
      script.title = e.target.value;
      KDR.Store.touchScript(script);
      KDR.Store.update(() => {}, 'script-title');
      renderSidebar();
    });

    $('btn-new-script').onclick = newScript;
    $('btn-add-scene').onclick = addScene;
    $('btn-search').onclick = () => { $('script-search').focus(); };
    $('script-search').addEventListener('input', (e) => { searchQuery = e.target.value; renderSidebar(); });
    $('btn-export').onclick = () => openExportModal('md');
    $('btn-templates').onclick = openTemplatesModal;
    $('btn-overview').onclick = openOverviewModal;
    $('btn-sync').onclick = openSyncModal;
    $('btn-update').onclick = openUpdateModal;
    $('sidebar-sync').addEventListener('click', (e) => {
      if (e.target.closest('#btn-conflict-alert')) { e.stopPropagation(); openConflictsModal(); return; }
      openSyncModal();
    });
    $('btn-teleprompter').onclick = openTeleprompter;
    window.addEventListener('resize', () => renderTimeline());

    $('script-list').addEventListener('click', (e) => {
      const item = e.target.closest('[data-script]');
      if (!item) return;
      const id = item.dataset.script;
      const actBtn = e.target.closest('[data-act]');
      if (actBtn) {
        e.stopPropagation();
        if (actBtn.dataset.act === 'duplicate') duplicateScript(id);
        if (actBtn.dataset.act === 'delete') deleteScript(id);
        return;
      }
      selectScript(id);
    });

    $('script-meta').addEventListener('input', (e) => {
      const field = e.target.dataset.meta;
      if (!field) return;
      const script = KDR.Store.activeScript();
      if (!script) return;
      script[field] = field === 'targetDuration' ? Math.max(5, Number(e.target.value) || 30) : e.target.value;
      KDR.Store.touchScript(script);
      KDR.Store.update(() => {}, 'meta');
      refreshDerived();
      renderSidebar();
    });
    $('script-meta').addEventListener('click', (e) => {
      const preset = e.target.closest('[data-preset]');
      if (!preset) return;
      const script = KDR.Store.activeScript();
      if (!script) return;
      script.targetDuration = Number(preset.dataset.preset);
      KDR.Store.touchScript(script);
      KDR.Store.update(() => {}, 'meta');
      renderMeta();
      renderTimeline();
      renderSidebar();
    });
    $('script-meta').addEventListener('change', (e) => {
      const field = e.target.dataset.meta;
      if (field === 'format' || field === 'status') {
        const script = KDR.Store.activeScript();
        if (!script) return;
        script[field] = e.target.value;
        KDR.Store.touchScript(script);
        KDR.Store.update(() => {}, 'meta');
        refreshDerived();
        renderSidebar();
      }
    });

    const scenesEl = $('scenes');
    scenesEl.addEventListener('input', (e) => {
      const field = e.target.dataset.field;
      if (!field || field === 'shotType') return;
      const card = e.target.closest('[data-scene-id]');
      const script = KDR.Store.activeScript();
      if (!card || !script) return;
      const sc = script.scenes.find((x) => x.id === card.dataset.sceneId);
      if (!sc) return;
      sc[field] = field === 'duration' ? Math.min(600, Math.max(1, Number(e.target.value) || 1)) : e.target.value;
      KDR.Store.touchScene(sc);
      KDR.Store.touchScript(script);
      KDR.Store.update(() => {}, 'scene-edit');
      refreshDerived();
      renderSidebar();
    });
    scenesEl.addEventListener('change', (e) => {
      const field = e.target.dataset.field;
      if (field !== 'shotType') return;
      const card = e.target.closest('[data-scene-id]');
      const script = KDR.Store.activeScript();
      const sc = script && script.scenes.find((x) => x.id === card.dataset.sceneId);
      if (!sc) return;
      sc.shotType = e.target.value;
      KDR.Store.touchScene(sc);
      KDR.Store.update(() => {}, 'scene-edit');
    });
    scenesEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const card = btn.closest('[data-scene-id]');
      if (card) sceneAction(btn.dataset.act, card.dataset.sceneId);
    });
    scenesEl.addEventListener('dragstart', (e) => {
      const card = e.target.closest('[data-scene-id]');
      if (!card) return;
      draggingSceneId = card.dataset.sceneId;
      e.dataTransfer.effectAllowed = 'move';
    });
    scenesEl.addEventListener('dragover', (e) => {
      if (draggingSceneId && e.target.closest('[data-scene-id]')) e.preventDefault();
    });
    scenesEl.addEventListener('drop', (e) => {
      const card = e.target.closest('[data-scene-id]');
      if (card && draggingSceneId) { e.preventDefault(); reorderScene(draggingSceneId, card.dataset.sceneId); }
      draggingSceneId = null;
    });
    scenesEl.addEventListener('dragend', () => { draggingSceneId = null; });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (tele.open) { closeTeleprompter(); return; }
        if (modalClose) { closeModal(); return; }
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'n') { e.preventDefault(); newScript(); }
      else if (key === 'k') { e.preventDefault(); $('script-search').focus(); }
      else if (key === 'e') { e.preventDefault(); openExportModal('md'); }
      else if (key === 'p') { e.preventDefault(); openTeleprompter(); }
      else if (key === 'h') { e.preventDefault(); showReplace = true; renderReplaceBar(); }
      else if (key === 's' && e.shiftKey) { e.preventDefault(); KDR.Sync.syncNow().then((r) => toast(r.ok ? r.message : r.error, r.ok ? 'ok' : 'error')); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const cards = Array.from($('scenes').querySelectorAll('[data-scene-id]'));
        if (!cards.length) return;
        const active = document.activeElement && document.activeElement.closest('[data-scene-id]');
        const idx = active ? cards.indexOf(active) : -1;
        const next = e.key === 'ArrowDown' ? Math.min(cards.length - 1, idx + 1) : Math.max(0, idx <= 0 ? 0 : idx - 1);
        e.preventDefault();
        const target = cards[next];
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const inp = target.querySelector('[data-field="title"]');
        if (inp) inp.focus();
      }
    });

    KDR.Sync.onStatus(updateSyncStatus);
  }

  // --- Действия из меню Electron ---
  async function handleMenuAction(action) {
    switch (action) {
      case 'script:new': newScript(); break;
      case 'script:duplicate': if (KDR.Store.state.settings.activeScriptId) duplicateScript(KDR.Store.state.settings.activeScriptId); break;
      case 'project:import': importJson(); break;
      case 'export:markdown': openExportModal('md'); break;
      case 'export:txt': openExportModal('txt'); break;
      case 'export:json': saveExport('json', buildExportText('json')); break;
      case 'sync:now': {
        const r = await KDR.Sync.syncNow();
        toast(r.ok ? r.message : r.error, r.ok ? 'ok' : 'error');
        break;
      }
      case 'sync:settings': openSyncModal(); break;
      case 'app:update': openUpdateModal(); break;
      case 'view:teleprompter': openTeleprompter(); break;
      case 'app:search': $('script-search').focus(); break;
    }
  }

  // --- Автоматическая проверка (npm run smoke-test) ---
  function check(name, cond, details) {
    return { name, ok: Boolean(cond), details: details || '' };
  }

  async function runSmokeTest() {
    const results = [];
    const S = KDR.Store;
    const syncCore = window.KadrSync;
    const params = new URLSearchParams(location.search);

    results.push(check('демо-библиотека загружена', S.state.library.scripts.length >= 2));

    // CRUD сценария и сцен
    const before = S.state.library.scripts.length;
    newScript();
    const sc = S.activeScript();
    sc.title = 'Тестовый ролик';
    sc.targetDuration = 20;
    const s1 = sc.scenes[0];
    s1.title = 'Хук';
    s1.duration = 3;
    s1.voiceover = 'Первые три секунды решают всё.';
    const s2 = KDR.makeScene({ title: 'Основная часть', duration: 8, voiceover: 'Рассказываем главную мысль по шагам и показываем пример на экране.' });
    sc.scenes.push(s2);
    S.update(() => {}, 'smoke');
    renderAll();

    const stats = KDR.scriptStats(sc);
    results.push(check('создание сценария и сцен', S.state.library.scripts.length === before + 1 && sc.scenes.length === 2));
    results.push(check('хронометраж 3+8=11 с', stats.duration === 11, 'получено ' + stats.duration));
    results.push(check('таймкоды сцен', KDR.sceneTimings(sc)[1].start === 3 && KDR.sceneTimings(sc)[1].end === 11));
    results.push(check('подсчёт слов', KDR.words(s1.voiceover) === 5, 'получено ' + KDR.words(s1.voiceover)));
    results.push(check('предупреждение о коротком ролике', stats.warnings.some((w) => w.includes('короче цели'))));

    const md = KDR.toMarkdown(sc);
    results.push(check('экспорт Markdown', md.includes('# Тестовый ролик') && md.includes('00:00 →') === false && md.includes('00:00–00:03')));
    results.push(check('экспорт TXT', KDR.toPlainText(sc).includes('[00:03–00:11]')));

    // Субтитры, автоподгонка, техлист, чек-лист, шаблоны
    const srt = KDR.toSrt(sc);
    const vtt = KDR.toVtt(sc);
    results.push(check('экспорт SRT', srt.includes('00:00:00,000 -->') && srt.includes('Первые три секунды')));
    results.push(check('экспорт VTT', vtt.startsWith('WEBVTT') && vtt.includes('00:00:00.000 -->')));
    results.push(check('разбор субтитров', KDR.parseSubtitles(srt).length >= 2 && KDR.parseSubtitles(vtt).length >= 2));
    results.push(check('техлист', KDR.toTechList(sc).includes('ТЕХНИЧЕСКИЙ ЛИСТ') && KDR.toTechList(sc).includes('План:')));
    results.push(check('чек-лист перед публикацией', KDR.checklist(sc).total === 6));
    sc.scenes[0].duration = 1;
    const fitted = KDR.fitDurations(sc);
    results.push(check('автоподгонка длительности', fitted >= 1 && sc.scenes[0].duration >= 2, 'подогнано ' + fitted));
    const tpl = KDR.TEMPLATES[0];
    const tplScript = KDR.createFromTemplate(tpl);
    results.push(check('шаблоны сценариев', tplScript.scenes.length === tpl.scenes.length && tplScript.targetDuration === tpl.targetDuration));

    sceneAction('up', s2.id);
    results.push(check('перестановка сцен', sc.scenes[0].id === s2.id));

    // Движок слияния: независимые правки и конфликт
    const base = KDR.clone(S.state.library);
    const local = KDR.clone(base);
    const remote = KDR.clone(base);
    const targetId = base.scripts[0].id;
    local.scripts[0].title = 'Локальное название';
    remote.scripts[0].notes = 'Удалённая заметка';
    const m1 = syncCore.mergeLibrary(local, remote, base);
    const mergedScript = m1.library.scripts.find((x) => x.id === targetId);
    results.push(check('слияние независимых правок', mergedScript && mergedScript.title === 'Локальное название' && mergedScript.notes === 'Удалённая заметка'));
    results.push(check('конфликтов при независимых правках нет', m1.stats.conflicts === 0));

    const conflictLocal = KDR.clone(base);
    const conflictRemote = KDR.clone(base);
    conflictLocal.scripts[0].title = 'Вариант A';
    conflictRemote.scripts[0].title = 'Вариант B';
    const m2 = syncCore.mergeLibrary(conflictLocal, conflictRemote, base);
    results.push(check('конфликт сохраняет обе версии', m2.stats.conflicts === 1 &&
      m2.library.scripts.some((x) => x.title === 'Вариант A') &&
      m2.library.scripts.some((x) => (x.title || '').startsWith('Вариант B'))));

    // Реальная синхронизация по HTTP с сервером из main.js
    const url = params.get('serverUrl');
    const token = params.get('token');
    if (url && token) {
      try {
        S.state.settings.syncMode = 'server';
        S.state.settings.serverUrl = url;
        S.state.settings.token = token;
        S.state.settings.syncBase = null;
        const first = await KDR.Sync.syncNow();
        results.push(check('первый обмен с сервером', first.ok, first.error || ''));

        // Второй компьютер: получает библиотеку, правит её и отправляет на сервер.
        const remoteRes = await fetch(url + '/api/library', { headers: { 'X-Sync-Token': token } });
        const remoteData = await remoteRes.json();
        const secondLib = KDR.clone(remoteData.library);
        const secondBase = KDR.clone(remoteData.library);
        const secondScript = KDR.makeScript({ title: 'Сценарий со второго компа' });
        secondLib.scripts.push(secondScript);
        const push = await fetch(url + '/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Sync-Token': token },
          body: JSON.stringify({ library: secondLib, base: secondBase })
        });
        const pushData = await push.json();
        results.push(check('запись со второго компьютера', push.ok && pushData.ok));

        // Первый компьютер тоже внёс правку до синхронизации.
        const own = KDR.makeScript({ title: 'Сценарий с первого компа' });
        S.update((s) => { s.library.scripts.push(own); }, 'smoke-local');
        const secondSync = await KDR.Sync.syncNow();
        results.push(check('встречная синхронизация', secondSync.ok && S.state.library.scripts.some((x) => x.title === 'Сценарий со второго компа') && S.state.library.scripts.some((x) => x.title === 'Сценарий с первого компа'), secondSync.error || ''));

        // Присутствие устройств
        await KDR.Sync.heartbeat();
        const presence = await KDR.Sync.getPresence();
        results.push(check('индикатор присутствия', presence.some((d) => d.deviceId === S.state.settings.deviceId)));

        // Сквозное шифрование (E2EE)
        const cryptoOk = KDR.Crypto.supported();
        results.push(check('Web Crypto доступен', cryptoOk));
        if (cryptoOk) {
          const envelope = await KDR.Crypto.encryptJson({ secret: 'приватный текст' }, 'пароль-тест');
          const opened = await KDR.Crypto.decryptJson(envelope, 'пароль-тест');
          results.push(check('шифрование / расшифровка AES-GCM', opened.secret === 'приватный текст' && !JSON.stringify(envelope).includes('приватный текст')));

          S.state.settings.encrypt = true;
          S.state.settings.passphrase = 'пароль-тест';
          S.state.settings.syncBase = null;
          const encSync = await KDR.Sync.syncNow();
          results.push(check('синхронизация зашифрованного блоба', encSync.ok, encSync.error || ''));
          const blobRes = await fetch(url + '/api/blob', { headers: { 'X-Sync-Token': token } });
          const blobData = await blobRes.json();
          results.push(check('сервер хранит только шифр-блоб', Boolean(blobData.blob && blobData.blob.encrypted) && !JSON.stringify(blobData.blob).includes('Сценарий с первого компа')));
          const decoded = await KDR.Crypto.decryptJson(blobData.blob, 'пароль-тест');
          results.push(check('расшифровка библиотеки с сервера', decoded.scripts.some((x) => x.title === 'Сценарий с первого компа')));
          const checkRes = await KDR.Sync.checkServer();
          results.push(check('проверка сервера с паролем', checkRes.ok && checkRes.encrypted, checkRes.error || ''));
          S.state.settings.encrypt = false;
          S.state.settings.passphrase = '';
        }

        // История версий и восстановление (обычные и зашифрованные снимки)
        const versions = await KDR.Sync.getHistory();
        results.push(check('история версий на сервере', versions.length >= 1, 'снимков: ' + versions.length));
        const encVersion = versions.find((v) => v.encrypted);
        if (encVersion && cryptoOk) {
          S.state.settings.encrypt = true;
          S.state.settings.passphrase = 'пароль-тест';
          const restoredEnc = await KDR.Sync.restoreVersion(encVersion.file);
          results.push(check('восстановление зашифрованного снимка', restoredEnc.ok, restoredEnc.error || ''));
          S.state.settings.encrypt = false;
          S.state.settings.passphrase = '';
        }
        const plainVersion = versions.find((v) => !v.encrypted);
        if (plainVersion) {
          const restored = await KDR.Sync.restoreVersion(plainVersion.file);
          results.push(check('восстановление версии', restored.ok && S.state.library.scripts.length > 0, restored.error || ''));
        }
      } catch (err) {
        results.push(check('HTTP-синхронизация', false, err.message));
      }
    }

    // Разрешение конфликтов: копия сценария и копия сцены
    const baseScript = KDR.clone(S.state.library.scripts[0]);
    const scriptCopy = KDR.clone(baseScript);
    scriptCopy.id = KDR.uid('scr');
    scriptCopy.conflictOf = baseScript.id;
    scriptCopy.title = 'Вариант другого компа (конфликт)';
    const sceneCopy = KDR.clone(baseScript.scenes[0]);
    sceneCopy.id = KDR.uid('sc');
    sceneCopy.conflictOf = baseScript.scenes[0].id;
    sceneCopy.title = 'Другая сцена (конфликт)';
    baseScript.scenes.push(sceneCopy);
    S.update((s) => {
      s.library.scripts[0] = baseScript;
      s.library.scripts.push(scriptCopy);
    }, 'conflict-test');
    const links = KDR.Sync.collectConflictLinks(S.state.library);
    const scriptLink = links.find((l) => l.kind === 'script' && l.copyId === scriptCopy.id);
    const sceneLink = links.find((l) => l.kind === 'scene' && l.copyId === sceneCopy.id);
    results.push(check('обнаружение конфликтов сценариев и сцен', Boolean(scriptLink && sceneLink), 'ссылок: ' + links.length));
    KDR.Sync.refreshConflicts();
    results.push(check('удаление конфликтующей копии сцены', resolveConflict(sceneLink, 'keep') &&
      !S.state.library.scripts[0].scenes.some((x) => x.id === sceneCopy.id)));
    results.push(check('принятие копии сценария', resolveConflict(scriptLink, 'accept') &&
      !S.state.library.scripts.some((x) => x.id === scriptCopy.id) &&
      S.state.library.scripts.some((x) => x.id === baseScript.id && x.title === scriptCopy.title.replace(' (конфликт)', ''))));

    // Проверка механизма обновлений
    const updateManifest = params.get('updateManifest');
    const updateZip = params.get('updateZip');
    if (updateManifest && window.kadrAPI && window.kadrAPI.updateCheck) {
      try {
        const info = await window.kadrAPI.updateCheck(updateManifest);
        results.push(check('проверка обновлений', info.available && info.version === '99.0.0' && info.current === '1.1.0',
          info.version + ' vs ' + info.current));
      } catch (err) {
        results.push(check('проверка обновлений', false, err.message));
      }
    }
    if (updateZip && window.kadrAPI && window.kadrAPI.updateFromZip) {
      try {
        const info = await window.kadrAPI.updateFromZip(updateZip);
        results.push(check('распаковка ZIP-обновления', info.available && info.version === '99.0.0' && Boolean(info.stageDir),
          info.version + ' vs ' + info.current));
        if (window.kadrAPI.updateDiscard) await window.kadrAPI.updateDiscard(info.tempDir);
      } catch (err) {
        results.push(check('распаковка ZIP-обновления', false, err.message));
      }
    }

    // Открытие новых окон интерфейса без ошибок
    try {
      const app = window.__KADR_APP__;
      const escKey = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      app.openSyncModal();
      results.push(check('окно синхронизации с E2EE и историей', Boolean(
        $('sync-encrypt') && $('sync-passphrase') && $('btn-history') && $('sync-presence'))));
      escKey();
      await app.openHistoryModal();
      results.push(check('окно истории и журнала', Boolean(document.querySelector('.setting-title'))));
      escKey();
      app.openUpdateModal();
      results.push(check('окно обновлений', Boolean($('btn-update-check') && $('btn-update-zip'))));
      escKey();
    } catch (err) {
      results.push(check('окна интерфейса', false, err.message));
    }

    await S.saveNow();
    const ok = results.every((r) => r.ok);
    return { ok, checks: results, failed: results.filter((r) => !r.ok) };
  }

  async function init() {
    await KDR.Store.init();
    applyTheme();
    bindEvents();
    renderAll();
    if (window.kadrAPI && window.kadrAPI.onMenuAction) window.kadrAPI.onMenuAction(handleMenuAction);
    KDR.Sync.start();
    if (KDR.Sync.enabled()) KDR.Sync.syncNow({ silent: true });
    window.__KADR_SMOKE__ = runSmokeTest;
    window.__KADR_APP__ = { resolveConflict, openSyncModal, openConflictsModal, openHistoryModal, openUpdateModal, handleMenuAction };
    window.__KADR_READY__ = true;
  }

  init();
})(window.KDR = window.KDR || {});
