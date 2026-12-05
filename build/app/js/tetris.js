/**
 * ═══════════════════════════════════════════════════════════════
 *  俄罗斯方块 · Tetris —— 碎片小盒
 * ═══════════════════════════════════════════════════════════════
 *  玩法：10×20 标准棋盘；七种块旋转下落；满行消除；每 10 行升一级提速。
 *  计分：单次消 1/2/3/4 行 = 100/300/500/800 × 等级。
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
    dropMsBase: 800,
    dropMsStep: 70,                           // 每级提速
    dropMsMin: 80,
    startLevels: { easy: 1, medium: 3, hard: 5, expert: 7 },   // 兼容旧存档
    levelCount: 12,
    levelCoins: [20, 30, 45, 60, 80, 100, 125, 155, 190, 230, 280, 340],   // 首通奖励
    /** 12 关线性闯关：起始速度与目标行数递进 */
    levels: [
      { startLevel: 1, targetLines: 5 },
      { startLevel: 1, targetLines: 8 },
      { startLevel: 2, targetLines: 8 },
      { startLevel: 2, targetLines: 10 },
      { startLevel: 3, targetLines: 10 },
      { startLevel: 3, targetLines: 12 },
      { startLevel: 4, targetLines: 12 },
      { startLevel: 4, targetLines: 15 },
      { startLevel: 5, targetLines: 15 },
      { startLevel: 5, targetLines: 18 },
      { startLevel: 6, targetLines: 20 },
      { startLevel: 7, targetLines: 20 },
    ],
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
  const targetEl = document.getElementById('tt-target');
  const bestEl = document.getElementById('tt-best');
  const overlayEl = document.getElementById('tt-overlay');
  const overlayBigEl = document.getElementById('tt-overlay-big');
  const overlaySubEl = document.getElementById('tt-overlay-sub');
  const btnRestart = document.getElementById('tt-restart');

  let rng = Math.random;
  let cells = [];            // DOM 格子池 rows×cols
  let timer = null;

  /* ═══════════════════════════ 游戏状态 ═══════════════════════════ */
  const T = {
    hooks: {},
    board: [],               // rows×cols：'' 或块名
    piece: null,             // { type, rot, r, c }
    next: null,
    score: 0, lines: 0, level: 1, maxLevel: 1,
    piecesPlaced: 0,
    levelIndex: 0,
    targetLines: 5,
    over: false,
    started: false,
    startTs: 0,
    elapsedMs: 0,
    coinsEarned: 0,
    newAchievements: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.buildGrid();
      this.restore() || this.newGame('easy');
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

    /** 关卡信息（菜单显示用） */
    levelInfo() {
      const gl = window.Coins ? window.Coins.gameLevels('tetris') : { progress: 0 };
      return {
        progress: gl.progress | 0,
        next: Math.min(gl.progress | 0, CONFIG.levelCount - 1),
        total: CONFIG.levelCount,
        cleared: Object.keys(gl.cleared || {}).length,
      };
    },

    /* ── 对局流程 ── */
    newGame(levelIndex) {
      const idx = Math.min(Math.max(levelIndex | 0, 0), CONFIG.levelCount - 1);
      const d = CONFIG.levels[idx];
      this.levelIndex = idx;
      this.targetLines = d.targetLines;
      this.board = Array.from({ length: CONFIG.rows }, () => new Array(CONFIG.cols).fill(''));
      this.level = d.startLevel;
      this.maxLevel = this.level;
      this.score = 0; this.lines = 0; this.piecesPlaced = 0;
      this.over = false;
      this.started = true;
      this.startTs = Date.now();
      this.elapsedMs = 0;
      this.coinsEarned = 0;
      this.newAchievements = null;
      this.next = TYPES[Math.floor(rng() * TYPES.length)];
      this.spawn();
      hideOverlay();
      this.render();
      this.startTimer();
      this.persist();
      this.hooks.onGameStart?.({ game: 'tetris', levelIndex: idx });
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
      this.render();
      return true;
    },

    rotate() {
      if (this.over || !this.piece) return false;
      const target = (this.piece.rot + 1) % 4;
      for (const [dr, dc] of KICKS) {
        if (!this.collide(this.piece, dr, dc, target)) {
          this.piece.r += dr; this.piece.c += dc; this.piece.rot = target;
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

      const kept = this.board.filter((row) => !row.every((v) => v));
      const cleared = CONFIG.rows - kept.length;
      while (kept.length < CONFIG.rows) kept.unshift(new Array(CONFIG.cols).fill(''));
      this.board = kept;

      if (cleared > 0) {
        this.lines += cleared;
        this.score += (CONFIG.lineScores[cleared] || 800) * this.level;
        const lv = Math.floor(this.lines / CONFIG.linesPerLevel) + CONFIG.levels[this.levelIndex].startLevel;
        if (lv > this.level) {
          this.level = lv;
          this.maxLevel = Math.max(this.maxLevel, lv);
          this.startTimer();
          this.hooks.onToast?.(`🎉 升级！等级 ${lv}`);
        }
      }
      if (this.lines >= this.targetLines) { this.settleLevelClear(); return; }
      this.spawn();
      this.render();
      this.persist();
    },

    /** 闯关达标：目标行数达成 */
    settleLevelClear() {
      this.over = true;
      this.stopTimer();
      this.elapsedMs = Date.now() - this.startTs;
      let isRecord = false;
      let levelCoins = 0;
      if (window.Coins) {
        const g = window.Coins.gameStats('tetris');
        g.games = (g.games | 0) + 1;
        g.totalLines = (g.totalLines | 0) + this.lines;
        g.maxLevel = Math.max(g.maxLevel | 0, this.maxLevel);
        if (!(g.bestScore > 0) || this.score > (g.bestScore | 0)) {
          isRecord = true;
          g.bestScore = this.score;
        }
        const res = window.Coins.claimGameFinish({ moves: this.piecesPlaced, score: this.score, isRecord });
        this.coinsEarned += res.total | 0;
        const lv = window.Coins.claimGameLevel('tetris', this.levelIndex, CONFIG.levelCoins[this.levelIndex]);
        levelCoins = lv.coins;
        this.coinsEarned += lv.coins;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.render();
      const isLast = this.levelIndex >= CONFIG.levelCount - 1;
      overlayBigEl.textContent = isLast ? '🎉 闯关全通！' : `🎉 第 ${this.levelIndex + 1} 关通过！`;
      overlaySubEl.innerHTML =
        `得分 <b>${this.score.toLocaleString('en-US')}</b> · 消行 ${this.lines}/${this.targetLines} · 本局金币 +${this.coinsEarned}` +
        (levelCoins ? `<br>🎁 首通奖励 +${levelCoins}` : '') +
        (isRecord ? ' · 🏆 新纪录！' : '');
      const nextBtn = document.getElementById('tt-nextlevel');
      if (nextBtn) nextBtn.classList.toggle('hidden', isLast);
      overlayEl.classList.remove('hidden');
      this.hooks.onGameEnd?.({
        game: 'tetris', levelIndex: this.levelIndex, cleared: true,
        score: this.score, lines: this.lines, level: this.level,
        pieces: this.piecesPlaced, timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord,
      });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
    },

    nextLevel() {
      if (this.levelIndex >= CONFIG.levelCount - 1) return false;
      this.newGame(this.levelIndex + 1);
      return true;
    },

    settleGameOver() {
      this.over = true;
      this.stopTimer();
      this.elapsedMs = Date.now() - this.startTs;
      let isRecord = false;
      if (window.Coins) {
        const g = window.Coins.gameStats('tetris');
        g.games = (g.games | 0) + 1;
        g.totalLines = (g.totalLines | 0) + this.lines;
        g.maxLevel = Math.max(g.maxLevel | 0, this.maxLevel);
        if (!(g.bestScore > 0) || this.score > (g.bestScore | 0)) {
          isRecord = true;
          g.bestScore = this.score;
        }
        const res = window.Coins.claimGameFinish({ moves: this.piecesPlaced, score: this.score, isRecord });
        this.coinsEarned += res.total | 0;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.render();
      overlayBigEl.textContent = '游戏结束';
      const nextBtn = document.getElementById('tt-nextlevel');
      if (nextBtn) nextBtn.classList.add('hidden');
      overlaySubEl.innerHTML =
        `得分 <b>${this.score.toLocaleString('en-US')}</b> · ${this.lines} 行 · 等级 ${this.level} · 本局金币 +${this.coinsEarned}` +
        (isRecord ? '<br>🏆 新纪录！' : '');
      overlayEl.classList.remove('hidden');
      this.hooks.onGameEnd?.({
        game: 'tetris', levelIndex: this.levelIndex, cleared: false, score: this.score, lines: this.lines, level: this.level,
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
      // 下一个预览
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
      targetEl.textContent = Math.max(0, this.targetLines - this.lines) + ' 行';
      bestEl.textContent = (window.Coins && (window.Coins.gameStats('tetris').bestScore | 0) > this.score
        ? window.Coins.gameStats('tetris').bestScore : this.score).toLocaleString('en-US');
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

    /* ── 存档 ── */
    snapshotState() {
      return {
        board: this.board.map((row) => row.slice()),
        piece: this.piece ? { ...this.piece } : null,
        next: this.next,
        score: this.score, lines: this.lines, level: this.level, maxLevel: this.maxLevel,
        piecesPlaced: this.piecesPlaced, over: this.over,
        started: this.started, elapsedMs: this.elapsedMs, coinsEarned: this.coinsEarned,
        levelIndex: this.levelIndex,
        targetLines: this.targetLines,
      };
    },
    restoreState(s) {
      this.board = s.board.map((row) => row.slice());
      this.piece = s.piece ? { ...s.piece } : null;
      this.next = s.next;
      this.score = s.score | 0; this.lines = s.lines | 0;
      this.level = s.level | 0 || 1; this.maxLevel = s.maxLevel | 0 || this.level;
      this.piecesPlaced = s.piecesPlaced | 0;
      this.over = !!s.over;
      this.started = !!s.started;
      this.startTs = this.started && !s.over ? Date.now() : 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.coinsEarned = s.coinsEarned | 0;
      this.levelIndex = Math.min(Math.max(s.levelIndex | 0, 0), CONFIG.levelCount - 1);
      this.targetLines = s.targetLines | 0 || CONFIG.levels[this.levelIndex].targetLines;
      if (!this.piece && !this.over) this.spawn();
      this.render();
    },
    persist() {
      try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(this.snapshotState())); } catch (e) { /* 忽略 */ }
    },
    restore() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKey);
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
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) this.rotate();   // 点按=旋转
        }
        tracking = false;
      }, { passive: true });
      btnRestart.addEventListener('click', (e) => {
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
        piecesPlaced: T.piecesPlaced, over: T.over,
        levelIndex: T.levelIndex, targetLines: T.targetLines,
      };
    },
    newGame(levelIndex) { return T.newGame(levelIndex); },
    nextLevel() { return T.nextLevel(); },
    levelInfo() { return T.levelInfo(); },
    move(d) { return T.move(d); },
    rotate() { return T.rotate(); },
    softDrop() { return T.softDrop(); },
    hardDrop() { return T.hardDrop(); },
    /** 直接摆盘 + 指定当前块（verify 用） */
    setupBoard(board, piece = null, opts = {}) {
      T.levelIndex = Math.min(Math.max(opts.levelIndex | 0, 0), CONFIG.levelCount - 1);
      T.targetLines = opts.targetLines | 0 || CONFIG.levels[T.levelIndex].targetLines;
      T.board = board.map((row) => row.slice());
      T.piece = piece ? { ...piece } : null;
      T.next = opts.next || 'T';
      T.score = opts.score | 0;
      T.lines = opts.lines | 0;
      T.level = opts.level | 0 || 1;
      T.maxLevel = T.level;
      T.piecesPlaced = opts.piecesPlaced | 0;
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
