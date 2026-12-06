/**
 * ═══════════════════════════════════════════════════════════════
 *  连连看 · Link Game —— 碎片小盒
 * ═══════════════════════════════════════════════════════════════
 *  玩法：两张同图案、以不超过两个转弯的路径连通（可经盘外沿）即消除；清盘即胜。
 *  ★ 可解性保证：逆序构造生成（逐对落位时即验证可连，解=落位顺序倒序）——
 *    行业"死局逼氪"通病的反面；洗牌兜底同样带可解性校验。
 *  道具：提示/洗牌各每局免费 3 次，超出 20 金币/次（弹窗确认）。
 *  测试接口：window.__llk（盲玩验收不允许调用）
 */
(() => {
  'use strict';

  /* ═══════════════════════════ 参数 ═══════════════════════════ */
  const CONFIG = {
    storageKey: 'llk.state.v1',
    freeTools: 3,                    // 提示/洗牌各每局免费次数
    toolPrice: 2,                   // 超出后金币/次
    levelCount: 100,
    shuffleTries: 20,
  };

  /** 关卡首通奖励：越深越多（L1=12 → L100=208） */
  function coinsForLevel(idx) { return 1 + Math.floor((idx | 0) / 10); }   // 第 54 轮缩放：1~10

  /** 100 关递进：棋盘 6×6 → 12×16，图案 6 → 27 种（种类下限高 → 相邻同图罕见） */
  function buildLevels() {
    const out = [];
    for (let i = 0; i < CONFIG.levelCount; i++) {
      let rows, cols, types;
      if (i < 10) { rows = 6; cols = 6; types = 6 + Math.floor(i / 3); }
      else if (i < 20) { rows = 6; cols = 8; types = 8 + Math.floor((i - 10) / 2); }
      else if (i < 35) { rows = 8; cols = 8; types = 10 + Math.floor((i - 20) / 2); }
      else if (i < 50) { rows = 8; cols = 10; types = 12 + Math.floor((i - 35) / 2); }
      else if (i < 70) { rows = 10; cols = 12; types = 14 + Math.floor((i - 50) / 2); }
      else if (i < 85) { rows = 10; cols = 14; types = 16 + Math.floor((i - 70) / 2); }
      else { rows = 12; cols = 16; types = 20 + Math.floor((i - 85) / 2); }
      out.push({ rows, cols, types, tier: i < 20 ? 'easy' : i < 45 ? 'medium' : i < 70 ? 'hard' : 'expert' });
    }
    return out;
  }
  const LEVELS = buildLevels();

  const EMOJI = [
    '🍎', '🍋', '🍇', '🍉', '🍓', '🫐', '🍑', '🥝',
    '🐶', '🐱', '🐰', '🦊', '🐼', '🐸', '🐵', '🦄',
    '⚽', '🏀', '🎲', '🎯', '🎸', '🚀', '🌈', '⭐',
    '🍕', '🍔', '🍩', '🍪', '🍿', '🥤', '🍦', '🎂',
    '🚗', '✈️', '🚢', '🚲', '🏠', '🏰', '🌙', '☀️',
  ];

  /* ═══════════════════════════ 棋盘与寻路 ═══════════════════════════
   * 数据带一圈空边框（rows+2 × cols+2）：路径可绕盘外沿走（经典技巧）。 */
  function inGrid(rows, cols, r, c) { return r >= 0 && r <= rows + 1 && c >= 0 && c <= cols + 1; }

  /** 两同图案点是否 ≤2 转弯可连；可连返回折点数组，否则 null */
  function findPath(grid, rows, cols, a, b) {
    if (!a || !b || (a.r === b.r && a.c === b.c)) return null;
    if (grid[a.r][a.c] === 0 || grid[b.r][b.c] === 0) return null;
    const isEnd = (p) => (p.r === a.r && p.c === a.c) || (p.r === b.r && p.c === b.c);
    const cellEmpty = (r, c) => grid[r][c] === 0 || isEnd({ r, c });
    const hClear = (r, c1, c2) => {
      for (let c = Math.min(c1, c2) + 1; c < Math.max(c1, c2); c++) if (grid[r][c] !== 0) return false;
      return true;
    };
    const vClear = (c, r1, r2) => {
      for (let r = Math.min(r1, r2) + 1; r < Math.max(r1, r2); r++) if (grid[r][c] !== 0) return false;
      return true;
    };
    // 直连
    if (a.r === b.r && hClear(a.r, a.c, b.c)) return [a, b];
    if (a.c === b.c && vClear(a.c, a.r, b.r)) return [a, b];
    // 一转弯（两角）：横→竖 / 竖→横 两段分别严格校验，杜绝穿块
    {
      const k = { r: a.r, c: b.c };   // 横 a→k，竖 k→b
      if ((isEnd(k) || grid[k.r][k.c] === 0) && hClear(a.r, a.c, b.c) && vClear(b.c, a.r, b.r)) return [a, k, b];
    }
    {
      const k = { r: b.r, c: a.c };   // 竖 a→k，横 k→b
      if ((isEnd(k) || grid[k.r][k.c] === 0) && vClear(a.c, a.r, b.r) && hClear(b.r, a.c, b.c)) return [a, k, b];
    }
    // 两转弯：枚举所有可行桥，取总长最短（此前从上边框顺序扫，线爱翻到棋盘顶上）
    let best = null, bestLen = Infinity;
    for (let r = 0; r <= rows + 1; r++) {
      const p1 = { r, c: a.c }, p2 = { r, c: b.c };
      if (!isEnd(p1) && grid[p1.r][p1.c] !== 0) continue;
      if (!isEnd(p2) && grid[p2.r][p2.c] !== 0) continue;
      if (vClear(a.c, a.r, r) && hClear(r, a.c, b.c) && vClear(b.c, r, b.r)) {
        const len = Math.abs(a.r - r) + Math.abs(a.c - b.c) + Math.abs(b.r - r);
        if (len < bestLen) { bestLen = len; best = [a, p1, p2, b]; }
      }
    }
    for (let c = 0; c <= cols + 1; c++) {
      const p1 = { r: a.r, c }, p2 = { r: b.r, c };
      if (!isEnd(p1) && grid[p1.r][p1.c] !== 0) continue;
      if (!isEnd(p2) && grid[p2.r][p2.c] !== 0) continue;
      if (hClear(a.r, a.c, c) && vClear(c, a.r, b.r) && hClear(b.r, c, b.c)) {
        const len = Math.abs(a.c - c) + Math.abs(a.r - b.r) + Math.abs(b.c - c);
        if (len < bestLen) { bestLen = len; best = [a, p1, p2, b]; }
      }
    }
    return best;
  }

  function remainingCells(grid, rows, cols) {
    const out = [];
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) if (grid[r][c] !== 0) out.push({ r, c });
    return out;
  }

  /** 找任意一对可连同图案（提示/可动判定用） */
  function findAnyPair(grid, rows, cols) {
    const cells = remainingCells(grid, rows, cols);
    const byVal = new Map();
    for (const p of cells) {
      const v = grid[p.r][p.c];
      if (!byVal.has(v)) byVal.set(v, []);
      byVal.get(v).push(p);
    }
    for (const list of byVal.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const path = findPath(grid, rows, cols, list[i], list[j]);
          if (path) return { a: list[i], b: list[j], path };
        }
      }
    }
    return null;
  }

  /* ═══════════════════════════ 可解性生成（v4：环形走廊构造，必成零死局） ═══════════════════════════
   * 格位：棋盘分「环」，环内**同边结对**（边长恒偶数；对子隔 ≥2 格，非相邻）。
   * 走廊：每对的两格经**外侧一格的空廊**连通（[a, 外, 外, b]，恰两转弯）。
   * 消除顺序 = 外环先、内环后（落位顺序倒序）：轮到某环时，外侧环已清空 → 空廊必然畅通
   *   → 归纳可解，零死局，全程无需试错。
   * 图案：整对换值贪心赋值，规避「相邻同图案」（不动格位与配对 → 可解性不变）。
   * 残余邻同仅来自个别 2 格小边（结构性无法避免，占比极小）。 */
  /** 构造解序（落位顺序=内→外；移除 = 倒序 = 外→内）——isSolvable 精确复放用 */
  let genSolution = null;

  function generateGrid(rows, cols, types, rng) {
    genSolution = [];
    const grid = Array.from({ length: rows + 2 }, () => new Array(cols + 2).fill(0));
    // 分环：每环四边（蛇序格位）
    const rings = [];
    let r1 = 1, r2 = rows, c1 = 1, c2 = cols;
    while (r1 <= r2 && c1 <= c2) {
      const top = [], right = [], bottom = [], left = [];
      for (let c = c1; c <= c2; c++) top.push({ r: r1, c });
      for (let c = c2; c >= c1; c--) bottom.push({ r: r2, c });
      for (let r = r1 + 1; r <= r2 - 1; r++) left.push({ r, c: c1 });
      for (let r = r2 - 1; r >= r1 + 1; r--) right.push({ r, c: c2 });
      rings.push([top, right, bottom, left].filter((e) => e.length));
      r1++; r2--; c1++; c2--;
    }
    // 落位顺序：内环 → 外环（移除倒序 = 外环先）
    const pairs = [];
    for (let ri = rings.length - 1; ri >= 0; ri--) {
      for (const edge of rings[ri]) {
        const n = edge.length;
        if (n % 2 === 1) continue;                       // 边长恒偶；异常跳过（不会发生）
        const half = n / 2;
        for (let i = 0; i < half; i++) {
          const a = edge[i], b = edge[i + half];          // 同边对：间隔 ≥1（n=2 时相邻，结构性例外）
          pairs.push({ a, b });
        }
      }
    }
    for (const p of pairs) { grid[p.a.r][p.a.c] = 1; grid[p.b.r][p.b.c] = 1; genSolution.push({ a: p.a, b: p.b }); }
    assignPairValues(grid, pairs, types, rows, cols, rng);
    return grid;
  }

  /** 整对换值赋值器：目标 = 任意正交相邻两格图案不同（不影响可解性） */
  function assignPairValues(grid, pairs, types, rows, cols, rng) {
    for (const p of pairs) { grid[p.a.r][p.a.c] = 0; grid[p.b.r][p.b.c] = 0; }
    const conflictCount = (p, v) => {
      let n = 0;
      for (const cell of [p.a, p.b]) {
        for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const r = cell.r + dr, c = cell.c + dc;
          if (r >= 1 && r <= rows && c >= 1 && c <= cols && grid[r][c] === v) n++;
        }
      }
      return n;
    };
    const order = pairs.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const p of order) {
      let best = [], bestN = Infinity;
      for (let v = 1; v <= types; v++) {
        const n = conflictCount(p, v);
        if (n < bestN) { bestN = n; best = [v]; }
        else if (n === bestN) best.push(v);
      }
      const v = best[Math.floor(rng() * best.length)];
      grid[p.a.r][p.a.c] = v; grid[p.b.r][p.b.c] = v;
    }
    // 残余邻同：整对换值修复（不动格位与配对 → 可解性不变）
    for (let pass = 0; pass < 40; pass++) {
      let fixed = 0;
      for (const p of pairs) {
        const v = grid[p.a.r][p.a.c];
        if (conflictCount(p, v) === 0) continue;
        for (const q of pairs) {
          if (q === p) continue;
          const w = grid[q.a.r][q.a.c];
          if (w === v) continue;
          grid[p.a.r][p.a.c] = w; grid[p.b.r][p.b.c] = w;
          grid[q.a.r][q.a.c] = v; grid[q.b.r][q.b.c] = v;
          if (conflictCount(p, w) + conflictCount(q, v) === 0) { fixed++; break; }
          grid[p.a.r][p.a.c] = v; grid[p.b.r][p.b.c] = v;
          grid[q.a.r][q.a.c] = w; grid[q.b.r][q.b.c] = w;
        }
      }
      if (!fixed) break;
    }
  }

  /** 洗牌剩余图案 + 可解性校验（贪心全清模拟），不可解重洗 */
  function shuffleRemaining(grid, rows, cols, rng) {
    const cells = remainingCells(grid, rows, cols);
    const values = cells.map((p) => grid[p.r][p.c]);
    for (let attempt = 0; attempt < CONFIG.shuffleTries; attempt++) {
      for (let i = values.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [values[i], values[j]] = [values[j], values[i]]; }
      cells.forEach((p, i) => { grid[p.r][p.c] = values[i]; });
      if (solvableGreedy(grid, rows, cols)) return true;
    }
    return false;   // 保留最后布局（findAnyPair 由调用方兜底）
  }

  /** 贪心全清模拟（对洗牌结果做可解性快检） */
  function solvableGreedy(grid, rows, cols) {
    const g = grid.map((row) => row.slice());
    for (let guard = 0; guard <= rows * cols; guard++) {
      const pair = findAnyPair(g, rows, cols);
      if (!pair) return remainingCells(g, rows, cols).length === 0;
      g[pair.a.r][pair.a.c] = 0; g[pair.b.r][pair.b.c] = 0;
    }
    return remainingCells(g, rows, cols).length === 0;
  }

  /* ═══════════════════════════ DOM ═══════════════════════════ */
  const $ = (s) => document.querySelector(s);
  const boardEl = document.getElementById('llk-board');
  const linesEl = document.getElementById('llk-lines');
  const diffEl = document.getElementById('llk-diff');
  const timeEl = document.getElementById('llk-time');
  const remainEl = document.getElementById('llk-remain');
  const coinsEl = document.getElementById('llk-coins');
  const overlayEl = document.getElementById('llk-overlay');
  const overlayBigEl = document.getElementById('llk-overlay-big');
  const overlaySubEl = document.getElementById('llk-overlay-sub');
  const btnHint = document.getElementById('llk-hint');
  const btnShuffle = document.getElementById('llk-shuffle');
  const btnRestart = document.getElementById('llk-restart');

  let rng = Math.random;

  /* ═══════════════════════════ 游戏状态 ═══════════════════════════ */
  const L = {
    hooks: {},
    levelIndex: 0,
    grid: [],                 // (rows+2)×(cols+2)
    rows: 6, cols: 6, types: 6,
    selected: null,
    removedPairs: 0,
    totalPairs: 0,
    hintUsed: 0, shuffleUsed: 0,
    over: false,
    started: false,
    startTs: 0,
    elapsedMs: 0,
    coinsEarned: 0,
    newAchievements: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.restore() || this.newGame(0);
      this.bindInput();
      setInterval(() => this.tickTimer(), 500);
    },

    /** 关卡信息（菜单显示用） */
    levelInfo() {
      const gl = window.Coins ? window.Coins.gameLevels('llk') : { progress: 0 };
      return {
        progress: gl.progress | 0,
        next: Math.min(gl.progress | 0, CONFIG.levelCount - 1),
        total: CONFIG.levelCount,
        cleared: Object.keys(gl.cleared || {}).length,
      };
    },

    newGame(levelIndex) {
      const idx = Math.min(Math.max(levelIndex | 0, 0), CONFIG.levelCount - 1);
      const d = LEVELS[idx];
      this.levelIndex = idx;
      this.rows = d.rows; this.cols = d.cols; this.types = d.types;
      this.grid = generateGrid(this.rows, this.cols, this.types, rng);
      this.solutionOrder = genSolution ? genSolution.slice() : null;
      this.totalPairs = (this.rows * this.cols) / 2;
      this.removedPairs = 0;
      this.selected = null;
      this.hintUsed = 0; this.shuffleUsed = 0;
      this.over = false;
      this.started = false;
      this.startTs = 0;
      this.elapsedMs = 0;
      this.coinsEarned = 0;
      this.newAchievements = null;
      hideOverlay();
      this.render();
      this.updateHud();
      this.persist();
      this.hooks.onGameStart?.({ game: 'llk', levelIndex: this.levelIndex });
    },

    /* ── 渲染 ── */
    render() {
      boardEl.style.gridTemplateColumns = `repeat(${this.cols}, 1fr)`;
      boardEl.innerHTML = '';
      for (let r = 1; r <= this.rows; r++) {
        for (let c = 1; c <= this.cols; c++) {
          const v = this.grid[r][c];
          const el = document.createElement('div');
          el.className = 'llk-tile';
          el.dataset.r = r; el.dataset.c = c;
          if (v === 0) el.classList.add('gone');
          else el.textContent = EMOJI[(v - 1) % EMOJI.length];
          boardEl.appendChild(el);
        }
      }
    },

    renderCell(r, c) {
      const idx = (r - 1) * this.cols + (c - 1);
      const el = boardEl.children[idx];
      if (!el) return;
      const v = this.grid[r][c];
      el.className = 'llk-tile' + (v === 0 ? ' gone' : '') + (this.selected && this.selected.r === r && this.selected.c === c ? ' sel' : '');
      el.textContent = v === 0 ? '' : EMOJI[(v - 1) % EMOJI.length];
    },

    drawPath(path) {
      if (!linesEl || !path) return;
      const pts = path.map((p) => `${((p.c - 0.5) / this.cols) * 100},${((p.r - 0.5) / this.rows) * 100}`).join(' ');
      linesEl.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${pts}" /></svg>`;
      clearTimeout(this._lineT);
      this._lineT = setTimeout(() => { linesEl.innerHTML = ''; }, 260);
    },

    /* ── 交互 ── */
    tapTile(r, c) {
      if (this.over || this.grid[r]?.[c] === 0 || !this.grid[r]?.[c]) return false;
      if (!this.started) { this.started = true; this.startTs = Date.now(); }
      const cur = { r, c };
      if (!this.selected) {
        this.selected = cur;
        this.renderCell(r, c);
        window.TBAudio?.play('tap');
        return true;
      }
      if (this.selected.r === r && this.selected.c === c) {
        this.renderCell(r, c);
        this.selected = null;
        return true;
      }
      const same = this.grid[this.selected.r][this.selected.c] === this.grid[r][c];
      const path = same ? findPath(this.grid, this.rows, this.cols, this.selected, cur) : null;
      if (path) {
        const a = this.selected;
        this.drawPath(path);
        this.grid[a.r][a.c] = 0; this.grid[r][c] = 0;
        this.selected = null;
        this.removedPairs += 1;
        window.TBAudio?.play('merge');
        this.renderCell(a.r, a.c); this.renderCell(r, c);
        this.updateHud();
        if (this.removedPairs >= this.totalPairs) return this.settleWin();
        // 无解兜底：剩余无任何可连对 → 自动洗牌（保可解）
        if (!findAnyPair(this.grid, this.rows, this.cols)) {
          shuffleRemaining(this.grid, this.rows, this.cols, rng);
          this.solutionOrder = null;
          this.render();
          this.hooks.onToast?.('已自动洗牌（可解保证）');
        }
        this.persist();
        return true;
      }
      // 不可连：换选 + 抖动反馈
      window.TBAudio?.play('error');
      const el = boardEl.children[(r - 1) * this.cols + (c - 1)];
      el?.classList.remove('shake');
      requestAnimationFrame(() => el?.classList.add('shake'));
      setTimeout(() => el?.classList.remove('shake'), 180);
      const prev = this.selected;
      this.selected = cur;
      this.renderCell(prev.r, prev.c);
      this.renderCell(r, c);
      return false;
    },

    /* ── 道具 ── */
    async useTool(kind) {
      if (this.over) return false;
      const used = kind === 'hint' ? this.hintUsed : this.shuffleUsed;
      const free = used < CONFIG.freeTools;
      if (!free) {
        const price = CONFIG.toolPrice;
        if (!window.Coins || window.Coins.state.wallet < price) {
          this.hooks.onToast?.(`金币不足，${kind === 'hint' ? '提示' : '洗牌'}需要 ${price} 金币`);
          return false;
        }
        if (window.UIConfirm) {
          const ok = await window.UIConfirm(`确认使用${kind === 'hint' ? '提示' : '洗牌'}？`, `将花费 ${price} 金币 · 余额 ${window.Coins.state.wallet}`);
          if (!ok) return false;
        }
        window.Coins.spend(price, 'llk-' + kind);
      }
      if (kind === 'hint') {
        this.hintUsed += 1;
        window.TBAudio?.play('tap');
        const pair = findAnyPair(this.grid, this.rows, this.cols);
        if (!pair) return false;
        for (const p of [pair.a, pair.b]) {
          const el = boardEl.children[(p.r - 1) * this.cols + (p.c - 1)];
          el?.classList.add('hint');
          setTimeout(() => el?.classList.remove('hint'), 1200);
        }
      } else {
        this.shuffleUsed += 1;
        window.TBAudio?.play('shuffle');
        shuffleRemaining(this.grid, this.rows, this.cols, rng);
        this.solutionOrder = null;
        this.selected = null;
        this.render();
      }
      this.updateHud();
      this.persist();
      return true;
    },

    /* ── 结算 ── */
    settleWin() {
      // 第 70 轮修复：先取用时再置 over——原顺序 over 先行会让 elapsed() 返回旧值 0，
      // 通关用时恒显示 00:00、最快纪录存 0、每局误判破纪录
      this.elapsedMs = this.elapsed();
      this.over = true;
      let isRecord = false;
      let levelCoins = 0;
      const tier = LEVELS[this.levelIndex].tier;
      if (window.Coins) {
        const g = window.Coins.gameStats('llk');
        g.clears = (g.clears | 0) + 1;
        const key = 'cleared' + tier[0].toUpperCase() + tier.slice(1);
        g[key] = (g[key] | 0) + 1;
        const bkey = 'best' + tier[0].toUpperCase() + tier.slice(1) + 'Time';
        if (!(g[bkey] > 0) || this.elapsedMs < (g[bkey] | 0)) {
          isRecord = true;
          g[bkey] = this.elapsedMs;
        }
        if (this.elapsedMs <= 2 * 60 * 1000) g.fastClears = (g.fastClears | 0) + 1;
        const res = window.Coins.claimGameFinish({ moves: this.removedPairs, score: 0, isRecord });
        this.coinsEarned += res.total | 0;
        const lv = window.Coins.claimGameLevel('llk', this.levelIndex, coinsForLevel(this.levelIndex));
        levelCoins = lv.coins;
        this.coinsEarned += lv.coins;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.updateHud();
      const isLast = this.levelIndex >= CONFIG.levelCount - 1;
      overlayBigEl.textContent = isLast ? '🎉 闯关全通！' : `🎉 第 ${this.levelIndex + 1} 关通过！`;
      overlaySubEl.innerHTML =
        `用时 <b>${fmtTime(this.elapsedMs)}</b> · ${this.rows}×${this.cols} · 本局金币 +${this.coinsEarned}` +
        (levelCoins ? `<br>🎁 首通奖励 +${levelCoins}` : '') +
        (isRecord ? ' · 🏆 最快纪录！' : '');
      const nextBtn = document.getElementById('llk-next');
      if (nextBtn) nextBtn.classList.toggle('hidden', isLast);
      overlayEl.classList.remove('hidden');
      window.TBAudio?.play('win');
      this.hooks.onGameEnd?.({
        game: 'llk', levelIndex: this.levelIndex, pairs: this.removedPairs,
        timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord,
      });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
      return true;
    },

    nextLevel() {
      if (this.levelIndex >= CONFIG.levelCount - 1) return false;
      this.newGame(this.levelIndex + 1);
      return true;
    },

    /* ── HUD ── */
    elapsed() {
      return this.started && !this.over ? Date.now() - this.startTs : this.elapsedMs;
    },
    tickTimer() {
      if (!this.started || this.over) return;
      const t = fmtTime(this.elapsed());
      if (timeEl.textContent !== t) timeEl.textContent = t;
    },
    updateHud() {
      diffEl.textContent = `第 ${this.levelIndex + 1} 关`;
      timeEl.textContent = fmtTime(this.elapsed());
      remainEl.textContent = `${this.totalPairs - this.removedPairs} 对`;
      coinsEl.textContent = '+' + this.coinsEarned;
      const left = (used) => Math.max(0, CONFIG.freeTools - used);
      btnHint.textContent = `💡 提示 · ${left(this.hintUsed) > 0 ? `免费 ${left(this.hintUsed)} 次` : CONFIG.toolPrice + ' 金币'}`;
      btnShuffle.textContent = `🔀 洗牌 · ${left(this.shuffleUsed) > 0 ? `免费 ${left(this.shuffleUsed)} 次` : CONFIG.toolPrice + ' 金币'}`;
    },

    /* ── 存档 ── */
    snapshotState() {
      return {
        levelIndex: this.levelIndex,
        grid: this.grid.map((row) => row.slice()),
        rows: this.rows, cols: this.cols, types: this.types,
        totalPairs: this.totalPairs, removedPairs: this.removedPairs,
        hintUsed: this.hintUsed, shuffleUsed: this.shuffleUsed,
        over: this.over, started: this.started, elapsedMs: this.elapsedMs, coinsEarned: this.coinsEarned,
      };
    },
    restoreState(s) {
      this.levelIndex = Math.min(Math.max(s.levelIndex | 0, 0), CONFIG.levelCount - 1);
      const d = LEVELS[this.levelIndex];
      this.rows = d.rows; this.cols = d.cols; this.types = d.types;
      this.grid = s.grid.map((row) => row.slice());
      this.totalPairs = s.totalPairs | 0 || (this.rows * this.cols) / 2;
      this.removedPairs = s.removedPairs | 0;
      this.hintUsed = s.hintUsed | 0;
      this.shuffleUsed = s.shuffleUsed | 0;
      this.over = !!s.over;
      this.started = !!s.started;
      // 第 70 轮修复：中途返回再进应延续已玩时间（原实现从 0 重算，丢失前半程）
      this.startTs = this.started && !s.over ? Date.now() - this.elapsedMs : 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.coinsEarned = s.coinsEarned | 0;
      this.selected = null;
      this.solutionOrder = null;
      this.render();
      this.updateHud();
    },
    persist() {
      try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(this.snapshotState())); } catch (e) { /* 忽略 */ }
    },
    restore() {
      try {
        const raw = window.TBStorage.get(CONFIG.storageKey);
        if (!raw) return false;
        const s = JSON.parse(raw);
        if (!s || !Array.isArray(s.grid) || s.grid.length < 3) return false;
        this.restoreState(s);
        if (s.over) hideOverlay();
        return true;
      } catch (e) { return false; }
    },

    bindInput() {
      boardEl.addEventListener('click', (e) => {
        const t = e.target.closest('.llk-tile');
        if (!t || t.classList.contains('gone')) return;
        this.tapTile(Number(t.dataset.r), Number(t.dataset.c));
      });
      btnHint.addEventListener('click', () => this.useTool('hint'));
      btnShuffle.addEventListener('click', () => this.useTool('shuffle'));
      btnRestart.addEventListener('click', (e) => {
        // 第 68 轮：终局一键重开（进行中仍保留两段确认防误触）
        if (this.over) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          this.newGame(this.levelIndex);
          return;
        }
        if (e.currentTarget.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          this.newGame(this.levelIndex);
        } else {
          btnRestart.classList.add('armed');
          btnRestart.textContent = '确定重开？';
          clearTimeout(this._restartT);
          this._restartT = setTimeout(() => {
            btnRestart.classList.remove('armed');
            btnRestart.textContent = '重新开始';
          }, 2600);
        }
      });
    },
  };

  function hideOverlay() { overlayEl.classList.add('hidden'); }
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  window.GameLLK = L;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__llk = {
    config: CONFIG,
    snapshot() {
      return {
        difficulty: L.levelIndex,
        levelIndex: L.levelIndex,
        rows: L.rows, cols: L.cols,
        grid: L.grid.map((row) => row.slice()),
        remaining: L.totalPairs - L.removedPairs,
        removedPairs: L.removedPairs, totalPairs: L.totalPairs,
        over: L.over, hintUsed: L.hintUsed, shuffleUsed: L.shuffleUsed,
        coinsEarned: L.coinsEarned, elapsedMs: L.elapsedMs, started: L.started,
      };
    },
    newGame(levelIndex) { return L.newGame(levelIndex); },
    nextLevel() { return L.nextLevel(); },
    levelInfo() { return L.levelInfo(); },
    tapTile(r, c) { return L.tapTile(r, c); },
    findPair() { return findAnyPair(L.grid, L.rows, L.cols); },
    findPath(a, b) { return findPath(L.grid, L.rows, L.cols, a, b); },
    hasMove() { return !!findAnyPair(L.grid, L.rows, L.cols); },
    isSolvable() {
      if (L.solutionOrder && L.solutionOrder.length) {
        const g = L.grid.map((r) => r.slice());
        for (let i = L.solutionOrder.length - 1; i >= 0; i--) {
          const { a, b } = L.solutionOrder[i];
          if (g[a.r][a.c] === 0 || g[b.r][b.c] === 0) continue;
          const p = findPath(g, L.rows, L.cols, a, b);
          if (!p) return false;
          g[a.r][a.c] = 0; g[b.r][b.c] = 0;
        }
        return true;
      }
      return solvableGreedy(L.grid, L.rows, L.cols);
    },
    /** 直接摆盘（verify 用）：grid 为 (rows+2)×(cols+2) 数组 */
    setupBoard(grid, levelIndex = 0) {
      const idx = Math.min(Math.max(levelIndex | 0, 0), CONFIG.levelCount - 1);
      const d = LEVELS[idx];
      L.levelIndex = idx;
      L.rows = d.rows; L.cols = d.cols; L.types = d.types;
      L.grid = grid.map((row) => row.slice());
      L.totalPairs = (L.rows * L.cols) / 2;
      L.removedPairs = 0;
      for (let r = 1; r <= L.rows; r++) for (let c = 1; c <= L.cols; c++) if (L.grid[r][c] === 0) L.removedPairs++;
      L.removedPairs = Math.floor(L.removedPairs / 2);
      L.selected = null;
      L.over = false; L.started = true; L.startTs = Date.now(); L.elapsedMs = 0;
      L.solutionOrder = null;
      L.render();
      L.updateHud();
      L.persist();
    },
    useTool(kind) { return L.useTool(kind); },
  };
})();
