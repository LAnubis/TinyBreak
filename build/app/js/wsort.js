/* ═══════════════════════════════════════════════════════════════════
 *  清泉分流（wsort）—— 倒水排序（Water Sort），益智数字第 4 款
 *  第 75 轮交付（第 73 轮调研 + 第 74 轮拍板：主线 A / 200 关 / 瓶身皮肤首版）
 *
 *  玩法：点选源瓶 → 点目标瓶，倒出顶层连续同色段中装得下的最多格；
 *        目标瓶须为空或顶层同色且有空位；全部瓶同色满瓶（或空）即胜。
 *  关卡：200 关确定性生成（种子=关号，可复现）——随机切块 + 求解器验证可解，
 *        不可解重 roll，兜底 +1 空瓶（空瓶数=可解性总阀门，调研实测）；
 *        星级 = 求解器解长（≤110% 三星 / ≤130% 两星 / 其余一星）。
 *  经济（第 74 轮定稿）：撤销 5 币/次（免费 5 次/局）· 提示 2 币/次（免费 3 次/局）
 *        · +1 空瓶 20 币/次 · 重开免费 · 首通 min(20, 1+⌊关/10⌋)。
 *  设计依据：docs/倒瓶子游戏-调研与融合方案.md（调参留痕写回该文档）。
 * ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const SEED = params.has('seed') ? (parseInt(params.get('seed'), 10) | 0) : null;
  const FAST = params.get('fast') === '1';
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const CONFIG = {
    storageKey: 'wsort.state.v1',
    capacity: 4,
    levelCount: 200,
    bottlesMin: 9, bottlesMax: 14,   // 第 83 轮拍板：瓶子 9 起步、上限 14
    colorsMax: 12,                   // 颜色上限 12
    undoFree: 5, undoPrice: 5,
    hintFree: 3, hintPrice: 2,
    bottlePrice: 20,
    solverBudget: 300000,
    hintBudget: 800000,
  };

  /* 10 色（高区分色相）；瓶子满 4 格同色即封口 */
  const COLORS = ['#e5484d', '#f79226', '#f2c94c', '#4caf50', '#26c6da', '#4f7cff', '#8e5bd8', '#e85d9e', '#a0673f', '#2e7d5b'];
  const STYLE_LIST = [
    { id: 'glass', name: '玻璃瓶', price: 0 },
    { id: 'tube', name: '试管', price: 20 },
    { id: 'flask', name: '烧瓶', price: 35 },
    { id: 'vintage', name: '复古瓶', price: 50 },
  ];

  /* ── DOM ── */
  const viewEl = document.getElementById('view-wsortgame');
  const boardEl = document.getElementById('ws-board');
  const overlayEl = document.getElementById('ws-overlay');
  const overlayBigEl = document.getElementById('ws-overlay-big');
  const overlaySubEl = document.getElementById('ws-overlay-sub');
  const deadEl = document.getElementById('ws-dead');
  const levelEl = document.getElementById('ws-level');
  const movesEl = document.getElementById('ws-moves');
  const timeEl = document.getElementById('ws-time');
  const earnEl = document.getElementById('ws-earn');
  const btnUndo = document.getElementById('ws-undo');
  const btnHint = document.getElementById('ws-hint');
  const btnBottle = document.getElementById('ws-bottle');
  const btnRestart = document.getElementById('ws-restart');

  /* ── 状态 ── */
  const S = {
    levelIndex: 0, bottles: [], sel: -1,
    moves: 0, undoStack: [],
    undosUsed: 0, hintsUsed: 0, extraBottles: 0,
    startTs: 0, elapsedMs: 0,
    over: false, won: false, started: false,
    coinsEarned: 0, sealedCount: 0, par: 0,
    style: 'glass', hintPair: null,
    hooks: {}, newAchievements: null,
    _restartT: null,
  };

  /* ═══════ 求解器（DFS+状态哈希+预算）：可解判定 / 解路径喂提示与星级 ═══════ */
  function topChunk(b) {
    if (!b.length) return 0;
    const c = b[b.length - 1];
    let k = 0;
    for (let i = b.length - 1; i >= 0 && b[i] === c; i--) k++;
    return k;
  }
  function isSolved(bs) {
    return bs.every((b) => !b.length || (b.length === CONFIG.capacity && topChunk(b) === b.length));
  }
  function legalMoves(bs) {
    const out = [];
    for (let i = 0; i < bs.length; i++) {
      const from = bs[i];
      if (!from.length) continue;
      const color = from[from.length - 1];
      const uniform = topChunk(from) === from.length;
      for (let j = 0; j < bs.length; j++) {
        if (i === j) continue;
        const to = bs[j];
        if (to.length >= CONFIG.capacity) continue;
        if (to.length && to[to.length - 1] !== color) continue;
        if (uniform && !to.length) continue; // 整瓶同色搬进空瓶毫无意义
        out.push([i, j]);
      }
    }
    // 倒序：并入同色（非空目标）优先，空瓶中转殿后
    out.sort((m1, m2) => (bs[m2[1]].length ? 1 : 0) - (bs[m1[1]].length ? 1 : 0));
    return out;
  }
  function applyMove(bs, from, to) {
    const src = bs[from], dst = bs[to];
    if (!src.length || dst.length >= CONFIG.capacity) return 0;
    const color = src[src.length - 1];
    if (dst.length && dst[dst.length - 1] !== color) return 0;
    const n = Math.min(topChunk(src), CONFIG.capacity - dst.length);
    for (let i = 0; i < n; i++) dst.push(src.pop());
    return n;
  }
  function solve(start, budget) {
    const seen = new Set();
    let nodes = 0;
    let best = null;
    const keyOf = (bs) => bs.map((b) => b.join(',')).join('|');
    const dfs = (bs, path) => {
      if (nodes > budget) return false;
      nodes++;
      if (isSolved(bs)) { best = path.slice(); return true; }
      const k = keyOf(bs);
      if (seen.has(k)) return false;
      seen.add(k);
      for (const [i, j] of legalMoves(bs)) {
        const next = bs.map((b) => b.slice());
        applyMove(next, i, j);
        path.push([i, j]);
        if (dfs(next, path)) return true;
        path.pop();
      }
      return false;
    };
    dfs(start.map((b) => b.slice()), []);
    return { solvable: !!best, path: best, nodes };
  }

  /* ═══════ 关卡生成（确定性：种子=关号）═══════ */
  function levelCfg(li) {
    // 第 84 轮（实测定标 v3）：首关 6 色 3 空（修"颜色太少管子太多"），颜色 6→12 渐增、
    // 瓶子 9→14 渐增、空瓶=瓶-色 ≥2（可解保险丝）；波形加压：每 10 关尾数 4/9 加一色。
    // 难度以求解器步数为标尺（probe-wsort-levels 分段曲线）。
    const bottles = Math.min(CONFIG.bottlesMax, CONFIG.bottlesMin + Math.floor(li / 30));
    const wave = (li % 10 === 4 || li % 10 === 9); // 波形加压关：+1 色且允许压到 1 空瓶（尖峰）
    let colors = 6 + Math.floor(li / 25);
    if (wave) colors += 1;
    colors = Math.min(colors, CONFIG.colorsMax, wave ? bottles - 1 : bottles - 2);
    const empties = Math.max(wave ? 1 : 2, bottles - colors);
    return { colors, empties, bottles };
  }
  function buildLevel(li) {
    const rng = mulberry32((li + 1) * 2654435761 + 12345);
    let cfg = levelCfg(li);
    for (let phase = 0; phase < 2; phase++) {
      const empties = cfg.empties + phase; // 第二阶段 +1 空瓶兜底保可解
      for (let attempt = 0; attempt < 50; attempt++) {
        const units = [];
        for (let c = 0; c < cfg.colors; c++) for (let k = 0; k < CONFIG.capacity; k++) units.push(c);
        for (let i = units.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const t = units[i]; units[i] = units[j]; units[j] = t;
        }
        const bottles = [];
        for (let c = 0; c < cfg.colors; c++) bottles.push(units.slice(c * CONFIG.capacity, (c + 1) * CONFIG.capacity));
        for (let e = 0; e < empties; e++) bottles.push([]);
        const s = solve(bottles, CONFIG.solverBudget);
        if (s.solvable) return { bottles, par: Math.max(1, s.path.length) };
      }
    }
    // 理论上到不了这里（2 空瓶必可解）；兜底给可解盘
    return { bottles: [[0, 0, 0, 0], [1, 1, 1, 1], []], par: 2 };
  }

  /* ═══════ 渲染 ═══════ */
  function render() {
    if (!boardEl) return;
    boardEl.className = 'ws-board';
    boardEl.innerHTML = '';
    S.bottles.forEach((b, idx) => {
      const el = document.createElement('div');
      el.className = 'ws-bottle style-' + S.style + (S.sel === idx ? ' sel' : '') + (b.length === CONFIG.capacity && topChunk(b) === b.length ? ' sealed' : '')
        + (S.hintPair && (S.hintPair[0] === idx || S.hintPair[1] === idx) ? ' hint' : '');
      el.dataset.idx = idx;
      // 内胆容器承载液体（overflow 裁剪圆角），瓶体可加瓶颈/瓶塞装饰
      // ★ 分层顺序：自底向上入 DOM + column-reverse（第 77 轮修正上下颠倒）
      const liq = document.createElement('div');
      liq.className = 'ws-liquid';
      for (let k = 0; k < b.length; k++) {
        const seg = document.createElement('div');
        seg.className = 'ws-seg';
        seg.style.background = COLORS[b[k]];
        liq.appendChild(seg);
      }
      el.appendChild(liq);
      boardEl.appendChild(el);
    });
    // 第 83 轮：瓶子多时自动收窄瓶身，保一屏排布
    boardEl.classList.toggle('many', S.bottles.length > 10);
    if (levelEl) levelEl.textContent = S.workshop ? `🏭 工坊 · 第 ${S.workshopN} 档` : `第 ${S.levelIndex + 1} 关`;
    if (movesEl) movesEl.textContent = S.moves;
    if (timeEl) timeEl.textContent = fmtTime(elapsed());
    if (earnEl) earnEl.textContent = '+' + S.coinsEarned;
    if (btnUndo) {
      const free = Math.max(0, CONFIG.undoFree - S.undosUsed);
      btnUndo.textContent = `↩ 撤销 · ${free > 0 ? `免费 ${free} 次` : CONFIG.undoPrice + ' 金币'}`;
    }
    if (btnHint) {
      const free = Math.max(0, CONFIG.hintFree - S.hintsUsed);
      btnHint.textContent = `💡 提示 · ${free > 0 ? `免费 ${free} 次` : CONFIG.hintPrice + ' 金币'}`;
    }
    if (btnBottle) btnBottle.textContent = `🧴 +1 瓶 · ${CONFIG.bottlePrice} 金币`;
  }
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  /* ── 倒水动画（第 89 轮水流版）：抬瓶→倾斜→SVG 抛物线水柱（描边绘制+高光沿弧流动）
     + 飞溅液滴 + 目标液面涨。数据即时结算、动画补拍（连点不卡手） ── */
  function playPourAnim(from, to, colorIdx, doFill = true) {
    if (!boardEl) return;
    const els = boardEl.querySelectorAll('.ws-bottle');
    const srcEl = els[from], dstEl = els[to];
    if (!srcEl || !dstEl) return;
    const color = COLORS[colorIdx] || '#7fd8ff';
    const dir = (dstEl.offsetLeft + dstEl.offsetWidth / 2) > (srcEl.offsetLeft + srcEl.offsetWidth / 2) ? 1 : -1;
    srcEl.classList.remove('pour-right', 'pour-left');
    void srcEl.offsetWidth;
    srcEl.classList.add(dir > 0 ? 'pour-right' : 'pour-left');
    setTimeout(() => srcEl.classList.remove('pour-right', 'pour-left'), 460);
    // 抛物线水柱：源瓶口 → 弧顶 → 目标瓶口
    const x1 = srcEl.offsetLeft + srcEl.offsetWidth / 2 + dir * 14;
    const y1 = srcEl.offsetTop + 6;
    const x2 = dstEl.offsetLeft + dstEl.offsetWidth / 2;
    const y2 = dstEl.offsetTop + 4;
    const cx = (x1 + x2) / 2;
    const cy = Math.min(y1, y2) - Math.min(64, Math.abs(x2 - x1) * 0.4 + 22);
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'ws-stream-svg');
    const d = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
    const arc = document.createElementNS(svgNS, 'path');
    arc.setAttribute('class', 'ws-arc');
    arc.setAttribute('d', d);
    arc.style.stroke = color;
    svg.appendChild(arc);
    // 流动高光：虚线沿弧"行进" = 水流的动
    const shine = document.createElementNS(svgNS, 'path');
    shine.setAttribute('class', 'ws-arc-shine');
    shine.setAttribute('d', d);
    svg.appendChild(shine);
    boardEl.appendChild(svg);
    setTimeout(() => svg.remove(), 560);
    // 飞溅液滴：沿弧线方向抛出
    for (let i = 0; i < 3; i++) {
      const drop = document.createElement('div');
      drop.className = 'ws-drop';
      drop.style.background = color;
      drop.style.left = x1 + 'px';
      drop.style.top = y1 + 'px';
      drop.style.setProperty('--dx', (x2 - x1) + 'px');
      drop.style.setProperty('--dy', (y2 - y1) + 'px');
      drop.style.animationDelay = (i * 95) + 'ms';
      boardEl.appendChild(drop);
      setTimeout(() => drop.remove(), 700);
    }
    // 目标液面涨 + 落点涟漪（封口时由 playSealAnim 接管，避免双重 transform 动画）
    if (doFill) {
      dstEl.classList.remove('filling');
      void dstEl.offsetWidth;
      dstEl.classList.add('filling');
      setTimeout(() => dstEl.classList.remove('filling'), 360);
    }
  }

  /* ── 封口光影（第 90 轮）：光环爆发 + 高光从瓶底扫向瓶口 + 星屑飞散，随后全部消散 ── */
  function playSealAnim(idx, colorIdx) {
    if (!boardEl) return;
    const el = boardEl.querySelectorAll('.ws-bottle')[idx];
    if (!el) return;
    const color = COLORS[colorIdx] || '#ffffff';
    const glow = document.createElement('div');
    glow.className = 'ws-seal-glow';
    glow.style.setProperty('--c', color);
    el.appendChild(glow);
    setTimeout(() => glow.remove(), 900);
    const sweep = document.createElement('div');
    sweep.className = 'ws-seal-sweep';
    el.appendChild(sweep);
    setTimeout(() => sweep.remove(), 800);
    for (let i = 0; i < 5; i++) {
      const sp = document.createElement('div');
      sp.className = 'ws-spark';
      sp.style.setProperty('--c', color);
      sp.style.setProperty('--tx', ((i - 2) * 13 + (i % 2 ? 7 : -7)) + 'px');
      sp.style.setProperty('--ty', (-34 - (i % 3) * 13) + 'px');
      sp.style.animationDelay = (i * 65) + 'ms';
      el.appendChild(sp);
      setTimeout(() => sp.remove(), 1150);
    }
    el.classList.remove('sealing');
    void el.offsetWidth;
    el.classList.add('sealing');
    setTimeout(() => el.classList.remove('sealing'), 700);
  }
  function elapsed() {
    return S.started && !S.over ? Date.now() - S.startTs : S.elapsedMs;
  }

  /* ═══════ 玩法流程 ═══════ */
  function newGame(levelIndex, opts = {}) {
    S.levelIndex = Math.min(Math.max(levelIndex | 0, 0), CONFIG.levelCount - 1);
    S.workshop = !!opts.workshop; // 第 107 轮：无尽工坊（200 关后解锁，随机可解关）
    S.workshopN = opts.workshop ? ((window.Coins?.state?.stats?.wsort?.workshopClears | 0) + 1) : 0;
    const lv = buildLevel(S.levelIndex);
    S.bottles = lv.bottles.map((b) => b.slice());
    S.par = lv.par;
    S.sel = -1;
    S.moves = 0; S.undoStack = [];
    S.undosUsed = 0; S.hintsUsed = 0; S.extraBottles = 0;
    S.over = false; S.won = false;
    S.elapsedMs = 0;
    S.coinsEarned = 0; S.sealedCount = 0;
    S.hintPair = null;
    S.started = true;
    S.startTs = Date.now();
    hideOverlay(); hideDead();
    render();
    persist();
    S.hooks.onGameStart?.();
    if (!opts.silent) window.TBAudio?.play('tap');
  }

  function tap(idx) {
    if (S.over) return;
    const b = S.bottles[idx];
    if (!b) return;
    if (S.sel < 0) {
      if (!b.length) return;
      S.sel = idx;
      S.hintPair = null;
      window.TBAudio?.play('tap');
      render();
      return;
    }
    if (S.sel === idx) { S.sel = -1; render(); return; }
    pour(S.sel, idx);
  }

  function pour(from, to) {
    const src = S.bottles[from], dst = S.bottles[to];
    const legal = src && dst && src.length && dst.length < CONFIG.capacity
      && (!dst.length || dst[dst.length - 1] === src[src.length - 1]);
    if (!legal) {
      S.sel = -1;
      window.TBAudio?.play('error');
      S.hooks.onToast?.('只能倒入同色或空瓶');
      render();
      return false;
    }
    S.undoStack.push({ bottles: S.bottles.map((b) => b.slice()), moves: S.moves, sealed: S.sealedCount });
    const colorIdx = src[src.length - 1];
    applyMove(S.bottles, from, to);
    S.moves++;
    S.sel = -1;
    S.hintPair = null;
    window.TBAudio?.play('pour');
    // 封口：目标瓶满 4 同色
    const sealedNow = dst.length === CONFIG.capacity && topChunk(dst) === CONFIG.capacity;
    render();
    persist();
    // ★ 动画必须在 render() 之后撒——render 重建 DOM 会抹掉动画类/液柱
    //  （第 79 轮修复：此前动画挂上即被 render 清除，一帧都显示不出来）
    playPourAnim(from, to, colorIdx, !sealedNow);
    if (sealedNow) {
      S.sealedCount++;
      window.TBAudio?.play('seal', { rate: Math.min(2.2, 1 + (S.sealedCount - 1) * 0.12) });
      playSealAnim(to, colorIdx); // 第 90 轮：满瓶光影绽放后消散
    }
    if (isSolved(S.bottles)) { settleWin(); return true; }
    if (!legalMoves(S.bottles).length) { showDead(); }
    return true;
  }

  function undo() {
    if (S.over || !S.undoStack.length) return false;
    // 计费：免费额度用完扣币
    if (S.undosUsed >= CONFIG.undoFree) {
      if (!window.Coins || !window.Coins.spend(CONFIG.undoPrice, 'wsort-undo')) {
        S.hooks.onToast?.(`撤销需 ${CONFIG.undoPrice} 金币，免费 ${CONFIG.undoFree} 次已用完`);
        return false;
      }
      S.coinsEarned -= CONFIG.undoPrice;
    }
    S.undosUsed++;
    const snap = S.undoStack.pop();
    S.bottles = snap.bottles;
    S.moves = snap.moves;
    S.sealedCount = snap.sealed;
    S.sel = -1;
    S.hintPair = null;
    hideDead();
    window.TBAudio?.play('move');
    render();
    persist();
    return true;
  }

  function hint() {
    if (S.over) return null;
    if (S.hintsUsed >= CONFIG.hintFree) {
      if (!window.Coins || !window.Coins.spend(CONFIG.hintPrice, 'wsort-hint')) {
        S.hooks.onToast?.(`提示需 ${CONFIG.hintPrice} 金币，免费 ${CONFIG.hintFree} 次已用完`);
        return null;
      }
      S.coinsEarned -= CONFIG.hintPrice;
    }
    S.hintsUsed++;
    const s = solve(S.bottles, CONFIG.hintBudget);
    if (s.solvable && s.path && s.path.length) {
      S.hintPair = s.path[0];
      window.TBAudio?.play('coin');
      S.hooks.onToast?.(`试试：第 ${s.path[0][0] + 1} 瓶 → 第 ${s.path[0][1] + 1} 瓶`);
    } else {
      S.hintPair = null;
      S.hooks.onToast?.('此局太深，提示未能算出（免费次数照扣）');
    }
    render();
    return S.hintPair;
  }

  function addBottle() {
    if (S.over) return false;
    if (!window.Coins || !window.Coins.spend(CONFIG.bottlePrice, 'wsort-bottle')) {
      S.hooks.onToast?.(`+1 空瓶需要 ${CONFIG.bottlePrice} 金币`);
      return false;
    }
    S.coinsEarned -= CONFIG.bottlePrice;
    S.extraBottles++;
    S.bottles.push([]);
    S.hintPair = null;
    hideDead();
    window.TBAudio?.play('win');
    S.hooks.onToast?.(`🧴 加了一个空瓶（-${CONFIG.bottlePrice} 金币）`);
    render();
    persist();
    return true;
  }

  /* ── 结算 ── */
  function settleWin() {
    S.elapsedMs = elapsed();   // 先取用时再置 over（同 llk 第 70 轮修复：顺序反了返回旧值 0）
    S.over = true;
    S.won = true;
    const steps = S.moves;
    const star = steps <= Math.ceil(S.par * 1.1) ? 3 : steps <= Math.ceil(S.par * 1.4) ? 2 : 1;
    let firstCoins = 0;
    if (window.Coins) {
      const g = window.Coins.gameStats('wsort');
      if (S.workshop) {
        // 无尽工坊（第 107 轮）：非关卡——无首通/星数，记档计数
        g.workshopClears = (g.workshopClears | 0) + 1;
      } else {
        g.clears = (g.clears | 0) + 1;
        if (S.levelIndex + 1 > (g.bestLevel | 0)) g.bestLevel = S.levelIndex + 1;
        if (S.elapsedMs <= 2 * 60 * 1000) g.fastClears = (g.fastClears | 0) + 1;
        const bkey = 'bestSteps' + (S.levelIndex + 1);
        if (!(g[bkey] > 0) || steps < (g[bkey] | 0)) g[bkey] = steps;
        const lv = window.Coins.claimGameLevel('wsort', S.levelIndex, Math.min(20, 1 + Math.floor((S.levelIndex + 1) / 10)));
        firstCoins = lv.coins;
        S.coinsEarned += lv.coins;
      }
      const res = window.Coins.claimGameFinish({ moves: steps, score: 0, isRecord: star === 3 });
      S.coinsEarned += res.total | 0;
      S.newAchievements = window.Coins.commitStats();
    }
    persist();
    render();
    if (overlayBigEl) overlayBigEl.textContent = S.workshop ? '🏭 工坊完成！' : (S.levelIndex >= CONFIG.levelCount - 1 ? '🎉 二百关全通！' : `🎉 第 ${S.levelIndex + 1} 关完成！`);
    if (overlaySubEl) {
      overlaySubEl.innerHTML =
        `用时 <b>${fmtTime(S.elapsedMs)}</b> · 步数 <b>${steps}</b>（求解器参考 ${S.par}） · 星级 <b>${'★'.repeat(star)}${'☆'.repeat(3 - star)}</b> · 本局金币 +${S.coinsEarned}` +
        (firstCoins ? `<br>🎁 首通奖励 +${firstCoins}` : '');
    }
    if (overlayEl) overlayEl.classList.remove('hidden');
    window.TBAudio?.play('win');
    S.hooks.onGameEnd?.({
      game: 'wsort', levelIndex: S.levelIndex, moves: steps, star,
      timeMs: S.elapsedMs, coinsEarned: S.coinsEarned,
    });
    if (S.newAchievements?.length) S.hooks.onAchievements?.(S.newAchievements);
    return true;
  }

  function showDead() {
    if (deadEl) deadEl.classList.remove('hidden');
    window.TBAudio?.play('error');
    S.hooks.onToast?.('无路可走——撤销 / 加一瓶 / 重开');
  }
  function hideDead() { deadEl && deadEl.classList.add('hidden'); }
  function hideOverlay() { overlayEl && overlayEl.classList.add('hidden'); }

  /* ── 存档 ── */
  function snapshotState() {
    return {
      levelIndex: S.levelIndex,
      workshop: S.workshop, workshopN: S.workshopN,
      bottles: S.bottles.map((b) => b.slice()),
      moves: S.moves, par: S.par,
      undosUsed: S.undosUsed, hintsUsed: S.hintsUsed, extraBottles: S.extraBottles,
      over: S.over, won: S.won, started: S.started,
      elapsedMs: S.elapsedMs, coinsEarned: S.coinsEarned, sealedCount: S.sealedCount,
    };
  }
  function restoreState(s) {
    S.levelIndex = Math.min(Math.max(s.levelIndex | 0, 0), CONFIG.levelCount - 1);
    S.workshop = !!s.workshop;
    S.workshopN = s.workshopN | 0;
    S.bottles = (s.bottles || []).map((b) => b.slice());
    S.moves = s.moves | 0;
    S.par = s.par | 0 || 1;
    S.undosUsed = s.undosUsed | 0;
    S.hintsUsed = s.hintsUsed | 0;
    S.extraBottles = s.extraBottles | 0;
    S.over = !!s.over;
    S.won = !!s.won;
    S.started = !!s.started;
    S.elapsedMs = s.elapsedMs | 0;
    S.startTs = S.started && !s.over ? Date.now() - S.elapsedMs : 0;
    S.coinsEarned = s.coinsEarned | 0;
    S.sealedCount = s.sealedCount | 0;
    S.sel = -1;
    S.hintPair = null;
    S.undoStack = [];
    render();
    if (S.over) hideOverlay(); else hideDead();
    if (!S.over && S.bottles.length && !legalMoves(S.bottles).length && !isSolved(S.bottles)) showDead();
  }
  function persist() {
    try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(snapshotState())); } catch (e) { /* 忽略 */ }
  }
  function restore() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey);
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.bottles) || !s.bottles.length) return false;
      restoreState(s);
      return true;
    } catch (e) { return false; }
  }

  /* ── 瓶身皮肤（首版 4 款，金币商店） ── */
  function ownedStyles() {
    const g = window.Coins ? window.Coins.gameStats('wsort') : {};
    const owned = Array.isArray(g.ownedStyles) ? g.ownedStyles : ['glass'];
    return owned;
  }
  function buyStyle(id) {
    const st = STYLE_LIST.find((x) => x.id === id);
    if (!st) return false;
    const owned = ownedStyles();
    if (owned.includes(id)) {
      S.style = id;
      const g = window.Coins.gameStats('wsort');
      g.activeStyle = id;
      window.Coins.commitStats();
      window.TBAudio?.play('tap');
      return true;
    }
    if (!window.Coins || !window.Coins.spend(st.price, 'wsort-style')) {
      S.hooks.onToast?.(`解锁「${st.name}」需要 ${st.price} 金币`);
      return false;
    }
    const g = window.Coins.gameStats('wsort');
    g.ownedStyles = owned.concat([id]);
    g.activeStyle = id;
    window.Coins.commitStats();
    S.style = id;
    window.TBAudio?.play('win');
    S.hooks.onToast?.(`🧴 已解锁并换上「${st.name}」`);
    render();
    return true;
  }

  /* ── 输入 ── */
  function bindInput() {
    if (boardEl) {
      boardEl.addEventListener('click', (e) => {
        const el = e.target.closest('.ws-bottle');
        if (!el) return;
        tap(Number(el.dataset.idx));
      });
    }
    if (btnUndo) btnUndo.addEventListener('click', () => undo());
    if (btnHint) btnHint.addEventListener('click', () => hint());
    if (btnBottle) btnBottle.addEventListener('click', () => addBottle());
    if (btnRestart) {
      btnRestart.addEventListener('click', (e) => {
        // 第 68 轮惯例：终局一键重开，进行中两段确认
        if (S.over) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          newGame(S.levelIndex);
          return;
        }
        if (e.currentTarget.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          newGame(S.levelIndex);
        } else {
          btnRestart.classList.add('armed');
          btnRestart.textContent = '确定重开？';
          clearTimeout(S._restartT);
          S._restartT = setTimeout(() => {
            btnRestart.classList.remove('armed');
            btnRestart.textContent = '重新开始';
          }, 2600);
        }
      });
    }
    const dUndo = document.getElementById('ws-dead-undo');
    const dBottle = document.getElementById('ws-dead-bottle');
    const dRestart = document.getElementById('ws-dead-restart');
    if (dUndo) dUndo.addEventListener('click', () => undo());
    if (dBottle) dBottle.addEventListener('click', () => addBottle());
    if (dRestart) dRestart.addEventListener('click', () => { hideDead(); newGame(S.levelIndex); });
  }

  /* ── 公开接口 ── */
  const W = {
    init(hooks) {
      S.hooks = hooks || {};
      const g = window.Coins ? window.Coins.gameStats('wsort') : {};
      if (g.activeStyle && STYLE_LIST.some((x) => x.id === g.activeStyle)) S.style = g.activeStyle;
      if (!restore()) newGame(0, { silent: true });
      bindInput();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) persist(); });
    },
    newGame,
    currentLevel() { return S.levelIndex; },
    tap,
    pour,
    undo,
    hint,
    addBottle,
    buyStyle,
    records() {
      const g = window.Coins?.state?.stats?.wsort || {};
      return {
        clears: g.clears | 0,
        bestLevel: g.bestLevel | 0,
        fastClears: g.fastClears | 0,
        workshopClears: g.workshopClears | 0,
        ownedStyles: Array.isArray(g.ownedStyles) ? g.ownedStyles : ['glass'],
        activeStyle: g.activeStyle || 'glass',
      };
    },
    styles: STYLE_LIST,
    render,
  };

  window.GameWsort = W;

  /* ═══════ 测试接口（verify/探针使用；盲玩不允许调用） ═══════ */
  window.__wsort = {
    config: CONFIG,
    colors: COLORS,
    snapshot() {
      return {
        levelIndex: S.levelIndex,
        workshop: !!S.workshop, workshopN: S.workshopN | 0,
        bottles: S.bottles.map((b) => b.slice()),
        moves: S.moves, par: S.par, sel: S.sel,
        over: S.over, won: S.won, started: S.started,
        elapsedMs: S.elapsedMs, coinsEarned: S.coinsEarned,
        undosUsed: S.undosUsed, hintsUsed: S.hintsUsed, extraBottles: S.extraBottles,
        solved: isSolved(S.bottles),
        hasMove: legalMoves(S.bottles).length > 0,
      };
    },
    records() { return W.records(); },
    newGame(li) { return newGame(li); },
    tap,
    pour,
    undo,
    hint,
    addBottle,
    /** 直接摆盘（verify 构造合成/死局/速通用） */
    setupLevel(opts = {}) {
      S.levelIndex = Math.min(Math.max(opts.levelIndex | 0, 0), CONFIG.levelCount - 1);
      S.bottles = (opts.bottles || []).map((b) => b.slice());
      S.par = opts.par | 0 || 1;
      S.moves = opts.moves | 0;
      S.undosUsed = 0; S.hintsUsed = 0; S.extraBottles = 0;
      S.over = false; S.won = false;
      S.elapsedMs = 0;
      S.coinsEarned = opts.coinsEarned | 0;
      S.sealedCount = 0;
      S.sel = -1; S.hintPair = null; S.undoStack = [];
      S.started = true; S.startTs = Date.now();
      hideOverlay(); hideDead();
      render();
      persist();
    },
    solve(bottles, budget) {
      const s = solve((bottles || S.bottles).map((b) => b.slice()), budget || CONFIG.solverBudget);
      return { solvable: s.solvable, moves: s.path ? s.path.length : -1, nodes: s.nodes, first: s.path ? s.path[0] : null, path: s.path || null };
    },
    buildLevel(li) {
      const lv = buildLevel(li);
      return { bottles: lv.bottles, par: lv.par, cfg: levelCfg(li) };
    },
    isSolved() { return isSolved(S.bottles); },
    checkDead() {
      const dead = !isSolved(S.bottles) && !legalMoves(S.bottles).length;
      if (dead) showDead();
      return dead;
    },
    settleNow() { return settleWin(); },
  };
})();
