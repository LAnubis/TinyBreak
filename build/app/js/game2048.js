/**
 * 2048 游戏模块（小游戏盒内首个游戏）
 * ═══════════════════════════════════════════════
 * 经典规则零改动（调查报告 §4.4：动底层规则会被骂"不正宗"）：
 * 4×4、滑到底、每块每步只并一次、有效移动才生成（90% 2 / 10% 4）、
 * 合出 2048 胜利可继续、满盘判负。
 * 金币里程碑：单盘内首次合成 ≥128 的每个档位发放（阶梯表见 coins.js）。
 *
 * URL 调试参数：?seed=42 固定随机种子（可复现）、?fast=1 动画加速（验证用）
 * 测试接口：window.__game2048（见文件末尾；盲玩验收不允许调用）
 */
(function () {
  'use strict';

  /* ═══════ CONFIG：全部玩法参数（调参只改这里） ═══════ */
  const CONFIG = {
    size: 4,
    spawnTwoProb: 0.9,
    winTile: 2048,
    coinThreshold: 128,             // 金币里程碑触发下限
    anim: { slide: 110, pop: 110, appear: 110 },
    inputThresholdPx: 24,
    storageKey: 'g2048:v1',
    bestKey: 'g2048:best',
  };

  const params = new URLSearchParams(location.search);
  const SEED_PARAM = params.has('seed') ? (Number(params.get('seed')) >>> 0) : null;
  if (params.get('fast') === '1') CONFIG.anim = { slide: 20, pop: 20, appear: 20 };

  /* ═══════ 关卡表（目标方块 + 限步 + 首通金币；越难金币越多；改难度只改这里） ═══════ */
  const LEVELS = [
    /* 第 58 轮难度重定标：300 局/组合模拟校准（scripts/probe-2048-difficulty.mjs）。
       规律：4×4 盘对休闲玩家极苛刻（256 达成率仅 15%），大盘宽容——
       低目标配小盘、高目标配大盘；限步 ≈ 休闲玩家 P90，认真玩家 P50~P75。 */
    { size: 4, target: 32, moves: 40, coins: 2 },
    { size: 4, target: 64, moves: 72, coins: 3 },
    { size: 5, target: 64, moves: 88, coins: 4 },
    { size: 4, target: 128, moves: 118, coins: 5 },
    { size: 5, target: 128, moves: 152, coins: 6 },
    { size: 5, target: 256, moves: 270, coins: 7 },
    { size: 6, target: 256, moves: 282, coins: 8 },
    { size: 5, target: 512, moves: 440, coins: 9 },
    { size: 6, target: 512, moves: 519, coins: 10 },
    { size: 6, target: 1024, moves: 960, coins: 12 },   // 试玩 890 步尽 → 放宽至休闲 P95
    { size: 5, target: 1024, moves: 690, coins: 15 },
    { size: 6, target: 2048, moves: 1580, coins: 20 },
  ];

  function hashString(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* ═══════ 可复现随机数（mulberry32） ═══════ */
  let rngState = SEED_PARAM ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  function rand() {
    rngState = (rngState + 0x6D2B79F5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function spawnValue(mode) {
    // 第 94 轮·娱乐档：2/4/8/16/32 加权产出（经典恒定 2/4）
    if (mode === 'ent') {
      const roll = rand();
      return roll < 0.5 ? 2 : roll < 0.78 ? 4 : roll < 0.92 ? 8 : roll < 0.98 ? 16 : 32;
    }
    return rand() < CONFIG.spawnTwoProb ? 2 : 4;
  }

  /* ═══════ 纯逻辑：单行滑动结算 ═══════ */
  function slideLine(line) {
    const src = line.filter(Boolean);
    const out = [];
    const moves = [];
    const merges = [];
    let gained = 0;
    let i = 0, target = 0;
    while (i < src.length) {
      if (i + 1 < src.length && src[i].value === src[i + 1].value) {
        const value = src[i].value * 2;
        out.push({ value, merged: true });
        merges.push({ target, value });
        gained += value;
        moves.push({ index: i, target, mergedWith: i + 1 });
        moves.push({ index: i + 1, target, mergedWith: i });
        i += 2;
      } else {
        out.push({ value: src[i].value, merged: false });
        moves.push({ index: i, target, mergedWith: null });
        i += 1;
      }
      target += 1;
    }
    return { out, moves, merges, gained };
  }

  function isDeadBoard(grid, size) {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const v = grid[r][c];
        if (v === 0) return false;
        if (c + 1 < size && v === grid[r][c + 1]) return false;
        if (r + 1 < size && v === grid[r + 1][c]) return false;
      }
    }
    return true;
  }

  /* ═══════ DOM ═══════ */
  const boardEl = document.getElementById('board');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');
  const boxScoreEl = document.getElementById('box-score');
  const overlayEl = document.getElementById('overlay');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlaySubEl = document.getElementById('overlay-sub');
  const overlayActionsEl = document.getElementById('overlay-actions');
  const btnUndo = document.getElementById('btn-undo');
  const btnRestart = document.getElementById('btn-restart');

  const Game = {
    hooks: {},           // { onCoinMerge(value, amount), onScore(score) }
    size: CONFIG.size,
    tiles: new Map(),
    grid: [],
    score: 0,
    best: 0,
    moveCount: 0,
    won: false,
    keepPlaying: false,
    over: false,
    busy: false,
    nextId: 1,
    undoSnapshot: null,
    awardedTiers: new Set(),   // 本盘已发金币档位（防重复发放）
    coinsEarned: 0,            // 本盘累计金币
    preGameBest: 0,            // 本盘开始时的历史最高分（判刷新纪录用）
    rewardedThisGame: false,   // 对局结算奖励只发一次
    revivedThisGame: false,    // 「后悔一步」每盘限 1 次
    mode: 'classic',           // classic | level | daily | endless
    levelIndex: 0,
    levelCfg: null,
    dailyDate: '',
    movesExhausted: false,     // 关卡限步用尽
    levelFails: {},            // 每关连败计数（连败辅助数据源，第 58 轮）
    geom: { cell: 0, gap: 10, pad: 10 },
    queued: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.best = Number(window.TBStorage.get(CONFIG.bestKey)) || 0;
      bestEl.textContent = this.best;
      this.buildGrid();
      if (!this.restore()) this.newGame();
      window.addEventListener('resize', () => this.layout(true));
      this.bindInput();
    },

    buildGrid() {
      boardEl.querySelectorAll('.cell').forEach((e) => e.remove());
      this.grid = Array.from({ length: this.size }, () => Array(this.size).fill(null));
      for (let r = 0; r < this.size; r++) {
        for (let c = 0; c < this.size; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          boardEl.appendChild(cell);
        }
      }
      this.layout(true);
    },

    layout(instant) {
      const rect = boardEl.getBoundingClientRect();
      const gap = Math.max(6, rect.width * 0.024);
      const pad = gap;
      const cell = (rect.width - pad * 2 - gap * (this.size - 1)) / this.size;
      this.geom = { cell, gap, pad };
      const pos = (r, c) => ({ x: pad + c * (cell + gap), y: pad + r * (cell + gap) });
      const cells = boardEl.querySelectorAll('.cell');
      let k = 0;
      for (let r = 0; r < this.size; r++) {
        for (let c = 0; c < this.size; c++) {
          const { x, y } = pos(r, c);
          const el = cells[k++];
          el.style.left = x + 'px';
          el.style.top = y + 'px';
          el.style.width = cell + 'px';
          el.style.height = cell + 'px';
        }
      }
      for (const t of this.tiles.values()) {
        if (instant) t.el.classList.remove('anim');
        this.styleTile(t);
        if (instant) void t.el.offsetWidth;
      }
      if (instant) for (const t of this.tiles.values()) t.el.classList.add('anim');
    },

    /** 尺寸+字号+位置（布局/取值变化时调用） */
    styleTile(t) {
      const { cell } = this.geom;
      t.el.style.width = cell + 'px';
      t.el.style.height = cell + 'px';
      t.face.className = 'face v' + t.value;
      t.face.textContent = t.value;
      t.face.style.fontSize = (cell * (t.value >= 1024 ? 0.32 : t.value >= 128 ? 0.38 : 0.46)) + 'px';
      this.placeTile(t);
    },

    /** 仅位移（滑动动画高频路径：不做布局、不刷字号） */
    placeTile(t) {
      const { cell, gap, pad } = this.geom;
      const x = pad + t.c * (cell + gap);
      const y = pad + t.r * (cell + gap);
      t.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    },

    /* ── 新局（支持模式：classic/level/daily/endless） ── */
    newGame(options = {}) {
      if (SEED_PARAM != null) rngState = SEED_PARAM;
      this.mode = options.mode ?? this.mode;
      this.levelIndex = options.levelIndex ?? this.levelIndex;
      this.levelCfg = this.mode === 'level' ? (LEVELS[this.levelIndex] ?? LEVELS[0]) : null;
      // 连败辅助（第 58 轮）：同一关连败 ≥2 次起限步 +10%/次，封顶 +30%（动态降难）
      if (this.levelCfg) {
        const fails = this.levelFails[this.levelIndex] | 0;
        const bonus = fails >= 2 ? Math.min(0.3, (fails - 1) * 0.1) : 0;
        this.levelBonusMoves = Math.round(this.levelCfg.moves * bonus);
        this.levelCfg = { ...this.levelCfg, moves: this.levelCfg.moves + this.levelBonusMoves };
      } else {
        this.levelBonusMoves = 0;
      }
      this.dailyDate = options.dailyDate ?? this.dailyDate;
      // 尺寸规则（第 11 轮定稿）：经典/每日固定 4×4；关卡用关卡表尺寸；娱乐 5×5（第 94 轮）；无 3×3
      const size = this.levelCfg ? this.levelCfg.size : (this.mode === 'ent' ? 5 : 4);
      const sizeChanged = size !== this.size;
      this.size = size;
      if (this.mode === 'daily') rngState = hashString('tinybreak-daily-' + this.dailyDate);  // 同日同盘（?seed 调试参数优先）
      for (const t of this.tiles.values()) t.el.remove();
      this.tiles.clear();
      if (sizeChanged) this.buildGrid();
      this.grid = Array.from({ length: this.size }, () => Array(this.size).fill(null));
      this.score = 0;
      this.moveCount = 0;
      this.won = false;
      this.keepPlaying = this.mode === 'classic' || this.mode === 'ent';   // 经典/娱乐即无尽
      // 娱乐档：技能条显示、撤销隐藏（第 94 轮）
      const skEl = document.getElementById('g2-skills');
      if (skEl) skEl.classList.toggle('hidden', this.mode !== 'ent');
      if (btnUndo) btnUndo.style.display = this.mode === 'ent' ? 'none' : '';
      // 纪录分账（第 94 轮）：娱乐档单列最高分
      this.best = Number(window.TBStorage.get(this.mode === 'ent' ? CONFIG.bestKey + '.ent' : CONFIG.bestKey)) || 0;
      bestEl.textContent = this.best;
      this.over = false;
      this.movesExhausted = false;
      this.undoSnapshot = null;
      this.awardedTiers = new Set();
      this.coinsEarned = 0;
      this.preGameBest = this.best;
      this.rewardedThisGame = false;
      this.revivedThisGame = false;
      hideOverlay();
      this.spawnTile(true);
      this.spawnTile(true);
      this.updateScore();
      this.persist();
      this.hooks.onGameStart?.({ mode: this.mode, levelIndex: this.levelIndex, dailyDate: this.dailyDate, size: this.size });
    },

    spawnTile(instant) {
      const empty = [];
      for (let r = 0; r < this.size; r++) {
        for (let c = 0; c < this.size; c++) {
          if (!this.grid[r][c]) empty.push({ r, c });
        }
      }
      if (!empty.length) return null;
      const { r, c } = empty[Math.floor(rand() * empty.length)];
      const t = this.createTile(spawnValue(this.mode), r, c);
      if (!instant) {
        t.face.classList.add('appear');
        setTimeout(() => t.face.classList.remove('appear'), CONFIG.anim.appear + 20);
      }
      return t;
    },

    createTile(value, r, c) {
      const el = document.createElement('div');
      el.className = 'tile anim';
      const face = document.createElement('div');
      el.appendChild(face);
      boardEl.appendChild(el);
      const t = { id: this.nextId++, value, r, c, el, face };
      this.tiles.set(t.id, t);
      this.grid[r][c] = t;
      this.styleTile(t);
      return t;
    },

    tryMove(dir) {
      if (this.busy || this.over) return false;
      if (!overlayEl.classList.contains('hidden')) return false;
      const size = this.size;
      const lines = [];
      for (let i = 0; i < size; i++) {
        const line = [];
        for (let j = 0; j < size; j++) {
          let r, c;
          if (dir === 'left')  { r = i; c = j; }
          if (dir === 'right') { r = i; c = size - 1 - j; }
          if (dir === 'up')    { r = j; c = i; }
          if (dir === 'down')  { r = size - 1 - j; c = i; }
          line.push({ tile: this.grid[r][c], r, c });
        }
        lines.push(line);
      }

      const ops = [];
      const mergeRemovals = [];
      const mergeEvents = [];
      let gained = 0;
      let changed = false;

      for (const line of lines) {
        const src = line.filter((x) => x.tile);
        const res = slideLine(src.map((x) => ({ value: x.tile.value })));
        for (const m of res.moves) {
          const from = src[m.index];
          const to = line[m.target];
          ops.push({ tile: from.tile, toR: to.r, toC: to.c });
          if (from.r !== to.r || from.c !== to.c) changed = true;
          if (m.mergedWith !== null && m.mergedWith < m.index) mergeRemovals.push(from.tile);
        }
        for (const mg of res.merges) {
          const to = line[mg.target];
          const survMove = res.moves.find((m) => m.target === mg.target);
          mergeEvents.push({ tile: src[survMove.index].tile, value: mg.value, r: to.r, c: to.c });
          changed = true;
        }
        gained += res.gained;
      }

      if (!changed) {
        // 无效滑动：给即时震动反馈——满盘死滑多，没有反馈会觉得"卡"
        window.TBAudio?.play('error');
        boardEl.classList.remove('shake');
        requestAnimationFrame(() => boardEl.classList.add('shake'));
        setTimeout(() => boardEl.classList.remove('shake'), 160);
        if (isDeadBoard(this.gridValues(), size)) this.gameOver();
        return false;
      }

      this.undoSnapshot = this.snapshotState();
      this.moveCount += 1;
      this.score += gained;

      this.busy = true;
      for (const op of ops) {
        op.tile.r = op.toR;
        op.tile.c = op.toC;
        this.placeTile(op.tile);
      }

      setTimeout(() => {
        for (const t of mergeRemovals) {
          this.tiles.delete(t.id);
          t.el.remove();
        }
        for (const me of mergeEvents) {
          const t = me.tile;
          t.value = me.value;
          t.r = me.r;
          t.c = me.c;
          this.styleTile(t);
          // 弹跳动画重启：用 rAF，避免 offsetWidth 强制同步回流（满盘合并多时的卡顿源）
          t.face.classList.remove('pop');
          requestAnimationFrame(() => t.face.classList.add('pop'));
          window.TBAudio?.play('merge');
          setTimeout(() => t.face.classList.remove('pop'), CONFIG.anim.pop + 20);

          /* 金币里程碑：本盘首次合成 ≥128 的档位（撤销不重置，防刷） */
          if (me.value >= CONFIG.coinThreshold && !this.awardedTiers.has(me.value)) {
            this.awardedTiers.add(me.value);
            const amount = window.Coins ? window.Coins.ladderCoins(me.value) : 0;
            if (amount > 0) {
              this.coinsEarned += amount;
              window.Coins.earn(amount, 'merge:' + me.value);
              this.hooks.onCoinMerge?.(me.value, amount);
            }
          }
        }
        for (let r = 0; r < size; r++) {
          for (let c = 0; c < size; c++) {
            this.grid[r][c] = null;
          }
        }
        for (const t of this.tiles.values()) this.grid[t.r][t.c] = t;

        this.spawnTile(false);
        this.updateScore();
        this.busy = false;

        // 胜利/限步判定（第 12 轮：只有闯关有胜利；经典无终点；每日模式已下线）
        if (this.mode === 'level') {
          const cfg = this.levelCfg;
          if (!this.won) {
            for (const t of this.tiles.values()) {
              if (t.value >= cfg.target) { this.won = true; break; }
            }
            if (!this.won && this.moveCount >= cfg.moves) this.movesExhausted = true;
          }
        }
        this.persist();
        if (this.won && !this.keepPlaying) {
          this.showWin();
        } else if (this.movesExhausted || isDeadBoard(this.gridValues(), size)) {
          this.gameOver();
        }
        this.flushQueue();
      }, CONFIG.anim.slide);
      return true;
    },

    inputMove(dir) {
      if (this.busy) { this.queued = dir; return; }
      this.tryMove(dir);
    },
    flushQueue() {
      if (this.queued) {
        const d = this.queued;
        this.queued = null;
        this.tryMove(d);
      }
    },

    updateScore() {
      scoreEl.textContent = this.score;
      if (this.score > this.best) {
        this.best = this.score;
        window.TBStorage.set(this.mode === 'ent' ? CONFIG.bestKey + '.ent' : CONFIG.bestKey, String(this.best));
      }
      bestEl.textContent = this.best;
      const gameCoinsEl = document.getElementById('game-coins');
      if (gameCoinsEl) gameCoinsEl.textContent = '+' + this.coinsEarned;
      boxScoreEl.classList.remove('bump');
      requestAnimationFrame(() => boxScoreEl.classList.add('bump'));
      btnUndo.disabled = !this.undoSnapshot;
      this.hooks.onScore?.(this.score);
    },

    gridValues() {
      return this.grid.map((row) => row.map((t) => (t ? t.value : 0)));
    },

    snapshotState() {
      return {
        tiles: [...this.tiles.values()].map((t) => ({ value: t.value, r: t.r, c: t.c })),
        score: this.score,
        moveCount: this.moveCount,
        won: this.won,
        keepPlaying: this.keepPlaying,
        over: this.over,
        rngState,
        awardedTiers: [...this.awardedTiers],
        coinsEarned: this.coinsEarned,
        preGameBest: this.preGameBest,
        rewardedThisGame: this.rewardedThisGame,
        revivedThisGame: this.revivedThisGame,
        size: this.size,
        mode: this.mode,
        levelIndex: this.levelIndex,
        levelFails: this.levelFails,
        dailyDate: this.dailyDate,
      };
    },

    /** 撤销一步：经典模式收费（undoPrice），闯关/测试免费；金币不足拒绝 */
    undo(free = true) {
      if (this.mode === 'ent') return false; // 娱乐档无撤销（第 94 轮拍板）：回溯走「时间倒流」技能
      if (!this.undoSnapshot || this.busy) return false;
      if (!free) {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 0;
        if (price > 0 && !window.Coins.spend(price, 'undo')) {
          this.hooks.onToast?.(`金币不足，撤销需要 ${price} 金币`);
          return false;
        }
      }
      const awarded = this.awardedTiers;   // 已发档位不回退（防撤销刷币，Q6）
      const earned = this.coinsEarned;
      this.restoreState(this.undoSnapshot);
      this.awardedTiers = awarded;
      this.coinsEarned = earned;
      this.undoSnapshot = null;
      hideOverlay();
      this.updateScore();
      this.persist();
      return true;
    },

    /* ── 娱乐档技能（第 94 轮）：爆破 / 时间倒流 / 翻倍——均消耗金币、无免费额度、无撤销 ── */
    armedSkill: null,
    SKILLS: {
      blast: { name: '💥 爆破', cost: 10, needTarget: true },
      rewind: { name: '⏪ 时间倒流', cost: 8, needTarget: false },
      double: { name: '✨ 翻倍', cost: 15, needTarget: true },
    },
    armSkill(kind) {
      if (this.mode !== 'ent' || this.over) return false;
      const sk = this.SKILLS[kind];
      if (!sk) return false;
      if (kind === 'rewind') {
        if (!this.undoSnapshot) { this.hooks.onToast?.('没有可回溯的一步'); return false; }
        if (window.Coins && !window.Coins.spend(sk.cost, 'ent-rewind')) {
          this.hooks.onToast?.(`时间倒流需要 ${sk.cost} 金币`);
          return false;
        }
        const awarded = this.awardedTiers, earned = this.coinsEarned;
        this.restoreState(this.undoSnapshot);
        this.awardedTiers = awarded; this.coinsEarned = earned;
        this.undoSnapshot = null;
        hideOverlay();
        this.updateScore();
        this.persist();
        window.TBAudio?.play('win');
        this.hooks.onToast?.(`⏪ 时间倒流（-${sk.cost} 金币）`);
        return true;
      }
      if (this.armedSkill === kind) { this.armedSkill = null; this.hooks.onToast?.('已取消'); return true; } // 再点取消
      this.armedSkill = kind;
      this.hooks.onToast?.(`已选择${sk.name}：点一个方块作为目标`);
      return true;
    },
    skillTarget(r, c) {
      if (!this.armedSkill || this.over || this.busy) return false;
      const kind = this.armedSkill;
      this.armedSkill = null;
      const t = this.grid[r] && this.grid[r][c];
      if (!t) { this.hooks.onToast?.('请点一个方块'); return false; }
      const sk = this.SKILLS[kind];
      if (window.Coins && !window.Coins.spend(sk.cost, 'ent-' + kind)) {
        this.hooks.onToast?.(`金币不足，${sk.name}需要 ${sk.cost} 金币`);
        return false;
      }
      if (kind === 'blast') {
        this.grid[r][c] = null;
        t.el.remove();
        this.tiles.delete(t.id);
        window.TBAudio?.play('skill-blast');
        this.hooks.onToast?.(`💥 爆破（-${sk.cost} 金币）`);
      } else if (kind === 'double') {
        t.value *= 2;
        t.face.className = 'face v' + t.value;
        t.face.textContent = t.value;
        window.TBAudio?.play('coin');
        this.hooks.onToast?.(`✨ 翻倍成 ${t.value}（-${sk.cost} 金币）`);
      }
      this.persist();
      return true;
    },

    restartArm() {
      // 第 68 轮：终局一键重开（进行中仍保留两段确认防误触）
      if (this.over) {
        delete btnRestart.dataset.armed;
        btnRestart.textContent = '重新开始';
        btnRestart.classList.remove('danger');
        btnRestart.classList.add('primary');
        this.newGame();
        return;
      }
      if (btnRestart.dataset.armed === '1') {
        delete btnRestart.dataset.armed;
        btnRestart.textContent = '重新开始';
        btnRestart.classList.remove('danger');
        btnRestart.classList.add('primary');
        this.newGame();
      } else {
        btnRestart.dataset.armed = '1';
        btnRestart.textContent = '确认重开？';
        btnRestart.classList.remove('primary');
        btnRestart.classList.add('danger');
        clearTimeout(this._armTimer);
        this._armTimer = setTimeout(() => {
          delete btnRestart.dataset.armed;
          btnRestart.textContent = '重新开始';
          btnRestart.classList.remove('danger');
          btnRestart.classList.add('primary');
        }, 3000);
      }
    },

    /** 关卡星数：剩余步数越多星越高 */
    levelStars() {
      const used = this.moveCount / this.levelCfg.moves;
      return used <= 0.6 ? 3 : used <= 0.85 ? 2 : 1;   // 第 58 轮：3★≈认真玩家水平
    },

    /** 对局结算：保底 + 纪录 + 模式奖励 + 统计/成就（只发一次） */
    settleGameReward() {
      if (this.rewardedThisGame) return;
      this.rewardedThisGame = true;
      const isRecord = this.score > 0 && this.score > this.preGameBest;
      const res = window.Coins
        ? window.Coins.claimGameFinish({ moves: this.moveCount, score: this.score, isRecord })
        : { total: 0, breakdown: [] };
      if (res.total > 0) this.coinsEarned += res.total;
      let modeReward = 0;
      const modeInfo = { mode: this.mode };
      if (window.Coins) {
        if (this.mode === 'level' && this.won) {
          const stars = this.levelStars();
          const r = window.Coins.claimLevelClear(this.levelIndex, stars, this.levelCfg.coins);
          modeReward += r.total;
          Object.assign(modeInfo, { level: this.levelIndex + 1, stars, levelCoins: this.levelCfg.coins });
        }
        if (modeReward > 0) this.coinsEarned += modeReward;
        this.newAchievements = window.Coins.recordGameEnd({
          maxTile: Math.max(...this.gridValues().flat()),
          score: this.score,
        });
      }
      this.hooks.onGameEnd?.({
        reward: res.total + modeReward, isRecord, coinsEarned: this.coinsEarned,
        breakdown: res.breakdown, ...modeInfo,
      });
      const gameCoinsEl = document.getElementById('game-coins');
      if (gameCoinsEl) gameCoinsEl.textContent = '+' + this.coinsEarned;
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
    },

    showWin() {
      if (this.mode === 'level') this.levelFails[this.levelIndex] = 0;   // 连败辅助清零（第 58 轮）
      this.settleGameReward();
      overlayEl.className = 'win';
      overlayActionsEl.innerHTML = '';
      if (this.mode === 'level') {
        const stars = this.levelStars();
        overlayTitleEl.textContent = '🎉 关卡通过！';
        overlaySubEl.textContent = `第 ${this.levelIndex + 1} 关 · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · 本局金币 +${this.coinsEarned}`;
        if (this.levelIndex + 1 < LEVELS.length) {
          const next = document.createElement('button');
          next.className = 'primary';
          next.textContent = '下一关';
          next.addEventListener('click', () => {
            const idx = window.Coins ? window.Coins.state.levelProgress : this.levelIndex + 1;
            this.newGame({ mode: 'level', levelIndex: Math.min(idx, LEVELS.length - 1) });
          });
          overlayActionsEl.append(next);
        }
        const again = document.createElement('button');
        again.textContent = '再来一次';
        again.addEventListener('click', () => this.newGame({ mode: 'level', levelIndex: this.levelIndex }));
        const back = document.createElement('button');
        back.textContent = '回大厅';
        back.addEventListener('click', () => { this.hooks.onBackToHub?.(); });
        overlayActionsEl.append(again, back);
      } else {
        overlayTitleEl.textContent = '🎉 你赢了！';
        overlaySubEl.textContent = `合出 ${CONFIG.winTile}！本局金币 +${this.coinsEarned}`;
        const cont = document.createElement('button');
        cont.className = 'primary';
        cont.textContent = '继续挑战';
        cont.addEventListener('click', () => {
          this.keepPlaying = true;
          hideOverlay();
          this.persist();
        });
        const again = document.createElement('button');
        again.textContent = '重新开始';
        again.addEventListener('click', () => this.newGame({ mode: this.mode }));
        overlayActionsEl.append(cont, again);
      }
      overlayEl.classList.remove('hidden');
      this.persist();
    },

    gameOver() {
      this.over = true;
      if (this.mode === 'level' && !this.won) {
        this.levelFails[this.levelIndex] = (this.levelFails[this.levelIndex] | 0) + 1;   // 连败辅助计数
      }
      this.settleGameReward();
      overlayEl.className = 'over';
      overlayTitleEl.textContent = this.movesExhausted ? '步数用尽' : '游戏结束';
      overlaySubEl.textContent = this.mode === 'level'
        ? `第 ${this.levelIndex + 1} 关 · 目标 ${this.levelCfg.target} · 本局金币 +${this.coinsEarned}`
        : `分数 ${this.score} · 移动 ${this.moveCount} 步 · 本局金币 +${this.coinsEarned}`;
      overlayActionsEl.innerHTML = '';
      const R = window.Coins ? window.Coins.REWARDS : { revivePrice: 200 };
      if (this.undoSnapshot && !this.revivedThisGame) {
        const canAfford = window.Coins && window.Coins.state.wallet >= R.revivePrice;
        const rev = document.createElement('button');
        rev.id = 'btn-revive';
        rev.className = canAfford ? 'primary' : '';
        rev.textContent = canAfford ? `↩ 后悔一步 · ${R.revivePrice}` : `后悔一步 · 金币不足`;
        if (canAfford) rev.addEventListener('click', () => this.revive());
        else rev.disabled = true;
        overlayActionsEl.append(rev);
      }
      const again = document.createElement('button');
      again.className = overlayActionsEl.children.length ? '' : 'primary';
      again.textContent = '再来一局';
      again.addEventListener('click', () => this.newGame());
      const back = document.createElement('button');
      back.textContent = '回大厅';
      back.addEventListener('click', () => { this.hooks.onBackToHub?.(); });
      overlayActionsEl.append(again, back);
      overlayEl.classList.remove('hidden');
      this.persist();
    },

    /** 「后悔一步」：金币换一次回到终局前（每盘限 1 次） */
    revive() {
      if (!this.undoSnapshot || this.revivedThisGame || this.busy) return false;
      const price = window.Coins.REWARDS.revivePrice;
      if (!window.Coins.spend(price, 'revive')) return false;
      this.revivedThisGame = true;
      this.undo(true);   // 复活已付费，撤销本身免费
      this.hooks.onRevive?.(price);
      this.persist();
      return true;
    },

    persist() {
      try {
        window.TBStorage.set(CONFIG.storageKey, JSON.stringify(this.snapshotState()));
      } catch (e) { /* 忽略 */ }
    },

    restore() {
      try {
        const raw = window.TBStorage.get(CONFIG.storageKey);
        if (!raw) return false;
        const s = JSON.parse(raw);
        if (!s || !Array.isArray(s.tiles) || s.tiles.length < 2) return false;
        if (s.mode) this.mode = s.mode;
        this.levelIndex = s.levelIndex | 0;
        this.levelFails = (s.levelFails && typeof s.levelFails === 'object') ? s.levelFails : {};
        this.levelCfg = this.mode === 'level' ? (LEVELS[this.levelIndex] ?? LEVELS[0]) : null;
      // 连败辅助（第 58 轮）：同一关连败 ≥2 次起限步 +10%/次，封顶 +30%（动态降难）
      if (this.levelCfg) {
        const fails = this.levelFails[this.levelIndex] | 0;
        const bonus = fails >= 2 ? Math.min(0.3, (fails - 1) * 0.1) : 0;
        this.levelBonusMoves = Math.round(this.levelCfg.moves * bonus);
        this.levelCfg = { ...this.levelCfg, moves: this.levelCfg.moves + this.levelBonusMoves };
      } else {
        this.levelBonusMoves = 0;
      }
        if (s.dailyDate) this.dailyDate = s.dailyDate;
        if (s.size && s.size !== this.size) { this.size = s.size; this.buildGrid(); }
        this.restoreState(s);
        this.awardedTiers = new Set(Array.isArray(s.awardedTiers) ? s.awardedTiers : []);
        this.coinsEarned = s.coinsEarned | 0;
        this.preGameBest = s.preGameBest | 0;
        this.rewardedThisGame = !!s.rewardedThisGame;
        this.revivedThisGame = !!s.revivedThisGame;
        if (s.over) this.gameOver();
        else if (s.won && !s.keepPlaying) this.showWin();
        return true;
      } catch (e) { return false; }
    },

    restoreState(s) {
      for (const t of this.tiles.values()) t.el.remove();
      this.tiles.clear();
      this.grid = Array.from({ length: this.size }, () => Array(this.size).fill(null));
      this.score = s.score | 0;
      this.moveCount = s.moveCount | 0;
      this.won = !!s.won;
      this.keepPlaying = !!s.keepPlaying;
      this.over = !!s.over;
      rngState = (s.rngState ?? rngState) >>> 0;
      for (const t of s.tiles) this.createTile(t.value, t.r, t.c);
      this.updateScore();
    },

    bindInput() {
      document.addEventListener('keydown', (e) => {
        const map = {
          ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
          a: 'left', d: 'right', w: 'up', s: 'down',
          A: 'left', D: 'right', W: 'up', S: 'down',
        };
        const dir = map[e.key];
        if (dir && !document.getElementById('view-game').classList.contains('hidden')) {
          e.preventDefault();
          this.inputMove(dir);
        }
      });

      // 触摸滑动：划过阈值立即触发（跟手），而非等抬手——真机低延迟的关键
      let sx = 0, sy = 0, tracking = false, fired = false;
      boardEl.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        if (!t) return;
        sx = t.clientX; sy = t.clientY;
        tracking = true; fired = false;
      }, { passive: true });
      boardEl.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        e.preventDefault();
        if (fired) return;
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        const adx = Math.abs(dx), ady = Math.abs(dy);
        if (Math.max(adx, ady) < CONFIG.inputThresholdPx) return;
        fired = true;
        if (adx > ady) this.inputMove(dx > 0 ? 'right' : 'left');
        else this.inputMove(dy > 0 ? 'down' : 'up');
      }, { passive: false });
      boardEl.addEventListener('touchend', () => { tracking = false; }, { passive: true });

      btnUndo.addEventListener('click', async () => {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
        const paid = this.mode === 'classic';
        if (window.UIConfirm) {
          const ok = await window.UIConfirm('确认撤销一步？', paid ? `将花费 ${price} 金币 · 余额 ${window.Coins.state.wallet}` : '本模式撤销免费');
          if (!ok) return;
        }
        this.undo(!paid);
      });
      btnRestart.addEventListener('click', () => this.restartArm());
      // 娱乐档技能：点击方块作为目标（第 94 轮）
      document.getElementById('g2-blast')?.addEventListener('click', () => this.armSkill('blast'));
      document.getElementById('g2-rewind')?.addEventListener('click', () => this.armSkill('rewind'));
      document.getElementById('g2-double')?.addEventListener('click', () => this.armSkill('double'));
      boardEl.addEventListener('click', (e) => {
        if (this.mode !== 'ent' || !this.armedSkill) return;
        const rect = boardEl.getBoundingClientRect();
        const { cell, gap, pad } = this.geom;
        const x = e.clientX - rect.left - pad, y = e.clientY - rect.top - pad;
        const c = Math.floor(x / (cell + gap)), r = Math.floor(y / (cell + gap));
        if (r < 0 || c < 0 || r >= this.size || c >= this.size) return;
        this.skillTarget(r, c);
      });
    },
  };

  function hideOverlay() { overlayEl.classList.add('hidden'); }

  window.Game2048 = Game;
  window.Game2048Config = CONFIG;

  /* ═══════ 测试接口（verify / game-qa 的 verify 命令使用；盲玩不允许调用） ═══════ */
  window.__game2048 = {
    config: CONFIG,
    snapshot() {
      return {
        size: Game.size,
        board: Game.gridValues(),
        score: Game.score,
        best: Game.best,
        moveCount: Game.moveCount,
        won: Game.won,
        keepPlaying: Game.keepPlaying,
        over: Game.over,
        busy: Game.busy,
        tilesCount: Game.tiles.size,
        awardedTiers: [...Game.awardedTiers],
        coinsEarned: Game.coinsEarned,
        rewardedThisGame: Game.rewardedThisGame,
        revivedThisGame: Game.revivedThisGame,
        mode: Game.mode,
        levelIndex: Game.levelIndex,
        movesExhausted: Game.movesExhausted,
        dailyDate: Game.dailyDate,
      };
    },
    newGame(options) { return Game.newGame(options || {}); },
    LEVELS,
    slideLine,
    isDeadBoard,
    evaluateMove(dir) {
      const size = Game.size;
      const before = Game.gridValues();
      let changed = false, gained = 0;
      for (let i = 0; i < size; i++) {
        const line = [];
        for (let j = 0; j < size; j++) {
          let r, c;
          if (dir === 'left')  { r = i; c = j; }
          if (dir === 'right') { r = i; c = size - 1 - j; }
          if (dir === 'up')    { r = j; c = i; }
          if (dir === 'down')  { r = size - 1 - j; c = i; }
          line.push({ value: before[r][c] });
        }
        const src = line.filter((x) => x.value !== 0);
        const res = slideLine(src.map((x) => ({ value: x.value })));
        for (const m of res.moves) {
          if (src[m.index] !== line[m.target]) changed = true;
        }
        if (res.merges.length) changed = true;
        gained += res.gained;
      }
      return { changed, gained };
    },
    simulateSpawns(n) {
      let two = 0, four = 0;
      for (let i = 0; i < n; i++) (spawnValue() === 2 ? two++ : four++);
      return { two, four, twoRatio: two / n };
    },
    /** 构造指定盘面（场景测试用）；undoFrom 可传入 captureState() 结果作为撤销快照 */
    setupBoard(board, { score = 0, undoFrom = null, moveCount = 0 } = {}) {
      for (const t of Game.tiles.values()) t.el.remove();
      Game.tiles.clear();
      Game.grid = Array.from({ length: Game.size }, () => Array(Game.size).fill(null));
      for (let r = 0; r < board.length; r++) {
        for (let c = 0; c < board[r].length; c++) {
          if (board[r][c]) Game.createTile(board[r][c], r, c);
        }
      }
      Game.score = score;
      Game.moveCount = moveCount;
      Game.won = false;
      Game.keepPlaying = false;
      Game.over = false;
      Game.undoSnapshot = undoFrom ? JSON.parse(JSON.stringify(undoFrom)) : null;
      Game.awardedTiers = new Set();
      Game.coinsEarned = 0;
      hideOverlay();
      Game.updateScore();
      Game.persist();
    },
    /** 导出完整对局状态（undoFrom 场景构造用） */
    captureState() { return JSON.parse(JSON.stringify(Game.snapshotState())); },
    move(dir) { return Game.tryMove(dir); },
    restart() { return Game.newGame(); },
    undo() { return Game.undo(); },
    armSkill(k) { return Game.armSkill(k); },
    skillTarget(r, c) { return Game.skillTarget(r, c); },
    firstTile() { for (const t of Game.tiles.values()) return { r: t.r, c: t.c, value: t.value }; return null; },
    tileValues() { return [...Game.tiles.values()].map((t) => t.value); },
  };
})();
