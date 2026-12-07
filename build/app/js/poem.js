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
    hearts: 3,
    qPerLevel: 5,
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
    totalLevels: 20,
  };
  const CHAPTERS = [
    { id: 0, name: '第一章 · 童蒙' },
    { id: 1, name: '第二章 · 山水' },
  ];

  /* ── 持久化 ── */
  const state = {
    stars: {},          // { levelIdx: 1~3 }
    cleared: {},        // { levelIdx: true }
    bossFirst: {},      // { levelIdx: true }（BOSS 首通 +5 已发）
    cards: [],          // 已解锁诗卡 poemId
    chapterClear: {},   // { chapter: true }（通关整章，成就用）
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

  /* ── 单局运行态（不持久化） ── */
  const run = {
    levelIdx: 0, questions: [], qi: 0, lives: 3, correct: 0,
    streak: 0, bestStreak: 0, hintsUsed: 0, revived: 0,
    over: false, started: false, startTs: 0, ms: 0,
    cardsNew: [], locked: false, mode: 'normal',   // normal | boss
    boss: null,   // { rounds, ri, selected:Set, deadline, timer, roundWins }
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
    g.bestLevel = bestClearedCount();
    return window.Coins.commitStats() || [];
  }
  function bestClearedCount() {
    let n = 0;
    for (let i = 0; i < CONFIG.totalLevels; i++) if (state.cleared[i]) n++;
    return n;
  }

  /* ── 通用 DOM ── */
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

  /* ═══════════════ 诗书闯关首页（章节/地图/诗卡/每日） ═══════════════ */
  let mapChapter = 0;
  let cardFilter = 'all';

  function showPane(name) {
    for (const p of ['chapters', 'map', 'cards', 'daily']) {
      const pane = $('#poem-pane-' + p);
      if (pane) pane.classList.toggle('hidden', p !== name);
    }
    for (const t of document.querySelectorAll('#poem-tabs .pm-tab')) {
      t.classList.toggle('on', t.dataset.pane === (name === 'map' ? 'chapters' : name));
    }
    if (name === 'chapters') renderChapters();
    if (name === 'map') renderMap();
    if (name === 'cards') renderCards();
    if (name === 'daily') renderDaily();
  }

  function chapterProgress(ch) {
    let cleared = 0, stars = 0;
    for (let i = ch * 10; i < ch * 10 + 10; i++) {
      if (state.cleared[i]) cleared++;
      stars += state.stars[i] | 0;
    }
    return { cleared, stars };
  }
  function chapterCardProgress(ch) {
    const ids = chapterPoemIds(ch);
    const got = ids.filter((id) => state.cards.includes(id)).length;
    return { got, total: ids.length };
  }
  function chapterPoemIds(ch) {
    // 该章关卡题目涉及的诗（去重、保序）
    const ids = [];
    for (const lv of PACK.levels.filter((l) => l.chapter === ch)) {
      for (const qid of lv.questionIds || []) {
        const q = Q_BY_ID.get(qid);
        if (q && !ids.includes(q.poemId)) ids.push(q.poemId);
      }
      for (const rd of PACK.feihua[String(lv.index)] || []) {
        for (const o of rd.options || []) {
          const hit = PACK.poems.find((p) => p.lines.includes(o.line));
          if (hit && !ids.includes(hit.id)) ids.push(hit.id);
        }
      }
    }
    return ids;
  }

  function renderChapters() {
    const box = $('#poem-pane-chapters');
    if (!box) return;
    box.innerHTML = '';
    for (const ch of CHAPTERS) {
      const prog = chapterProgress(ch.id);
      const cp = chapterCardProgress(ch.id);
      const open = ch.id === 0 || chapterProgress(0).cleared >= 10;
      const card = el(`
        <div class="pc-chapter${open ? '' : ' locked'}" data-ch="${ch.id}">
          <div class="pc-ch-name">${ch.name}</div>
          <div class="pc-ch-meta">关卡 ${prog.cleared} / 10 · 诗卡 ${cp.got} / ${cp.total}</div>
          <div class="pc-ch-go">${open ? '进入 ›' : '🔒 通关第一章解锁'}</div>
        </div>`);
      card.addEventListener('click', () => {
        if (!open) { toast('先通关第一章解锁本章'); return; }
        mapChapter = ch.id;
        showPane('map');
      });
      box.appendChild(card);
    }
    box.appendChild(el(`<div class="pc-hint">每关 5 题 · 3 条命 · 答错看讲解；第 10 关是飞花令 BOSS。</div>`));
  }

  function levelUnlocked(idx) {
    return idx === 0 || !!state.cleared[idx - 1];
  }

  function renderMap() {
    const box = $('#poem-pane-map');
    if (!box) return;
    const prog = chapterProgress(mapChapter);
    const cp = chapterCardProgress(mapChapter);
    box.innerHTML = '';
    box.appendChild(el(`
      <div class="pm-map-top">
        <button class="pm-back-chip" id="pm-to-chapters">‹ 章节</button>
        <div class="pm-map-title">${CHAPTERS[mapChapter].name}</div>
        <div class="pm-map-count">${prog.cleared}/10</div>
      </div>`));
    const path = el(`<div class="pm-map-path"></div>`);
    for (let n = 1; n <= 10; n++) {
      const idx = mapChapter * 10 + n - 1;
      const isBoss = n === 10;
      const unlocked = levelUnlocked(idx);
      const cleared = !!state.cleared[idx];
      const stars = state.stars[idx] | 0;
      const cur = unlocked && !cleared;
      const node = el(`
        <button class="pm-node${isBoss ? ' boss' : ''}${cleared ? ' cleared' : ''}${cur ? ' current' : ''}${unlocked ? '' : ' locked'}" data-idx="${idx}">
          ${isBoss ? '<span class="pm-node-flag">首领</span>' : ''}
          <span class="pm-node-n">${n}</span>
          <span class="pm-node-stars">${cleared ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : unlocked ? '' : '🔒'}</span>
        </button>`);
      node.addEventListener('click', () => {
        if (!unlocked) { toast(`先通过第 ${n - 1} 关`); sfx('tap'); return; }
        startLevel(idx);
      });
      path.appendChild(node);
    }
    box.appendChild(path);
    box.appendChild(el(`
      <div class="pm-map-foot">
        <div class="pm-map-bar"><i style="width:${prog.cleared * 10}%"></i></div>
        <button class="pm-cards-btn" id="pm-to-cards">🎴 诗卡 ${cp.got}/${cp.total}</button>
      </div>`));
    $('#pm-to-chapters').addEventListener('click', () => showPane('chapters'));
    $('#pm-to-cards').addEventListener('click', () => showPane('cards'));
  }

  function renderCards() {
    const box = $('#poem-pane-cards');
    if (!box) return;
    box.innerHTML = '';
    box.appendChild(el(`
      <div class="pm-card-top">
        <div class="pm-card-title">诗卡</div>
        <div class="pm-card-count">${state.cards.length} / ${PACK.poems.length}</div>
      </div>
      <div class="pm-card-filters">
        <button class="pm-chip${cardFilter === 'all' ? ' on' : ''}" data-f="all">全部</button>
        <button class="pm-chip${cardFilter === 'got' ? ' on' : ''}" data-f="got">已收集</button>
        <button class="pm-chip${cardFilter === 'miss' ? ' on' : ''}" data-f="miss">未收集</button>
      </div>`));
    const grid = el(`<div class="pm-card-grid"></div>`);
    for (const p of PACK.poems) {
      const got = state.cards.includes(p.id);
      if (cardFilter === 'got' && !got) continue;
      if (cardFilter === 'miss' && got) continue;
      const card = el(`
        <div class="pm-card${got ? '' : ' lock'}" data-poem="${p.id}">
          <div class="pm-card-t">${got ? p.title : '？？？'}</div>
          <div class="pm-card-a">${got ? `${p.author} · ${p.dynasty}朝` : '未收集'}</div>
          ${got ? '<span class="pm-seal">已收</span>' : '<span class="pm-lock">🔒</span>'}
        </div>`);
      card.addEventListener('click', () => {
        if (!got) { toast('答对与这首诗相关的题即可解锁'); return; }
        showDetail(p.id);
      });
      grid.appendChild(card);
    }
    box.appendChild(grid);
    box.querySelector('.pm-card-filters').addEventListener('click', (e) => {
      const b = e.target.closest('.pm-chip');
      if (!b) return;
      cardFilter = b.dataset.f;
      renderCards();
    });
  }

  /* ── 诗卡详情 ── */
  let detailVertical = true;
  let detailPinyin = false;
  function showDetail(poemId) {
    const p = POEM_BY_ID.get(poemId);
    const box = $('#poem-detail');
    if (!p || !box) return;
    // 拼音开时自动转横排逐行注音（竖排 + 拼音混排可读性差）
    const useVertical = detailVertical && !detailPinyin;
    const linesHtml = p.lines.map((l, i) =>
      `<div class="pd-line">${l}${detailPinyin && p.pinyinLines && p.pinyinLines[i] ? `<div class="pd-py">${p.pinyinLines[i]}</div>` : ''}</div>`).join('');
    box.innerHTML = `
      <div class="pd-card">
        <div class="pd-title">《${p.title}》</div>
        <div class="pd-author">${p.dynasty} · ${p.author}</div>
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
        <div class="row"><button class="pm-btn primary" id="pd-close">合上诗卡</button></div>
      </div>`;
    box.classList.remove('hidden');
    $('#pd-vertical').addEventListener('click', () => { detailVertical = !detailVertical; showDetail(poemId); });
    $('#pd-pinyin').addEventListener('click', () => { detailPinyin = !detailPinyin; showDetail(poemId); });
    $('#pd-close').addEventListener('click', () => box.classList.add('hidden'));
  }

  /* ── 每日一诗 ── */
  function dailyQuestion() {
    const dayNo = Math.floor(Date.now() / 86400000);
    return PACK.questions[dayNo % PACK.questions.length];
  }
  function renderDaily() {
    const box = $('#poem-pane-daily');
    if (!box) return;
    const q = dailyQuestion();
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
        b.addEventListener('click', () => dailyAnswer(i));
        opts.appendChild(b);
      });
    }
    const cardBtn = box.querySelector('#pd-daily-card');
    if (cardBtn) cardBtn.addEventListener('click', () => showDetail(q.poemId));
  }
  function dailyAnswer(i) {
    const q = dailyQuestion();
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
    // 集齐一章诗卡 → +10（每章 1 次）
    for (const ch of CHAPTERS) {
      const ids = chapterPoemIds(ch.id);
      if (!ids.length || state.cardBonus[ch.id]) continue;
      if (ids.every((id) => state.cards.includes(id))) {
        state.cardBonus[ch.id] = true;
        if (window.Coins) window.Coins.earn(CONFIG.chapterCardCoins, 'poem-cards');
        toast(`🎴 集齐${ch.name}诗卡 +${CONFIG.chapterCardCoins} 金币`);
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

  function startLevel(idx, testRounds) {
    const level = PACK.levels.find((l) => l.index === idx);
    if (!level) return false;
    if (!levelUnlocked(idx)) { toast('先通过上一关'); return false; }
    hideOverlays();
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
    const rounds = testRounds || PACK.feihua[String(idx)];
    // BOSS 判定看「有无飞花令轮次」：样例数据兜底会把 boss 关降级为普通题，但注入轮次仍应走 BOSS 流程
    if (rounds && rounds.length === CONFIG.bossRounds) {
      run.mode = 'boss';
      run.questions = [];
      run.boss = { rounds, ri: 0, selected: [], roundWins: 0, deadline: 0, timer: null, remain: CONFIG.bossSeconds };
    } else {
      run.mode = 'normal';
      run.boss = null;
      run.questions = (level.questionIds || []).map((id) => Q_BY_ID.get(id)).filter(Boolean);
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
    const isFill = q.type === 'fill';
    const promptHtml = isFill ? q.prompt.replace('□', '<span class="pm-blank"></span>') : q.prompt;
    $('#pm-qcard').innerHTML = `
      <div class="pm-q-type">${{ next: '接句', fill: '补字', author: '识人', meaning: '释义' }[q.type] || ''}</div>
      <div class="pm-q-text">${promptHtml}</div>`;
    const opts = $('#pm-options');
    opts.className = 'pm-options' + (isFill ? ' tiles' : '');
    opts.innerHTML = '';
    q.options.forEach((o, i) => {
      const b = el(`<button class="pm-opt${isFill ? ' pm-tile' : ''}" data-i="${i}">${o}</button>`);
      b.addEventListener('click', () => answer(i));
      opts.appendChild(b);
    });
    $('#pm-boss').classList.add('hidden');
    $('#pm-qcard').classList.remove('hidden');
    $('#pm-options').classList.remove('hidden');
    updateHintBtn();
  }

  function updateHintBtn() {
    const btn = $('#pm-hint');
    if (!btn) return;
    const left = Math.max(0, CONFIG.freeHints - run.hintsUsed);
    btn.textContent = left > 0 ? `💡 提示 · 免费 ${left} 次` : `💡 提示 · ${CONFIG.hintPrice} 金币`;
    btn.disabled = run.locked || run.over;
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
        <div class="fb-explain">${q.explain}</div>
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
      startLevel(run.levelIdx);
    });
    box.querySelector('#fail-back').addEventListener('click', () => {
      box.classList.add('hidden');
      window.__gamebox.showView('poem');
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
      <div class="boss-hint">选出 3 句含「<b>${rd.keyword}</b>」的诗句</div>
      <div class="boss-time" id="boss-time">${CONFIG.bossSeconds}s</div>
      <div class="boss-opts">${rd.options.map((o, i) =>
        `<button class="pm-opt boss-opt${b.selected.includes(i) ? ' sel' : ''}" data-i="${i}">${o.line}</button>`).join('')}</div>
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
          const mark = o.has ? '✓ 含' : '✗ 这句里没有「' + rd.keyword + '」';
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

  /* ═══════════════ 结算 ═══════════════ */
  function settle(finished) {
    if (run.over) return false;
    run.over = true;
    run.ms = Date.now() - run.startTs;
    if (window.Coins) window.Coins.playEnd();
    let stars = 0;
    let won = false;
    if (run.mode === 'boss') {
      won = run.boss.roundWins >= 1;
      stars = won ? run.boss.roundWins : 0;
    } else {
      won = finished && run.correct >= 3;
      stars = won ? (run.correct >= 5 ? 3 : run.correct >= 4 ? 2 : 1) : 0;
    }
    let coins = 0;
    let levelCoins = 0;
    if (won && window.Coins) {
      const first = !state.cleared[run.levelIdx];
      const lv = window.Coins.claimGameLevel('poem', run.levelIdx, CONFIG.levelCoins(run.levelIdx));
      coins += lv.coins | 0;
      levelCoins = lv.coins | 0;
      state.cleared[run.levelIdx] = true;
      state.stars[run.levelIdx] = Math.max(state.stars[run.levelIdx] | 0, stars);
      state.stats.clears++;
      if (stars === 3) state.stats.star3++;
      if (run.mode === 'boss' && run.boss.roundWins === CONFIG.bossRounds) state.stats.bossPerfect++;
      // BOSS 首通额外 +5
      if (run.mode === 'boss' && !state.bossFirst[run.levelIdx]) {
        state.bossFirst[run.levelIdx] = true;
        window.Coins.earn(CONFIG.bossBonus, 'poem-boss');
        coins += CONFIG.bossBonus;
      }
      // 通关整章（10 关）成就计数
      const ch = Math.floor(run.levelIdx / 10);
      if (!state.chapterClear[ch] && chapterProgress(ch).cleared >= 10) {
        state.chapterClear[ch] = true;
      }
    }
    const newAch = syncStats();
    save();
    const poem = run.questions.length ? POEM_BY_ID.get(currentQ()?.poemId) : null;
    const lines = poem ? poem.lines : [];
    const easter = lines.length ? lines[run.levelIdx % lines.length] : '';
    const box = $('#pm-result');
    const isLast = run.levelIdx >= CONFIG.totalLevels - 1;
    box.innerHTML = `
      <div class="rs-card">
        <div class="rs-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
        <div class="rs-banner">${won ? (stars === 3 ? '三星通关' : stars === 2 ? '二星通关' : '一星通关') : '本关未过'}</div>
        <div class="rs-lv">第 ${run.levelIdx + 1} 关</div>
        <div class="rs-rows">
          <div class="rs-row"><span>正确</span><b>${run.correct} / ${run.mode === 'boss' ? CONFIG.bossRounds : run.questions.length}</b></div>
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
      startLevel(run.levelIdx + 1);
    });
    box.querySelector('#rs-replay').addEventListener('click', () => {
      box.classList.add('hidden');
      startLevel(run.levelIdx);
    });
    box.querySelector('#rs-back').addEventListener('click', () => {
      box.classList.add('hidden');
      window.__gamebox.showView('poem');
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
    window.__gamebox.showView('poem');
  }

  /* ═══════════════ 初始化 / 导出 ═══════════════ */
  const P = {
    hooks: {},
    init(hooks) {
      P.hooks = hooks || {};
      load();
      $('#poem-back').addEventListener('click', () => window.__gamebox.showView('hub'));
      $('#pm-back').addEventListener('click', () => exitQuiz());
      $('#pm-hint').addEventListener('click', () => useHint());
      $('#poem-tabs').addEventListener('click', (e) => {
        const t = e.target.closest('.pm-tab');
        if (t) showPane(t.dataset.pane);
      });
      renderCoin();
      showPane('chapters');
    },
    render() { renderCoin(); showPane($('#poem-pane-map') && !$('#poem-pane-map').classList.contains('hidden') ? 'map' : 'chapters'); },
    showPane,
    showDetail,
    cardsOwned: () => state.cards.slice(),
    state,
  };
  window.GamePoem = P;

  /* ── 测试接口（仅验证用，不用于盲玩） ── */
  window.__poem = {
    snapshot: () => ({
      mode: run.mode, levelIdx: run.levelIdx, qi: run.qi, lives: run.lives,
      correct: run.correct, over: run.over, hintsUsed: run.hintsUsed, revived: run.revived,
      boss: run.boss ? { ri: run.boss.ri, selected: run.boss.selected.slice(), roundWins: run.boss.roundWins, remain: run.boss.remain } : null,
      state: JSON.parse(JSON.stringify(state)),
    }),
    state,
    startLevel: (i) => startLevel(i),
    answer: (i) => answer(i),
    answerCorrect: () => { const q = currentQ(); return answer(q.options.indexOf(q.answer)); },
    answerWrong: () => { const q = currentQ(); const i = q.options.findIndex((o) => o !== q.answer); return answer(i); },
    useHint: () => useHint(),
    revive: () => revive(),
    settle: () => settle(true),
    startBoss: (idx, rounds) => startLevel(idx, rounds),
    bossToggle: (i) => bossToggle(i),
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
