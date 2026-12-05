/**
 * ═══════════════════════════════════════════════════════════════
 *  合成小厨房 · Merge Kitchen Mini —— 碎片小盒
 * ═══════════════════════════════════════════════════════════════
 *  玩法：点「🍳 加食材」产出 1 级食材；点两个同级食材 → 合成高一级。
 *  目标：在「生成次数」用完前合成出目标料理（订单制，第 48 轮定稿）。
 *  闯关：12 关线性递进（食材链 3→6 级 / 棋盘 4×4→6×6 / 生成预算收紧）。
 *  测试接口：window.__merge（盲玩验收不允许调用）
 */
(() => {
  'use strict';

  const CONFIG = {
    storageKey: 'merge.state.v1',
    levelCount: 12,
  };

  const TIER_ICONS = ['🌾', '🥣', '🍞', '🥐', '🧁', '🍰'];     // 面粉→面糊→面包→可颂→杯糕→蛋糕
  const TIER_NAMES = ['面粉', '面糊', '面包', '可颂', '杯糕', '蛋糕'];

  function coinsForLevel(idx) { return 10 + (idx | 0) * 2; }

  /** 12 关递进：食材链 3→6 级 / 棋盘 4×4→6×6 / 生成预算越收越紧 */
  function buildLevels() {
    const out = [];
    const table = [
      { rows: 4, cols: 4, targetTier: 3, spawns: 12 },
      { rows: 4, cols: 4, targetTier: 3, spawns: 10 },
      { rows: 4, cols: 4, targetTier: 4, spawns: 14 },
      { rows: 5, cols: 5, targetTier: 4, spawns: 12 },
      { rows: 5, cols: 5, targetTier: 4, spawns: 11 },
      { rows: 5, cols: 5, targetTier: 5, spawns: 22 },
      { rows: 5, cols: 5, targetTier: 5, spawns: 20 },
      { rows: 5, cols: 5, targetTier: 5, spawns: 18 },
      { rows: 6, cols: 6, targetTier: 5, spawns: 18 },
      { rows: 6, cols: 6, targetTier: 6, spawns: 40 },
      { rows: 6, cols: 6, targetTier: 6, spawns: 36 },
      { rows: 6, cols: 6, targetTier: 6, spawns: 34 },
    ];
    for (let i = 0; i < CONFIG.levelCount; i++) {
      const t = table[i];
      out.push({ ...t, tier: i < 4 ? 'easy' : i < 8 ? 'medium' : i < 10 ? 'hard' : 'expert' });
    }
    return out;
  }
  const LEVELS = buildLevels();

  /* ═══════════════════════════ DOM ═══════════════════════════ */
  const $ = (s) => document.querySelector(s);
  const boardEl = document.getElementById('mg-board');
  const diffEl = document.getElementById('mg-level');
  const targetEl = document.getElementById('mg-target');
  const leftEl = document.getElementById('mg-left');
  const coinsEl = document.getElementById('mg-coins');
  const overlayEl = document.getElementById('mg-overlay');
  const overlayBigEl = document.getElementById('mg-overlay-big');
  const overlaySubEl = document.getElementById('mg-overlay-sub');
  const btnSpawn = document.getElementById('mg-spawn');
  const btnRestart = document.getElementById('mg-restart');

  let rng = Math.random;

  /* ═══════════════════════════ 游戏状态 ═══════════════════════════ */
  const M = {
    hooks: {},
    levelIndex: 0,
    grid: [],            // rows×cols：0=空，1..6=等级
    rows: 4, cols: 4,
    targetTier: 3,
    spawns: 12,
    spawnsUsed: 0,
    merges: 0,
    bestTier: 0,
    selected: null,
    over: false,
    win: false,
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

    levelInfo() {
      const gl = window.Coins ? window.Coins.gameLevels('merge') : { progress: 0 };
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
      this.rows = d.rows; this.cols = d.cols;
      this.targetTier = d.targetTier;
      this.spawns = d.spawns;
      this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(0));
      this.spawnsUsed = 0;
      this.merges = 0;
      this.bestTier = 0;
      this.selected = null;
      this.over = false;
      this.win = false;
      this.started = true;
      this.startTs = Date.now();
      this.elapsedMs = 0;
      this.coinsEarned = 0;
      this.newAchievements = null;
      hideOverlay();
      this.render();
      this.updateHud();
      this.persist();
      this.hooks.onGameStart?.({ game: 'merge', levelIndex: idx });
    },

    nextLevel() {
      if (this.levelIndex >= CONFIG.levelCount - 1) return false;
      this.newGame(this.levelIndex + 1);
      return true;
    },

    /* ── 交互 ── */
    spawnItem() {
      if (this.over || this.spawnsUsed >= this.spawns) return false;
      const empties = [];
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) if (!this.grid[r][c]) empties.push({ r, c });
      if (!empties.length) return false;
      const e = empties[Math.floor(rng() * empties.length)];
      this.grid[e.r][e.c] = 1;
      this.spawnsUsed += 1;
      window.TBAudio?.play('tap');
      this.render();
      this.updateHud();
      this.persist();
      if (this.spawnsUsed >= this.spawns) this.checkStuck();
      return true;
    },

    tapTile(r, c) {
      if (this.over || r < 0 || r >= this.rows || c < 0 || c >= this.cols) return false;
      const v = this.grid[r][c];
      if (!v) { this.selected = null; this.render(); return true; }
      if (!this.selected) {
        this.selected = { r, c };
        this.render();
        window.TBAudio?.play('tap');
        return true;
      }
      if (this.selected.r === r && this.selected.c === c) { this.selected = null; this.render(); return true; }
      const sv = this.grid[this.selected.r][this.selected.c];
      if (sv === v) {
        const from = this.selected;
        this.grid[from.r][from.c] = 0;
        this.grid[r][c] = v + 1;
        this.merges += 1;
        this.bestTier = Math.max(this.bestTier, v + 1);
        this.selected = null;
        window.TBAudio?.play('merge');
        if (v + 1 >= this.targetTier) return this.settleWin();
        this.render();
        this.updateHud();
        this.persist();
        this.checkStuck();
        return true;
      }
      this.selected = { r, c };
      this.render();
      window.TBAudio?.play('tap');
      return true;
    },

    /** 生成次数用尽且无可合成 → 认输 */
    checkStuck() {
      if (this.over || this.spawnsUsed < this.spawns) return;
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const v = this.grid[r][c];
          if (!v) continue;
          if ((this.grid[r][c + 1] === v) || (this.grid[r + 1]?.[c] === v)) return;   // 任意同级对
        }
      }
      if (this.grid.flat().some((v) => v && v + 1 >= this.targetTier)) return;
      this.settleLose();
    },

    /* ── 结算 ── */
    settleWin() {
      this.over = true;
      this.win = true;
      this.elapsedMs = this.elapsed();
      let isRecord = false;
      let levelCoins = 0;
      const tier = LEVELS[this.levelIndex].tier;
      if (window.Coins) {
        const g = window.Coins.gameStats('merge');
        g.clears = (g.clears | 0) + 1;
        g.merged = (g.merged | 0) + this.merges;
        g.bestTier = Math.max(g.bestTier | 0, this.bestTier);
        const key = 'cleared' + tier[0].toUpperCase() + tier.slice(1);
        g[key] = (g[key] | 0) + 1;
        if (this.spawnsUsed <= Math.floor(this.spawns * 0.7)) g.goodClears = (g.goodClears | 0) + 1;
        if (!(g.bestSpawns > 0) || this.spawnsUsed < (g.bestSpawns | 0)) {
          isRecord = true;
          g.bestSpawns = this.spawnsUsed;
        }
        const res = window.Coins.claimGameFinish({ moves: this.merges, score: this.bestTier * 100, isRecord });
        this.coinsEarned += res.total | 0;
        const lv = window.Coins.claimGameLevel('merge', this.levelIndex, coinsForLevel(this.levelIndex));
        levelCoins = lv.coins;
        this.coinsEarned += lv.coins;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.updateHud();
      const isLast = this.levelIndex >= CONFIG.levelCount - 1;
      overlayBigEl.textContent = isLast ? '🎉 订单全通！' : `🎉 第 ${this.levelIndex + 1} 关完成！`;
      overlaySubEl.innerHTML =
        `目标 <b>${TIER_ICONS[this.targetTier - 1]} ${TIER_NAMES[this.targetTier - 1]}</b> · 合成 ${this.merges} 次 · 用料 ${this.spawnsUsed}/${this.spawns}` +
        (levelCoins ? `<br>🎁 首通奖励 +${levelCoins}` : '') +
        (isRecord ? ' · 🏆 最省用料！' : '');
      const nextBtn = document.getElementById('mg-next');
      if (nextBtn) nextBtn.classList.toggle('hidden', isLast);
      overlayEl.classList.remove('hidden');
      window.TBAudio?.play('win');
      this.hooks.onGameEnd?.({
        game: 'merge', levelIndex: this.levelIndex, merges: this.merges, spawnsUsed: this.spawnsUsed,
        timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord,
      });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
      return true;
    },

    settleLose() {
      this.over = true;
      this.win = false;
      this.elapsedMs = this.elapsed();
      overlayBigEl.textContent = '😞 食材用完了';
      overlaySubEl.innerHTML = `目标 <b>${TIER_ICONS[this.targetTier - 1]} ${TIER_NAMES[this.targetTier - 1]}</b> · 差一点就成功了`;
      const nextBtn = document.getElementById('mg-next');
      if (nextBtn) nextBtn.classList.add('hidden');
      overlayEl.classList.remove('hidden');
      window.TBAudio?.play('error');
      this.hooks.onGameEnd?.({
        game: 'merge', levelIndex: this.levelIndex, merges: this.merges, spawnsUsed: this.spawnsUsed,
        timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord: false,
      });
      return true;
    },

    /* ── 渲染 ── */
    render() {
      boardEl.style.gridTemplateColumns = `repeat(${this.cols}, 1fr)`;
      boardEl.innerHTML = '';
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const v = this.grid[r][c];
          const el = document.createElement('div');
          el.className = 'mg-cell' + (v ? ' mg-t' + v : '') + (this.selected && this.selected.r === r && this.selected.c === c ? ' sel' : '');
          el.dataset.r = r; el.dataset.c = c;
          el.innerHTML = v ? `<span class="ic">${TIER_ICONS[v - 1]}</span><span class="nm">${TIER_NAMES[v - 1]}</span>` : '';
          boardEl.appendChild(el);
        }
      }
    },

    updateHud() {
      diffEl.textContent = `第 ${this.levelIndex + 1} 关`;
      targetEl.textContent = `${TIER_ICONS[this.targetTier - 1]} ${TIER_NAMES[this.targetTier - 1]}`;
      const left = this.spawns - this.spawnsUsed;
      leftEl.textContent = `${left} 份`;
      coinsEl.textContent = '+' + this.coinsEarned;
      if (btnSpawn) {
        btnSpawn.textContent = `🍳 加食材（${left}）`;
        btnSpawn.disabled = left <= 0 || this.over;
      }
    },

    elapsed() {
      return this.started && !this.over ? Date.now() - this.startTs : this.elapsedMs;
    },
    tickTimer() { /* 计时预留：本局 HUD 未展示用时 */ },

    /* ── 存档 ── */
    snapshotState() {
      return {
        levelIndex: this.levelIndex,
        grid: this.grid.map((row) => row.slice()),
        rows: this.rows, cols: this.cols, targetTier: this.targetTier, spawns: this.spawns,
        spawnsUsed: this.spawnsUsed, merges: this.merges, bestTier: this.bestTier,
        over: this.over, win: this.win, elapsedMs: this.elapsedMs, coinsEarned: this.coinsEarned,
      };
    },
    restoreState(s) {
      const idx = Math.min(Math.max(s.levelIndex | 0, 0), CONFIG.levelCount - 1);
      const d = LEVELS[idx];
      this.levelIndex = idx;
      this.rows = d.rows; this.cols = d.cols;
      this.targetTier = s.targetTier | 0 || d.targetTier;
      this.spawns = s.spawns | 0 || d.spawns;
      this.grid = Array.isArray(s.grid) ? s.grid.slice(0, this.rows).map((row) => row.slice(0, this.cols)) : Array.from({ length: this.rows }, () => new Array(this.cols).fill(0));
      while (this.grid.length < this.rows) this.grid.push(new Array(this.cols).fill(0));
      this.spawnsUsed = s.spawnsUsed | 0;
      this.merges = s.merges | 0;
      this.bestTier = s.bestTier | 0;
      this.over = !!s.over;
      this.win = !!s.win;
      this.started = true;
      this.startTs = Date.now();
      this.elapsedMs = s.elapsedMs | 0;
      this.coinsEarned = s.coinsEarned | 0;
      this.selected = null;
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
        if (!s || !Array.isArray(s.grid)) return false;
        this.restoreState(s);
        if (s.over) hideOverlay();
        return true;
      } catch (e) { return false; }
    },

    bindInput() {
      boardEl.addEventListener('click', (e) => {
        const t = e.target.closest('.mg-cell');
        if (!t) return;
        this.tapTile(Number(t.dataset.r), Number(t.dataset.c));
      });
      btnSpawn?.addEventListener('click', () => this.spawnItem());
      btnRestart?.addEventListener('click', (e) => {
        if (e.target.classList.contains('armed')) {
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

  window.MergeGame = M;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__merge = {
    config: CONFIG,
    snapshot() {
      return {
        levelIndex: M.levelIndex, rows: M.rows, cols: M.cols,
        grid: M.grid.map((row) => row.slice()),
        targetTier: M.targetTier, spawns: M.spawns, spawnsUsed: M.spawnsUsed,
        merges: M.merges, bestTier: M.bestTier,
        over: M.over, win: M.win, coinsEarned: M.coinsEarned,
      };
    },
    levelInfo() { return M.levelInfo(); },
    newGame(idx) { return M.newGame(idx); },
    nextLevel() { return M.nextLevel(); },
    tapTile(r, c) { return M.tapTile(r, c); },
    spawnItem() { return M.spawnItem(); },
    checkStuck() { return M.checkStuck(); },
    /** 直接摆盘（verify 用） */
    setupBoard(grid, opts = {}) {
      const idx = Math.min(Math.max(opts.levelIndex | 0, 0), CONFIG.levelCount - 1);
      M.newGame(idx);
      M.grid = grid.slice(0, M.rows).map((row) => row.slice(0, M.cols));
      while (M.grid.length < M.rows) M.grid.push(new Array(M.cols).fill(0));
      M.spawnsUsed = opts.spawnsUsed | 0;
      M.merges = opts.merges | 0;
      M.bestTier = opts.bestTier | 0;
      M.over = false; M.win = false;
      M.render();
      M.updateHud();
      M.persist();
    },
    setSpawnsUsed(n) { M.spawnsUsed = n | 0; M.updateHud(); M.persist(); },
  };
})();
