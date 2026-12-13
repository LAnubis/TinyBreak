/* ═══════════════════════════════════════════════════════════════
 * 诗书闯关 · TinyBreak 第 10 款（P0：2 章 × 10 关）
 * 玩法：每关 5 题（接句/补字/识人/释义）、3 命、3/2/1 星；第 10 关飞花令 BOSS。
 * 数据：window.PoemPack（scripts/build-poem-data.mjs 生成）；存档 TBStorage key gamebox:poem:v1。
 * 视觉：A 宣纸水墨（#F7F0E1/#2B2B2B/#B23A2E/#4F7A5A/#C9A45C）。
 * ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const PACK = window.PoemPack || { poems: [], questions: [], levels: [], feihua: {} };
  const POEM_BY_ID = new Map(PACK.poems.map((p) => [p.id, p]));
  const Q_BY_ID = new Map(PACK.questions.map((q) => [q.id, q]));

  const STORAGE_KEY = 'gamebox:poem:v1';
  const CONFIG = {
    hearts: 5,                    // 第 115 轮：20 题制改 5 命（用户拍板）
    qPerLevel: 20,
    hintPrice: 2,
    freeHints: 3,
    revivePrice: 20,
    reviveLimit: 1,
    bossSeconds: 30,
    bossRounds: 3,
    levelCoins: (idx) => 1 + Math.floor((idx | 0) / 10),   // 与连连看同口径
    bossBonus: 5,
    dailyCoins: 5,
    chapterCardCoins: 10,
  };
  /* 五模式（第 115 轮）：每模式独立 50 关线性 */
  const TRACKS = (PACK.trackInfo && PACK.trackInfo.length)
    ? PACK.trackInfo
    : [{ id: 'mixed', name: '混合', cat: 'shi' }, { id: 'primary', name: '小学', cat: 'shi' }, { id: 'junior', name: '初中', cat: 'shi' }, { id: 'senior', name: '高中', cat: 'shi' }, { id: 'parent', name: '家长', cat: 'shi' }];
  const trackLevels = (tid) => (PACK.tracks && PACK.tracks[tid]) || (PACK.levels || []).filter((l) => (l.track || 'mixed') === tid);
  const feihuaOf = (tid, idx) => (PACK.feihua || {})[`${tid}:${idx}`];
  /* 第 116 轮：每次进关随机出题（顺序+题目都变），同关内不重复、同诗 ≤2 次不连续、避开近期已见 */
  const RUN_MIX = [['next', 4], ['fill', 3], ['author', 2], ['meaning', 2], ['judge', 3], ['order', 2], ['trans', 2], ['scene', 2]];
  function trackPool(tid) {
    if (!trackPool._c) trackPool._c = {};
    if (!trackPool._c[tid]) {
      const ids = new Set(trackLevels(tid).flatMap((l) => l.questionIds || []));
      trackPool._c[tid] = (PACK.questions || []).filter((q) => ids.has(q.id));
    }
    return trackPool._c[tid];
  }
  function shuffled(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function withShuffledOptions(q) {
    return q && q.type !== 'order' && Array.isArray(q.options)
      ? { ...q, options: shuffled(q.options) }
      : q;
  }

  function buildRunQuestions(track, level) {
    const pool = trackPool(track);
    const recents = (state.recentQ && state.recentQ[track]) || [];
    const slots = [];
    for (const [t, n] of RUN_MIX) for (let i = 0; i < n; i++) slots.push(t);
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    const used = new Set();
    const poemUse = {};
    const out = [];
    let lastPid = null;
    for (const type of slots) {
      let cand = pool.filter((q) => q.type === type && !used.has(q.id) && q.poemId !== lastPid && (poemUse[q.poemId] | 0) < 2 && !recents.includes(q.id));
      if (!cand.length) cand = pool.filter((q) => q.type === type && !used.has(q.id) && q.poemId !== lastPid && (poemUse[q.poemId] | 0) < 2);
      if (!cand.length) cand = pool.filter((q) => q.type === type && !used.has(q.id));
      if (!cand.length) continue;
      const q = cand[Math.floor(Math.random() * cand.length)];
      used.add(q.id);
      poemUse[q.poemId] = (poemUse[q.poemId] | 0) + 1;
      lastPid = q.poemId;
      out.push(q);
    }
    if (out.length < 20 && level && level.questionIds) {
      for (const id of level.questionIds) {   // 兜底：骨架补足
        if (out.length >= 20) break;
        const q = Q_BY_ID.get(id);
        if (q && !used.has(id)) { used.add(id); out.push(q); }
      }
    }
    // 记入近期已见（每模式滚动保留 400 题），短时间内不重复遇到同一题
    if (!state.recentQ) state.recentQ = {};
    const r = (state.recentQ[track] || []).concat(out.map((q) => q.id));
    state.recentQ[track] = r.slice(-400);
    save();
    return out.map(withShuffledOptions);
  }
  /* 飞花令轮次也随机关抽（从该模式全部 BOSS 轮次池抽 3 轮，选项顺序再洗） */
  function bossRoundsFor(track, idx) {
    const pool = [];
    for (const l of trackLevels(track)) {
      if (!l.boss) continue;
      for (const r of (feihuaOf(track, l.index) || [])) pool.push(r);
    }
    if (pool.length >= 3) {
      const picked = [];
      const copy = pool.slice();
      while (picked.length < 3 && copy.length) {
        const r = copy.splice(Math.floor(Math.random() * copy.length), 1)[0];
        picked.push(r);
      }
      return picked;
    }
    return feihuaOf(track, idx);
  }

  /* ── 持久化 ── */
  const state = {
    stars: {},          // 旧版（v1.32 60 关）遗留，只读保留（数据策略：升级不清档）
    cleared: {},
    bossFirst: {},
    tracks: {},         // 第 115 轮：{ [trackId]: { stars:{}, cleared:{}, bossFirst:{} } }
    cards: [],          // 已解锁诗卡 poemId
    chapterClear: {},   // { 'track:段号': true }（每 10 关一段，成就用）
    cardBonus: {},      // { chapter: true }（集齐一章诗卡 +10 已发）
    stats: { correct: 0, answered: 0, clears: 0, star3: 0, bossPerfect: 0 },
    daily: {},          // { 'YYYY-MM-DD': { done, correct } }
  };
  function load() {
    try {
      const raw = window.TBStorage.get(STORAGE_KEY);
      if (raw) Object.assign(state, JSON.parse(raw));
    } catch (e) { /* 首次运行 */ }
  }
  function save() {
    try { window.TBStorage.set(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 内存模式 */ }
  }
  function TS(tid) {
    if (!state.tracks[tid]) state.tracks[tid] = { stars: {}, cleared: {}, bossFirst: {} };
    return state.tracks[tid];
  }

  /* ── 单局运行态（不持久化） ── */
  const run = {
    track: 'mixed', levelIdx: 0, questions: [], qi: 0, lives: 5, correct: 0,
    streak: 0, bestStreak: 0, hintsUsed: 0, revived: 0,
    over: false, started: false, startTs: 0, ms: 0,
    cardsNew: [], locked: false, mode: 'normal',   // normal | boss
    boss: null, orderPicks: [],   // order 题的点选序列
  };

  /* ── 音效/提示 ── */
  const sfx = (k) => window.TBAudio && window.TBAudio.play && window.TBAudio.play(k);
  const toast = (msg) => window.__gamebox && window.__gamebox.showToast ? window.__gamebox.showToast(msg) : null;

  /* ── 成就统计镜像（Coins.gameStats('poem')） ── */
  function syncStats() {
    if (!window.Coins) return [];
    const g = window.Coins.gameStats('poem');
    g.clears = state.stats.clears;
    g.correct = state.stats.correct;
    g.star3Count = state.stats.star3;
    g.cards = state.cards.length;
    g.bossPerfect = state.stats.bossPerfect;
    g.chapters = Object.keys(state.chapterClear).length;
    g.bestLevel = totalCleared();
    return window.Coins.commitStats() || [];
  }

  /* ── 通用 DOM ── */
  let lastPane = 'play';
  function el(html) {
    const d = document.createElement('div');
    d.innerHTML = html.trim();
    return d.firstElementChild;
  }
  function fmtTime(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /* ═══════════════ 诗书闯关首页（闯关/诗卡/每日） ═══════════════ */
  let cardFilter = 'all';
  const STAGES = ['小学', '初中', '高中'];
  const stageOf = (p) => p.stage || '小学';

  function showPane(name) {
    lastPane = name;
    for (const p of ['play', 'cards', 'daily']) {
      const pane = $('#poem-pane-' + p);
      if (pane) pane.classList.toggle('hidden', p !== name);
    }
    for (const t of document.querySelectorAll('#poem-tabs .pm-tab')) {
      t.classList.toggle('on', t.dataset.pane === name);
    }
    if (name === 'play') renderPlay();
    if (name === 'cards') renderCards();
    if (name === 'daily') renderDaily();
  }

  function chapterProgress(tid, ch) {
    const t = TS(tid);
    const lv = trackLevels(tid);
    let cleared = 0, stars = 0;
    for (let i = ch * 10; i < ch * 10 + 10 && i < lv.length; i++) {
      if (t.cleared[i]) cleared++;
      stars += t.stars[i] | 0;
    }
    return { cleared, stars };
  }
  function stagePoemIds(stage) {
    return PACK.poems.filter((p) => stageOf(p) === stage).map((p) => p.id);
  }

  function levelUnlocked(tid, idx) {
    return idx === 0 || !!TS(tid).cleared[idx - 1];
  }
  function currentLevelIdx(tid) {
    const t = TS(tid);
    const lv = trackLevels(tid);
    for (let i = 0; i < lv.length; i++) if (!t.cleared[i]) return i;
    return Math.max(0, lv.length - 1);
  }
  function bestClearedCount(tid) {
    const t = TS(tid);
    let n = 0;
    for (let i = 0; i < trackLevels(tid).length; i++) if (t.cleared[i]) n++;
    return n;
  }
  function totalCleared() {
    return TRACKS.reduce((n, tr) => n + bestClearedCount(tr.id), 0);
  }

  /* ── 入口分类选择（第 119 轮）：诗词 / 文言文 两个大选择 ── */
  function showLanding() {
    const l = document.getElementById('poem-landing');
    if (l) l.classList.remove('hidden');
  }
  function chooseCat(cat) {
    playCat = cat;
    const first = TRACKS.find((t) => (t.cat || 'shi') === cat);
    if (first) playTrack = first.id;
    const l = document.getElementById('poem-landing');
    if (l) l.classList.add('hidden');
    showPane('play');
    updateCatLabels();
    renderPlay();
    renderCards();
    sfx('tap');
  }
  /* 分类命名：诗词=诗卡 / 文言文=文言卡片 */
  function updateCatLabels() {
    const tab = document.getElementById('poem-tab-cards');
    if (tab) tab.textContent = playCat === 'wen' ? '文言卡片' : '诗卡';
  }

  /* ── 闯关面板（第 117 轮：诗词/文言文两大分类 + 各模式 × 50 关线性） ── */
  let playTrack = 'mixed';
  let playCat = 'shi';
  let skipLanding = false;   // 从答题页返回时不弹分类选择层（第 119 轮）
  function renderPlay() {
    const box = $('#poem-pane-play');
    if (!box) return;
    const tracks = TRACKS.filter((t) => (t.cat || 'shi') === playCat);
    if (!tracks.some((t) => t.id === playTrack)) playTrack = tracks[0].id;
    const chips = tracks.map((t) => {
      const cleared = bestClearedCount(t.id);
      return `<button class="pm-chip track${playTrack === t.id ? ' on' : ''}" data-tr="${t.id}">${t.name}${cleared ? ` ·${cleared}` : ''}</button>`;
    }).join('');
    const lv = trackLevels(playTrack);
    const idx = currentLevelIdx(playTrack);
    const level = lv[idx] || {};
    const t = TS(playTrack);
    const stars = Object.values(t.stars).reduce((a, b) => a + (b | 0), 0);
    const total = lv.length;
    const clearedN = bestClearedCount(playTrack);
    const tName = (TRACKS.find((x) => x.id === playTrack) || {}).name || '';
    box.innerHTML = `
      <div class="pp-hero"><img src="img/wenyan/hero-banner.png" alt="文言诗词大冒险" draggable="false"></div>
      <div class="pp-tracks">${chips}</div>
      <div class="pp-card">
        <div class="pp-card-art"><img src="img/wenyan/${playCat === 'wen' ? 'cat-wen' : 'cat-shi'}.png" alt="" draggable="false"></div>
        <div class="pp-card-body">
          <div class="pp-stage">${tName}篇 · 第 ${idx + 1} 关${level.boss ? ' · 飞花令 BOSS' : ''}</div>
          <div class="pp-stat">已通 <b>${clearedN}</b> / ${total} 关 · 星级 <b>★ ${stars}</b></div>
          <div class="pp-bar"><i style="width:${total ? Math.round((clearedN / total) * 100) : 0}%"></i></div>
          <button class="pm-btn primary pp-start" id="pp-start">${t.cleared[idx] ? `再玩第 ${idx + 1} 关` : `开始第 ${idx + 1} 关`}</button>
        </div>
      </div>
      <div class="pp-hint">每关 20 题 · 5 条命 · 答错看讲解；每 10 关一场飞花令 BOSS。<br>一关一关闯到底，通关自动进下一关。<br>返回键回分类选择页。</div>`;
    box.querySelectorAll('.pm-chip.track').forEach((b) => b.addEventListener('click', () => { playTrack = b.dataset.tr; renderPlay(); }));
    $('#pp-start').addEventListener('click', () => startLevel(playTrack, idx));
  }

  function renderCards() {
    const box = $('#poem-pane-cards');
    if (!box) return;
    box.innerHTML = '';
    // 分类严格隔离（第 120 轮）：诗卡只出诗词、文言卡片只出文言
    const isWen = playCat === 'wen';
    const pool = PACK.poems.filter((p) => (p.genre === 'wenyan') === isWen);
    const gotTotal = pool.filter((p) => state.cards.includes(p.id)).length;
    // DEF-01（2026-12-09 QA）：el() 只取 firstElementChild，两个并列顶层节点必须分开 append
    box.appendChild(el(`
      <div class="pm-card-top">
        <div class="pm-card-title">${isWen ? '文言卡片' : '诗卡'}</div>
        <div class="pm-card-count">${gotTotal} / ${pool.length}</div>
      </div>`));
    box.appendChild(el(`
      <div class="pm-card-filters">
        <button class="pm-chip${cardFilter === 'all' ? ' on' : ''}" data-f="all">全部</button>
        <button class="pm-chip${cardFilter === 'got' ? ' on' : ''}" data-f="got">已收集</button>
        <button class="pm-chip${cardFilter === 'miss' ? ' on' : ''}" data-f="miss">未收集</button>
      </div>`));
    const grid0 = el(`<div></div>`);
    for (const st of STAGES) {
      const list = pool.filter((p) => stageOf(p) === st);
      if (!list.length) continue;
      const gotN = list.filter((p) => state.cards.includes(p.id)).length;
      const group = el(`<div class="pm-card-group"><div class="pm-card-gh">${st}篇 <b>${gotN}/${list.length}</b></div><div class="pm-card-grid"></div></div>`);
      const grid = group.querySelector('.pm-card-grid');
      for (const p of list) {
        const got = state.cards.includes(p.id);
        if (cardFilter === 'got' && !got) continue;
        if (cardFilter === 'miss' && got) continue;
        const card = el(`
          <div class="pm-card${got ? '' : ' lock'}" data-poem="${p.id}">
            <div class="pm-card-t">${p.title}</div>
            <div class="pm-card-a">${p.author} · ${p.dynasty}${got ? '' : ' · 未收集'}</div>
            ${got ? '<span class="pm-seal">已收</span>' : '<span class="pm-lock">🔒</span>'}
          </div>`);
        card.addEventListener('click', () => {
          if (!got) { toast(isWen ? '答对与这篇文言相关的题即可解锁' : '答对与这首诗相关的题即可解锁'); return; }
          showDetail(p.id);
        });
        grid.appendChild(card);
      }
      if (grid.children.length) grid0.appendChild(group);
    }
    box.appendChild(grid0);
    const filters = box.querySelector('.pm-card-filters');
    if (filters) filters.addEventListener('click', (e) => {   // 空值保护（防再犯）
      const b = e.target.closest('.pm-chip');
      if (!b) return;
      cardFilter = b.dataset.f;
      renderCards();
    });
  }

  /* ── 诗卡详情 ── */
  let detailVertical = true;
  let detailPinyin = false;
  const DETAIL_HALF_FLIP_MS = 280;
  function showDetail(poemId, reading = false) {
    const p = POEM_BY_ID.get(poemId);
    const box = $('#poem-detail');
    if (!p || !box) return;
    // 拼音开时自动转横排逐行注音（竖排 + 拼音混排可读性差）
    const useVertical = detailVertical && !detailPinyin;
    const linesHtml = p.lines.map((l, i) =>
      `<div class="pd-line">${l}${detailPinyin && p.pinyinLines && p.pinyinLines[i] ? `<div class="pd-py">${p.pinyinLines[i]}</div>` : ''}</div>`).join('');
    const identity = `<div class="pd-title">《${p.title}》</div>
      <div class="pd-author">${p.dynasty} · ${p.author}</div>`;
    box.innerHTML = `
      <div class="pd-detail-frame">
        <div class="pd-flip-controls">
          <button type="button" class="pm-btn primary" id="pd-flip" aria-controls="pd-reading" aria-expanded="${reading}">${reading ? '翻回封面' : '翻面读原文'}</button>
          <button type="button" class="pm-btn" id="pd-close">合上诗卡</button>
        </div>
        <div class="pd-card pd-turn-sheet">
          <div class="pd-cover"${reading ? ' hidden' : ''}>
            <span class="pd-cover-seal">${p.genre === 'wenyan' ? '文言卡片' : '诗卡'}</span>
            ${identity}
          </div>
          <div id="pd-reading"${reading ? '' : ' hidden'}>
            ${identity}
            <div class="pd-theme">${(p.theme || []).map((t) => `<span class="pd-tag">${t}</span>`).join('')}</div>
            <div class="pd-lines${useVertical ? ' vertical' : ''}" id="pd-lines">${linesHtml}</div>
            <div class="pd-tools">
              <button class="pm-chip${detailVertical ? ' on' : ''}" id="pd-vertical">${detailVertical ? '竖排' : '横排'}</button>
              <button class="pm-chip${detailPinyin ? ' on' : ''}" id="pd-pinyin">拼音 ${detailPinyin ? '开' : '关'}</button>
            </div>
            <div class="pd-sec"><b>注释</b>${(p.notes || []).map((n) => `<div class="pd-note">${n.word}：${n.gloss}</div>`).join('')}</div>
            <div class="pd-sec"><b>译文</b><div>${p.translation || ''}</div></div>
            <div class="pd-sec"><b>赏析</b><div>${p.appreciation || ''}</div></div>
            ${(p.variants || []).length ? `<div class="pd-sec pd-var"><b>异文</b><div>${p.variants.join('；')}（仅注不考）</div></div>` : ''}
          </div>
        </div>
      </div>`;
    box.classList.remove('hidden');
    if (!reading) box.scrollTop = 0;
    const sheet = box.querySelector('.pd-turn-sheet');
    const front = sheet.querySelector('.pd-cover');
    const back = sheet.querySelector('#pd-reading');
    const flip = box.querySelector('#pd-flip');
    let turn;
    function showFace(next) {
      reading = next;
      front.hidden = reading;
      back.hidden = !reading;
      flip.setAttribute('aria-expanded', String(reading));
      flip.textContent = reading ? '翻回封面' : '翻面读原文';
    }
    flip.addEventListener('click', async () => {
      if (turn) return; // 一次只完成一次翻面，按钮保持可聚焦
      const next = !reading;
      const noMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!sheet.animate || noMotion()) { showFace(next); return; }
      const edge = next ? 90 : -90;
      const rotate = (a, b, easing) => sheet.animate([
        { transform: `rotateY(${a}deg)` }, { transform: `rotateY(${b}deg)` },
      ], { duration: DETAIL_HALF_FLIP_MS, easing, fill: 'forwards' });
      flip.setAttribute('aria-disabled', 'true');
      try {
        turn = rotate(0, edge, 'ease-in');
        await turn.finished;
        if (!sheet.isConnected || box.classList.contains('hidden')) return;
        // 侧到 90° 才换面；只给可见的一面排版，长文也不会撑高封面。
        showFace(next);
        turn.cancel();
        if (!noMotion()) {
          turn = rotate(-edge, 0, 'ease-out');
          await turn.finished;
        }
      } catch (_) { /* 合上详情时取消翻面 */ }
      finally {
        if (turn) turn.cancel();
        turn = null;
        flip.removeAttribute('aria-disabled');
      }
    });
    function updateReading(event) {
      if (turn) return;
      const id = event.currentTarget.id;
      if (id === 'pd-vertical') detailVertical = !detailVertical;
      else detailPinyin = !detailPinyin;
      showDetail(poemId, reading);
      box.querySelector(`#${id}`).focus({ preventScroll: true });
    }
    box.querySelector('#pd-vertical').addEventListener('click', updateReading);
    box.querySelector('#pd-pinyin').addEventListener('click', updateReading);
    box.querySelector('#pd-close').addEventListener('click', () => {
      if (turn) turn.cancel();
      box.classList.add('hidden');
    });
  }

  /* ── 每日一诗（分类隔离：诗词出诗词题、文言文出文言题） ── */
  function dailyQuestion() {
    const isWen = playCat === 'wen';
    const pool = PACK.questions.filter((q) => {
      if (q.type === 'order') return false;
      const p = PACK.poems.find((x) => x.id === q.poemId);
      return p && ((p.genre === 'wenyan') === isWen);
    });
    const dayNo = Math.floor(Date.now() / 86400000);
    return pool[dayNo % pool.length];
  }
  let dailyDisplay = null;
  function displayedDailyQuestion() {
    const q = dailyQuestion();
    const day = todayStr();
    if (dailyDisplay?.id !== q?.id || dailyDisplay?.day !== day) {
      dailyDisplay = { id: q?.id, day, question: withShuffledOptions(q) };
    }
    return dailyDisplay?.question;
  }
  function renderDaily() {
    const box = $('#poem-pane-daily');
    if (!box) return;
    const q = displayedDailyQuestion();
    const p = q && POEM_BY_ID.get(q.poemId);
    const rec = state.daily[todayStr()] || {};
    box.innerHTML = `
      <div class="pd-daily-top">📅 每日一诗 · ${todayStr()}</div>
      ${p ? `<div class="pd-daily-poem">《${p.title}》 · ${p.author}</div>` : ''}
      <div class="pm-qcard small">${q ? q.prompt.replace('□', '<span class="pm-blank"></span>') : '题库加载失败'}</div>
      <div class="pm-options" id="pd-daily-opts"></div>
      <div class="pd-daily-state">${rec.done ? (rec.correct ? '✅ 今日已完成 · +5 金币已入账' : '今日已完成 · 明天再来') : '答对 +5 金币（每日首次）'}</div>
      ${rec.done && rec.correct ? '<div class="row"><button class="pm-btn primary" id="pd-daily-card">查看诗卡</button></div>' : ''}`;
    const opts = box.querySelector('#pd-daily-opts');
    if (q && !rec.done) {
      q.options.forEach((o, i) => {
        const b = el(`<button class="pm-opt" data-i="${i}">${o}</button>`);
        b.addEventListener('click', () => dailyAnswer(i, q));
        opts.appendChild(b);
      });
    }
    const cardBtn = box.querySelector('#pd-daily-card');
    if (cardBtn) cardBtn.addEventListener('click', () => showDetail(q.poemId));
  }
  function dailyAnswer(i, q = displayedDailyQuestion()) {
    if (!q || state.daily[todayStr()]) return;
    const correct = q.options[i] === q.answer;
    state.stats.answered++;
    if (correct) {
      state.stats.correct++;
      unlockCard(q.poemId);
      if (window.Coins) window.Coins.earn(CONFIG.dailyCoins, 'poem-daily');
    }
    state.daily[todayStr()] = { done: true, correct };
    save();
    syncStats();
    sfx(correct ? 'coin' : 'error');
    toast(correct ? `每日一诗 +${CONFIG.dailyCoins} 金币` : `答错了 · 正确答案「${q.answer}」`);
    renderDaily();
    renderCoin();
  }

  function unlockCard(poemId) {
    if (state.cards.includes(poemId)) return false;
    state.cards.push(poemId);
    // 集齐一个学段诗卡 → +10（每学段 1 次）
    for (const st of STAGES) {
      const ids = stagePoemIds(st);
      if (!ids.length || state.cardBonus[st]) continue;
      if (ids.every((id) => state.cards.includes(id))) {
        state.cardBonus[st] = true;
        if (window.Coins) window.Coins.earn(CONFIG.chapterCardCoins, 'poem-cards');
        toast(`🎴 集齐${st}篇诗卡 +${CONFIG.chapterCardCoins} 金币`);
      }
    }
    return true;
  }

  /* ═══════════════ 答题（普通关） ═══════════════ */
  /* ── 弹层清理（重进关卡/退出时不得残留遮罩——曾把返回键盖住） ── */
  function hideOverlays() {
    for (const id of ['pm-feedback', 'pm-result', 'pm-fail']) {
      const elx = document.getElementById(id);
      if (elx) elx.classList.add('hidden');
    }
  }

  function startLevel(track, idx, testRounds) {
    const lv = trackLevels(track);
    const level = lv[idx];
    if (!level) return false;
    if (!levelUnlocked(track, idx)) { toast('先通过上一关'); return false; }
    hideOverlays();
    run.track = track;
    run.levelIdx = idx;
    run.mode = 'normal';
    run.boss = null;
    run.lives = CONFIG.hearts;
    run.correct = 0;
    run.qi = 0;
    run.streak = 0;
    run.bestStreak = 0;
    run.hintsUsed = 0;
    run.revived = 0;
    run.over = false;
    run.started = true;
    run.startTs = Date.now();
    run.ms = 0;
    run.cardsNew = [];
    run.locked = false;
    run.orderPicks = [];
    // BOSS 判定：仅 boss 关取飞花令轮次（注入轮次优先）——曾误把每关都当 BOSS
    const rounds = testRounds || (level.boss ? bossRoundsFor(track, idx) : null);
    if (rounds && rounds.length === CONFIG.bossRounds) {
      run.mode = 'boss';
      run.questions = [];
      run.boss = { rounds: rounds.map((r) => ({ ...r, options: shuffled(r.options) })), ri: 0, selected: [], roundWins: 0, deadline: 0, timer: null, remain: CONFIG.bossSeconds };
    } else {
      run.mode = 'normal';
      run.boss = null;
      run.questions = buildRunQuestions(track, level);   // 第 116 轮：每次进关随机抽题
    }
    if (window.Coins) {
      window.Coins.playStart('poem');
      window.Coins.markLastGame('poem');
    }
    window.__gamebox.showView('poemgame');
    if (run.mode === 'boss') renderBoss();
    else renderQuestion();
    renderCoin();
    return true;
  }

  function currentQ() { return run.questions[run.qi]; }

  function renderStatus() {
    const hearts = $('#pm-hearts');
    const dots = $('#pm-dots');
    if (hearts) hearts.innerHTML = Array.from({ length: CONFIG.hearts }, (_, i) =>
      `<span class="pm-heart${i < run.lives ? '' : ' off'}">${i < run.lives ? '❤' : '♡'}</span>`).join('');
    if (dots) {
      const total = run.mode === 'boss' ? CONFIG.bossRounds : CONFIG.qPerLevel;
      const cur = run.mode === 'boss' ? run.boss.ri : run.qi;
      dots.innerHTML = Array.from({ length: total }, (_, i) =>
        `<i class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"></i>`).join('');
    }
  }

  function renderQuestion() {
    renderStatus();
    const q = currentQ();
    if (!q) return;
    $('#pm-title').textContent = `第 ${run.levelIdx + 1} 关`;
    const TYPE_LABEL = { next: '接句', fill: '补字', author: '识人', meaning: '释义', judge: '判断', order: '排序', trans: '译文', scene: '意象' };
    const isFill = q.type === 'fill';
    const isOrder = q.type === 'order';
    const isJudge = q.type === 'judge';
    // judge 题干引擎组装（claimLine 结构化，防 prompt 文本漂移）
    let promptHtml;
    if (isJudge) {
      const p = POEM_BY_ID.get(q.poemId);
      promptHtml = `判断：「${q.claimLine}」是${p ? `《${p.title}》` : '这首诗'}中的句子。`;
    } else if (isFill) {
      promptHtml = q.prompt.replace('□', '<span class="pm-blank"></span>');
    } else {
      promptHtml = q.prompt;
    }
    $('#pm-qcard').innerHTML = `
      <div class="pm-q-type">${TYPE_LABEL[q.type] || ''}</div>
      <div class="pm-q-text">${promptHtml}</div>`;
    const opts = $('#pm-options');
    opts.className = 'pm-options' + (isFill ? ' tiles' : '') + (isJudge ? ' judge' : '') + (isOrder ? ' order' : '');
    opts.innerHTML = '';
    if (isOrder) {
      run.orderPicks = [];
      run.orderGraded = false;
      q.items.forEach((it, i) => {
        const b = el(`<button class="pm-opt order-opt" data-i="${i}"><span class="ord-n"></span>${it}</button>`);
        b.addEventListener('click', () => orderPick(i));
        opts.appendChild(b);
      });
      opts.appendChild(el(`<div class="ord-row" id="ord-row">按原诗顺序依次点选 4 句</div>`));
      const acts = el(`<div class="ord-actions"><button class="pm-btn ghost" id="ord-clear">清空重选</button><button class="pm-btn primary" id="ord-confirm" disabled>确定</button></div>`);
      opts.appendChild(acts);
      acts.querySelector('#ord-clear').addEventListener('click', () => orderClear());
      acts.querySelector('#ord-confirm').addEventListener('click', () => gradeOrder());
    } else {
      const list = q.options;   // judge 也走数据顺序，保证索引与 answer 对齐
      list.forEach((o, i) => {
        const b = el(`<button class="pm-opt${isFill ? ' pm-tile' : ''}${isJudge ? ' judge-opt' : ''}" data-i="${i}">${o}</button>`);
        b.addEventListener('click', () => answer(i));
        opts.appendChild(b);
      });
    }
    $('#pm-boss').classList.add('hidden');
    $('#pm-qcard').classList.remove('hidden');
    $('#pm-options').classList.remove('hidden');
    updateHintBtn();
  }

  /* 排序题（第 116 轮交互重做）：可取消/清空，选满点「确定」才验证，验证后点「下一题」 */
  function orderPick(i) {
    const q = currentQ();
    if (!q || run.locked || run.over || q.type !== 'order' || run.orderGraded) return false;
    const at = run.orderPicks.indexOf(i);
    if (at >= 0) run.orderPicks.splice(at, 1);   // 再点已选 = 取消该句
    else run.orderPicks.push(i);
    renderOrderState();
    sfx('tap');
    return true;
  }
  function renderOrderState() {
    const btns = [...document.querySelectorAll('#pm-options .order-opt')];
    btns.forEach((b) => {
      const at = run.orderPicks.indexOf(+b.dataset.i);
      b.classList.toggle('picked', at >= 0);
      const n = b.querySelector('.ord-n');
      if (n) n.textContent = at >= 0 ? at + 1 : '';
    });
    const row = $('#ord-row');
    if (row) row.textContent = run.orderPicks.length ? `已排 ${run.orderPicks.length}/4（再点已选可取消）` : '按原诗顺序依次点选 4 句';
    const confirm = $('#ord-confirm');
    if (confirm) confirm.disabled = run.orderPicks.length !== 4;
  }
  function orderClear() {
    if (run.locked || run.orderGraded) return false;
    run.orderPicks = [];
    renderOrderState();
    sfx('tap');
    return true;
  }
  function gradeOrder() {
    const q = currentQ();
    if (!q || run.locked || run.over || q.type !== 'order' || run.orderPicks.length !== 4) return false;
    run.orderGraded = true;
    run.locked = true;
    const correct = run.orderPicks.every((v, k) => v === q.answer[k]);
    const buttons = [...document.querySelectorAll('#pm-options .order-opt')];
    buttons.forEach((b) => { b.disabled = true; });
    state.stats.answered++;
    const acts = $('#pm-options .ord-actions');
    if (correct) {
      state.stats.correct++;
      run.correct++;
      run.streak++;
      run.bestStreak = Math.max(run.bestStreak, run.streak);
      buttons.forEach((b) => b.classList.add('right'));
      if (unlockCard(q.poemId)) run.cardsNew.push(q.poemId);
      sfx('coin');
      if (acts) {
        acts.innerHTML = '<button class="pm-btn primary" id="ord-next">下一题</button>';
        acts.querySelector('#ord-next').addEventListener('click', () => nextQuestion());
      }
    } else {
      run.streak = 0;
      run.lives--;
      buttons.forEach((b, k) => {
        if (run.orderPicks[k] !== q.answer[k]) b.classList.add('wrong');
      });
      // 标出正确顺序
      const right = q.answer.map((v) => q.items[v]).join(' → ');
      q._orderHint = `正确顺序：${right}`;
      sfx('error');
      renderStatus();
      if (acts) acts.innerHTML = '';
      showFeedback(q);
    }
    save();
    return true;
  }

  function updateHintBtn() {
    const btn = $('#pm-hint');
    if (!btn) return;
    const left = Math.max(0, CONFIG.freeHints - run.hintsUsed);
    btn.textContent = left > 0 ? `💡 提示 · 免费 ${left} 次` : `💡 提示 · ${CONFIG.hintPrice} 金币`;
    const q = currentQ();
    const noHint = q && (q.type === 'judge' || q.type === 'order');   // 判断/排序题无提示（提示即答案）
    btn.disabled = run.locked || run.over || !!noHint;
  }

  function useHint() {
    if (run.locked || run.over) return false;
    const left = Math.max(0, CONFIG.freeHints - run.hintsUsed);
    if (left === 0) {
      if (!window.Coins || window.Coins.state.wallet < CONFIG.hintPrice) { toast(`金币不足，提示需要 ${CONFIG.hintPrice} 金币`); return false; }
      window.Coins.spend(CONFIG.hintPrice, 'poem-hint');
      renderCoin();
    }
    run.hintsUsed++;
    if (run.mode === 'boss') {
      // 高亮 1 个正确句
      const rd = run.boss.rounds[run.boss.ri];
      const idx = rd.options.findIndex((o) => o.has && !run.boss.selected.includes(rd.options.indexOf(o)));
      const buttons = document.querySelectorAll('#pm-boss .pm-opt');
      if (idx >= 0 && buttons[idx]) buttons[idx].classList.add('hinted');
    } else {
      const q = currentQ();
      const wrong = [...document.querySelectorAll('#pm-options .pm-opt')]
        .filter((b) => q.options[+b.dataset.i] !== q.answer && !b.classList.contains('gone'));
      for (const b of wrong.sort(() => Math.random() - 0.5).slice(0, 2)) b.classList.add('gone');
    }
    sfx('tap');
    updateHintBtn();
    return true;
  }

  function answer(i) {
    const q = currentQ();
    if (!q || run.locked || run.over) return false;
    run.locked = true;
    const picked = q.options[i];
    const correct = picked === q.answer;
    const buttons = [...document.querySelectorAll('#pm-options .pm-opt')];
    buttons.forEach((b) => { b.disabled = true; });
    state.stats.answered++;
    if (correct) {
      state.stats.correct++;
      run.correct++;
      run.streak++;
      run.bestStreak = Math.max(run.bestStreak, run.streak);
      if (buttons[i]) buttons[i].classList.add('right');
      if (unlockCard(q.poemId)) run.cardsNew.push(q.poemId);
      sfx('coin');
      setTimeout(() => nextQuestion(), 850);
    } else {
      run.streak = 0;
      run.lives--;
      if (buttons[i]) buttons[i].classList.add('wrong');
      const rightIdx = q.options.indexOf(q.answer);
      if (buttons[rightIdx]) buttons[rightIdx].classList.add('right');
      sfx('error');
      renderStatus();
      showFeedback(q);
    }
    save();
    return true;
  }

  function showFeedback(q) {
    const p = POEM_BY_ID.get(q.poemId);
    const box = $('#pm-feedback');
    box.innerHTML = `
      <div class="fb-card">
        <div class="fb-tag">答错了</div>
        <div class="fb-answer">${q.answer}</div>
        <div class="fb-src">${p ? `《${p.title}》 · ${p.author}` : ''}</div>
        <div class="fb-explain">${q._orderHint ? `<b>${q._orderHint}</b><br>` : ''}${q.explain}</div>
        <div class="row"><button class="pm-btn primary" id="fb-next">继续</button></div>
      </div>`;
    box.classList.remove('hidden');
    $('#fb-next').addEventListener('click', () => {
      box.classList.add('hidden');
      if (run.lives <= 0) showFail();
      else nextQuestion();
    });
  }

  function nextQuestion() {
    run.locked = false;
    run.qi++;
    if (run.qi >= run.questions.length) settle(true);
    else renderQuestion();
  }

  /* ── 失败 / 复活 ── */
  function showFail() {
    run.over = true;
    run.locked = false;   // 解锁输入，复活后可继续作答
    run.ms = Date.now() - run.startTs;
    const box = $('#pm-fail');
    const canRevive = run.revived < CONFIG.reviveLimit;
    box.innerHTML = `
      <div class="fb-card">
        <div class="fb-tag">本关未过</div>
        <div class="fb-answer">${run.correct} / ${run.questions.length || CONFIG.qPerLevel} 题正确</div>
        <div class="fb-explain">3 条命用完啦。答错的讲解都在上面，记住它们再来一次。</div>
        <div class="row">
          ${canRevive ? `<button class="pm-btn" id="fail-revive">复活 · ${CONFIG.revivePrice} 金币</button>` : ''}
          <button class="pm-btn primary" id="fail-retry">免费重来</button>
          <button class="pm-btn ghost" id="fail-back">回地图</button>
        </div>
      </div>`;
    box.classList.remove('hidden');
    const reviveBtn = box.querySelector('#fail-revive');
    if (reviveBtn) reviveBtn.addEventListener('click', () => revive());
    box.querySelector('#fail-retry').addEventListener('click', () => {
      box.classList.add('hidden');
      startLevel(run.track, run.levelIdx);
    });
    box.querySelector('#fail-back').addEventListener('click', () => {
      box.classList.add('hidden');
      skipLanding = true; window.__gamebox.showView('poem');
    });
    sfx('hurt');
  }

  function revive() {
    if (run.revived >= CONFIG.reviveLimit) return false;
    if (!window.Coins || window.Coins.state.wallet < CONFIG.revivePrice) { toast(`金币不足，复活需要 ${CONFIG.revivePrice} 金币`); return false; }
    window.Coins.spend(CONFIG.revivePrice, 'poem-revive');
    run.revived++;
    run.lives = 1;
    run.over = false;
    run.locked = false;
    $('#pm-fail').classList.add('hidden');
    renderCoin();
    toast('复活成功 · 补 1 条命');
    if (run.mode === 'boss') renderBoss();
    else renderQuestion();
    return true;
  }

  /* ═══════════════ 飞花令 BOSS ═══════════════ */
  function renderBoss() {
    renderStatus();
    const b = run.boss;
    const rd = b.rounds[b.ri];
    $('#pm-title').textContent = `第 ${run.levelIdx + 1} 关 · 飞花令`;
    $('#pm-qcard').classList.add('hidden');
    $('#pm-options').classList.add('hidden');
    const box = $('#pm-boss');
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="boss-head">飞花令 · 第 ${b.ri + 1}/${CONFIG.bossRounds} 轮</div>
      <div class="boss-kw">${rd.keyword}</div>
      <div class="boss-hint">哪 3 句<b>原本</b>含「<b>${rd.keyword}</b>」？<br>□ 是隐去的字，要凭记忆还原原句判断</div>
      <div class="boss-time" id="boss-time">${CONFIG.bossSeconds}s</div>
      <div class="boss-opts">${rd.options.map((o, i) =>
        `<button class="pm-opt boss-opt${b.selected.includes(i) ? ' sel' : ''}" data-i="${i}">${o.masked}</button>`).join('')}</div>
      <div class="boss-sel">已选 <b>${b.selected.length}</b>/3</div>
      <div class="row"><button class="pm-btn primary" id="boss-submit" ${b.selected.length === 3 ? '' : 'disabled'}>交卷</button></div>`;
    box.querySelectorAll('.boss-opt').forEach((btn) => {
      btn.addEventListener('click', () => bossToggle(+btn.dataset.i));
    });
    $('#boss-submit').addEventListener('click', () => bossSubmit());
    bossStartTimer();
    updateHintBtn();
  }

  function bossToggle(i) {
    const b = run.boss;
    if (!b || run.over || b.graded) return false;
    const at = b.selected.indexOf(i);
    if (at >= 0) b.selected.splice(at, 1);
    else if (b.selected.length < 3) b.selected.push(i);
    else return false;
    sfx('tap');
    renderBossSelection();
    return true;
  }
  function renderBossSelection() {
    const b = run.boss;
    const rd = b.rounds[b.ri];
    document.querySelectorAll('#pm-boss .boss-opt').forEach((btn) => {
      btn.classList.toggle('sel', b.selected.includes(+btn.dataset.i));
    });
    const sel = $('#pm-boss .boss-sel');
    if (sel) sel.innerHTML = `已选 <b>${b.selected.length}</b>/3`;
    const sub = $('#boss-submit');
    if (sub) sub.disabled = b.selected.length !== 3;
  }

  function bossStartTimer() {
    const b = run.boss;
    if (!b) return;
    clearInterval(b.timer);
    b.remain = CONFIG.bossSeconds;
    b.deadline = Date.now() + CONFIG.bossSeconds * 1000;
    b.timer = setInterval(() => {
      if (document.hidden) { b.deadline += 250; return; }   // 后台暂停（§12.3）
      b.remain = Math.max(0, Math.ceil((b.deadline - Date.now()) / 1000));
      const t = $('#boss-time');
      if (t) t.textContent = `${b.remain}s`;
      if (b.remain <= 0) bossSubmit();
    }, 250);
  }

  function bossSubmit() {
    const b = run.boss;
    if (!b || b.graded) return false;
    b.graded = true;
    clearInterval(b.timer);
    const rd = b.rounds[b.ri];
    const correctSel = b.selected.filter((i) => rd.options[i].has).length;
    const ok = correctSel === 3 && b.selected.length === 3;
    if (ok) b.roundWins++;
    const box = $('#pm-feedback');
    box.innerHTML = `
      <div class="fb-card">
        <div class="fb-tag">${ok ? '全中！' : '差一点'}</div>
        <div class="fb-explain">${rd.options.map((o, i) => {
          const picked = b.selected.includes(i);
          const mark = o.has ? `✓ 原句含「${rd.keyword}」` : `✗ 原句不含「${rd.keyword}」`;
          return `<div class="fb-line${o.has ? ' has' : ''}${picked ? ' picked' : ''}">${o.line}<span>${mark}</span></div>`;
        }).join('')}</div>
        <div class="row"><button class="pm-btn primary" id="fb-next">${b.ri + 1 < CONFIG.bossRounds ? '下一轮' : '看结果'}</button></div>
      </div>`;
    box.classList.remove('hidden');
    $('#fb-next').addEventListener('click', () => {
      box.classList.add('hidden');
      b.graded = false;
      b.ri++;
      b.selected = [];
      if (b.ri >= CONFIG.bossRounds) settle(true);
      else renderBoss();
    });
    return true;
  }

  /* ═══════════════ 结算（第 115 轮：20 题制 18/15/12 星级线，分轨记账） ═══════════════ */
  function settle(finished) {
    if (run.over) return false;
    run.over = true;
    run.ms = Date.now() - run.startTs;
    if (window.Coins) window.Coins.playEnd();
    const t = TS(run.track);
    let stars = 0;
    let won = false;
    if (run.mode === 'boss') {
      won = run.boss.roundWins >= 1;
      stars = won ? run.boss.roundWins : 0;
    } else {
      won = finished && run.correct >= 12;
      stars = won ? (run.correct >= 18 ? 3 : run.correct >= 15 ? 2 : 1) : 0;
    }
    let coins = 0;
    let levelCoins = 0;
    if (won && window.Coins) {
      const first = !t.cleared[run.levelIdx];
      const lv = window.Coins.claimGameLevel('poem', `${run.track}-${run.levelIdx}`, CONFIG.levelCoins(run.levelIdx));
      coins += lv.coins | 0;
      levelCoins = lv.coins | 0;
      t.cleared[run.levelIdx] = true;
      t.stars[run.levelIdx] = Math.max(t.stars[run.levelIdx] | 0, stars);
      state.stats.clears++;
      if (stars === 3) state.stats.star3++;
      if (run.mode === 'boss' && run.boss.roundWins === CONFIG.bossRounds) state.stats.bossPerfect++;
      // BOSS 首通额外 +5
      if (run.mode === 'boss' && !t.bossFirst[run.levelIdx]) {
        t.bossFirst[run.levelIdx] = true;
        window.Coins.earn(CONFIG.bossBonus, 'poem-boss');
        coins += CONFIG.bossBonus;
      }
      // 通关 10 关一段（篇章成就）
      const block = Math.floor(run.levelIdx / 10);
      const key = `${run.track}:${block}`;
      if (!state.chapterClear[key] && chapterProgress(run.track, block).cleared >= 10) {
        state.chapterClear[key] = true;
      }
    }
    const newAch = syncStats();
    save();
    const poem = run.questions.length ? POEM_BY_ID.get(currentQ()?.poemId) : null;
    const lines = poem ? poem.lines : [];
    const easter = lines.length ? lines[run.levelIdx % lines.length] : '';
    const box = $('#pm-result');
    const isLast = run.levelIdx >= trackLevels(run.track).length - 1;
    box.innerHTML = `
      <div class="rs-card">
        <div class="rs-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
        <div class="rs-banner">${won ? (stars === 3 ? '三星通关' : stars === 2 ? '二星通关' : '一星通关') : '本关未过'}</div>
        <div class="rs-lv">第 ${run.levelIdx + 1} 关</div>
        <div class="rs-rows">
          <div class="rs-row"><span>正确</span><b>${run.correct} / ${run.mode === 'boss' ? CONFIG.bossRounds : CONFIG.qPerLevel}</b></div>
          <div class="rs-row"><span>用时</span><b>${fmtTime(run.ms)}</b></div>
          ${coins ? `<div class="rs-row"><span>金币</span><b>+${coins}</b></div>` : ''}
          ${run.bestStreak >= 3 ? `<div class="rs-row"><span>连击</span><b>${run.bestStreak >= 5 ? '诗仙' : '诗兴'} ×${run.bestStreak}</b></div>` : ''}
          ${run.cardsNew.length ? `<div class="rs-row"><span>诗卡</span><b>新收 ${run.cardsNew.length} 张</b></div>` : ''}
        </div>
        ${easter ? `<div class="rs-easter">「${easter}」</div>` : ''}
        <div class="row">
          ${won && !isLast ? '<button class="pm-btn primary" id="rs-next">下一关</button>' : ''}
          <button class="pm-btn${won && !isLast ? '' : ' primary'}" id="rs-replay">再玩一次</button>
          <button class="pm-btn ghost" id="rs-back">回地图</button>
        </div>
      </div>`;
    box.classList.remove('hidden');
    const nextBtn = box.querySelector('#rs-next');
    if (nextBtn) nextBtn.addEventListener('click', () => {
      box.classList.add('hidden');
      startLevel(run.track, run.levelIdx + 1);
    });
    box.querySelector('#rs-replay').addEventListener('click', () => {
      box.classList.add('hidden');
      startLevel(run.track, run.levelIdx);
    });
    box.querySelector('#rs-back').addEventListener('click', () => {
      box.classList.add('hidden');
      skipLanding = true; window.__gamebox.showView('poem');
    });
    sfx(won ? 'win' : 'hurt');
    renderCoin();
    if (newAch && newAch.length && P.hooks.onAchievements) P.hooks.onAchievements(newAch);
    return true;
  }

  /* ── 金币显示 ── */
  function renderCoin() {
    const v = window.Coins ? window.Coins.state.wallet.toLocaleString('en-US') : '0';
    for (const id of ['poem-coin', 'pm-coin']) {
      const elx = document.getElementById(id);
      if (elx) elx.textContent = v;
    }
  }

  /* ═══════════════ 退出确认（§5：答题中返回二次确认） ═══════════════ */
  async function exitQuiz() {
    if (!run.over && run.started && (run.qi > 0 || run.correct > 0 || (run.boss && run.boss.ri > 0))) {
      const ok = await window.UIConfirm('退出将丢失本关进度', '已结算的星级不丢');
      if (!ok) return;
    }
    run.started = false;
    if (run.boss) clearInterval(run.boss.timer);
    hideOverlays();
    skipLanding = true; window.__gamebox.showView('poem');
  }

  /* ═══════════════ 初始化 / 导出 ═══════════════ */
  const P = {
    hooks: {},
    init(hooks) {
      P.hooks = hooks || {};
      load();
      $('#poem-back').addEventListener('click', () => {
        // 返回键：分类内容页 → 回分类选择画面；选择画面 → 回大厅（第 120 轮）
        const l = document.getElementById('poem-landing');
        if (l && l.classList.contains('hidden')) showLanding();
        else window.__gamebox.showView('hub');
      });
      $('#pm-back').addEventListener('click', () => exitQuiz());
      $('#pm-hint').addEventListener('click', () => useHint());
      $('#poem-tabs').addEventListener('click', (e) => {
        const t = e.target.closest('.pm-tab');
        if (t) showPane(t.dataset.pane);
      });
      const g = document.getElementById('pm-go-shi');
      const w = document.getElementById('pm-go-wen');
      if (g) g.addEventListener('click', () => chooseCat('shi'));
      if (w) w.addEventListener('click', () => chooseCat('wen'));
      renderCoin();
      updateCatLabels();
      showPane('play');
    },
    render() {
      renderCoin(); showPane('play');
      // 从大厅进入弹「诗词/文言文」选择层；从答题页返回则跳过（第 119 轮）
      if (skipLanding) { skipLanding = false; } else showLanding();
    },
    showPane,
    showDetail,
    cardsOwned: () => state.cards.slice(),
    totalCards: () => PACK.poems.length,
    state,
  };
  window.GamePoem = P;

  /* ── 测试接口（仅验证用，不用于盲玩） ── */
  window.__poem = {
    snapshot: () => ({
      track: run.track, mode: run.mode, levelIdx: run.levelIdx, qi: run.qi, lives: run.lives,
      correct: run.correct, over: run.over, hintsUsed: run.hintsUsed, revived: run.revived,
      total: run.mode === 'boss' ? CONFIG.bossRounds : run.questions.length,
      boss: run.boss ? { ri: run.boss.ri, selected: run.boss.selected.slice(), roundWins: run.boss.roundWins, remain: run.boss.remain } : null,
      state: JSON.parse(JSON.stringify(state)),
    }),
    state,
    startLevel: (a, b) => (b === undefined ? startLevel(playTrack, a) : startLevel(a, b)),
    answer: (i) => answer(i),
    orderPick: (i) => orderPick(i),
    orderClear: () => orderClear(),
    orderConfirm: () => gradeOrder(),
    answerCorrect: () => {
      const q = currentQ();
      if (!q) return false;
      if (q.type === 'order') {
        run.orderPicks = q.answer.slice();
        renderOrderState();
        gradeOrder();
        const n = document.getElementById('ord-next');
        if (n) n.click();
        return true;
      }
      return answer(q.options.indexOf(q.answer));
    },
    answerWrong: () => {
      const q = currentQ();
      if (!q) return false;
      if (q.type === 'order') {
        // 交换两位得到「4 个不同序号的错误排列」，直接注入序列后判定
        const wrong = q.answer.slice();
        [wrong[0], wrong[1]] = [wrong[1], wrong[0]];
        if (wrong.join() === q.answer.join()) [wrong[1], wrong[2]] = [wrong[2], wrong[1]];
        run.orderPicks = wrong;
        renderOrderState();
        gradeOrder();
        return true;
      }
      const i = q.options.findIndex((o) => o !== q.answer);
      return answer(i);
    },
    useHint: () => useHint(),
    revive: () => revive(),
    settle: () => settle(true),
    startBoss: (track, idx, rounds) => startLevel(track, idx, rounds),
    bossToggle: (i) => bossToggle(i),
    bossCorrectIndices: () => run.boss?.rounds[run.boss.ri]?.options.flatMap((o, i) => o.has ? [i] : []) || [],
    bossSubmit: () => bossSubmit(),
    dailyAnswer: (i) => dailyAnswer(i),
    unlockCard: (id) => { const r = unlockCard(id); save(); return r; },
    question: () => currentQ(),
    questions: () => run.questions.slice(),
    reset: () => {
      for (const k of Object.keys(state)) {
        if (Array.isArray(state[k])) state[k] = [];
        else if (typeof state[k] === 'object' && state[k] !== null) state[k] = {};
        else state[k] = 0;
      }
      state.stats = { correct: 0, answered: 0, clears: 0, star3: 0, bossPerfect: 0 };
      save();
    },
  };
})();
