/* ═══════════════════════════════════════════════════════════════
 * 道法背诵闯关 · TinyBreak 第 12 款（国风水墨 · 七上道法 1–10 课）
 * 核心循环：选课 → 挖空递进 5 级 / 排序 / 快答 / 名句配对 → 收集知识碎片 → 错题本间隔复习
 * 数据：window.DaofaPack（scripts/build-daofa-data.mjs 生成）；存档 TBStorage 'tinybreak.daofa'
 * 视觉：深墨 #221d15 / 宣纸 #f4ead2 / 朱砂 #b5402f / 鎏金 #c9973f（css/daofa.css）
 * ═══════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const PACK = window.DaofaPack || { units: [], questions: [], quotes: [], counts: {} };
  const UNITS = PACK.units;
  const Q_BY_ID = new Map(PACK.questions.map((q) => [q.id, q]));
  const QUOTES = PACK.quotes;
  const QS = PACK.questions;
  const LESSON_BY_ID = new Map();
  for (const u of UNITS) for (const l of u.lessons) { LESSON_BY_ID.set(l.id, { ...l, unitNo: u.no, unitTitle: u.title }); }

  const CONFIG = {
    storageKey: 'tinybreak.daofa',
    clozeRatio: { 2: 0.3, 3: 0.6, 4: 0.8 },   // 挖空级别 → 挖空比例
    quizSeconds: 15,            // 快问快答每题限时
    bossQuestions: 3,           // Boss 抽题数
    bossStarsPerfect: 3,
    bossCoins: [2, 5, 8],       // Boss 通关按星发币（1/2/3 星）
    reviewGap: [1, 2, 7],       // 错题复习间隔（天）
    hintPrice: 2,               // 口诀提示（暂未接金币，预留）
  };

  /* ── 存档 ── */
  function defaultState() {
    return {
      v: 1,
      progress: {},      // { qid: { lv:0..5, stars:0..3, wrong:0, last:ts } }
      wrong: [],         // 错题本 qid（最近在前）
      boss: {},          // { lessonId: { cleared, stars, bestMs } }
      review: {},        // { dateStr: [qid] } 每日复习队列
      lastDay: '',
      stats: { answered: 0, correct: 0, fragments: 0, bosses: 0, daysPlayed: 0, bestStreak: 0 },
    };
  }
  let S = defaultState();
  function load() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey);
      if (raw) S = Object.assign(defaultState(), JSON.parse(raw));
    } catch (e) { /* 内存模式 */ }
  }
  function save() { syncStats(); try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(S)); } catch (e) { /* 内存 */ } }
  function syncStats() {
    if (!window.Coins || !window.Coins.gameStats) return;
    const g = window.Coins.gameStats('daofa');
    g.clears = S.stats.fragments;
    g.bosses = S.stats.bosses;
    g.correct = S.stats.correct;
    g.answered = S.stats.answered;
    g.bestFrag = S.stats.fragments;
    if (window.Coins.commitStats) window.Coins.commitStats();
  }
  function prog(qid) {
    if (!S.progress[qid]) S.progress[qid] = { lv: 0, stars: 0, wrong: 0, last: 0, reviewAt: 0, reviewStage: 0 };
    return S.progress[qid];
  }
  function fragmentCount() { return Object.values(S.progress).filter((p) => p.lv >= 5).length; }

  /* ── 工具 ── */
  function todayStr() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
  function shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
  function pickN(arr, n) { return shuffle(arr).slice(0, n); }
  const STOP_WORD = /^(的|了|是|在|和|与|或|及|等|把|被|让|使|将|就|都|也|又|还|而|但|却|只|才|更|最|很|太|对|向|从|到|给|为|于|这|那|每|各|某|其|之|一个|一种|一些)$/;
  function isKw(t) { return t.length >= 2 && t.length <= 10 && !STOP_WORD.test(t) && /[\u4e00-\u9fff]/.test(t); }
  function tokenize(text) { return text.split(/([。，、；：！？])/).filter((s) => s.length); }
  function kwCandidates(text) { return tokenize(text).filter((t) => t.length > 1 && !/^[。，、；：！？]$/.test(t) && isKw(t)); }
  function addToWrong(qid) { if (!S.wrong.includes(qid)) S.wrong.unshift(qid); if (S.wrong.length > 200) S.wrong = S.wrong.slice(0, 200); }
  const DAY = 86400000;
  // 答错：重置间隔为第 1 档（1 天后复习），入错题本
  function markWrong(qid) { const p = prog(qid); p.wrong++; p.reviewStage = 1; p.reviewAt = Date.now() + CONFIG.reviewGap[0] * DAY; addToWrong(qid); }
  // 答对：间隔升级（1→2→7 天）；满 3 档或已入盒（lv≥5）移出错题本
  function markCorrect(qid) {
    S.stats.correct++;
    const p = prog(qid);
    if (S.wrong.includes(qid)) {
      p.reviewStage = (p.reviewStage | 0) + 1;
      if (p.reviewStage >= 3 || p.lv >= 5) S.wrong = S.wrong.filter((id) => id !== qid);
      else p.reviewAt = Date.now() + CONFIG.reviewGap[Math.min(p.reviewStage - 1, 2)] * DAY;
    }
  }

  /* ── 题型生成 ── */
  // 挖空：把题拆成 point → token，选 30%/60%/80% 候选关键词挖掉
  function makeCloze(q, level) {
    const ratio = CONFIG.clozeRatio[level] || 0.5;
    const perPoint = q.points.map((pt) => tokenize(pt));
    let cands = [];
    for (const toks of perPoint) for (const t of toks) if (t.length > 1 && !/^[。，、；：！？]$/.test(t) && isKw(t)) cands.push(t);
    const uniq = [...new Set(cands)];
    const n = Math.max(1, Math.round(uniq.length * ratio));
    const chosen = new Set(pickN(uniq, Math.min(n, uniq.length)));
    // 同课干扰词
    const distract = lessonDistractors(q, 3, chosen);
    const bank = shuffle([...chosen].concat(distract));
    const segments = perPoint.map((toks) => toks.map((t) => {
      if (chosen.has(t)) return { t, blank: true };
      return { t, blank: false };
    }));
    return { segments, chosen, bank, blanks: [...chosen] };
  }
  function lessonDistractors(q, n, exclude) {
    const pool = [];
    for (const oq of QS) {
      if (oq.lessonNo === q.lessonNo && oq.id !== q.id) {
        for (const pt of oq.points) for (const k of kwCandidates(pt)) if (!exclude.has(k)) pool.push(k);
      }
    }
    const uniq = [...new Set(pool)];
    return pickN(uniq, n);
  }
  // 排序：point 条数 ≥2 的题，打乱顺序
  function makeOrder(q) {
    const idx = q.points.map((_, i) => i);
    return { ordered: idx.slice(), shuffled: shuffle(idx) };
  }
  // 快答：题干=题目，选项=本题正确点 + 干扰点（同课优先、跨课补足、去重）
  function makeQuiz(q) {
    const correct = q.points[Math.floor(Math.random() * q.points.length)];
    const correctText = clip(correct, 26);
    const same = QS.filter((o) => o.lessonNo === q.lessonNo && o.id !== q.id).flatMap((o) => o.points);
    const cross = QS.filter((o) => o.lessonNo !== q.lessonNo).flatMap((o) => o.points);
    const pool = [...new Set([...same, ...cross])].map((t) => clip(t, 26)).filter((t) => t !== correctText);
    const distract = pickN(pool, 3);
    const options = shuffle([{ text: correctText, right: true }, ...distract.map((d) => ({ text: d, right: false }))]);
    return { options, answer: options.findIndex((o) => o.right) };
  }
  function clip(t, n) { return t.length > n ? t.slice(0, n) + '…' : t; }
  // 名句配对：抽 4 组名句 ↔ 考点
  function makePair() {
    const picked = pickN(QUOTES, 4);
    const left = shuffle(picked.map((q) => ({ id: q.id, text: q.text })));
    const right = shuffle(picked.map((q) => ({ id: q.id, text: q.point })));
    return { left, right, pairs: picked.length };
  }
  // Boss：每课随机 3 题，混合题型（挖空/排序/快答各 1）
  function makeBoss(lessonId) {
    const lessonQ = QS.filter((q) => `u${q.unitNo}l${q.lessonNo}` === lessonId);
    const pool = lessonQ.length ? lessonQ : QS;
    const orderable = pool.filter((q) => q.points.length >= 2);
    const q1 = pickN(pool, 1)[0];
    const q2 = (orderable.length ? pickN(orderable, 1)[0] : q1);
    const rest = pool.filter((q) => q.id !== q1.id && q.id !== q2.id);
    const q3 = rest.length ? pickN(rest, 1)[0] : (pool.find((q) => q.id !== q1.id) || q1);
    return [
      { type: 'cloze', qid: q1.id, data: makeCloze(q1, 3), fills: [], curBlank: 0, done: false, right: false },
      { type: 'order', qid: q2.id, data: makeOrder(q2), picks: [], curBlank: 0, done: false, right: false },
      { type: 'quiz', qid: q3.id, data: makeQuiz(q3), done: false, right: false },
    ];
  }

  /* ── 导航状态 ── */
  const nav = { mode: 'menu', lessonId: null, sectionId: null };
  const run = {
    type: null, qid: null, level: 1,
    data: null,            // 当前题型的生成数据
    curBlank: 0,           // 挖空当前空位
    fills: [],             // 挖空填入的词（对应 data.blanks）
    orderPicks: [],        // 排序已填的原始索引
    quizDone: false,
    pairSel: null, pairMatched: new Set(),
    boss: null, bossIdx: 0, bossCorrect: 0,
    tries: 0,
  };

  /* ── 渲染：菜单 ── */
  function render() { renderNav(); syncStats(); }
  function renderNav() {
    const body = $('#df-body');
    if (!body) return;
    if (nav.mode === 'menu') renderMenu(body);
    else if (nav.mode === 'map') renderMap(body);
    else if (nav.mode === 'lesson') renderLesson(body);
    else if (nav.mode === 'section') renderSection(body);
    else if (nav.mode === 'review') renderReview(body);
    const coin = $('#df-coin'); if (coin) coin.textContent = (window.Coins ? window.Coins.state.wallet : 0).toLocaleString('en-US');
  }

  function renderMenu(body) {
    const frag = fragmentCount();
    const bossN = Object.values(S.boss).filter((b) => b.cleared).length;
    const mastered = Object.values(S.progress).filter((p) => p.lv >= 5).length;
    const reviewN = todayReview().length;
    body.innerHTML = `
      <div class="df-hero">
        <div class="brush kai">背</div>
        <div class="seal-big kai">道</div>
        <h1 class="kai">道法背诵闯关</h1>
        <div class="sub">${PACK.grade} · ${PACK.counts.lessons} 课 · 全文背诵</div>
      </div>
      <div class="df-mode" data-go="map"><div class="em">🗺️</div><div><div class="t1">闯关背诵 <span style="color:#e8b96a;font-size:10px">主线</span></div><div class="t2">挖空递进 5 级 · 熟读 → 挖空 → 默写</div></div><div class="go">继续</div></div>
      <div class="df-mode" data-go="boss"><div class="em">🐲</div><div><div class="t1">Boss 抽考</div><div class="t2">每课随机 3 题 · 限时闯 · 三星发币</div></div><div class="go">去考</div></div>
      <div class="df-mode" data-go="pair"><div class="em">📜</div><div><div class="t1">名句配对</div><div class="t2">${PACK.counts.quotes} 组名句 ↔ 考点连线</div></div><div class="go">去玩</div></div>
      <div class="df-review" data-go="review"><span>⏰</span>今日待复习 <b id="df-review-n">${reviewN}</b> 张 · 错题本 ${S.wrong.length} 道<div class="go">去复习</div></div>
      <div class="df-recs">
        <div class="df-rec"><div class="lb">🧩 知识碎片</div><div class="v">${frag} / ${QS.length}</div></div>
        <div class="df-rec"><div class="lb">🐲 Boss 通关</div><div class="v">${bossN} / ${UNITS.reduce((n, u) => n + u.lessons.length, 0)}</div></div>
        <div class="df-rec"><div class="lb">🔥 完全掌握</div><div class="v">${mastered} 题</div></div>
      </div>`;
  }

  function renderMap(body) {
    body.innerHTML = `<div class="df-scroll" style="padding-top:4px">${UNITS.map((u) => unitHtml(u)).join('')}</div>`;
  }
  function unitHtml(u) {
    const qids = u.lessons.flatMap((l) => l.sections.flatMap((s) => s.questionIds));
    const done = qids.filter((id) => (S.progress[id] || {}).lv >= 5).length;
    const pct = qids.length ? Math.round(done / qids.length * 100) : 0;
    return `
      <div class="df-unit"><div class="df-seal kai">${cnNo(u.no)}</div><div><div class="ut kai">${u.title}</div><div class="up">${u.lessons.length} 课 · 碎片 ${done}/${qids.length}</div></div><div class="uu">${pct}%</div></div>
      ${u.lessons.map((l) => lessonHtml(l)).join('')}`;
  }
  function lessonHtml(l) {
    const qids = l.sections.flatMap((s) => s.questionIds);
    const done = qids.filter((id) => (S.progress[id] || {}).lv >= 5).length;
    const pct = qids.length ? Math.round(done / qids.length * 100) : 0;
    const boss = S.boss[l.id];
    return `<div class="df-lesson ${pct === 100 ? 'done' : ''}" data-go="lesson" data-id="${l.id}">
      <div class="row1"><div class="no">${l.no}</div><div><div class="lt kai">${l.title}</div><div class="lm">${l.sections.length} 框 · ${qids.length} 题 ${boss && boss.cleared ? '· Boss ✓' : ''}</div></div>
      <div class="frac"><div class="f1">${done}/${qids.length}</div><div class="f2">${starsOf(qids)}</div></div></div>
      <div class="df-bar"><i style="width:${pct}%"></i></div></div>`;
  }
  function starsOf(qids) { const n = qids.reduce((s, id) => s + ((S.progress[id] || {}).stars || 0), 0); return '★'.repeat(Math.min(3, Math.round(n / Math.max(1, qids.length)))); }

  function renderLesson(body) {
    const l = LESSON_BY_ID.get(nav.lessonId);
    if (!l) { nav.mode = 'map'; return renderNav(); }
    body.innerHTML = `<div class="df-scroll" style="padding-top:4px">
      <div class="df-unit"><div class="df-seal kai">${cnNo(l.unitNo)}</div><div><div class="ut kai">${l.title}</div><div class="up">${l.unitTitle} · 点框进入</div></div></div>
      ${l.sections.map((s) => sectionHtml(s)).join('')}
      <div class="df-mode" style="margin-top:12px" data-go="boss" data-id="${l.id}"><div class="em">🐲</div><div><div class="t1">本课 Boss 抽考</div><div class="t2">随机 ${CONFIG.bossQuestions} 题限时闯 · 通关发币</div></div><div class="go">挑战</div></div></div>`;
  }
  function sectionHtml(s) {
    const done = s.questionIds.filter((id) => (S.progress[id] || {}).lv >= 5).length;
    return `<div class="df-section" data-go="section" data-id="${s.id}"><div class="srow"><span class="sno">${s.no}</span><span class="st">${s.title}</span><span class="sd">${done}/${s.questionIds.length}</span></div></div>`;
  }
  function renderSection(body) {
    const sec = findSection(nav.sectionId);
    if (!sec) { nav.mode = 'map'; return renderNav(); }
    body.innerHTML = `<div class="df-scroll" style="padding-top:4px">
      <div class="df-unit"><div class="df-seal kai">${sec.no}</div><div><div class="ut kai">${sec.title}</div><div class="up">点题开始背诵</div></div></div>
      ${sec.questionIds.map((id) => {
        const q = Q_BY_ID.get(id); const p = S.progress[id] || {};
        return `<div class="df-qitem ${q.key ? 'key' : ''}" data-go="q" data-id="${id}"><span class="qn">${q.no}.</span><span class="qt">${q.title}</span><span class="qstars">${'★'.repeat(Math.max(1, Math.min(5, p.lv)))}${p.lv >= 5 ? ' 入盒' : ''}</span></div>`;
      }).join('')}</div>`;
  }

  function renderReview(body) {
    const qids = todayReview();
    body.innerHTML = `<div class="df-scroll" style="padding-top:4px">
      <div class="df-unit"><div class="df-seal kai">习</div><div><div class="ut kai">今日复习</div><div class="up">错题 + 未掌握 · ${qids.length} 张</div></div></div>
      ${qids.length ? qids.map((id) => { const q = Q_BY_ID.get(id); return `<div class="df-qitem ${q.key ? 'key' : ''}" data-go="q" data-id="${id}"><span class="qt">${q.title}</span></div>`; }).join('') : '<div class="df-lesson" style="text-align:center;color:#b7a888">今日没有待复习的题 🎉</div>'}</div>`;
  }

  function cnNo(n) { return '壹贰叁肆伍陆柒捌玖拾'[n - 1] || n; }
  function findSection(id) { for (const u of UNITS) for (const l of u.lessons) for (const s of l.sections) if (s.id === id) return s; return null; }

  /* ── 复习队列（1/2/7 天间隔） ── */
  function todayReview() {
    const now = Date.now();
    const qids = [];
    // 到期的错题（reviewAt ≤ now）
    for (const id of S.wrong) {
      const p = S.progress[id];
      if (p && (p.reviewAt | 0) <= now) qids.push(id);
    }
    // 未掌握题（lv 1~4，作为背诵进行中的巩固）
    for (const id of Object.keys(S.progress)) {
      const p = S.progress[id];
      if (p.lv > 0 && p.lv < 5 && !qids.includes(id)) qids.push(id);
    }
    return qids.slice(0, 12);
  }

  /* ── 对局：进入 / 渲染 ── */
  function enterCloze(qid) {
    const q = Q_BY_ID.get(qid);
    const p = prog(qid);
    run.type = 'cloze'; run.qid = qid; run.level = Math.min(5, p.lv + 1); run.tries = 0;
    if (run.level === 1 || run.level === 4 || run.level === 5) { run.data = null; }
    else { run.data = makeCloze(q, run.level); run.curBlank = 0; run.fills = []; }
    if (window.Coins && window.Coins.markLastGame) window.Coins.markLastGame('daofa');
    window.__gamebox && window.__gamebox.showView('daofagame');
    renderGame();
  }
  function enterOrder(qid) {
    const q = Q_BY_ID.get(qid);
    run.type = 'order'; run.qid = qid; run.data = makeOrder(q); run.orderPicks = []; run.tries = 0;
    if (window.Coins && window.Coins.markLastGame) window.Coins.markLastGame('daofa');
    window.__gamebox && window.__gamebox.showView('daofagame');
    renderGame();
  }
  function enterQuiz(qid) {
    const q = Q_BY_ID.get(qid);
    run.type = 'quiz'; run.qid = qid; run.data = makeQuiz(q); run.quizDone = false; run.tries = 0;
    if (window.Coins && window.Coins.markLastGame) window.Coins.markLastGame('daofa');
    window.__gamebox && window.__gamebox.showView('daofagame');
    renderGame();
  }
  function enterPair() {
    run.type = 'pair'; run.qid = null; run.data = makePair(); run.pairSel = null; run.pairMatched = new Set();
    window.__gamebox && window.__gamebox.showView('daofagame');
    renderGame();
  }
  function enterBoss(lessonId) {
    run.bossLessonId = lessonId || nav.lessonId;
    run.type = 'boss'; run.qid = null; run.boss = makeBoss(run.bossLessonId); run.bossIdx = 0; run.bossCorrect = 0; run.tries = 0;
    if (window.Coins && window.Coins.markLastGame) window.Coins.markLastGame('daofa');
    window.__gamebox && window.__gamebox.showView('daofagame');
    renderGame();
  }

  function renderGame() {
    const body = $('#dfg-body');
    const title = $('#dfg-title');
    const coin = $('#dfg-coin');
    if (coin) coin.textContent = (window.Coins ? window.Coins.state.wallet : 0).toLocaleString('en-US');
    if (!body) return;
    body.innerHTML = '';
    if (run.type === 'cloze') { if (title) title.textContent = `挖空背诵 · ${run.level}/5 级`; renderCloze(body); }
    else if (run.type === 'order') { if (title) title.textContent = '排序合成'; renderOrder(body); }
    else if (run.type === 'quiz') { if (title) title.textContent = '快问快答'; renderQuiz(body); }
    else if (run.type === 'pair') { if (title) title.textContent = '名句配对'; renderPair(body); }
    else if (run.type === 'boss') { if (title) title.textContent = `Boss 抽考 · ${run.bossIdx + 1}/${CONFIG.bossQuestions}`; renderBoss(body); }
  }

  /* ── 挖空渲染 ── */
  function renderCloze(body) {
    const q = Q_BY_ID.get(run.qid);
    const p = prog(run.qid);
    body.innerHTML = '';
    const hud = el('div', 'df-hud');
    hud.innerHTML = `<div class="cell"><div class="lb">递进等级</div><div class="v">${run.level}/5</div></div>
      <div class="cell"><div class="lb">本卡错误</div><div class="v">${p.wrong} 次</div></div>
      <div class="cell" style="flex:1"><div class="lb">掌握度</div><div class="v" style="color:#e8b96a">${'★'.repeat(Math.max(1, Math.min(5, p.lv)))}${'☆'.repeat(Math.max(0, 5 - Math.max(1, Math.min(5, p.lv))))}</div></div>`;
    body.appendChild(hud);
    const ladder = el('div', 'df-ladder');
    ladder.innerHTML = ladderHtml(run.level);
    body.appendChild(ladder);
    const paper = el('div', 'df-qpaper df-paper');
    if (run.level === 1) {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai">${q.points.map((pt) => `<span class="pt">${pt}</span>`).join('')}</div>`;
    } else if (run.level === 4) {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai">${q.points.map((pt, i) => `<span class="pt">${i + 1}. ${skeleton(pt)}</span>`).join('')}</div>`;
    } else if (run.level === 5) {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai" style="color:#8a7a5c">心中默背全文，然后点下方核对</div>`;
    } else {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai">${run.data.segments.map((toks, pi) => `<span class="pt">${toks.map((t, ti) => t.blank ? blankHtml(pi, ti) : t.t).join('')}</span>`).join('')}</div>`;
    }
    body.appendChild(paper);
    if (run.level === 2 || run.level === 3) {
      body.appendChild(el('div', 'df-banklb', '词库 · 点词填入高亮空位'));
      const bank = el('div', 'df-bank');
      bank.innerHTML = run.data.bank.map((w, i) => `<div class="df-wchip" data-wi="${i}">${w}</div>`).join('');
      body.appendChild(bank);
    }
    const tools = el('div', 'df-tools' + (run.level === 1 ? ' solo' : ''));
    if (run.level === 1) tools.innerHTML = `<div class="df-tool main" data-act="cloze-start"><span class="ico">▶</span>开始背诵</div>`;
    else if (run.level === 4 || run.level === 5) {
      tools.innerHTML = `<div class="df-tool" data-act="cloze-peek"><span class="ico">📜</span>核对原文</div><div class="df-tool main" data-act="cloze-recall"><span class="ico">✓</span>我背出来了</div><div class="df-tool" data-act="cloze-forgot"><span class="ico">✗</span>没背出来</div>`;
    } else {
      tools.innerHTML = `<div class="df-tool" data-act="cloze-clear"><span class="ico">↩</span>清空</div><div class="df-tool" data-act="cloze-peek"><span class="ico">📜</span>看原文</div><div class="df-tool main" data-act="cloze-submit"><span class="ico">✓</span>提交</div>`;
    }
    body.appendChild(tools);
  }
  function blankHtml(pi, ti) {
    const bi = blankIndex(pi, ti);
    const filled = run.fills[bi] != null;
    return `<span class="df-blank ${filled ? 'filled' : ''} ${bi === run.curBlank ? 'cur' : ''}" data-blank="${bi}">${filled ? run.fills[bi] : '？'}</span>`;
  }
  function blankIndex(pi, ti) {
    // 计算该 token 在 run.data.blanks 中的下标（按出现顺序）
    let bi = 0;
    for (let i = 0; i < run.data.segments.length; i++) {
      for (let j = 0; j < run.data.segments[i].length; j++) {
        const t = run.data.segments[i][j];
        if (t.blank) { if (i === pi && j === ti) return bi; bi++; }
      }
    }
    return -1;
  }
  function skeleton(pt) {
    const toks = tokenize(pt).filter((t) => t.length > 1 && !/^[。，、；：！？]$/.test(t));
    const head = toks.find((t) => isKw(t));
    return head ? `${head.slice(0, 4)}……` : '……';
  }
  function ladderHtml(lv) {
    const names = ['熟读', '挖 30%', '挖 60%', '骨架', '默写'];
    return names.map((n, i) => {
      const cls = i + 1 < lv ? 'df-lg ok' : i + 1 === lv ? 'df-lg now' : 'df-lg';
      return `${i ? '<span class="df-lg-arrow">›</span>' : ''}<div class="${cls}">${n}</div>`;
    }).join('');
  }
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  /* ── 挖空动作 ── */
  function clozeStart() {
    const p = prog(run.qid);
    p.lv = Math.max(p.lv, 1); save();
    run.level = 2; run.data = makeCloze(Q_BY_ID.get(run.qid), 2); run.curBlank = 0; run.fills = [];
    renderGame();
  }
  function clozePeek() {
    const q = Q_BY_ID.get(run.qid);
    const box = $('#df-peek');
    if (!box) return;
    box.innerHTML = `<div class="df-peek-card">
      <div class="df-peek-title kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div>
      <div class="df-peek-body kai">${q.points.map((pt) => `<p>${pt}</p>`).join('')}</div>
      <div class="df-peek-actions"><button class="df-peek-close">关 闭</button></div>
    </div>`;
    box.classList.remove('hidden');
  }
  function closePeek() { const box = $('#df-peek'); if (box) box.classList.add('hidden'); }
  function clozeClear() { run.fills = []; run.curBlank = 0; renderGame(); }
  function clozeRecall() {
    const p = prog(run.qid);
    p.lv = run.level; p.last = Date.now();
    if (run.level >= 5) { p.stars = Math.min(3, p.stars + 1); }
    else p.stars = Math.max(p.stars, Math.round(run.level / 5 * 3));
    S.stats.answered++;
    markCorrect(run.qid);
    save();
    backToNav();
  }
  function clozeForgot() { markWrong(run.qid); save(); backToNav(); }
  function clozeSubmit() {
    const q = Q_BY_ID.get(run.qid);
    const blanks = run.data.blanks;
    const p = prog(run.qid);
    S.stats.answered++;
    let allRight = true;
    const wrongIdx = [];
    for (let i = 0; i < blanks.length; i++) if (run.fills[i] !== blanks[i]) { allRight = false; wrongIdx.push(i); }
    if (allRight) {
      markCorrect(run.qid);
      p.lv = run.level; p.last = Date.now(); p.stars = Math.max(p.stars, Math.round(run.level / 5 * 3));
      save();
      window.__gamebox && window.__gamebox.showToast('✓ 全对！进入下一级');
      run.level = Math.min(5, run.level + 1);
      run.data = (run.level === 4 || run.level === 5) ? null : makeCloze(q, run.level);
      run.curBlank = 0; run.fills = [];
      renderGame();
    } else {
      markWrong(run.qid); save();
      // 标红错空 + 重试
      run.tries++;
      run.data.wrongIdx = wrongIdx;
      window.__gamebox && window.__gamebox.showToast('有空格没填对，已标红，再试一次');
      renderGame();
    }
  }

  /* ── 排序渲染/动作 ── */
  function renderOrder(body) {
    const q = Q_BY_ID.get(run.qid);
    body.innerHTML = '';
    body.appendChild(el('div', 'df-qpaper df-paper', ''));
    body.firstChild.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai" style="font-size:12px">把下面 ${q.points.length} 条要点按教材顺序排好</div>`;
    const slots = el('div', 'df-slot');
    slots.innerHTML = run.data.ordered.map((oi, i) => {
      const filled = run.orderPicks[i] != null;
      return `<div class="df-slotbox ${filled ? 'filled' : 'empty'} ${i === run.curBlank ? 'cur' : ''}" data-slot="${i}"><div class="n">${i + 1}</div><div class="txt">${filled ? q.points[run.orderPicks[i]] : '等待放入…'}</div></div>`;
    }).join('');
    body.appendChild(slots);
    body.appendChild(el('div', 'df-banklb', '被打乱的要点（点一条填入当前空位）'));
    const mixed = el('div', 'df-mixed');
    mixed.innerHTML = run.data.shuffled.map((oi) => {
      const used = run.orderPicks.includes(oi);
      return `<div class="df-mchip ${used ? 'used' : ''}" data-oi="${oi}">${q.points[oi]}</div>`;
    }).join('');
    body.appendChild(mixed);
    const submit = el('div', 'df-submit');
    submit.innerHTML = `<div class="s1" data-act="order-submit">合 成</div><div class="s2" data-act="order-reset">打乱重来</div>`;
    body.appendChild(submit);
  }
  function orderPick(oi) { if (run.orderPicks.includes(oi)) return; run.orderPicks.push(oi); if (run.orderPicks.length >= run.data.ordered.length) run.curBlank = 0; else run.curBlank = run.orderPicks.length; renderGame(); }
  function orderReset() { run.orderPicks = []; run.curBlank = 0; renderGame(); }
  function orderSubmit() {
    const q = Q_BY_ID.get(run.qid);
    S.stats.answered++;
    const right = run.orderPicks.join() === run.data.ordered.join();
    if (right) {
      markCorrect(run.qid);
      const p = prog(run.qid); p.stars = Math.min(3, p.stars + 1); p.last = Date.now(); p.lv = Math.max(p.lv, 1);
      save(); window.__gamebox && window.__gamebox.showToast('✓ 顺序正确，碎片 +1');
    } else { markWrong(run.qid); save(); window.__gamebox && window.__gamebox.showToast('✗ 顺序不对，再排一次'); }
    backToNav();
  }

  /* ── 快答渲染/动作 ── */
  function renderQuiz(body) {
    const q = Q_BY_ID.get(run.qid);
    body.innerHTML = '';
    const t = el('div', 'df-timer');
    t.innerHTML = `<div class="top"><span class="lb">⏱ 限时 ${CONFIG.quizSeconds}s</span><span class="v" id="dfg-timer">${CONFIG.quizSeconds}</span></div><div class="df-bar"><i style="width:100%"></i></div>`;
    body.appendChild(t);
    body.appendChild(el('div', 'df-qpaper df-paper', ''));
    body.querySelector('.df-qpaper').innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai" style="font-size:12px;color:#8a7a5c">选出正确表述</div>`;
    const opts = el('div', 'df-opts');
    opts.innerHTML = run.data.options.map((o, i) => `<div class="df-opt" data-opt="${i}"><div class="ab">${'ABCD'[i]}</div>${o.text}</div>`).join('');
    body.appendChild(opts);
    if (!run.quizDone) startQuizTimer();
  }
  let quizTimer = null;
  function startQuizTimer() {
    clearInterval(quizTimer);
    run.quizLeft = CONFIG.quizSeconds;
    quizTimer = setInterval(() => {
      run.quizLeft--;
      const t = $('#dfg-timer'); if (t) t.textContent = run.quizLeft;
      if (run.quizLeft <= 0) { clearInterval(quizTimer); quizAnswer(-1); }
    }, 1000);
  }
  function quizAnswer(opt) {
    if (run.quizDone) return;
    run.quizDone = true; clearInterval(quizTimer);
    const q = Q_BY_ID.get(run.qid);
    S.stats.answered++;
    const right = opt === run.data.answer;
    if (right) {
      markCorrect(run.qid);
      const p = prog(run.qid); p.stars = Math.min(3, p.stars + 1); p.lv = Math.max(p.lv, 1); p.last = Date.now();
    } else { markWrong(run.qid); }
    save();
    const opts = $('#dfg-body').querySelectorAll('.df-opt');
    opts[run.data.answer].classList.add('right');
    if (!right && opt >= 0) opts[opt].classList.add('wrong');
    window.__gamebox && window.__gamebox.showToast(right ? '✓ 答对！' : (opt < 0 ? '⏱ 超时' : '✗ 答错'));
    setTimeout(backToNav, 900);
  }

  /* ── 配对渲染/动作 ── */
  function renderPair(body) {
    body.innerHTML = '';
    body.appendChild(el('div', 'df-banklb', '先点名句，再点对应的考点'));
    const wrap = el('div', 'df-pair');
    wrap.innerHTML = run.data.left.map((l, i) => {
      const r = run.data.right[i];
      return `<div class="df-pair-row"><div class="df-pair-item ${selCls('L', l.id)} ${matchedCls(l.id)}" data-pair="L" data-id="${l.id}">${l.text}</div><div class="df-pair-item ${selCls('R', r.id)} ${matchedCls(r.id)}" data-pair="R" data-id="${r.id}">${r.text}</div></div>`;
    }).join('');
    body.appendChild(wrap);
  }
  function selCls(side, id) { return run.pairSel && run.pairSel.side === side && run.pairSel.id === id ? 'sel' : ''; }
  function matchedCls(id) { return run.pairMatched.has(id) ? 'matched' : ''; }
  function pairClick(side, id) {
    if (run.pairMatched.has(id)) return;
    if (!run.pairSel) { run.pairSel = { side, id }; renderGame(); return; }
    if (run.pairSel.side === side) { run.pairSel = null; renderGame(); return; }
    // 尝试配对：L.id 与 R.id 相等即正确
    if (run.pairSel.id === id) {
      run.pairMatched.add(id); S.stats.answered++; S.stats.correct++; run.pairSel = null;
      if (run.pairMatched.size >= run.data.pairs) { save(); window.__gamebox && window.__gamebox.showToast('✓ 全部配对完成'); setTimeout(backToNav, 700); }
    } else {
      S.stats.answered++; run.pairSel = null;
      window.__gamebox && window.__gamebox.showToast('✗ 配错了，再试试');
    }
    renderGame();
  }

  /* ── Boss 渲染/动作 ── */
  function renderBoss(body) {
    const cur = run.boss[run.bossIdx];
    body.innerHTML = '';
    const hud = el('div', 'df-hud');
    hud.innerHTML = `<div class="cell"><div class="lb">第几题</div><div class="v">${run.bossIdx + 1}/${CONFIG.bossQuestions}</div></div><div class="cell"><div class="lb">已答对</div><div class="v">${run.bossCorrect}</div></div><div class="cell" style="flex:1"><div class="lb">Boss 血条</div><div class="df-bar"><i style="width:${(run.bossCorrect / CONFIG.bossQuestions) * 100}%"></i></div></div>`;
    body.appendChild(hud);
    const q = Q_BY_ID.get(cur.qid);
    const paper = el('div', 'df-qpaper df-paper');
    if (cur.type === 'cloze') {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai">${clozeSegHtml(cur.data.segments, cur.fills, cur.curBlank)}</div>`;
      body.appendChild(paper);
      body.appendChild(el('div', 'df-banklb', '点词填空（再点空位可切换）'));
      const bank = el('div', 'df-bank');
      bank.innerHTML = cur.data.bank.map((w, i) => `<div class="df-wchip ${cur.fills.includes(w) ? 'used' : ''}" data-boss-wi="${i}">${w}</div>`).join('');
      body.appendChild(bank);
    } else if (cur.type === 'order') {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai" style="font-size:12px">把 ${q.points.length} 条要点按顺序排好</div>`;
      body.appendChild(paper);
      const slots = el('div', 'df-slot');
      slots.innerHTML = cur.data.ordered.map((_, i) => `<div class="df-slotbox ${cur.picks[i] != null ? 'filled' : 'empty'} ${i === cur.curBlank ? 'cur' : ''}" data-boss-slot="${i}"><div class="n">${i + 1}</div><div class="txt">${cur.picks[i] != null ? q.points[cur.picks[i]] : '等待放入…'}</div></div>`).join('');
      body.appendChild(slots);
      const mixed = el('div', 'df-mixed');
      mixed.innerHTML = cur.data.shuffled.map((oi) => `<div class="df-mchip ${cur.picks.includes(oi) ? 'used' : ''}" data-boss-oi="${oi}">${q.points[oi]}</div>`).join('');
      body.appendChild(mixed);
    } else {
      paper.innerHTML = `<div class="qt kai">${q.key ? '✔' : ''} ${q.no}. ${q.title}</div><div class="qa kai" style="font-size:12px;color:#8a7a5c">选出正确表述</div>`;
      body.appendChild(paper);
      const opts = el('div', 'df-opts');
      opts.innerHTML = cur.data.options.map((o, i) => `<div class="df-opt" data-boss-opt="${i}"><div class="ab">${'ABCD'[i]}</div>${o.text}</div>`).join('');
      body.appendChild(opts);
    }
    const submit = el('div', 'df-submit');
    if (cur.done) submit.innerHTML = `<div class="s1" data-act="boss-next">下一题</div>`;
    else if (cur.type === 'quiz') submit.innerHTML = `<div class="s2">点选项作答</div>`;
    else submit.innerHTML = `<div class="s1" data-act="boss-submit">提交</div>`;
    body.appendChild(submit);
  }
  // Boss 挖空/排序题的空位渲染（复用主挖空的分段结构，空位用 data-boss-blank）
  function clozeSegHtml(segments, fills, curBlank) {
    let bi = 0;
    return segments.map((toks) => {
      const s = toks.map((t) => {
        if (!t.blank) return t.t;
        const idx = bi++;
        const filled = fills[idx] != null;
        return `<span class="df-blank ${filled ? 'filled' : ''} ${idx === curBlank ? 'cur' : ''}" data-boss-blank="${idx}">${filled ? fills[idx] : '？'}</span>`;
      }).join('');
      return `<span class="pt">${s}</span>`;
    }).join('');
  }
  function bossAnswer(opt) {
    const cur = run.boss[run.bossIdx];
    if (!cur || cur.done) return;
    cur.done = true;
    cur.right = opt === cur.data.answer;
    if (cur.right) run.bossCorrect++;
    S.stats.answered++;
    if (cur.right) S.stats.correct++;
    renderGame();
  }
  function bossSubmit() {
    const cur = run.boss[run.bossIdx];
    if (!cur || cur.done) return;
    if (cur.type === 'cloze') cur.right = cur.fills.length === cur.data.blanks.length && cur.data.blanks.every((b, i) => cur.fills[i] === b);
    else if (cur.type === 'order') cur.right = cur.picks.length === cur.data.ordered.length && cur.picks.join() === cur.data.ordered.join();
    cur.done = true;
    if (cur.right) run.bossCorrect++;
    S.stats.answered++;
    if (cur.right) S.stats.correct++;
    renderGame();
  }
  function bossNext() {
    run.bossIdx++;
    if (run.bossIdx >= CONFIG.bossQuestions) {
      const stars = run.bossCorrect === CONFIG.bossQuestions ? 3 : run.bossCorrect >= Math.ceil(CONFIG.bossQuestions / 2) ? 2 : 1;
      const lessonId = run.bossLessonId;
      if (!S.boss[lessonId]) S.boss[lessonId] = { cleared: false, stars: 0, bestMs: 0 };
      const b = S.boss[lessonId];
      if (!b.cleared) { b.cleared = true; b.stars = stars; S.stats.bosses++; const coins = CONFIG.bossCoins[stars - 1]; if (window.Coins && window.Coins.earn) window.Coins.earn(coins, 'daofa-boss'); window.__gamebox && window.__gamebox.showToast(`🐲 Boss 通关 ${'★'.repeat(stars)} +${coins} 金币`); }
      else { b.stars = Math.max(b.stars, stars); window.__gamebox && window.__gamebox.showToast(`🐲 Boss 完成 ${'★'.repeat(stars)}`); }
      save();
      backToNav();
      return;
    }
    renderGame();
  }

  function backToNav() { clearInterval(quizTimer); window.__gamebox && window.__gamebox.showView('daofa'); renderNav(); }

  /* ── 事件委托 ── */
  function bindEvents() {
    const menu = $('#df-body');
    if (menu) menu.addEventListener('click', (e) => {
      const t = e.target.closest('[data-go]');
      if (!t) return;
      const go = t.dataset.go;
      if (go === 'map') { nav.mode = 'map'; renderNav(); }
      else if (go === 'review') { nav.mode = 'review'; renderNav(); }
      else if (go === 'lesson') { nav.lessonId = t.dataset.id; nav.mode = 'lesson'; renderNav(); }
      else if (go === 'section') { nav.sectionId = t.dataset.id; nav.mode = 'section'; renderNav(); }
      else if (go === 'q') { enterCloze(t.dataset.id); }
      else if (go === 'pair') { enterPair(); }
      else if (go === 'boss') { enterBoss(t.dataset.id || nav.lessonId); }
    });
    const game = $('#dfg-body');
    if (game) game.addEventListener('click', (e) => {
      const w = e.target.closest('[data-wi]');
      if (w) { const wi = Number(w.dataset.wi); if (run.fills[run.curBlank] == null) { run.fills[run.curBlank] = run.data.bank[wi]; run.curBlank++; renderGame(); } return; }
      const b = e.target.closest('[data-blank]');
      if (b) { run.curBlank = Number(b.dataset.blank); renderGame(); return; }
      const slot = e.target.closest('[data-slot]');
      if (slot) { run.curBlank = Number(slot.dataset.slot); renderGame(); return; }
      const mc = e.target.closest('[data-oi]');
      if (mc) { orderPick(Number(mc.dataset.oi)); return; }
      const opt = e.target.closest('[data-opt]');
      if (opt) { quizAnswer(Number(opt.dataset.opt)); return; }
      const pi = e.target.closest('[data-pair]');
      if (pi) { pairClick(pi.dataset.pair, pi.dataset.id); return; }
      const bw = e.target.closest('[data-boss-wi]');
      if (bw) { const cur = run.boss[run.bossIdx]; const wi = Number(bw.dataset.bossWi); if (cur && cur.type === 'cloze' && !cur.done && cur.fills[cur.curBlank] == null) { cur.fills[cur.curBlank] = cur.data.bank[wi]; cur.curBlank++; renderGame(); } return; }
      const bb = e.target.closest('[data-boss-blank]');
      if (bb) { const cur = run.boss[run.bossIdx]; if (cur && cur.type === 'cloze') { cur.curBlank = Number(bb.dataset.bossBlank); renderGame(); } return; }
      const bsl = e.target.closest('[data-boss-slot]');
      if (bsl) { const cur = run.boss[run.bossIdx]; if (cur && cur.type === 'order') { cur.curBlank = Number(bsl.dataset.bossSlot); renderGame(); } return; }
      const bm = e.target.closest('[data-boss-oi]');
      if (bm) { const cur = run.boss[run.bossIdx]; const oi = Number(bm.dataset.bossOi); if (cur && cur.type === 'order' && !cur.done && !cur.picks.includes(oi)) { cur.picks.push(oi); cur.curBlank = cur.picks.length; renderGame(); } return; }
      const bo = e.target.closest('[data-boss-opt]');
      if (bo) { bossAnswer(Number(bo.dataset.bossOpt)); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'cloze-start') clozeStart();
        else if (a === 'cloze-peek') clozePeek();
        else if (a === 'cloze-clear') clozeClear();
        else if (a === 'cloze-recall') clozeRecall();
        else if (a === 'cloze-forgot') clozeForgot();
        else if (a === 'cloze-submit') clozeSubmit();
        else if (a === 'order-submit') orderSubmit();
        else if (a === 'order-reset') orderReset();
        else if (a === 'boss-submit') bossSubmit();
        else if (a === 'boss-next') bossNext();
      }
    });
    const back = $('#df-back');
    if (back) back.addEventListener('click', () => {
      if (nav.mode !== 'menu') { nav.mode = (nav.mode === 'map' || nav.mode === 'review') ? 'menu' : (nav.mode === 'lesson' ? 'map' : 'lesson'); renderNav(); }
      else window.__gamebox.showView('hub');
    });
    const gback = $('#dfg-back');
    if (gback) gback.addEventListener('click', () => { clearInterval(quizTimer); window.__gamebox.showView('daofa'); renderNav(); });
    const peek = $('#df-peek');
    if (peek) peek.addEventListener('click', (e) => {
      if (e.target === peek || e.target.closest('.df-peek-close')) closePeek();
    });
  }

  /* ── 初始化（由 app.js 在 TBStorage 就绪后调用，保证 load 能读到 IndexedDB 存档） ── */
  function init() { load(); bindEvents(); }

  /* ── 对外接口 ── */
  window.GameDaofa = {
    init,
    render: renderNav,
    get state() { return S; },
    get config() { return CONFIG; },
  };

  /* ── 测试接口（verify 用） ── */
  window.__daofa = {
    get state() { return S; },
    snapshot: () => ({
      nav: { ...nav },
      runType: run.type, qid: run.qid, level: run.level,
      fragments: fragmentCount(),
      wrong: S.wrong.length,
      bossCleared: Object.values(S.boss).filter((b) => b.cleared).length,
      stats: { ...S.stats },
      totalQuestions: QS.length,
      totalQuotes: QUOTES.length,
    }),
    startCloze(qid, level) { enterCloze(qid); if (level != null) { run.level = level; run.data = (level >= 2 && level <= 3) ? makeCloze(Q_BY_ID.get(qid), level) : null; run.curBlank = 0; run.fills = []; renderGame(); } return run.data; },
    startBoss(lessonId) { enterBoss(lessonId); return run.boss; },
    cloze(qid, level) { return makeCloze(Q_BY_ID.get(qid), level); },
    order(qid) { return makeOrder(Q_BY_ID.get(qid)); },
    quiz(qid) { return makeQuiz(Q_BY_ID.get(qid)); },
    pair() { return makePair(); },
    boss(lessonId) { return makeBoss(lessonId); },
    answerCorrect() {
      if (run.type === 'cloze') {
        if (run.level === 1) { clozeStart(); return true; }
        if (run.level === 4 || run.level === 5) { clozeRecall(); return true; }
        run.fills = run.data.blanks.slice(); clozeSubmit(); return true;
      }
      if (run.type === 'quiz') { quizAnswer(run.data.answer); return true; }
      if (run.type === 'order') { run.orderPicks = run.data.ordered.slice(); orderSubmit(); return true; }
      if (run.type === 'boss') {
        const cur = run.boss[run.bossIdx];
        if (cur.type === 'quiz') { bossAnswer(cur.data.answer); bossNext(); return true; }
        if (cur.type === 'cloze') { cur.fills = cur.data.blanks.slice(); bossSubmit(); bossNext(); return true; }
        if (cur.type === 'order') { cur.picks = cur.data.ordered.slice(); bossSubmit(); bossNext(); return true; }
        return false;
      }
      return false;
    },
    answerWrong() {
      if (run.type === 'cloze') {
        if (run.level === 1) return false;
        if (run.level === 4 || run.level === 5) { clozeForgot(); return true; }
        run.fills = run.data.blanks.slice(); if (run.fills.length) run.fills[0] = '__wrong__'; clozeSubmit(); return true;
      }
      if (run.type === 'quiz') { quizAnswer(run.data.answer === 0 ? 1 : 0); return true; }
      if (run.type === 'order') { run.orderPicks = run.data.ordered.slice(); [run.orderPicks[0], run.orderPicks[1]] = [run.orderPicks[1], run.orderPicks[0]]; orderSubmit(); return true; }
      if (run.type === 'boss') {
        const cur = run.boss[run.bossIdx];
        if (cur.type === 'quiz') { bossAnswer(cur.data.answer === 0 ? 1 : 0); bossNext(); return true; }
        if (cur.type === 'cloze') { cur.fills = cur.data.blanks.slice(); if (cur.fills.length) cur.fills[0] = '__wrong__'; bossSubmit(); bossNext(); return true; }
        if (cur.type === 'order') { cur.picks = cur.data.ordered.slice(); [cur.picks[0], cur.picks[1]] = [cur.picks[1], cur.picks[0]]; bossSubmit(); bossNext(); return true; }
        return false;
      }
      return false;
    },
    /** 四种题型自检 */
    types() {
      const q = QS[0];
      const cloze = makeCloze(q, 3);
      const order = makeOrder(QS.find((x) => x.points.length >= 2));
      const quiz = makeQuiz(q);
      const pair = makePair();
      return [
        { type: 'cloze', ok: cloze.segments.length > 0 && cloze.blanks.length > 0 && cloze.bank.length > cloze.blanks.length },
        { type: 'order', ok: order.ordered.length >= 2 && order.shuffled.length === order.ordered.length },
        { type: 'quiz', ok: quiz.options.length === 4 && quiz.answer >= 0 && quiz.options[quiz.answer].right === true },
        { type: 'pair', ok: pair.left.length === 4 && pair.right.length === 4 },
      ];
    },
    /** 干扰项审计：快答题的正确项唯一、选项去重 */
    distractorAudit(n) {
      let bad = 0; const badList = [];
      for (let k = 0; k < (n || 50); k++) {
        const q = QS[Math.floor(Math.random() * QS.length)];
        const quiz = makeQuiz(q);
        const texts = quiz.options.map((o) => o.text);
        const right = quiz.options.filter((o) => o.right).length;
        if (right !== 1) { bad++; badList.push({ q: q.title, why: '正确项 != 1' }); }
        else if (new Set(texts).size !== 4) { bad++; badList.push({ q: q.title, why: '选项重复' }); }
      }
      return { samples: n || 50, bad, badList: badList.slice(0, 5) };
    },
    reset() {
      S = defaultState(); save();
    },
  };
})();
