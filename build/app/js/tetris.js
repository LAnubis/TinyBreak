/**
 * ═══════════════════════════════════════════════════════════════
 *  俄罗斯方块 · Tetris —— 碎片小盒（经典无尽模式）
 * ═══════════════════════════════════════════════════════════════
 *  玩法：10×20 标准棋盘；七种块旋转下落；满行消除；每 10 行升一级提速。
 *  目标：挑战最高积分 / 最高消除行数（无尽，堆顶判负结算）。
 *  计分：单次消 1/2/3/4 行 = 100/300/500/800 × 等级。
 *  金币：单次消 1/2/3/4 行 = +1/+2/+3/+5（CONFIG.lineCoins 可调），
 *        消行实时入账（第 106 轮）；对局结算另按 Coins 口径：保底 +2、破纪录 +5。
 *  教训吸收（参考仓库 lessons-learned）：消行自底向上重建（防 splice 索引错位）、
 *    旋转用整套 4×4 预置帧 + 踢墙偏移（防 I/O/S/Z 旋转漂移）。
 *  操作：键盘 ←→↑↓/空格；触屏按钮；棋盘滑动+点按旋转。
 *  测试接口：window.__tetris（盲玩验收不允许调用）
 */
(() => {
  'use strict';

  /* ═══════════════════════════ 参数 ═══════════════════════════ */
  const CONFIG = {
    cols: 10,
    rows: 20,
    storageKey: 'tetris.state.v1',
    linesPerLevel: 10,
    lineScores: [0, 100, 300, 500, 800],     // × 等级
    lineCoins: [0, 1, 2, 3, 5],             // ★ 消行金币：单/双/三/四消（方案 B，可调）
    dropMsBase: 800,
    dropMsStep: 70,
    dropMsMin: 80,
    // 2026-12-09 QA 整改 P1：马拉松 / 限时挑战
    marathonLevel: 15,        // 马拉松目标：升到 15 级即通关
    timedMs: 120000,          // 限时挑战：2 分钟冲分
  };

  /* 七种块 × 4 旋转态（4×4 预置帧，防旋转漂移） */
  const PIECES = {
    I: ['0000111100000000', '0010001000100010', '0000000011110000', '0100010001000100'],
    O: ['0110011000000000', '0110011000000000', '0110011000000000', '0110011000000000'],
    T: ['0100111000000000', '0100011001000000', '0000111001000000', '0100110001000000'],
    S: ['0110110000000000', '0100011000100000', '0000011011000000', '1000110001000000'],
    Z: ['1100011000000000', '0010011001000000', '0000110001100000', '0100110010000000'],
    J: ['1000111000000000', '0110010001000000', '0000111000100000', '0100010011000000'],
    L: ['0010111000000000', '0100010001100000', '0000111010000000', '1100010001000000'],
  };
  const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  const KICKS = [[0, 0], [0, 1], [0, -1], [0, 2], [0, -2], [1, 0], [-1, 0], [2, 0], [-2, 0]];

  function cellsOf(type, rot) {
    const bits = PIECES[type][(rot % 4 + 4) % 4];
    const out = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (bits[r * 4 + c] === '1') out.push({ r, c });
    return out;
  }

  /* ═══════════════════════════ DOM ═══════════════════════════ */
  const $ = (s) => document.querySelector(s);
  const boardEl = document.getElementById('tt-board');
  const nextEl = document.getElementById('tt-next');
  const scoreEl = document.getElementById('tt-score');
  const linesEl = document.getElementById('tt-lines');
  const earnEl = document.getElementById('tt-earn');
  const bestEl = document.getElementById('tt-best');
  const overlayEl = document.getElementById('tt-overlay');
  const overlayBigEl = document.getElementById('tt-overlay-big');
  const overlaySubEl = document.getElementById('tt-overlay-sub');
  const btnRestart = document.getElementById('tt-restart');

  let rng = Math.random;
  let cells = [];
  let timer = null;
  let clockTimer = null;

  /* ═══════════════════════════ 游戏状态 ═══════════════════════════ */
  const T = {
    hooks: {},
    board: [],
    piece: null,
    next: null,
    score: 0, lines: 0, level: 1, maxLevel: 1,
    piecesPlaced: 0,
    tetrisCount: 0,
    over: false,
    started: false,
    startTs: 0,
    elapsedMs: 0,
    coinsEarned: 0,
    newAchievements: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.buildGrid();
      this.restore() || this.newGame();
      this.bindInput();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.stopTimer();
        else if (!this.over && this.started) this.startTimer();
      });
    },

    buildGrid() {
      if (boardEl.dataset.ready) return;
      boardEl.dataset.ready = '1';
      boardEl.style.gridTemplateColumns = `repeat(${CONFIG.cols}, 1fr)`;
      cells = [];
      for (let r = 0; r < CONFIG.rows; r++) {
        const row = [];
        for (let c = 0; c < CONFIG.cols; c++) {
          const el = document.createElement('div');
          el.className = 'tt-cell';
          boardEl.appendChild(el);
          row.push(el);
        }
        cells.push(row);
      }
    },

    /** 记录（菜单/结算显示） */
    records() {
      const g = window.Coins ? window.Coins.gameStats('tetris') : {};
      return { bestScore: g.bestScore | 0, bestLines: g.bestLines | 0, bestTimed: g.bestTimed | 0, bestMarathonLevel: g.bestMarathonLevel | 0 };
    },

    /* ── 对局流程（经典无尽 / 马拉松 / 限时挑战） ── */
    newGame(mode) {
      this.mode = mode || 'endless';
      this.board = Array.from({ length: CONFIG.rows }, () => new Array(CONFIG.cols).fill(''));
      this.level = 1;
      this.maxLevel = 1;
      this.score = 0; this.lines = 0; this.piecesPlaced = 0; this.tetrisCount = 0;
      this.over = false;
      this.started = true;
      this.startTs = Date.now();
      this.elapsedMs = 0;
      this.coinsEarned = 0;
      this.deadlineTs = this.mode === 'timed' ? Date.now() + CONFIG.timedMs : 0;
      this.newAchievements = null;
      this.next = TYPES[Math.floor(rng() * TYPES.length)];
      this.spawn();
      hideOverlay();
      this.render();
      this.startTimer();
      this.startClock();
      this.persist();
      this.hooks.onGameStart?.({ game: 'tetris', mode: this.mode });
    },

    spawn() {
      const type = this.next || TYPES[Math.floor(rng() * TYPES.length)];
      this.next = TYPES[Math.floor(rng() * TYPES.length)];
      this.piece = { type, rot: 0, r: 0, c: (CONFIG.cols >> 1) - 2 };
      if (this.collide(this.piece, 0, 0, this.piece.rot)) {
        this.settleGameOver();
        return false;
      }
      return true;
    },

    collide(p, dr, dc, rot) {
      for (const cell of cellsOf(p.type, rot)) {
        const r = p.r + cell.r + dr, c = p.c + cell.c + dc;
        if (r < 0 || r >= CONFIG.rows || c < 0 || c >= CONFIG.cols) return true;
        if (this.board[r][c]) return true;
      }
      return false;
    },

    move(dc) {
      if (this.over || !this.piece) return false;
      if (this.collide(this.piece, 0, dc, this.piece.rot)) return false;
      this.piece.c += dc;
      window.TBAudio?.play('move');
      this.render();
      return true;
    },

    rotate() {
      if (this.over || !this.piece) return false;
      const target = (this.piece.rot + 1) % 4;
      for (const [dr, dc] of KICKS) {
        if (!this.collide(this.piece, dr, dc, target)) {
          this.piece.r += dr; this.piece.c += dc; this.piece.rot = target;
          window.TBAudio?.play('tap');
          this.render();
          return true;
        }
      }
      return false;
    },

    softDrop() {
      if (this.over || !this.piece) return false;
      if (this.collide(this.piece, 1, 0, this.piece.rot)) { this.lock(); return true; }
      this.piece.r += 1;
      this.render();
      return true;
    },

    hardDrop() {
      if (this.over || !this.piece) return false;
      let n = 0;
      while (!this.collide(this.piece, 1, 0, this.piece.rot)) { this.piece.r += 1; n++; }
      this.score += n;
      this.lock();
      return true;
    },

    gravity() {
      if (this.over || !this.piece) return;
      if (this.collide(this.piece, 1, 0, this.piece.rot)) this.lock();
      else { this.piece.r += 1; this.render(); }
    },

    /** 落子固化 + 消行（教训：自底向上整体重建，杜绝 splice 索引错位） */
    lock() {
      const p = this.piece;
      for (const cell of cellsOf(p.type, p.rot)) {
        const r = p.r + cell.r, c = p.c + cell.c;
        if (r >= 0 && r < CONFIG.rows && c >= 0 && c < CONFIG.cols) this.board[r][c] = p.type;
      }
      this.piece = null;
      this.piecesPlaced += 1;
      window.TBAudio?.play('stone');

      const kept = this.board.filter((row) => !row.every((v) => v));
      const cleared = CONFIG.rows - kept.length;
      while (kept.length < CONFIG.rows) kept.unshift(new Array(CONFIG.cols).fill(''));
      this.board = kept;

      if (cleared > 0) {
        this.lines += cleared;
        this.score += (CONFIG.lineScores[cleared] || 800) * this.level;
        const coins = CONFIG.lineCoins[cleared] || 0;
        this.coinsEarned += coins;
        // 第 106 轮：消行金币实时入账（此前只进显示不进钱包，与收支表口径冲突）
        if (coins > 0 && window.Coins) window.Coins.earn(coins, 'tetris-line');
        if (cleared === 4) {
          this.tetrisCount += 1;
          window.TBAudio?.play('skill-blast');
          this.hooks.onToast?.(`🔥 完美四连！+${coins} 金币`);
        } else if (cleared === 3) {
          window.TBAudio?.play('line');
          this.hooks.onToast?.(`✨ 三消！+${coins} 金币`);
        } else {
          window.TBAudio?.play('line');
        }
        const lv = Math.floor(this.lines / CONFIG.linesPerLevel) + 1;
        if (lv > this.level) {
          this.level = lv;
          this.maxLevel = Math.max(this.maxLevel, lv);
          this.startTimer();
          window.TBAudio?.play('coin');
          this.hooks.onToast?.(`🎉 升级！等级 ${lv}`);
          if (this.mode === 'marathon' && this.level >= CONFIG.marathonLevel) {
            this.settleGameOver('marathon');      // 马拉松：升到目标级即通关
            return;
          }
        }
      }
      this.spawn();
      this.render();
      this.persist();
    },

    settleGameOver(kind) {
      kind = kind || 'gameover';
      this.over = true;
      this.stopTimer();
      this.stopClock();
      this.elapsedMs = Date.now() - this.startTs;
      let isRecord = false;
      if (window.Coins) {
        const g = window.Coins.gameStats('tetris');
        g.games = (g.games | 0) + 1;
        g.totalLines = (g.totalLines | 0) + this.lines;
        g.tetrisCount = (g.tetrisCount | 0) + this.tetrisCount;
        g.maxLevel = Math.max(g.maxLevel | 0, this.maxLevel);
        let recParts = [];
        if (!(g.bestScore > 0) || this.score > (g.bestScore | 0)) {
          g.bestScore = this.score;
          recParts.push('积分');
          isRecord = true;
        }
        if (!(g.bestLines > 0) || this.lines > (g.bestLines | 0)) {
          g.bestLines = this.lines;
          recParts.push('消除行数');
          isRecord = true;
        }
        if (this.mode === 'timed') {
          if (!(g.bestTimed > 0) || this.score > (g.bestTimed | 0)) { g.bestTimed = this.score; recParts.push('限时积分'); isRecord = true; }
        }
        if (this.mode === 'marathon') {
          if ((g.bestMarathonLevel | 0) < this.maxLevel) { g.bestMarathonLevel = this.maxLevel; recParts.push('马拉松等级'); isRecord = true; }
          if (kind === 'marathon') g.marathonWin = (g.marathonWin | 0) + 1;
        }
        this._recParts = recParts;
        const res = window.Coins.claimGameFinish({ moves: this.piecesPlaced, score: this.score, isRecord });
        this.coinsEarned += res.total | 0;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.render();
      overlayBigEl.textContent = kind === 'marathon' ? '🎉 马拉松通关' : kind === 'timeup' ? '⏰ 时间到' : '游戏结束';
      overlaySubEl.innerHTML =
        `积分 <b>${this.score.toLocaleString('en-US')}</b> · 消除 <b>${this.lines}</b> 行 · 等级 ${this.level} · 本局金币 +${this.coinsEarned}` +
        (isRecord ? `<br>🏆 新纪录：${(this._recParts || []).join(' / ')}` : '');
      overlayEl.classList.remove('hidden');
      window.TBAudio?.play('error');
      this.hooks.onGameEnd?.({
        game: 'tetris', score: this.score, lines: this.lines, level: this.level,
        pieces: this.piecesPlaced, timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord,
      });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
    },

    /* ── 渲染 ── */
    render() {
      const ghost = this.piece ? this.ghostPiece() : null;
      for (let r = 0; r < CONFIG.rows; r++) {
        for (let c = 0; c < CONFIG.cols; c++) {
          const el = cells[r][c];
          const v = this.board[r][c];
          el.className = 'tt-cell' + (v ? ' tt-' + v : '');
        }
      }
      if (this.piece) {
        for (const cell of cellsOf(this.piece.type, this.piece.rot)) {
          const r = this.piece.r + cell.r, c = this.piece.c + cell.c;
          if (r >= 0 && r < CONFIG.rows && c >= 0 && c < CONFIG.cols) {
            cells[r][c].className = 'tt-cell tt-' + this.piece.type;
          }
        }
      }
      if (ghost) {
        for (const cell of ghost) {
          const el = cells[cell.r]?.[cell.c];
          if (el && el.className === 'tt-cell') el.className = 'tt-cell tt-ghost';
        }
      }
      if (nextEl) {
        nextEl.innerHTML = '';
        const bits = this.next ? PIECES[this.next][0] : '';
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            const el = document.createElement('div');
            el.className = 'tt-cell' + (bits && bits[r * 4 + c] === '1' ? ' tt-' + this.next : '');
            nextEl.appendChild(el);
          }
        }
      }
      scoreEl.textContent = this.score.toLocaleString('en-US');
      linesEl.textContent = this.lines;
      earnEl.textContent = '+' + this.coinsEarned;
      const rec = this.records();
      bestEl.textContent = Math.max(rec.bestScore, this.score).toLocaleString('en-US');
      this.renderModeInfo();
    },

    ghostPiece() {
      if (!this.piece) return null;
      let d = 0;
      while (!this.collide(this.piece, d + 1, 0, this.piece.rot)) d++;
      return cellsOf(this.piece.type, this.piece.rot).map((cell) => ({ r: this.piece.r + cell.r + d, c: this.piece.c + cell.c }));
    },

    /* ── 计时 ── */
    startTimer() {
      this.stopTimer();
      const ms = Math.max(CONFIG.dropMsMin, CONFIG.dropMsBase - (this.level - 1) * CONFIG.dropMsStep);
      timer = setInterval(() => this.gravity(), ms);
    },
    stopTimer() { if (timer) { clearInterval(timer); timer = null; } },

    /* ── 模式时钟（限时倒计时 / 等级·目标显示） ── */
    startClock() {
      this.stopClock();
      clockTimer = setInterval(() => {
        if (this.over) { this.stopClock(); return; }
        this.renderModeInfo();
        if (this.mode === 'timed' && Date.now() >= this.deadlineTs) this.settleGameOver('timeup');
      }, 500);
    },
    stopClock() { if (clockTimer) { clearInterval(clockTimer); clockTimer = null; } },
    renderModeInfo() {
      const el = document.getElementById('tt-mode-info');
      const label = document.getElementById('tt-mode-label');
      if (!el) return;
      if (this.mode === 'timed') {
        const s = Math.max(0, Math.ceil((this.deadlineTs - Date.now()) / 1000));
        el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        if (label) label.textContent = '剩余';
      } else if (this.mode === 'marathon') {
        el.textContent = `${this.level} / ${CONFIG.marathonLevel}`;
        if (label) label.textContent = '目标';
      } else {
        el.textContent = '等级 ' + this.level;
        if (label) label.textContent = '等级';
      }
    },

    /* ── 存档 ── */
    snapshotState() {
      return {
        board: this.board.map((row) => row.slice()),
        piece: this.piece ? { ...this.piece } : null,
        next: this.next,
        score: this.score, lines: this.lines, level: this.level, maxLevel: this.maxLevel,
        piecesPlaced: this.piecesPlaced, tetrisCount: this.tetrisCount,
        over: this.over, started: this.started, elapsedMs: this.elapsedMs, coinsEarned: this.coinsEarned,
        mode: this.mode || 'endless', deadlineTs: this.deadlineTs | 0,
      };
    },
    restoreState(s) {
      this.board = s.board.map((row) => row.slice());
      this.piece = s.piece ? { ...s.piece } : null;
      this.next = s.next;
      this.score = s.score | 0; this.lines = s.lines | 0;
      this.level = s.level | 0 || 1; this.maxLevel = s.maxLevel | 0 || this.level;
      this.piecesPlaced = s.piecesPlaced | 0;
      this.tetrisCount = s.tetrisCount | 0;
      this.over = !!s.over;
      this.started = !!s.started;
      this.mode = s.mode || 'endless';
      this.deadlineTs = s.deadlineTs | 0;
      this.startTs = this.started && !s.over ? Date.now() : 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.coinsEarned = s.coinsEarned | 0;
      if (!this.piece && !this.over) this.spawn();
      this.render();
      if (this.started && !this.over) this.startClock();
    },
    persist() {
      try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(this.snapshotState())); } catch (e) { /* 忽略 */ }
    },
    restore() {
      try {
        const raw = window.TBStorage.get(CONFIG.storageKey);
        if (!raw) return false;
        const s = JSON.parse(raw);
        if (!s || !Array.isArray(s.board) || s.board.length !== CONFIG.rows) return false;
        this.restoreState(s);
        if (s.over) { hideOverlay(); this.stopTimer(); }
        else this.startTimer();
        return true;
      } catch (e) { return false; }
    },

    /* ── 输入 ── */
    bindInput() {
      document.addEventListener('keydown', (e) => {
        if (document.getElementById('view-tetrisgame').classList.contains('hidden') || this.over) return;
        const map = { ArrowLeft: () => this.move(-1), ArrowRight: () => this.move(1), ArrowDown: () => this.softDrop(), ArrowUp: () => this.rotate(), ' ': () => this.hardDrop() };
        const fn = map[e.key];
        if (fn) { e.preventDefault(); fn(); this.persist(); }
      });
      const act = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => { fn(); this.persist(); });
      };
      act('tt-left', () => this.move(-1));
      act('tt-right', () => this.move(1));
      act('tt-rotate', () => this.rotate());
      act('tt-soft', () => this.softDrop());
      act('tt-hard', () => this.hardDrop());
      // 棋盘滑动 + 点按旋转
      let sx = 0, sy = 0, tracking = false, fired = false;
      boardEl.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        if (!t) return;
        sx = t.clientX; sy = t.clientY; tracking = true; fired = false;
      }, { passive: true });
      boardEl.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        e.preventDefault();
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          this.move(dx > 0 ? 1 : -1);
          sx = t.clientX; sy = t.clientY;
        } else if (dy > 0) {
          this.softDrop();
          sx = t.clientX; sy = t.clientY;
        }
        fired = true;
      }, { passive: false });
      boardEl.addEventListener('touchend', (e) => {
        if (tracking && !fired && e.changedTouches[0]) {
          const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) this.rotate();
        }
        tracking = false;
      }, { passive: true });
      btnRestart.addEventListener('click', (e) => {
        // 第 68 轮：终局一键重开（进行中仍保留两段确认防误触）
        if (this.over) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          this.newGame();
          return;
        }
        if (e.currentTarget.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          this.newGame();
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

  window.GameTetris = T;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__tetris = {
    config: CONFIG,
    snapshot() {
      return {
        board: T.board.map((row) => row.slice()),
        piece: T.piece ? { ...T.piece } : null,
        next: T.next,
        score: T.score, lines: T.lines, level: T.level, maxLevel: T.maxLevel,
        piecesPlaced: T.piecesPlaced, tetrisCount: T.tetrisCount,
        coinsEarned: T.coinsEarned, over: T.over,
      };
    },
    records() { return T.records(); },
    newGame(mode) { return T.newGame(mode); },
    /** verify 用：限时挑战直接跳到截止点（下一个时钟 tick 触发时间到） */
    forceTimeout() { T.deadlineTs = Date.now() - 1; return true; },
    move(d) { return T.move(d); },
    rotate() { return T.rotate(); },
    softDrop() { return T.softDrop(); },
    hardDrop() { return T.hardDrop(); },
    /** 直接摆盘 + 指定当前块（verify 用） */
    setupBoard(board, piece = null, opts = {}) {
      T.board = board.map((row) => row.slice());
      T.piece = piece ? { ...piece } : null;
      T.next = opts.next || 'T';
      T.score = opts.score | 0;
      T.lines = opts.lines | 0;
      T.level = opts.level | 0 || 1;
      T.maxLevel = T.level;
      T.piecesPlaced = opts.piecesPlaced | 0;
      T.tetrisCount = opts.tetrisCount | 0;
      T.coinsEarned = opts.coinsEarned | 0;
      T.over = false;
      T.started = true;
      T.startTs = Date.now();
      T.stopTimer();
      T.render();
      T.persist();
    },
    spawn() { return T.spawn(); },
  };
})();
