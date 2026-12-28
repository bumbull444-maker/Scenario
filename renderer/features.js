(function (KDR) {
  'use strict';

  const PLATFORMS = {
    tiktok: { name: 'TikTok', captionMax: 2200, tagLimit: 5, extraTags: ['#tiktok'] },
    reels: { name: 'Instagram Reels', captionMax: 2200, tagLimit: 5, extraTags: ['#reels'] },
    shorts: { name: 'YouTube Shorts', captionMax: 5000, tagLimit: 5, extraTags: ['#shorts'] }
  };
  const AD_WORDS = /скидк|акци|купит|закаж|промокод|бесплатн|ссылк|в описании|подпиш/i;
  const DISCLOSURE = /реклам|спонсор|партн[её]р|#ad\b|на правах/i;
  const CLAIMS = /гарантир|вылеч|\b100\s?%|навсегда|без риска|лучший в мире|мгновенн/i;

  function sceneTexts(script) {
    return (script.scenes || []).map((sc) => [sc.voiceover, KDR.dialogueOf(sc)].filter(Boolean).join(' '));
  }

  // Проверка текста: реклама без отметки, громкие обещания, много заглавных букв.
  function checkText(script) {
    const issues = [];
    const spoken = sceneTexts(script).join(' ');
    const all = [spoken].concat((script.scenes || []).map((sc) => sc.textOnScreen || '')).join(' ');
    if (AD_WORDS.test(all) && !DISCLOSURE.test(all)) {
      issues.push({ code: 'ad', text: 'Похоже на рекламу без отметки. Добавьте «реклама» или «спонсор»' });
    }
    const claim = all.match(CLAIMS);
    if (claim) issues.push({ code: 'claim', text: 'Громкое обещание «' + claim[0] + '» — убедитесь, что его можно подтвердить' });
    const wordsList = spoken.match(/[\p{L}\p{N}’'-]+/gu) || [];
    const caps = spoken.match(/\b\p{Lu}{4,}\b/gu) || [];
    if (caps.length > 3 && caps.length > wordsList.length * 0.3) {
      issues.push({ code: 'caps', text: 'Много слов ЗАГЛАВНЫМИ — текст тяжело читать' });
    }
    return issues;
  }

  // Бит-сетка: длительность сцены, округлённая до целого числа долей.
  function snapToBeat(duration, bpm) {
    const b = Number(bpm);
    if (!(b > 0)) return null;
    const beat = 60 / b;
    const n = Math.max(1, Math.round((Number(duration) || 0) / beat));
    return Math.round(n * beat * 100) / 100;
  }

  function beatInfo(bpm) {
    const b = Number(bpm);
    if (!(b > 0)) return null;
    return { beat: Math.round((60 / b) * 1000) / 1000, bar: Math.round((240 / b) * 1000) / 1000 };
  }

  // Экранное время и реплики каждого персонажа.
  function characterStats(script) {
    const list = KDR.characterList(script);
    return list.map((c) => {
      const scenes = (script.scenes || []).filter((sc) => (sc.cast || []).includes(c.id));
      const lines = [];
      (script.scenes || []).forEach((sc) => (sc.lines || []).forEach((l) => { if (l.cid === c.id) lines.push(l); }));
      return {
        id: c.id,
        name: c.name || 'Без имени',
        role: c.role || '',
        scenes: scenes.length,
        screenTime: scenes.reduce((s, sc) => s + (Number(sc.duration) || 0), 0),
        lines: lines.length,
        words: lines.reduce((s, l) => s + KDR.words(l.text), 0)
      };
    });
  }

  function splitList(text) {
    return String(text || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  }

  // План съёмки: сцены, сгруппированные по локациям, и общий список реквизита.
  function shootPlan(script) {
    const groups = [];
    const unassigned = [];
    const props = [];
    KDR.sceneTimings(script).forEach((t) => {
      const sc = t.scene;
      splitList(sc.props).forEach((p) => { if (!props.includes(p)) props.push(p); });
      const item = { id: sc.id, index: t.index + 1, title: sc.title || 'Сцена', duration: Number(sc.duration) || 0 };
      const loc = String(sc.location || '').trim();
      if (!loc) { unassigned.push(item); return; }
      let g = groups.find((x) => x.location === loc);
      if (!g) { g = { location: loc, scenes: [], duration: 0, props: [] }; groups.push(g); }
      g.scenes.push(item);
      g.duration += item.duration;
      splitList(sc.props).forEach((p) => { if (!g.props.includes(p)) g.props.push(p); });
    });
    return {
      date: script.shootDate || '',
      time: script.shootTime || '',
      notes: script.shootNotes || '',
      groups,
      unassigned,
      props,
      totalDuration: KDR.totalDuration(script)
    };
  }

  function shootPlanText(script) {
    const plan = shootPlan(script);
    const lines = ['# План съёмки · ' + (script.title || 'Без названия')];
    if (plan.date || plan.time) lines.push('', 'Дата: ' + (plan.date || '—') + ' · Время сбора: ' + (plan.time || '—'));
    if (plan.notes) lines.push('Заметки: ' + plan.notes);
    lines.push('', '## По локациям');
    plan.groups.forEach((g) => {
      lines.push('', '### ' + g.location + ' (' + g.duration + ' с)');
      g.scenes.forEach((s) => lines.push('- Сцена ' + s.index + ': ' + s.title + ' (' + s.duration + ' с)'));
      if (g.props.length) lines.push('- Реквизит: ' + g.props.join(', '));
    });
    if (plan.unassigned.length) {
      lines.push('', '### Без локации', ...plan.unassigned.map((s) => '- Сцена ' + s.index + ': ' + s.title));
    }
    if (plan.props.length) lines.push('', '## Весь реквизит', ...plan.props.map((p) => '- ' + p));
    return lines.join('\n') + '\n';
  }

  function platformPack(script, platform) {
    const p = PLATFORMS[platform] || PLATFORMS.tiktok;
    const first = (script.scenes || [])[0] || {};
    const hookLine = first.textOnScreen || sceneTexts(script)[0] || script.title || '';
    const body = sceneTexts(script).filter(Boolean).join(' ').trim();
    const tags = [];
    splitList(String(script.tags || '').replace(/,/g, '\n')).forEach((t) => {
      const tag = '#' + t.replace(/\s+/g, '');
      if (tag.length > 1 && !tags.includes(tag)) tags.push(tag);
    });
    const hashtags = tags.slice(0, p.tagLimit).concat(p.extraTags.filter((t) => !tags.includes(t)));
    let caption = [hookLine, body].filter(Boolean).join('\n\n');
    if (platform === 'shorts') {
      const title = (script.title || '').slice(0, 100);
      caption = caption.slice(0, p.captionMax);
      return { platform, name: p.name, title, caption, hashtags, text: buildPackText(p.name, title, caption, hashtags) };
    }
    if (caption.length > p.captionMax) caption = caption.slice(0, p.captionMax - 1).trimEnd() + '…';
    return { platform, name: p.name, title: '', caption, hashtags, text: buildPackText(p.name, '', caption, hashtags) };
  }

  function buildPackText(name, title, caption, hashtags) {
    const out = [name, ''];
    if (title) out.push('Заголовок: ' + title, '');
    out.push('Подпись:', caption, '');
    if (hashtags.length) out.push(hashtags.join(' '));
    return out.join('\n').trim() + '\n';
  }

  function applyHook(script, hookId) {
    const hook = (script.hooks || []).find((h) => h.id === hookId);
    const first = (script.scenes || [])[0];
    if (!hook || !first) return false;
    first.voiceover = hook.text;
    first.rev = (first.rev || 0) + 1;
    first.updatedAt = Date.now();
    script.updatedAt = Date.now();
    return true;
  }

  function metricsSummary(script) {
    const rows = script.metrics || [];
    const byPlatform = {};
    rows.forEach((m) => {
      const key = m.platform || 'другое';
      byPlatform[key] = byPlatform[key] || { count: 0, retention: 0, views: 0 };
      byPlatform[key].count++;
      byPlatform[key].views += Number(m.views) || 0;
      byPlatform[key].retention += Number(m.retention) || 0;
    });
    Object.keys(byPlatform).forEach((k) => {
      byPlatform[k].avgRetention = Math.round((byPlatform[k].retention / byPlatform[k].count) * 10) / 10;
    });
    const best = rows.slice().sort((a, b) => (Number(b.retention) || 0) - (Number(a.retention) || 0))[0] || null;
    return { count: rows.length, byPlatform, best };
  }

  function translationWarning(scene) {
    if (!scene || !scene.translation) return '';
    const need = KDR.speakSeconds(scene.translation);
    return need > Number(scene.duration || 0) + 0.5 ? 'перевод ~' + need + ' с, отведено ' + scene.duration + ' с' : '';
  }

  // Сетка месяца, неделя начинается с понедельника.
  function calendarCells(year, month) {
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(year, month, 1 - offset + i);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      cells.push({ key, day: d.getDate(), inMonth: d.getMonth() === month });
    }
    return cells;
  }

  KDR.PLATFORMS = PLATFORMS;
  KDR.checkText = checkText;
  KDR.snapToBeat = snapToBeat;
  KDR.beatInfo = beatInfo;
  KDR.characterStats = characterStats;
  KDR.shootPlan = shootPlan;
  KDR.shootPlanText = shootPlanText;
  KDR.platformPack = platformPack;
  KDR.applyHook = applyHook;
  KDR.metricsSummary = metricsSummary;
  KDR.translationWarning = translationWarning;
  KDR.calendarCells = calendarCells;
  KDR.splitList = splitList;
})(window.KDR = window.KDR || {});
