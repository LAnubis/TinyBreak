/**
 * 学好数学 · 游戏模块（引擎 + 限时闯关 + 题型训练）
 * ═══════════════════════════════════════════════════════════════
 * 规格：docs/学好数学-立项与设计.md（2026-12-09 用户拍板定稿）
 *  · 模式一 限时闯关：2M 黑数两两配对消 M 蓝数 · 跨关时间池 +30s · 无尽冲关
 *  · 模式二 题型训练：十类题型每组 10 题（生成器见 math-types.js）
 *  · 除法 strict：整除才可用（2÷3 除不尽）；GROUNDED 先造答案再出题
 *  · 撤销免费（时间不回退）；提示 3 金币；重排 5 金币
 *  · 视觉：V4 黑板粉笔风（math.css）
 * URL 调试参数：?seed=42 固定出题；?fast=1 动画加速
 * 测试接口：window.__math（盲玩验收不允许调用）
 */
(function () {
  'use strict';

  /* ═══════ 配置（调参只改这里） ═══════ */
  const CONFIG = {
    storageKey: 'g-math:v1',
    timeBonusMs: 30000,        // 每关补时（跨关累计）
    scorePerHit: 50,           // 每消除一个蓝数：50 × 关卡
    scorePerLevel: 200,        // 每过一关：200 × 关卡 + 剩余秒 × 5
    scoreMistakePenalty: 10,   // 未命中罚分（下限 0）
    maxTarget: 200,
    startPool: [2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7, 1, 8, 9],
    lateExtra: [11, 13, 14],
    lateFromLevel: 10,
    hintPrice: 3,
    reshufflePrice: 5,
    trainSetSize: 10,
    anim: 1,
  };
  const params = new URLSearchParams(location.search);
  const SEED_PARAM = params.has('seed') ? (Number(params.get('seed')) >>> 0) : null;
  if (params.get('fast') === '1') CONFIG.anim = 0.15;

  /* ═══════ 确定性随机（mulberry32） ═══════ */
  function makeRng(seed) {
    let s = seed >>> 0;
    return {
      get state() { return s >>> 0; },
      next() {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
    };
  }
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ═══════ 二元运算（strict：整除才可用） ═══════ */
  function opResults(a, b) {
    return [
      { op: '+', value: a + b },
      { op: '-', value: a - b },
      { op: '*', value: a * b },
      { op: '/', value: (b !== 0 && a % b === 0) ? a / b : null },
    ];
  }
  function resultOf(a, b, op) {
    const r = opResults(a, b).find((x) => x.op === op);
    return r ? r.value : null;
  }
  const OPS = ['+', '-', '*', '/'];
  const OPSYM = { '+': '+', '-': '−', '*': '×', '/': '÷' };

  function pairsForLevel(level) { return Math.min(2 + Math.floor((level - 1) / 3), 8); }
  function poolFor(stage) {
    return stage >= 2 ? CONFIG.startPool.concat(CONFIG.lateExtra) : CONFIG.startPool.slice();
  }

  /* ═══════ GROUNDED 生成器：先造答案再出题 ═══════ */
  function genLevel({ pairs, pool, maxTarget }, rng) {
    const blacks = [];
    for (let i = 0; i < 2 * pairs; i++) {
      blacks.push({ id: 'b' + i, value: pool[Math.floor(rng.next() * pool.length)] });
    }
    const order = shuffle(blacks.map((_, i) => i), rng);
    const blues = [], solution = [];
    for (let k = 0; k < pairs; k++) {
      const a = blacks[order[2 * k]], b = blacks[order[2 * k + 1]];
      let rs = opResults(a.value, b.value).filter((r) => r.value !== null && r.value >= 0 && r.value <= maxTarget);
      if (!rs.length) rs = opResults(a.value, b.value).filter((r) => r.value !== null);
      const pickR = rs[Math.floor(rng.next() * rs.length)];
      const target = { id: 't' + k, value: pickR.value };
      blues.push(target);
      solution.push({ aId: a.id, bId: b.id, op: pickR.op, targetId: target.id, result: pickR.value });
    }
    return { pairs, blacks: shuffle(blacks, rng), blues, solution };
  }
  /** 生成期不变量：解覆盖全部黑数/蓝数且每步结果正确 */
  function verifyLevel(lv) {
    if (!lv || !lv.solution || lv.solution.length !== lv.pairs) return { ok: false, reason: 'SOLUTION_LENGTH' };
    const usedA = {}, usedT = {};
    for (let i = 0; i < lv.solution.length; i++) {
      const s = lv.solution[i];
      const a = lv.blacks.find((b) => b.id === s.aId), b = lv.blacks.find((x) => x.id === s.bId);
      const t = lv.blues.find((x) => x.id === s.targetId);
      if (!a || !b || !t) return { ok: false, reason: 'MISSING_REFERENCE', at: i };
      if (a.id === b.id || usedA[a.id] || usedA[b.id] || usedT[t.id]) return { ok: false, reason: 'DUPLICATE_USE', at: i };
      usedA[a.id] = usedA[b.id] = usedT[t.id] = true;
      if (resultOf(a.value, b.value, s.op) !== t.value) return { ok: false, reason: 'VALUE_MISMATCH', at: i };
    }
    if (Object.keys(usedA).length !== lv.blacks.length) return { ok: false, reason: 'UNCOVERED_BLACKS' };
    if (Object.keys(usedT).length !== lv.blues.length) return { ok: false, reason: 'UNCOVERED_BLUES' };
    return { ok: true, reason: 'OK' };
  }

  /* ── 完美配对求解器（可解性校验 / 提示） ── */
  function searchSolution(blackArr, blueArr, cap) {
    // blackArr: [{id,value}]  blueArr: [{id,value}] → 解的走法数组（null = 无解）
    const memo = new Map();
    function rec(bk, bl) {
      if (!bl.length) return [];
      const key = bk.map((x) => x.id).sort().join(',') + '|' + bl.map((x) => x.id).sort().join(',');
      if (memo.has(key)) return memo.get(key);
      for (let i = 0; i < bk.length; i++) {
        for (let j = i + 1; j < bk.length; j++) {
          for (const [A, B] of [[bk[i], bk[j]], [bk[j], bk[i]]]) {
            for (const r of opResults(A.value, B.value)) {
              if (r.value === null) continue;
              for (const t of bl) {
                if (t.value !== r.value) continue;
                const restBk = bk.filter((x) => x !== A && x !== B);
                const restBl = bl.filter((x) => x !== t);
                const sub = rec(restBk, restBl);
                if (sub) {
                  const sol = [{ aId: A.id, bId: B.id, op: r.op, targetId: t.id }, ...sub];
                  memo.set(key, sol);
                  return sol;
                }
              }
            }
          }
        }
      }
      memo.set(key, null);
      return null;
    }
    return rec(blackArr.slice(), blueArr.slice());
  }
  function countSolutions(blackArr, blueArr, cap) {
    // 计数版（cap 提前截断）；用于可解性确认
    let count = 0;
    const seen = new Set();
    function rec(bk, bl) {
      if (count >= (cap || Infinity)) return;
      if (!bl.length) { count++; return; }
      const key = bk.map((x) => x.value).sort((a, b) => a - b).join(',') + '|' + bl.map((x) => x.value).sort((a, b) => a - b).join(',');
      if (seen.has(key)) return;
      seen.add(key);
      for (let i = 0; i < bk.length; i++) {
        for (let j = i + 1; j < bk.length; j++) {
          for (const [A, B] of [[bk[i], bk[j]], [bk[j], bk[i]]]) {
            for (const r of opResults(A.value, B.value)) {
              if (r.value === null) continue;
              for (const t of bl) {
                if (t.value !== r.value) continue;
                rec(bk.filter((x) => x !== A && x !== B), bl.filter((x) => x !== t));
                if (count >= (cap || Infinity)) return;
              }
            }
          }
        }
      }
    }
    rec(blackArr.slice(), blueArr.slice());
    return count;
  }

  /* ═══════ 单局状态机（限时闯关） ═══════ */
  let run = null;
  let regen = 0;

  function newRun() {
    return {
      phase: 'PLAYING', level: 1, timePoolMs: CONFIG.timeBonusMs,
      score: 0, mistakes: 0, hits: 0, maxLevel: 1,
      levelData: genLevelFor(1, 0), used: new Set(), cleared: new Set(),
      history: [], startedAt: Date.now(),
    };
  }
  function genLevelFor(level, regenCount) {
    const rng = makeRng((SEED_PARAM ?? (Date.now() & 0xffffffff)) ^ Math.imul(level, 0x9E3779B1) ^ Math.imul(regenCount + 1, 0x85EBCA6B));
    return genLevel({
      pairs: pairsForLevel(level),
      pool: poolFor(level >= CONFIG.lateFromLevel ? 2 : 1),
      maxTarget: CONFIG.maxTarget,
    }, rng);
  }
  function remaining(lv, used, cleared) {
    return {
      blacks: lv.blacks.filter((b) => !used.has(b.id)),
      blues: lv.blues.filter((b) => !cleared.has(b.id)),
    };
  }
  function snapshotRun() {
    return { used: [...run.used], cleared: [...run.cleared], score: run.score, mistakes: run.mistakes, hits: run.hits };
  }
  function applyMove(aId, bId, op) {
    if (!run || run.phase !== 'PLAYING') return { ok: false, reason: 'PHASE' };
    const lv = run.levelData;
    const a = lv.blacks.find((b) => b.id === aId), b = lv.blacks.find((x) => x.id === bId);
    if (!a || !b || aId === bId || run.used.has(aId) || run.used.has(bId)) return { ok: false, reason: 'BAD_TILE' };
    const r = resultOf(a.value, b.value, op);
    const expr = `${a.value}${OPSYM[op] || op}${b.value}`;
    if (r === null) {
      run.mistakes += 1;
      run.score = Math.max(0, run.score - CONFIG.scoreMistakePenalty);
      persistRun();
      return { ok: true, matched: false, expr, result: null, reason: op === '/' ? 'DIV_INVALID' : 'NO_MATCH' };
    }
    const target = lv.blues.find((t) => !run.cleared.has(t.id) && t.value === r);
    if (!target) {
      run.mistakes += 1;
      run.score = Math.max(0, run.score - CONFIG.scoreMistakePenalty);
      persistRun();
      return { ok: true, matched: false, expr, result: r, reason: 'NO_MATCH' };
    }
    run.history.push(snapshotRun());
    run.used.add(aId); run.used.add(bId); run.cleared.add(target.id);
    run.hits += 1;
    run.score += CONFIG.scorePerHit * run.level;
    let levelClear = false;
    if (run.cleared.size === lv.blues.length) {
      run.score += CONFIG.scorePerLevel * run.level + Math.floor(run.timePoolMs / 1000) * 5;
      run.level += 1;
      run.maxLevel = Math.max(run.maxLevel, run.level);
      run.timePoolMs += CONFIG.timeBonusMs;
      run.levelData = genLevelFor(run.level, 0);
      run.used = new Set(); run.cleared = new Set();
      run.history = [];
      levelClear = true;
    }
    persistRun();
    return { ok: true, matched: true, expr, result: r, targetId: target.id, levelClear, newLevel: run.level };
  }
  function undoMove() {
    if (!run || run.phase !== 'PLAYING' || !run.history.length) return { ok: false };
    const s = run.history.pop();
    run.used = new Set(s.used); run.cleared = new Set(s.cleared);
    run.score = s.score; run.mistakes = s.mistakes; run.hits = s.hits;
    persistRun();
    return { ok: true };
  }
  function reshuffleLevel() {
    if (!run || run.phase !== 'PLAYING') return { ok: false };
    regen += 1;
    run.levelData = genLevelFor(run.level, regen);
    run.used = new Set(); run.cleared = new Set();
    run.history = [];
    persistRun();
    return { ok: true, level: run.levelData };
  }
  function hintMove() {
    if (!run || run.phase !== 'PLAYING') return null;
    const rem = remaining(run.levelData, run.used, run.cleared);
    return searchSolution(rem.blacks, rem.blues);
  }
  function tickRun(dtMs) {
    if (!run || run.phase !== 'PLAYING') return { gameOver: false };
    run.timePoolMs -= dtMs;
    if (run.timePoolMs <= 0) {
      run.timePoolMs = 0;
      run.phase = 'RESULT';
      return { gameOver: true };
    }
    return { gameOver: false };
  }

  /* ── 闯关存档 ── */
  function persistRun() {
    if (!run) return;
    try {
      window.TBStorage.set(CONFIG.storageKey + ':run', JSON.stringify({
        level: run.level, timePoolMs: run.timePoolMs, score: run.score, mistakes: run.mistakes,
        hits: run.hits, maxLevel: run.maxLevel, levelData: run.levelData,
        used: [...run.used], cleared: [...run.cleared], startedAt: run.startedAt,
      }));
    } catch (e) { /* 忽略 */ }
  }
  function restoreRun() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey + ':run');
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !s.levelData || !Array.isArray(s.levelData.blacks)) return false;
      run = {
        phase: 'PLAYING', level: s.level, timePoolMs: s.timePoolMs, score: s.score,
        mistakes: s.mistakes, hits: s.hits, maxLevel: s.maxLevel, levelData: s.levelData,
        used: new Set(s.used), cleared: new Set(s.cleared), history: [], startedAt: s.startedAt || Date.now(),
      };
      return true;
    } catch (e) { return false; }
  }
  function clearRun() {
    try { window.TBStorage.set(CONFIG.storageKey + ':run', null); } catch (e) { /* 忽略 */ }
    run = null;
  }

  /* ═══════ 纪录（TBStorage） ═══════ */
  let rec = { bestLevel: 0, bestScore: 0, matches: 0, sets: 0, perfectSets: 0, typeSets: {}, typeBest: {}, typeAcc: {}, endless: {} };
  function loadRec() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey + ':rec');
      if (raw) rec = Object.assign(rec, JSON.parse(raw));
    } catch (e) { /* 忽略 */ }
  }
  function saveRec() {
    try { window.TBStorage.set(CONFIG.storageKey + ':rec', JSON.stringify(rec)); } catch (e) { /* 忽略 */ }
  }

  /* ═══════ 通用 UI 工具 ═══════ */
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const fmtTime = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  let hooks = {};
  const toast = (msg) => hooks.onToast ? hooks.onToast(msg) : null;
  const snd = (name) => { try { window.TBAudio && window.TBAudio.play(name); } catch (e) { /* 忽略 */ } };

  /* ═══════ 限时闯关 UI ═══════ */
  let selA = null, selB = null;
  let hintTimer = null;

  function renderChallenge() {
    if (!run) return;
    const lv = run.levelData;
    $('mth-lv').textContent = run.level;
    $('mth-score').textContent = run.score.toLocaleString('en-US');
    $('mth-mistakes').textContent = run.mistakes;
    renderTime();
    // 蓝数目标
    const tw = $('mth-targets');
    tw.innerHTML = '';
    for (const t of lv.blues) {
      const done = run.cleared.has(t.id);
      const card = el('div', 'mth-tgt' + (done ? ' done' : '') + (hintTargetId === t.id ? ' hint' : ''));
      card.append(el('div', 'mth-tgt-v', String(t.value)), el('div', 'mth-tgt-st', done ? '✓ 已消除' : '待消除'));
      tw.appendChild(card);
    }
    // 黑数方块
    const bw = $('mth-tiles');
    bw.innerHTML = '';
    for (const b of lv.blacks) {
      const used = run.used.has(b.id);
      const cls = 'mth-tile' + (used ? ' used' : '') + (selA === b.id || selB === b.id ? ' sel' : '') + (hintTileIds.has(b.id) ? ' hint' : '');
      const card = el('button', cls, String(b.value));
      if (!used) card.addEventListener('click', () => onTileTap(b.id));
      bw.appendChild(card);
    }
  }
  function renderTime() {
    if (!run) return;
    const t = $('mth-time');
    t.textContent = fmtTime(run.timePoolMs);
    t.classList.toggle('low', run.timePoolMs < 10000);
    $('mth-timebar').style.width = Math.min(100, (run.timePoolMs / 90000) * 100) + '%';
    $('mth-timebar').classList.toggle('low', run.timePoolMs < 10000);
  }
  function feedback(ok, text) {
    const f = $('mth-feedback');
    f.className = 'mth-feedback ' + (ok ? 'hit' : 'miss');
    f.textContent = text;
    f.classList.remove('hidden');
  }
  let hintTargetId = null, hintTileIds = new Set();
  function onTileTap(id) {
    snd('tap');
    if (selA === id) { selA = null; renderChallenge(); return; }
    if (selB === id) { selB = null; renderChallenge(); return; }
    if (!selA) selA = id;
    else if (!selB) selB = id;
    else { selA = id; selB = null; }
    renderChallenge();
  }
  function onOpTap(op) {
    if (!run || run.phase !== 'PLAYING') return;
    if (!selA || !selB) { toast('先点两个黑数，再点运算符'); return; }
    const res = applyMove(selA, selB, op);
    selA = null; selB = null;
    if (!res.ok) return;
    if (!res.matched) {
      snd('error');
      feedback(false, res.reason === 'DIV_INVALID'
        ? `✗ ${res.expr} 除不尽（只允许整除）`
        : `✗ ${res.expr}${res.result != null ? '=' + res.result : ''} 不在目标中`);
    } else {
      snd('merge');
      feedback(true, `✓ ${res.expr}=${res.result} 命中！`);
      if (res.levelClear) {
        snd('win');
        feedback(true, `🎉 第 ${res.newLevel - 1} 关通过！时间池 +30 秒`);
      }
    }
    renderChallenge();
  }
  function doUndo() {
    if (undoMove()) { snd('move'); feedback(true, '↩ 已撤销上一步（时间不回退）'); renderChallenge(); }
  }
  function doHint() {
    const C = window.Coins;
    if (C && !C.spend(CONFIG.hintPrice, 'math-hint')) { toast(`金币不足，提示需要 ${CONFIG.hintPrice} 金币`); return; }
    const mv = hintMove();
    if (!mv || !mv.length) { toast('当前局面没有可行配对，试试重排'); return; }
    const m = mv[0];
    hintTileIds = new Set([m.aId, m.bId]);
    hintTargetId = m.targetId;
    renderChallenge();
    const a = run.levelData.blacks.find((b) => b.id === m.aId), b = run.levelData.blacks.find((x) => x.id === m.bId);
    feedback(true, `💡 试试：${a.value}${OPSYM[m.op]}${b.value} = ${resultOf(a.value, b.value, m.op)}`);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintTileIds = new Set(); hintTargetId = null; renderChallenge(); }, 3000);
  }
  function doReshuffle() {
    const C = window.Coins;
    if (C && !C.spend(CONFIG.reshufflePrice, 'math-shuffle')) { toast(`金币不足，重排需要 ${CONFIG.reshufflePrice} 金币`); return; }
    reshuffleLevel();
    selA = null; selB = null;
    snd('shuffle');
    feedback(true, '🔀 本关已重排（必可解）');
    renderChallenge();
  }

  function settleChallenge() {
    if (!run) return;
    const summary = { maxLevel: run.maxLevel, score: run.score, mistakes: run.mistakes, hits: run.hits };
    const isRecord = summary.score > rec.bestScore || summary.maxLevel > rec.bestLevel;
    rec.bestScore = Math.max(rec.bestScore, summary.score);
    rec.bestLevel = Math.max(rec.bestLevel, summary.maxLevel);
    rec.matches += summary.hits;
    saveRec();
    // 统计与成就（Coins 数据源）
    let newAch = [];
    const C = window.Coins;
    if (C) {
      const g = C.gameStats('math');
      g.bestLevel = Math.max(g.bestLevel | 0, summary.maxLevel);
      g.bestScore = Math.max(g.bestScore | 0, summary.score);
      g.matches = (g.matches | 0) + summary.hits;
      g.clears = (g.clears | 0) + 1;
      const res = C.claimGameFinish({ moves: summary.hits, score: summary.score, isRecord });
      coinsEarned = res.total | 0;
      C.recordGameEnd({ score: summary.score });
      newAch = C.commitStats();
    }
    // 弹层
    $('mth-ov-title').textContent = '⏱ 时间到！';
    $('mth-ov-sub').innerHTML =
      `到达第 <b>${summary.maxLevel}</b> 关 · 得分 <b>${summary.score.toLocaleString('en-US')}</b> · 错误 <b>${summary.mistakes}</b>` +
      (isRecord ? '<br>🏆 新纪录！' : '') + ` · 本局金币 +${coinsEarned}`;
    const act = $('mth-ov-actions');
    act.innerHTML = '';
    const again = el('button', 'mth-btn primary', '再来一局');
    again.addEventListener('click', () => startChallenge());
    const back = el('button', 'mth-btn', '回菜单');
    back.addEventListener('click', () => { clearRun(); go('math'); });
    act.append(again, back);
    $('mth-overlay').classList.remove('hidden');
    snd('win');
    clearRun();
    if (hooks.onGameEnd) hooks.onGameEnd({ game: 'math', ...summary, coinsEarned, isRecord });
    if (newAch && newAch.length && hooks.onAchievements) hooks.onAchievements(newAch);
    updateRecordsUI();
  }
  let coinsEarned = 0;

  function startChallenge() {
    clearRun();
    run = newRun();
    regen = 0;
    selA = null; selB = null;
    coinsEarned = 0;
    $('mth-overlay').classList.add('hidden');
    $('mth-feedback').classList.add('hidden');
    if (hooks.onGameStart) hooks.onGameStart();
    renderChallenge();
    persistRun();
    go('mathgame');
    snd('tap');
  }

  /* ── 计时器（后台不流逝） ── */
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = now - lastTick;
    lastTick = now;
    if (document.hidden) return;
    const view = $('view-mathgame');
    if (!view || view.classList.contains('hidden')) return;
    if (!run || run.phase !== 'PLAYING') return;
    const r = tickRun(Math.min(dt, 1000));
    renderTime();
    if (r.gameOver) settleChallenge();
  }, 200);

  /* ═══════ 题型训练 UI ═══════ */
  let train = null;   // {typeId, typeName, idx, score, streak, firstTry, wrongThisQ, q, rng}

  /** 题型选择宫格（2026-12-09 改版：外层四入口 → 本页按模式二选一）
   *  mode: 'set' = 题型训练（每组 10 题）；'endless' = 题型无尽训练（3 命制） */
  let typesMode = 'set';
  function renderTypesGrid(mode) {
    if (mode === 'set' || mode === 'endless') typesMode = mode;
    const grid = $('mth-types-grid');
    if (!grid) return;
    const endless = typesMode === 'endless';
    const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
    set('mth-types-title', endless ? '题型无尽训练' : '题型训练');
    set('mth-types-h1', endless ? '选一种题型开始无尽挑战' : '选一种数学思维开始训练');
    set('mth-types-h2', endless ? '3 命制' : '每组 10 题');
    set('mth-types-fine', endless
      ? '答错扣 1 命看讲解跳下一题 · 难度随题数递进（每 5 题一档） · 纪录最长连对 / 最多题数'
      : '同一题型一组 10 题由易到难 · 答错可重做本题');
    grid.innerHTML = '';
    const list = window.MathTypes.list;
    const v2From = list.findIndex((x) => x.id === 'schedule');
    for (const t of list) {
      if (t.id === 'pair') grid.appendChild(el('div', 'mth-grp', '基础十类 · v1'));
      if (t.id === 'schedule') grid.appendChild(el('div', 'mth-grp v2', '进阶十类 · v2'));
      const e = rec.endless[t.id];
      const st = endless
        ? (e ? `🏆 最长连对 ${e.bestStreak} · 单局最多 ${e.maxAnswered} 题` : '未挑战 · 3 命制')
        : (rec.typeBest[t.id] ? `🏆 最佳 ${rec.typeBest[t.id].toLocaleString('en-US')} · 正确率 ${Math.round((rec.typeAcc[t.id] || 0) * 100)}%` : '未开始');
      const card = el('div', 'mth-typecard' + (!endless && rec.typeSets[t.id] ? ' done' : '') + (v2From >= 0 && list.indexOf(t) >= v2From ? ' v2' : ''));
      card.dataset.type = t.id;
      card.append(
        el('div', 'mth-typecard-em', t.icon),
        el('div', 'mth-typecard-nm', t.name),
        el('div', 'mth-typecard-ds', t.desc),
        el('div', 'mth-typecard-bs', st),
      );
      card.addEventListener('click', () => (endless ? startEndless(t.id) : startTrain(t.id)));
      grid.appendChild(card);
    }
  }
  function startTrain(typeId) {
    const t = window.MathTypes.get(typeId);
    train = {
      typeId, typeName: t.name, idx: 0, score: 0, streak: 0,
      firstTry: 0, wrongThisQ: false, done: false,
      rng: makeRng((SEED_PARAM ?? (Date.now() & 0xffffffff)) ^ Math.imul(hashCode(typeId), 0x85EBCA6B)),
    };
    if (hooks.onGameStart) hooks.onGameStart();
    $('mth-qfeedback').classList.add('hidden');
    $('mth-overlay2').classList.add('hidden');
    $('mth-type-title').textContent = t.name;
    nextQuestion();
    go('mathtype');
    snd('tap');
  }
  function hashCode(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h >>> 0; }

  /* ═══════ 无尽模式（2026-12-09 拍板：3 命扣命跳题 / 配对练习 / 混合 20 类） ═══════ */
  function startEndless(typeId) {
    const t = typeId === 'mixed' ? null : window.MathTypes.get(typeId);
    train = {
      mode: 'endless', typeId, typeName: typeId === 'mixed' ? '混合无尽' : t.name + ' · 无尽',
      idx: 0, score: 0, streak: 0, bestStreak: 0, answered: 0, hearts: 3, done: false,
      wrongThisQ: false, lastType: null, pairState: null,
      rng: makeRng((SEED_PARAM ?? (Date.now() & 0xffffffff)) ^ Math.imul(hashCode('e-' + typeId), 0x85EBCA6B)),
    };
    if (hooks.onGameStart) hooks.onGameStart();
    $('mth-qfeedback').classList.add('hidden');
    $('mth-overlay2').classList.add('hidden');
    $('mth-type-title').textContent = typeId === 'mixed' ? '混合无尽' : t.name + ' · 无尽';
    nextQuestion();
    go('mathtype');
    snd('tap');
  }
  function pickMixedType() {
    const list = window.MathTypes.list;
    let t = list[0].id;
    for (let i = 0; i < 8; i++) {
      t = list[Math.floor(train.rng.next() * list.length)].id;
      if (t !== train.lastType) break;
    }
    return t;
  }
  /** 无尽答对（计分同训练组：100 + 连对加成，单题封顶 280） */
  function markEndlessCorrect() {
    train.streak += 1;
    train.bestStreak = Math.max(train.bestStreak, train.streak);
    train.answered += 1;
    train.score += Math.min(280, 100 + 20 * (train.streak - 1));
    updateTrainHud();
  }
  /** 无尽答错：扣 1 命清连对；命尽结算 */
  function endlessMiss() {
    train.hearts -= 1;
    train.streak = 0;
    updateTrainHud();
    if (train.hearts <= 0) settleEndless();
  }
  function settleEndless() {
    if (!train || train.done) return;
    train.done = true;
    const key = train.typeId;
    const prev = rec.endless[key] || { bestStreak: 0, maxAnswered: 0 };
    const isRecord = train.bestStreak > prev.bestStreak || train.answered > prev.maxAnswered;
    prev.bestStreak = Math.max(prev.bestStreak, train.bestStreak);
    prev.maxAnswered = Math.max(prev.maxAnswered, train.answered);
    rec.endless[key] = prev;
    saveRec();
    let coins = 0, newAch = [];
    const C = window.Coins;
    if (C) {
      const g = C.gameStats('math');
      g.endlessBestStreak = Math.max(g.endlessBestStreak | 0, train.bestStreak);
      if (key === 'mixed') g.endlessMixedMax = Math.max(g.endlessMixedMax | 0, train.answered);
      const res = C.claimGameFinish({ moves: train.answered, score: train.score, isRecord });
      coins = res.total | 0;
      C.recordGameEnd({ score: train.score });
      newAch = C.commitStats();
    }
    $('mth-ov2-title').textContent = '💔 命用完了';
    $('mth-ov2-sub').innerHTML =
      `${train.typeName} · 答题 <b>${train.answered}</b> · 最长连对 <b>${train.bestStreak}</b> · 得分 <b>${train.score.toLocaleString('en-US')}</b>` +
      (isRecord ? '<br>🏆 新纪录！' : '') + ` · 本次金币 +${coins}`;
    const act = $('mth-ov2-actions');
    act.innerHTML = '';
    const again = el('button', 'mth-btn primary', '再来一次');
    again.addEventListener('click', () => startEndless(train.typeId));
    const back = el('button', 'mth-btn', '回题型选择');
    back.addEventListener('click', () => { renderTypesGrid(); go('mathtypes'); });
    act.append(again, back);
    $('mth-overlay2').classList.remove('hidden');
    snd('win');
    if (hooks.onGameEnd) hooks.onGameEnd({ game: 'math', endlessType: train.typeId, answered: train.answered, bestStreak: train.bestStreak, score: train.score, coinsEarned: coins, isRecord });
    if (newAch && newAch.length && hooks.onAchievements) hooks.onAchievements(newAch);
    updateRecordsUI();
  }

  function nextQuestion() {
    if (train.mode === 'endless') {
      const tid = train.typeId === 'mixed' ? pickMixedType() : train.typeId;
      train.lastType = tid;
      train.qTypeId = tid;
      train.q = window.MathTypes.gen(tid, Math.min(9, Math.floor(train.answered / 5)), train.rng);
      train.wrongThisQ = false;
      train.pairState = null;
      renderQuestion();
      updateTrainHud();
      return;
    }
    train.q = window.MathTypes.gen(train.typeId, train.idx, train.rng);
    train.wrongThisQ = false;
    renderQuestion();
    updateTrainHud();
  }
  /** 题目判对后的统一入账（提交型与配对型共用） */
  function markSolved(explain) {
    train.streak += 1;
    const pts = Math.min(280, 100 + 20 * (train.streak - 1));
    train.score += pts;
    if (!train.wrongThisQ) train.firstTry += 1;
    snd('merge');
    qFeedback(true, `✓ 回答正确（+${pts} 分）${explain ? ' · ' + explain : ''}`);
    $('mth-qsubmit').classList.add('hidden');
    $('mth-qreset').classList.add('hidden');
    $('mth-qnext').classList.remove('hidden');
    $('mth-qnext').textContent = train.idx + 1 >= CONFIG.trainSetSize ? '完成本组' : '下一题';
    updateTrainHud();
  }
  function renderQuestion() {
    const root = $('mth-qroot');
    const sc = root && root.closest ? root.closest('.mth-scroll') : null;
    if (sc) sc.scrollTop = 0;   // 换题回顶（长题型如证明链可下滑阅读）
    const ctx = {
      endless: train.mode === 'endless',
      done: (ok, detail) => {
        if (train.mode === 'endless') { if (ok) nextQuestion(); return; }   // 配对无尽：清板自动下一题
        if (ok) markSolved(detail && detail.explain ? detail.explain : (train.q && train.q.explain) || '');
      },
      hit: () => { if (train.mode === 'endless') markEndlessCorrect(); },
      miss: () => { if (train.mode === 'endless') endlessMiss(); },
    };
    const extra = window.MathTypes.render(train.qTypeId || train.typeId, root, train.q, ctx);
    train.getAnswer = extra.getAnswer || null;
    const isPair = (train.qTypeId || train.typeId) === 'pair';
    $('mth-qsubmit').classList.toggle('hidden', isPair);
    $('mth-qreset').classList.toggle('hidden', isPair || train.mode === 'endless');
    $('mth-qnext').classList.add('hidden');
    $('mth-qfeedback').classList.add('hidden');
  }
  function updateTrainHud() {
    if (train.mode === 'endless') {
      const isMixed = train.typeId === 'mixed';
      const sub = isMixed && train.qTypeId ? ` · ${window.MathTypes.get(train.qTypeId).name}` : '';
      $('mth-qp-text').textContent = (isMixed ? '🔀 混合无尽' : '∞ 无尽') + sub;
      $('mth-qp-bar').style.width = ((train.answered % 5) / 5 * 100) + '%';
      $('mth-qp-stat').textContent = `${'❤'.repeat(Math.max(0, train.hearts))}${'♡'.repeat(Math.max(0, 3 - train.hearts))} 已答 ${train.answered} · 连对 ${train.streak} · 最长 ${train.bestStreak}`;
      return;
    }
    $('mth-qp-text').textContent = `第 ${train.idx + 1} / ${CONFIG.trainSetSize} 题`;
    $('mth-qp-bar').style.width = ((train.idx) / CONFIG.trainSetSize) * 100 + '%';
    $('mth-qp-stat').textContent = `得分 ${train.score} · 连对 ${train.streak}`;
  }
  function qFeedback(ok, text) {
    const f = $('mth-qfeedback');
    f.className = 'mth-feedback ' + (ok ? 'hit' : 'miss');
    f.textContent = text;
    f.classList.remove('hidden');
  }
  function submitQuestion() {
    if (!train || train.done) return;
    const ans = train.getAnswer ? train.getAnswer() : null;
    const res = window.MathTypes.check(train.qTypeId || train.typeId, train.q, ans);
    if (res.ok) {
      if (train.mode === 'endless') {
        markEndlessCorrect();
        snd('merge');
        qFeedback(true, `✓ ${res.reason}（+${Math.min(280, 100 + 20 * (train.streak - 1))} 分 · 连对 ${train.streak}）${res.explain ? ' · ' + res.explain : ''}`);
        $('mth-qsubmit').classList.add('hidden');
        $('mth-qreset').classList.add('hidden');
        $('mth-qnext').classList.remove('hidden');
        $('mth-qnext').textContent = '下一题';
        return;
      }
      markSolved(res.explain);
    } else {
      snd('error');
      if (train.mode === 'endless') {
        train.hearts -= 1;
        train.streak = 0;
        updateTrainHud();
        if (train.hearts <= 0) {
          qFeedback(false, `✗ ${res.reason}`);
          settleEndless();
          return;
        }
        qFeedback(false, `✗ ${res.reason}${res.explain ? ' · ' + res.explain : ''}（扣 1 命 · 剩 ${train.hearts} 命）`);
        $('mth-qsubmit').classList.add('hidden');
        $('mth-qreset').classList.add('hidden');
        $('mth-qnext').classList.remove('hidden');
        $('mth-qnext').textContent = '下一题';
        return;
      }
      train.streak = 0;
      train.wrongThisQ = true;
      qFeedback(false, `✗ ${res.reason}`);
      updateTrainHud();
    }
  }
  function advanceQuestion() {
    if (train.mode === 'endless') {
      if (train.hearts <= 0) settleEndless();
      else nextQuestion();
      return;
    }
    train.idx += 1;
    if (train.idx >= CONFIG.trainSetSize) settleTrain();
    else nextQuestion();
  }
  function resetQuestion() {
    renderQuestion();
  }
  function settleTrain() {
    train.done = true;
    const perfect = train.firstTry >= CONFIG.trainSetSize;
    if (perfect) train.score += 500;
    const acc = train.firstTry / CONFIG.trainSetSize;
    const isRecord = train.score > (rec.typeBest[train.typeId] || 0);
    rec.typeBest[train.typeId] = Math.max(rec.typeBest[train.typeId] || 0, train.score);
    rec.typeAcc[train.typeId] = Math.max(rec.typeAcc[train.typeId] || 0, acc);
    rec.typeSets[train.typeId] = (rec.typeSets[train.typeId] || 0) + 1;
    rec.sets += 1;
    if (perfect) rec.perfectSets += 1;
    saveRec();
    let coins = 0, newAch = [];
    const C = window.Coins;
    if (C) {
      const g = C.gameStats('math');
      g.typeSets = g.typeSets || {};
      g.typeSets[train.typeId] = (g.typeSets[train.typeId] | 0) + 1;
      g.sets = (g.sets | 0) + 1;
      if (perfect) g.perfectSets = (g.perfectSets | 0) + 1;
      g.bestTrainScore = Math.max(g.bestTrainScore | 0, train.score);
      const res = C.claimGameFinish({ moves: CONFIG.trainSetSize, score: train.score, isRecord });
      coins = res.total | 0;
      C.recordGameEnd({ score: train.score });
      newAch = C.commitStats();
    }
    $('mth-ov2-title').textContent = perfect ? '🎉 满分一组！' : '📝 一组完成';
    $('mth-ov2-sub').innerHTML =
      `${train.typeName} · 得分 <b>${train.score.toLocaleString('en-US')}</b> · 首答正确率 <b>${Math.round(acc * 100)}%</b>` +
      (perfect ? '<br>✨ 全对奖励 +500' : '') + (isRecord ? '<br>🏆 新纪录！' : '') + ` · 本组金币 +${coins}`;
    const act = $('mth-ov2-actions');
    act.innerHTML = '';
    const again = el('button', 'mth-btn primary', '再来一组');
    again.addEventListener('click', () => startTrain(train.typeId));
    const back = el('button', 'mth-btn', '回题型选择');
    back.addEventListener('click', () => { renderTypesGrid(); go('mathtypes'); });
    act.append(again, back);
    $('mth-overlay2').classList.remove('hidden');
    snd('win');
    if (hooks.onGameEnd) hooks.onGameEnd({ game: 'math', trainType: train.typeId, score: train.score, coinsEarned: coins, isRecord });
    if (newAch && newAch.length && hooks.onAchievements) hooks.onAchievements(newAch);
    updateRecordsUI();
  }

  /* ═══════ 配对消除题渲染器（训练/无尽共用；内核抽离供测试接口直驱） ═══════ */
  function pairCore(q, ps, aId, bId, op) {
    const A = q.level.blacks.find((x) => x.id === aId), B = q.level.blacks.find((x) => x.id === bId);
    if (!A || !B || aId === bId || ps.used.has(aId) || ps.used.has(bId)) return { ok: false, reason: 'BAD_TILE' };
    const r = resultOf(A.value, B.value, op);
    const expr = `${A.value}${OPSYM[op] || op}${B.value}`;
    if (r === null) return { ok: true, matched: false, expr, reason: 'DIV_INVALID' };
    const t = q.level.blues.find((x) => !ps.cleared.has(x.id) && x.value === r);
    if (!t) return { ok: true, matched: false, expr, result: r, reason: 'NO_MATCH' };
    ps.used.add(aId); ps.used.add(bId); ps.cleared.add(t.id);
    return { ok: true, matched: true, expr, result: r, complete: ps.cleared.size === q.level.blues.length };
  }
  function renderPairTrain(root, q, ctx) {
    const ps = (train && train.pairState && train.pairState.q === q)
      ? train.pairState : { q, used: new Set(), cleared: new Set() };
    if (train) train.pairState = ps;
    const wrap = el('div', 'mth-pairwrap');
    const tw = el('div', 'mth-targets');
    const bw = el('div', 'mth-tiles');
    const opsWrap = el('div', 'mth-ops');
    let aSel = null, bSel = null;
    const mk = () => {
      if (train) train._pairMk = mk;
      tw.innerHTML = ''; bw.innerHTML = '';
      for (const t of q.level.blues) {
        const done = ps.cleared.has(t.id);
        const card = el('div', 'mth-tgt' + (done ? ' done' : ''));
        card.append(el('div', 'mth-tgt-v', String(t.value)), el('div', 'mth-tgt-st', done ? '✓ 已消除' : '待消除'));
        tw.appendChild(card);
      }
      for (const b of q.level.blacks) {
        const isUsed = ps.used.has(b.id);
        const card = el('button', 'mth-tile' + (isUsed ? ' used' : '') + (aSel === b.id || bSel === b.id ? ' sel' : ''), String(b.value));
        if (!isUsed) card.addEventListener('click', () => {
          if (train && train.done) return;
          if (aSel === b.id) aSel = null;
          else if (bSel === b.id) bSel = null;
          else if (!aSel) aSel = b.id;
          else if (!bSel) bSel = b.id;
          else { aSel = b.id; bSel = null; }
          mk();
        });
        bw.appendChild(card);
      }
    };
    for (const op of OPS) {
      const b = el('button', 'mth-op', OPSYM[op]);
      b.addEventListener('click', () => {
        if (train && train.done) return;
        if (!aSel || !bSel) return;
        const res = pairCore(q, ps, aSel, bSel, op);
        if (!res.ok) return;
        aSel = null; bSel = null;
        if (!res.matched) {
          snd('error');
          const tail = res.reason === 'DIV_INVALID' ? ' 除不尽（只允许整除）' : `=${res.result} 不在目标中`;
          if (ctx.endless) {
            ctx.miss();
            if (train && train.done) return;
            qFeedback(false, `✗ ${res.expr}${tail}（扣 1 命 · 剩 ${train.hearts} 命）`);
          } else {
            train.wrongThisQ = true;
            qFeedback(false, `✗ ${res.expr}${tail}`);
          }
          mk();
          return;
        }
        snd('merge');
        if (ctx.endless) ctx.hit();
        mk();
        if (res.complete) {
          qFeedback(true, '✓ 全部消除！');
          ctx.done(true);
        }
      });
      opsWrap.appendChild(b);
    }
    mk();
    wrap.append(tw, bw, opsWrap);
    root.append(el('div', 'mth-qtext', `消除全部蓝色目标（${q.level.pairs} 对）：点两个黑数 → 点运算符`), wrap);
    return {};
  }

  /* ═══════ 记录/菜单渲染 ═══════ */
  function updateRecordsUI() {
    const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
    set('mth-rec-level', rec.bestLevel > 0 ? `第 ${rec.bestLevel} 关` : '—');
    set('mth-rec-score', rec.bestScore > 0 ? rec.bestScore.toLocaleString('en-US') : '—');
    const done = Object.keys(rec.typeSets).length;
    set('mth-rec-types', `${done} / ${window.MathTypes.list.length} 类`);
  }
  function renderMenu() {
    updateRecordsUI();
    const C = window.Coins;
    const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
    const wallet = C ? C.state.wallet.toLocaleString('en-US') : '0';
    set('mth-menu-coin', wallet);
    set('mth-types-coin', wallet);
    set('mth-game-coin', wallet);
    set('mth-type-coin', wallet);
    renderTypesGrid();
  }

  /* ═══════ 导航 ═══════ */
  function go(name) {
    if (window.__gamebox && window.__gamebox.showView) window.__gamebox.showView(name);
    if (name === 'math') renderMenu();
    if (name === 'mathtypes') renderTypesGrid();
  }

  /* ═══════ 对外接口 ═══════ */
  const GameMath = {
    CONFIG,
    init(h) {
      hooks = h || {};
      loadRec();
      restoreRun();
      if (window.MathTypes) window.MathTypes.setRenderer('pair', renderPairTrain);
      bindUI();
      renderMenu();
      window.__math.inited = true;   // 纪录已载入（verify 等此标记再断言持久化）
    },
    renderMenu,
    renderTypesGrid,
    startChallenge,
    startTrain,
    newRun: startChallenge,
    /** 进入游戏视图时若无进行中对局则自动开一局（首页卡片直达） */
    enterChallenge() {
      if (!run) startChallenge();
      else { $('mth-overlay').classList.add('hidden'); renderChallenge(); go('mathgame'); }
    },
    records: () => ({ ...rec }),
    snapshot() {
      return run ? {
        phase: run.phase, level: run.level, maxLevel: run.maxLevel, timePoolMs: run.timePoolMs,
        score: run.score, mistakes: run.mistakes, hits: run.hits,
        blacks: run.levelData.blacks.map((b) => ({ id: b.id, value: b.value, used: run.used.has(b.id) })),
        blues: run.levelData.blues.map((b) => ({ id: b.id, value: b.value, cleared: run.cleared.has(b.id) })),
        solvable: searchSolution(remaining(run.levelData, run.used, run.cleared).blacks, remaining(run.levelData, run.used, run.cleared).blues) != null,
      } : { phase: 'IDLE' };
    },
  };
  window.GameMath = GameMath;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__mathEngine = { makeRng, opResults, resultOf, genLevel, verifyLevel, countSolutions, searchSolution, poolFor, pairsForLevel };
  window.__math = {
    CONFIG,
    engine: window.__mathEngine,
    snapshot: () => GameMath.snapshot(),
    start: () => startChallenge(),
    move: (a, b, op) => { const r = applyMove(a, b, op); if (r.matched) renderChallenge(); return r; },
    undo: () => undoMove(),
    reshuffle: () => reshuffleLevel(),
    hint: () => hintMove(),
    setTimePool: (ms) => { if (run) { run.timePoolMs = ms; renderTime(); } },
    tick: (ms) => { const r = tickRun(ms); renderTime(); if (r.gameOver) settleChallenge(); return r; },
    settleNow: () => settleChallenge(),
    trainStart: (typeId) => startTrain(typeId),
    trainAnswer: (ans) => { if (train) { train.getAnswer = () => ans; return submitQuestion(); } },
    trainNext: () => advanceQuestion(),
    trainState: () => (train ? { typeId: train.typeId, idx: train.idx, score: train.score, streak: train.streak, firstTry: train.firstTry, done: train.done } : null),
    /* ── 无尽三件套（verify 用） ── */
    endlessStart: (typeId) => startEndless(typeId),
    endlessState: () => (train ? { mode: train.mode, typeId: train.typeId, qTypeId: train.qTypeId, answered: train.answered, streak: train.streak, bestStreak: train.bestStreak, hearts: train.hearts, score: train.score, done: train.done } : null),
    endlessQuestion: () => (train ? train.q : null),
    endlessAnswer: (ans) => { if (train) { train.getAnswer = () => ans; return submitQuestion(); } },
    endlessNext: () => advanceQuestion(),
    endlessPairMove: (a, b, op) => {
      if (!train || train.mode !== 'endless' || train.done) return { ok: false };
      const ps = (train.pairState && train.pairState.q === train.q)
        ? train.pairState : (train.pairState = { q: train.q, used: new Set(), cleared: new Set() });
      const res = pairCore(train.q, ps, a, b, op);
      if (!res.ok) return res;
      if (!res.matched) {
        endlessMiss();
        if (!train.done && train._pairMk && train.pairState.q === train.q) train._pairMk();
      } else {
        markEndlessCorrect();
        if (res.complete) { nextQuestion(); return res; }
        if (train._pairMk && train.pairState.q === train.q) train._pairMk();
      }
      return res;
    },
    endlessRecords: () => rec.endless,
    trainQuestion: () => (train ? train.q : null),
    trainCheck: (id, q, ans) => window.MathTypes.check(id, q, ans),
    selfTest: (seed) => window.MathTypes.selfTest(seed),
    records: () => GameMath.records(),
    clearRun,
    hashRun: () => JSON.stringify(GameMath.snapshot()),
  };

  /* ═══════ 事件绑定 ═══════ */
  function bindUI() {
    const on = (id, fn) => { const n = $(id); if (n) n.addEventListener('click', fn); };
    on('mth-menu-back', () => hooks.onBackToHub && hooks.onBackToHub());
    on('mth-go-challenge', () => GameMath.enterChallenge());
    on('mth-go-mixed', () => startEndless('mixed'));
    on('mth-go-endless', () => { renderTypesGrid('endless'); go('mathtypes'); });
    on('mth-go-types', () => { renderTypesGrid('set'); go('mathtypes'); });
    on('mth-types-back', () => go('math'));
    on('mth-type-back', () => { renderTypesGrid(); go('mathtypes'); });
    on('mth-back', () => { persistRun(); go('math'); });
    on('mth-undo', () => doUndo());
    on('mth-hint', () => doHint());
    on('mth-reshuffle', () => doReshuffle());
    const opsWrap = $('mth-ops');
    if (opsWrap) opsWrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-op]');
      if (b) onOpTap(b.dataset.op);
    });
    on('mth-qsubmit', () => submitQuestion());
    on('mth-qreset', () => resetQuestion());
    on('mth-qnext', () => advanceQuestion());
  }
})();
