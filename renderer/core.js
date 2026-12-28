(function (KDR) {
  'use strict';

  const FORMATS = {
    '9:16': '9:16 · Shorts / Reels / TikTok',
    '16:9': '16:9 · YouTube',
    '1:1': '1:1 · Квадрат'
  };
  const STATUSES = ['Черновик', 'В работе', 'Готов', 'Опубликовано'];
  const SHOT_TYPES = ['Общий', 'Средний', 'Крупный', 'Деталь', 'Экран', 'Графика'];
  const SYNC_FILE = 'kadr-library.json';
  const WORDS_PER_SEC = 2.5; // ~150 слов/мин — комфортный темп закадровой речи
  let wordsPerSec = WORDS_PER_SEC;

  function setPace(value) {
    const n = Number(value);
    wordsPerSec = n >= 0.5 && n <= 6 ? n : WORDS_PER_SEC;
  }

  function uid(prefix) { return window.KadrSync.uid(prefix); }
  function clone(obj) { return window.KadrSync.clone(obj); }
  function now() { return Date.now(); }
  function deviceId() { return window.KadrSync.uid('dev'); }

  function makeScene(patch) {
    return Object.assign({
      id: uid('sc'),
      title: 'Новая сцена',
      duration: 5,
      shotType: 'Средний',
      visual: '',
      voiceover: '',
      dialogue: '',
      cast: [],
      lines: [],
      location: '',
      props: '',
      translation: '',
      textOnScreen: '',
      sfx: '',
      music: '',
      bpm: '',
      transition: '',
      mixNotes: '',
      image: '',
      notes: '',
      rev: 1,
      updatedAt: now(),
      deviceId: KDR.deviceId
    }, patch || {});
  }

  function makeScript(patch) {
    const p = patch || {};
    return Object.assign({
      id: uid('scr'),
      title: 'Без названия',
      format: '9:16',
      targetDuration: 30,
      status: 'Черновик',
      tags: '',
      pubDate: '',
      notes: '',
      characters: [],
      hooks: [],
      metrics: [],
      shootDate: '',
      shootTime: '',
      shootNotes: '',
      translationLang: '',
      scenes: [makeScene({ title: 'Хук', duration: 3 })],
      rev: 1,
      updatedAt: now(),
      deviceId: KDR.deviceId
    }, p);
  }

  function demoLibrary() {
    const t = now();
    const s1 = {
      id: uid('scr'),
      title: '3 приёма, чтобы удержать внимание за 3 секунды',
      format: '9:16',
      targetDuration: 35,
      status: 'В работе',
      tags: 'удержание, короткие видео, хуки',
      notes: 'Снять вертикально, мягкий свет из окна, без музыки в хуке.',
      rev: 1,
      updatedAt: t,
      deviceId: KDR.deviceId,
      scenes: [
        makeScene({
          title: 'Хук · вопрос',
          duration: 3,
          shotType: 'Крупный',
          visual: 'Автор смотрит прямо в камеру, резкий переход после слова «секунды».',
          voiceover: 'Первые три секунды решают, досмотрят ли вас до конца.',
          textOnScreen: '3 СЕКУНДЫ = ВСЁ',
          sfx: 'Тишина, затем короткий щелчок',
          notes: 'Сказать быстро, без улыбки'
        }),
        makeScene({
          title: 'Приём 1 · конкретика',
          duration: 8,
          shotType: 'Средний',
          visual: 'Крупным планом телефон со счётчиком 00:03 → 00:06, на экране цифры.',
          voiceover: 'Первый приём: вместо «сегодня поговорим» дайте конкретную цифру или обещание. Не «полезный совет», а «три ошибки, из-за которых уходят зрители».',
          textOnScreen: 'Не «полезно», а «3 ошибки»',
          sfx: 'Мягкий клик при смене слайда'
        }),
        makeScene({
          title: 'Приём 2 · движение',
          duration: 9,
          shotType: 'Деталь',
          visual: 'Рука двигает три карточки по столу, камера следует за движением.',
          voiceover: 'Второй приём: меняйте кадр каждые две-три секунды. Смена плана или небольшое движение возвращает взгляд к экрану даже без монтажных склеек.',
          textOnScreen: 'Смена кадра каждые 2–3 с',
          sfx: 'Шорох картона'
        }),
        makeScene({
          title: 'Приём 3 · открытый вопрос',
          duration: 8,
          shotType: 'Крупный',
          visual: 'Автор делает паузу, на экране появляется вопрос.',
          voiceover: 'И третий приём: в середине бросьте вопрос, на который хочется ответить. Зритель остаётся не из вежливости, а из любопытства.',
          dialogue: '«А какая ошибка у вас?»',
          textOnScreen: 'А вы какую ошибку допускаете?',
          sfx: 'Музыка чуть громче на паузе'
        }),
        makeScene({
          title: 'Финальный призыв',
          duration: 5,
          shotType: 'Средний',
          visual: 'Автор чуть отдаляется от камеры, жест в сторону подписки.',
          voiceover: 'Проверьте свой последний ролик: с чего он начинается?',
          textOnScreen: 'Сохраните, чтобы не забыть',
          sfx: 'Финальный аккорд'
        })
      ]
    };
    const s2 = {
      id: uid('scr'),
      title: 'Чек-лист перед съёмкой (черновик)',
      format: '9:16',
      targetDuration: 20,
      status: 'Черновик',
      tags: 'чек-лист, съёмка',
      notes: '',
      rev: 1,
      updatedAt: t - 60000,
      deviceId: KDR.deviceId,
      scenes: [
        makeScene({ title: 'Хук', duration: 3, visual: 'Лист с галочками крупно', voiceover: 'Пять минут перед съёмкой экономят час монтажа.' }),
        makeScene({ title: 'Пункты', duration: 12, visual: 'Заполнение чек-листа', voiceover: 'Свет, фон, звук, первая фраза и запасной дубль.', textOnScreen: 'Свет · Фон · Звук · Хук · Дубль' }),
        makeScene({ title: 'Финал', duration: 4, visual: 'Готовый ролик на телефоне', voiceover: 'Сохраните список и снимайте спокойнее.' })
      ]
    };
    return { version: 1, scripts: [s1, s2], updatedAt: t };
  }

  function timecode(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function totalDuration(script) {
    return (script.scenes || []).reduce((sum, sc) => sum + Math.max(0, Number(sc.duration) || 0), 0);
  }

  function sceneTimings(script) {
    let cursor = 0;
    return (script.scenes || []).map((scene, index) => {
      const dur = Math.max(0, Number(scene.duration) || 0);
      const item = { scene, index, start: cursor, end: cursor + dur };
      cursor += dur;
      return item;
    });
  }

  function words(text) {
    const m = String(text || '').match(/[\p{L}\p{N}’'-]+/gu);
    return m ? m.length : 0;
  }

  function speakSeconds(text) {
    return Math.round((words(text) / wordsPerSec) * 10) / 10;
  }

  // Все реплики сцены одной строкой: свободный текст и реплики по персонажам.
  function dialogueOf(scene) {
    return [scene.dialogue].concat((scene.lines || []).map((l) => l.text))
      .filter(Boolean).join(' ').trim();
  }

  function scriptStats(script) {
    const scenes = sceneTimings(script);
    const duration = totalDuration(script);
    const target = Math.max(1, Number(script.targetDuration) || 30);
    const textWords = scenes.reduce((sum, t) => sum + words(t.scene.voiceover) + words(dialogueOf(t.scene)), 0);
    const readTime = Math.round((textWords / wordsPerSec) * 10) / 10;
    const warnings = [];

    if (duration > target + 1) warnings.push('Хронометраж ' + duration + ' с больше цели ' + target + ' с');
    if (duration < target * 0.7) warnings.push('Хронометраж ' + duration + ' с короче цели ' + target + ' с');
    scenes.forEach((t) => {
      const need = speakSeconds(t.scene.voiceover) + speakSeconds(dialogueOf(t.scene));
      if (need > Number(t.scene.duration || 0) + 0.5) {
        warnings.push('Сцена ' + (t.index + 1) + ': текста примерно на ' + need + ' с, отведено ' + t.scene.duration + ' с');
      }
    });
    if (scenes.length && Number(scenes[0].scene.duration) > 3 && script.format === '9:16') {
      warnings.push('Хук длиннее 3 с: первые секунды решают, досмотрят ли ролик');
    }
    if (textWords === 0) warnings.push('Нет закадрового текста или реплик');

    return {
      duration,
      target,
      words: textWords,
      readTime,
      pace: duration > 0 ? Math.round((textWords / duration) * 100) / 100 : 0,
      warnings,
      timings: scenes
    };
  }

  const CHARACTER_ROLES = ['Ведущий', 'Герой', 'Гость', 'Эксперт', 'Голос за кадром', 'Статист', 'Ребёнок', 'Другое'];

  function characterList(script) {
    return Array.isArray(script && script.characters) ? script.characters : [];
  }

  function castNames(script, scene) {
    const list = characterList(script);
    return ((scene && scene.cast) || [])
      .map((id) => list.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => c.name || 'Без имени');
  }

  function characterLabel(c) {
    return (c.name || 'Без имени') + (c.role ? ' — ' + c.role : '');
  }

  function replicasText(script, scene) {
    const list = characterList(script);
    const parts = [];
    if (scene.dialogue) parts.push(scene.dialogue);
    (scene.lines || []).forEach((l) => {
      const c = list.find((x) => x.id === l.cid);
      parts.push((c ? (c.name || 'Без имени') : 'Реплика') + ': ' + l.text);
    });
    return parts.join(' · ');
  }

  function toMarkdown(script) {
    const stats = scriptStats(script);
    const lines = [
      '# ' + (script.title || 'Без названия'),
      '',
      '- Формат: ' + (FORMATS[script.format] || script.format),
      '- Цель: ' + stats.target + ' с · Итого: ' + stats.duration + ' с · Слов: ' + stats.words + ' · Темп: ' + stats.pace + ' слов/с',
      '- Статус: ' + (script.status || 'Черновик'),
      script.tags ? '- Теги: ' + script.tags : '',
      script.notes ? '- Заметки: ' + script.notes : '',
      ''
    ].filter((x) => x !== '');
    if (characterList(script).length) {
      lines.push('## Персонажи', '');
      characterList(script).forEach((c) => lines.push('- ' + characterLabel(c) + (c.description ? ' — ' + c.description : '')));
      lines.push('');
    }
    lines.push('---', '');

    stats.timings.forEach((t) => {
      const sc = t.scene;
      lines.push('## ' + (t.index + 1) + '. ' + (sc.title || 'Сцена') + ' · ' + timecode(t.start) + '–' + timecode(t.end) + ' (' + sc.duration + ' с)');
      lines.push('');
      if (castNames(script, sc).length) lines.push('**В кадре:** ' + castNames(script, sc).join(', '));
      if (sc.shotType) lines.push('**План:** ' + sc.shotType);
      if (sc.visual) lines.push('**Визуал:** ' + sc.visual);
      if (sc.voiceover) lines.push('**Закадровый текст:** ' + sc.voiceover);
      if (dialogueOf(sc)) lines.push('**Реплики:** ' + replicasText(script, sc));
      if (sc.translation) lines.push('**Перевод' + (script.translationLang ? ' (' + script.translationLang + ')' : '') + ':** ' + sc.translation);
      if (sc.textOnScreen) lines.push('**Текст на экране:** ' + sc.textOnScreen);
      if (sc.sfx) lines.push('**Звук:** ' + sc.sfx);
      if (sc.music || sc.bpm || sc.transition || sc.mixNotes) {
        lines.push('**Монтаж / музыка:** ' + [sc.music && ('трек: ' + sc.music), sc.bpm && (sc.bpm + ' BPM'),
          sc.transition && ('переход: ' + sc.transition), sc.mixNotes].filter(Boolean).join(' · '));
      }
      if (sc.notes) lines.push('**Примечание:** ' + sc.notes);
      lines.push('');
    });
    return lines.join('\n').trim() + '\n';
  }

  function toPlainText(script) {
    const stats = scriptStats(script);
    const lines = [(script.title || 'Без названия').toUpperCase(), 'Хронометраж: ' + stats.duration + ' с', ''];
    stats.timings.forEach((t) => {
      lines.push('[' + timecode(t.start) + '–' + timecode(t.end) + '] ' + (t.scene.title || 'Сцена'));
      if (t.scene.voiceover) lines.push(t.scene.voiceover);
      if (dialogueOf(t.scene)) lines.push('Реплики: ' + replicasText(script, t.scene));
      lines.push('');
    });
    return lines.join('\n').trim() + '\n';
  }

  // --- Субтитры, хронометраж, чек-лист, шаблоны ---
  function stamp(sec, sep) {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor(ms / 60000) % 60;
    const s = Math.floor(ms / 1000) % 60;
    const mm = ms % 1000;
    return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':') + sep + String(mm).padStart(3, '0');
  }

  function splitCues(text, maxChars) {
    const src = String(text || '').trim().replace(/\s+/g, ' ');
    if (!src) return [];
    const out = [];
    let buf = '';
    src.split(' ').forEach((word) => {
      if (buf && (buf + ' ' + word).length > maxChars) { out.push(buf); buf = word; }
      else buf = buf ? buf + ' ' + word : word;
    });
    if (buf) out.push(buf);
    return out;
  }

  function buildSubtitleCues(script) {
    const cues = [];
    sceneTimings(script).forEach((t) => {
      const text = [t.scene.voiceover, dialogueOf(t.scene)].filter(Boolean).join(' ').trim();
      if (!text) return;
      const parts = splitCues(text, 42);
      const weights = parts.map((p) => Math.max(1, words(p)));
      const totalW = weights.reduce((a, b) => a + b, 0);
      let cursor = t.start;
      parts.forEach((p, i) => {
        const span = (t.end - t.start) * weights[i] / totalW;
        cues.push({ start: cursor, end: i === parts.length - 1 ? t.end : cursor + span, text: p });
        cursor += span;
      });
    });
    return cues;
  }

  function toSrt(script) {
    return buildSubtitleCues(script).map((c, i) =>
      (i + 1) + '\n' + stamp(c.start, ',') + ' --> ' + stamp(c.end, ',') + '\n' + c.text + '\n'
    ).join('\n');
  }

  function toVtt(script) {
    return 'WEBVTT\n\n' + buildSubtitleCues(script).map((c) =>
      stamp(c.start, '.') + ' --> ' + stamp(c.end, '.') + '\n' + c.text + '\n'
    ).join('\n');
  }

  function parseTimeSeconds(raw) {
    const m = String(raw || '').trim().replace(',', '.').match(/^(?:(\d+):)?(\d{1,2}):(\d{2})\.(\d{1,3})$/);
    if (!m) return 0;
    return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]) + Number((m[4] || '0').padEnd(3, '0')) / 1000;
  }

  function parseSubtitles(raw) {
    const text = String(raw || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    const cues = [];
    text.split(/\n\s*\n/).forEach((block) => {
      const lines = block.split('\n');
      const ti = lines.findIndex((l) => l.includes('-->'));
      if (ti < 0) return;
      const parts = lines[ti].split('-->');
      const body = lines.slice(ti + 1)
        .filter((l) => l.trim() && !/^(NOTE|STYLE|REGION)/i.test(l))
        .join(' ').trim();
      if (body) cues.push({ start: parseTimeSeconds(parts[0]), end: parseTimeSeconds(parts[1]), text: body });
    });
    return cues;
  }

  function importSubtitles(script, cues) {
    const timings = sceneTimings(script);
    if (!timings.length || !cues.length) return 0;
    let count = 0;
    timings.forEach((t) => {
      const mine = cues.filter((c) => {
        const mid = (c.start + c.end) / 2;
        return mid >= t.start && (mid < t.end || t.index === timings.length - 1);
      });
      if (!mine.length) return;
      const joined = mine.map((c) => c.text).join(' ');
      t.scene.voiceover = t.scene.voiceover ? (t.scene.voiceover.trim() + ' ' + joined) : joined;
      t.scene.rev = (t.scene.rev || 0) + 1;
      t.scene.updatedAt = now();
      t.scene.deviceId = KDR.deviceId;
      count++;
    });
    return count;
  }

  function suggestDuration(text) {
    const w = words(text);
    return w ? Math.max(2, Math.ceil((w / wordsPerSec) * 1.15)) : null;
  }

  function fitDurations(script) {
    let changed = 0;
    (script.scenes || []).forEach((sc) => {
      const d = suggestDuration([sc.voiceover, dialogueOf(sc)].filter(Boolean).join(' '));
      if (d && d !== Number(sc.duration)) {
        sc.duration = d;
        sc.rev = (sc.rev || 0) + 1;
        sc.updatedAt = now();
        sc.deviceId = KDR.deviceId;
        changed++;
      }
    });
    if (changed) { script.rev = (script.rev || 0) + 1; script.updatedAt = now(); script.deviceId = KDR.deviceId; }
    return changed;
  }

  function checklist(script) {
    const st = scriptStats(script);
    const scenes = script.scenes || [];
    const last = scenes[scenes.length - 1];
    const items = [
      { label: 'Хук не длиннее 3 с', ok: st.timings.length > 0 && Number(st.timings[0].scene.duration) <= 3, hint: 'Первые секунды решают' },
      { label: 'Текст успевается в каждую сцену', ok: !st.warnings.some((w) => w.indexOf('Сцена ') === 0), hint: 'Не более ~2,5 слов/с' },
      { label: 'Хронометраж близок к цели', ok: Math.abs(st.duration - st.target) <= Math.max(3, st.target * 0.25), hint: st.duration + ' с из ' + st.target + ' с' },
      { label: 'Есть текст на экране', ok: scenes.some((s) => (s.textOnScreen || '').trim()), hint: 'Титры держат внимание без звука' },
      { label: 'Есть финал / призыв', ok: scenes.length > 1 && Boolean((last.voiceover || '').trim() || (last.textOnScreen || '').trim()), hint: 'Завершите ролик действием' },
      { label: 'Нет пустых сцен', ok: scenes.every((s) => (s.visual || s.voiceover || s.textOnScreen || dialogueOf(s) || '').trim()), hint: 'Заполните визуал или текст' },
      { label: 'Текст прошёл проверку', ok: KDR.checkText(script).length === 0, hint: 'Реклама, обещания, капс — см. «Проверка текста»' }
    ];
    return { items, passed: items.filter((i) => i.ok).length, total: items.length };
  }

  function toTechList(script) {
    const st = scriptStats(script);
    const lines = ['ТЕХНИЧЕСКИЙ ЛИСТ · ' + (script.title || 'Без названия'),
      'Формат: ' + (FORMATS[script.format] || script.format) + ' | Итого: ' + st.duration + ' с | Слов: ' + st.words, ''];
    if (characterList(script).length) {
      lines.push('Персонажи: ' + characterList(script).map(characterLabel).join('; '), '');
    }
    st.timings.forEach((t) => {
      const sc = t.scene;
      lines.push((t.index + 1) + '. ' + KDR.timecode(t.start) + '–' + KDR.timecode(t.end) + ' (' + sc.duration + ' с) · ' + (sc.title || 'Сцена'));
      if (castNames(script, sc).length) lines.push('   В кадре: ' + castNames(script, sc).join(', '));
      lines.push('   План: ' + (sc.shotType || '—') + ' | Музыка: ' + (sc.music || '—') + (sc.bpm ? ' (' + sc.bpm + ' BPM)' : ''));
      lines.push('   Переход: ' + (sc.transition || '—') + ' | Звук: ' + (sc.sfx || '—'));
      if (sc.mixNotes) lines.push('   Сведение: ' + sc.mixNotes);
    });
    return lines.join('\n') + '\n';
  }

  const TEMPLATES = [
    {
      id: 'problem-solution', name: 'Проблема → 3 шага → Призыв', targetDuration: 35,
      desc: 'Универсальный формат для полезных роликов',
      scenes: [
        { title: 'Хук · боль', duration: 3, shotType: 'Крупный', textOnScreen: 'ЗНАКОМО?', voiceover: 'У вас тоже это не получается? Сейчас исправим.' },
        { title: 'Проблема', duration: 6, shotType: 'Средний', visual: 'Показать типичную ошибку', voiceover: 'Всё дело в одной привычке, которую почти никто не замечает.' },
        { title: 'Шаг 1', duration: 8, shotType: 'Деталь', textOnScreen: 'ШАГ 1', voiceover: 'Первый шаг: начните с конкретной цифры или результата.' },
        { title: 'Шаг 2', duration: 8, shotType: 'Средний', textOnScreen: 'ШАГ 2', voiceover: 'Второй шаг: уберите всё лишнее и оставьте одно действие.' },
        { title: 'Шаг 3', duration: 6, shotType: 'Крупный', textOnScreen: 'ШАГ 3', voiceover: 'Третий шаг: покажите результат сразу, без долгого вступления.' },
        { title: 'Призыв', duration: 4, shotType: 'Крупный', textOnScreen: 'Сохраните и попробуйте', voiceover: 'Попробуйте на следующем ролике и сохраните список.' }
      ]
    },
    {
      id: 'before-after', name: 'До / После', targetDuration: 25,
      desc: 'Наглядная трансформация за 25 секунд',
      scenes: [
        { title: 'Хук · после', duration: 3, shotType: 'Крупный', textOnScreen: 'БЫЛО → СТАЛО', voiceover: 'Вот как это выглядело до и после.' },
        { title: 'До', duration: 6, shotType: 'Общий', visual: 'Показать «до»', voiceover: 'Раньше уходило много времени и ничего не получалось.' },
        { title: 'Перелом', duration: 5, shotType: 'Деталь', textOnScreen: 'ЧТО ИЗМЕНИЛОСЬ', voiceover: 'Я поменял всего одну вещь в процессе.' },
        { title: 'После', duration: 7, shotType: 'Общий', visual: 'Показать «после»', voiceover: 'И результат стал заметен уже на второй попытке.' },
        { title: 'Финал', duration: 4, shotType: 'Крупный', textOnScreen: 'Повторите у себя', voiceover: 'Сделайте так же и сравните.' }
      ]
    },
    {
      id: 'myth-fact', name: 'Миф → Факт', targetDuration: 30,
      desc: 'Развенчание распространённого заблуждения',
      scenes: [
        { title: 'Хук · миф', duration: 3, shotType: 'Крупный', textOnScreen: 'МИФ ❌', voiceover: 'Все говорят, что так делать нельзя. Это не так.' },
        { title: 'Миф', duration: 6, shotType: 'Средний', voiceover: 'Обычно советуют долго готовить и не спешить.' },
        { title: 'Факт', duration: 9, shotType: 'Крупный', textOnScreen: 'ФАКТ ✓', visual: 'Доказательство, цифра или пример', voiceover: 'Но на практике быстрый первый вариант даёт больше обратной связи.' },
        { title: 'Пример', duration: 8, shotType: 'Деталь', voiceover: 'Сделайте короткий тест, замерьте результат и сравните.' },
        { title: 'Финал', duration: 4, shotType: 'Крупный', textOnScreen: 'Проверьте сами', voiceover: 'Проверьте на своём примере.' }
      ]
    },
    {
      id: 'story', name: 'История за 30 секунд', targetDuration: 30,
      desc: 'Личный опыт: завязка, конфликт, вывод',
      scenes: [
        { title: 'Хук · интрига', duration: 3, shotType: 'Крупный', textOnScreen: 'ОДНА ОШИБКА', voiceover: 'Одна ошибка стоила мне целого дня работы.' },
        { title: 'Завязка', duration: 6, shotType: 'Средний', voiceover: 'Я решил сделать всё идеально с первого раза и не показал черновик.' },
        { title: 'Конфликт', duration: 9, shotType: 'Деталь', voiceover: 'Когда я всё показал, оказалось, что половину нужно переделать.' },
        { title: 'Вывод', duration: 8, shotType: 'Крупный', textOnScreen: 'Показывайте рано', voiceover: 'С тех пор я показываю ранний вариант как можно скорее.' },
        { title: 'Финал', duration: 4, shotType: 'Крупный', voiceover: 'А с какой ошибки началась ваша история?' }
      ]
    }
  ];

  function createFromTemplate(tpl) {
    const script = makeScript({
      title: tpl.name,
      format: '9:16',
      targetDuration: tpl.targetDuration,
      scenes: tpl.scenes.map((s) => makeScene(s))
    });
    return script;
  }

  // --- Хранилище ---
  const LS_KEY = 'kadr-state-v1';
  const listeners = [];
  let saveTimer = null;

  const Store = {
    state: null,
    onChange(fn) { listeners.push(fn); return () => listeners.splice(listeners.indexOf(fn), 1); },
    emit(reason) { listeners.forEach((fn) => fn(reason)); },
    async init() {
      let loaded = null;
      try {
        if (window.kadrAPI && window.kadrAPI.loadState) loaded = await window.kadrAPI.loadState();
        else loaded = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      } catch (_) { loaded = null; }

      const settings = Object.assign({
        deviceId: deviceId(),
        activeScriptId: null,
        syncMode: 'off',
        folderPath: '',
        serverUrl: '',
        token: '',
        autoSync: true,
        syncBase: null,
        lastSyncAt: 0,
        lastSyncMessage: ''
      }, (loaded && loaded.settings) || {});

      this.state = {
        version: 1,
        settings,
        library: (loaded && loaded.library && Array.isArray(loaded.library.scripts))
          ? loaded.library
          : demoLibrary()
      };
      if (!this.getScript(settings.activeScriptId)) {
        this.state.settings.activeScriptId = this.state.library.scripts[0] ? this.state.library.scripts[0].id : null;
      }
      return this.state;
    },
    getScript(id) {
      return this.state.library.scripts.find((s) => s.id === id) || null;
    },
    activeScript() {
      return this.getScript(this.state.settings.activeScriptId);
    },
    update(mutator, reason) {
      mutator(this.state);
      if (/^(script-|scene-|meta|replace|import-|conflict|theme)/.test(reason || '')) {
        const log = this.state.settings.changeLog || [];
        const last = log[0];
        const title = this.activeScript() ? this.activeScript().title : '';
        if (!last || last.reason !== reason || last.title !== title || now() - last.at > 4000) {
          log.unshift({ at: now(), reason, title, device: window.KDR && KDR.Sync ? KDR.Sync.shortDevice(this.state.settings.deviceId) : '' });
          this.state.settings.changeLog = log.slice(0, 60);
        }
      }
      this.emit(reason || 'change');
      this.scheduleSave();
    },
    touchScript(script) {
      script.rev = (script.rev || 0) + 1;
      script.updatedAt = now();
      script.deviceId = KDR.deviceId;
    },
    touchScene(scene) {
      scene.rev = (scene.rev || 0) + 1;
      scene.updatedAt = now();
      scene.deviceId = KDR.deviceId;
    },
    scheduleSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => this.saveNow(), 250);
    },
    async saveNow() {
      clearTimeout(saveTimer);
      const payload = JSON.stringify(this.state);
      try {
        if (window.kadrAPI && window.kadrAPI.saveState) await window.kadrAPI.saveState(this.state);
        else localStorage.setItem(LS_KEY, payload);
      } catch (err) {
        console.error('Ошибка сохранения:', err);
      }
    },
    replaceLibrary(library, base) {
      this.state.library = { version: 1, scripts: clone(library.scripts || []), updatedAt: now() };
      if (base !== undefined) this.state.settings.syncBase = base ? clone(base) : null;
      if (!this.getScript(this.state.settings.activeScriptId)) {
        this.state.settings.activeScriptId = this.state.library.scripts[0] ? this.state.library.scripts[0].id : null;
      }
      this.emit('library');
      this.scheduleSave();
    }
  };

  KDR.FORMATS = FORMATS;
  KDR.STATUSES = STATUSES;
  KDR.SHOT_TYPES = SHOT_TYPES;
  KDR.SYNC_FILE = SYNC_FILE;
  KDR.WORDS_PER_SEC = WORDS_PER_SEC;
  KDR.Store = Store;
  KDR.uid = uid;
  KDR.clone = clone;
  KDR.makeScene = makeScene;
  KDR.makeScript = makeScript;
  KDR.demoLibrary = demoLibrary;
  KDR.timecode = timecode;
  KDR.totalDuration = totalDuration;
  KDR.sceneTimings = sceneTimings;
  KDR.words = words;
  KDR.speakSeconds = speakSeconds;
  KDR.scriptStats = scriptStats;
  KDR.toMarkdown = toMarkdown;
  KDR.CHARACTER_ROLES = CHARACTER_ROLES;
  KDR.setPace = setPace;
  KDR.dialogueOf = dialogueOf;
  KDR.replicasText = replicasText;
  KDR.characterList = characterList;
  KDR.castNames = castNames;
  KDR.characterLabel = characterLabel;
  KDR.toPlainText = toPlainText;
  KDR.stamp = stamp;
  KDR.buildSubtitleCues = buildSubtitleCues;
  KDR.toSrt = toSrt;
  KDR.toVtt = toVtt;
  KDR.parseSubtitles = parseSubtitles;
  KDR.importSubtitles = importSubtitles;
  KDR.suggestDuration = suggestDuration;
  KDR.fitDurations = fitDurations;
  KDR.checklist = checklist;
  KDR.toTechList = toTechList;
  KDR.TEMPLATES = TEMPLATES;
  KDR.createFromTemplate = createFromTemplate;
})(window.KDR = window.KDR || {});
