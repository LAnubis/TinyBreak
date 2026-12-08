/**
 * 数字华容道（15-puzzle）· 游戏模块
 * ═══════════════════════════════════════════════
 * 规格（docs/数字华容道-立项调查.md 定稿）：
 * · N×N 数字方块 + 1 空格；只有与空格相邻的块可滑入；目标升序排列（空格右下）
 * · 打乱：完成态随机合法滑动（保证可解）+ 最小错位门槛（防极简开局）+ 逆序数双保险
 * · 步数/用时双纪录（分尺寸）；计时从第一步开始；撤销 50/次（统一口径）；重开免费
 * · 首通金币 = 成就奖励（3×3 +30 / 4×4 +80 / 5×5 +200）
 *
 * URL 调试参数：?seed=42 固定打乱种子；?fast=1 动画加速
 * 测试接口：window.__huarong（盲玩验收不允许调用）
 */
(function () {
  'use strict';

  const CONFIG = {
    sizes: [3, 4, 5],
    shuffleFactor: 22,          // 打乱随机滑动步数 = size*size*factor
    minScramble: { 3: 6, 4: 14, 5: 26 },   // 最小曼哈顿错位门槛（防极简开局）
    anim: { slide: 110 },
    inputThresholdPx: 24,
    storageKey: 'g-huarong:v1',
  };

  const params = new URLSearchParams(location.search);
  const SEED_PARAM = params.has('seed') ? (Number(params.get('seed')) >>> 0) : null;
  if (params.get('fast') === '1') CONFIG.anim = { slide: 20 };

  /* ═══════ 可复现随机数（mulberry32） ═══════ */
  let rngState = SEED_PARAM ?? ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  function rand() {
    rngState = (rngState + 0x6D2B79F5) | 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ═══════ 纯逻辑 ═══════ */
  function solvedBoard(size) {
    const b = [];
    for (let r = 0; r < size; r++) {
      const row = [];
      for (let c = 0; c < size; c++) row.push(r * size + c + 1);
      b.push(row);
    }
    b[size - 1][size - 1] = 0;
    return b;
  }
  function isSolved(board) {
    const n = board.length;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const want = (r === n - 1 && c === n - 1) ? 0 : r * n + c + 1;
        if (board[r][c] !== want) return false;
      }
    }
    return true;
  }
  function manhattan(board) {
    const n = board.length;
    let d = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const v = board[r][c];
        if (!v) continue;
        const tr = Math.floor((v - 1) / n), tc = (v - 1) % n;
        d += Math.abs(tr - r) + Math.abs(tc - c);
      }
    }
    return d;
  }
  /** 逆序数奇偶性可解判定（15-puzzle 经典约束）：
   *  奇数阶 → 逆序数为偶；偶数阶 → 逆序数 + 空格距底行数 之和为奇 */
  function isSolvable(board) {
    const n = board.length;
    const flat = board.flat().filter((v) => v !== 0);
    let inv = 0;
    for (let i = 0; i < flat.length; i++) {
      for (let j = i + 1; j < flat.length; j++) if (flat[i] > flat[j]) inv++;
    }
    if (n % 2 === 1) return inv % 2 === 0;
    let blankRowFromBottom = 0;
    for (let r = n - 1; r >= 0; r--) {
      if (board[r].includes(0)) { blankRowFromBottom = n - r; break; }
    }
    return (inv + blankRowFromBottom) % 2 === 1;
  }
  /** 从完成态随机合法滑动打乱（保证可解），并过最小错位门槛 */
  function scrambleBoard(size) {
    const minD = CONFIG.minScramble[size] ?? size * 2;
    for (let attempt = 0; attempt < 50; attempt++) {
      const b = solvedBoard(size);
      let br = size - 1, bc = size - 1;
      let last = null;
      const steps = size * size * CONFIG.shuffleFactor;
      for (let i = 0; i < steps; i++) {
        const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]].filter(([dr, dc]) => {
          const r = br + dr, c = bc + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) return false;
          return !(last && last[0] === -dr && last[1] === -dc);
        });
        const [dr, dc] = dirs[Math.floor(rand() * dirs.length)];
        const r = br + dr, c = bc + dc;
        b[br][bc] = b[r][c];
        b[r][c] = 0;
        br = r; bc = c;
        last = [dr, dc];
      }
      if (!isSolved(b) && isSolvable(b) && manhattan(b) >= minD) return b;
    }
    // 兜底：完成态挪一步（可解但简单；正常 50 次尝试内不会走到）
    const b = solvedBoard(size);
    b[size - 1][size - 1] = b[size - 1][size - 2];
    b[size - 1][size - 2] = 0;
    return b;
  }

  /* ═══════ DOM ═══════ */
  const boardEl = document.getElementById('hr-board');
  const stepsEl = document.getElementById('hr-steps');
  const timeEl = document.getElementById('hr-time');
  const bestEl = document.getElementById('hr-best');
  const coinsEl = document.getElementById('hr-coins');
  const overlayEl = document.getElementById('hr-overlay');
  const overlayTitleEl = document.getElementById('hr-overlay-title');
  const overlaySubEl = document.getElementById('hr-overlay-sub');
  const overlayActionsEl = document.getElementById('hr-overlay-actions');
  const btnUndo = document.getElementById('hr-undo');
  const btnRestart = document.getElementById('hr-restart');

  const H = {
    hooks: {},
    size: 4,
    board: [],            // [r][c]，0 = 空格
    tiles: new Map(),     // value -> { el, face }
    steps: 0,
    elapsedMs: 0,
    startTs: 0,
    started: false,
    over: false,
    busy: false,
    undoUsed: false,
    undoSnapshot: null,
    coinsEarned: 0,
    geom: { cell: 0, gap: 8, pad: 8 },
    _timer: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.restore() || this.newGame(4);
      window.addEventListener('resize', () => this.layout(true));
      this.bindInput();
      this._timer = setInterval(() => this.tickTimer(), 500);
    },

    /* ── 新局 ── */
    newGame(size) {
      if (SEED_PARAM != null) rngState = SEED_PARAM;
      this.size = size ?? this.size;
      this.board = scrambleBoard(this.size);
      this.steps = 0;
      this.elapsedMs = 0;
      this.startTs = 0;
      this.started = false;
      this.over = false;
      this.undoUsed = false;
      this.undoSnapshot = null;
      this.coinsEarned = 0;
      this.renderBoard();
      this.updateHud();
      hideOverlay();
      this.persist();
      this.hooks.onGameStart?.({ game: 'huarong', size: this.size });
    },

    renderBoard() {
      for (const t of this.tiles.values()) t.el.remove();
      this.tiles.clear();
      boardEl.querySelectorAll('.hr-cell').forEach((e) => e.remove());
      const n = this.size;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const cell = document.createElement('div');
          cell.className = 'hr-cell';
          boardEl.appendChild(cell);
        }
      }
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const v = this.board[r][c];
          if (v) this.createTile(v, r, c);
        }
      }
      this.layout(true);
    },

    createTile(value, r, c) {
      const el = document.createElement('div');
      el.className = 'hr-tile anim';
      const face = document.createElement('div');
      face.className = 'hr-face';
      face.textContent = value;
      el.appendChild(face);
      boardEl.appendChild(el);
      const t = { el, face, r, c, value };
      this.tiles.set(value, t);
      this.placeTile(t);
      return t;
    },

    layout(instant) {
      const rect = boardEl.getBoundingClientRect();
      const n = this.size;
      const gap = Math.max(4, rect.width * 0.02);
      const pad = gap;
      const cell = (rect.width - pad * 2 - gap * (n - 1)) / n;
      this.geom = { cell, gap, pad };
      const cells = boardEl.querySelectorAll('.hr-cell');
      let k = 0;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const el = cells[k++];
          el.style.left = (pad + c * (cell + gap)) + 'px';
          el.style.top = (pad + r * (cell + gap)) + 'px';
          el.style.width = cell + 'px';
          el.style.height = cell + 'px';
        }
      }
      for (const t of this.tiles.values()) {
        if (instant) t.el.classList.remove('anim');
        this.placeTile(t);
        if (instant) void t.el.offsetWidth;
      }
      if (instant) for (const t of this.tiles.values()) t.el.classList.add('anim');
    },

    placeTile(t) {
      const { cell, gap, pad } = this.geom;
      t.el.style.width = cell + 'px';
      t.el.style.height = cell + 'px';
      t.el.style.transform = `translate(${pad + t.c * (cell + gap)}px, ${pad + t.r * (cell + gap)}px)`;
      t.face.style.fontSize = (cell * (this.size >= 5 ? 0.4 : 0.46)) + 'px';
    },

    /* ── 移动（真实操作入口） ── */
    moveAt(r, c) {
      if (this.busy || this.over) return false;
      const n = this.size;
      if (r < 0 || c < 0 || r >= n || c >= n) return false;
      // 找空格
      let br = -1, bc = -1;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) if (this.board[i][j] === 0) { br = i; bc = j; }
      }
      if (Math.abs(br - r) + Math.abs(bc - c) !== 1) return false;   // 仅相邻
      this.undoSnapshot = this.snapshotState();
      const v = this.board[r][c];
      this.board[br][bc] = v;
      this.board[r][c] = 0;
      const t = this.tiles.get(v);
      t.r = br; t.c = bc;
      this.placeTile(t);
      this.steps += 1;
      window.TBAudio?.play('huarong-move');
      if (!this.started) { this.started = true; this.startTs = Date.now(); }
      this.busy = true;
      setTimeout(() => {
        this.busy = false;
        this.updateHud();
        this.persist();
        if (isSolved(this.board)) this.win();
      }, CONFIG.anim.slide);
      return true;
    },

    /** 键盘：方向 = 方块移动方向（↑ = 空格下方块上滑） */
    moveDir(dir) {
      let br = -1, bc = -1;
      const n = this.size;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) if (this.board[i][j] === 0) { br = i; bc = j; }
      }
      const map = { up: [1, 0], down: [-1, 0], left: [0, 1], right: [0, -1] };
      const [dr, dc] = map[dir] || [0, 0];
      return this.moveAt(br + dr, bc + dc);
    },

    /* ── 撤销（统一收费 50/次） ── */
    undo(free = false) {
      if (!this.undoSnapshot || this.busy || this.over) return false;
      if (!free) {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 0;
        if (price > 0 && !window.Coins.spend(price, 'hr-undo')) {
          this.hooks.onToast?.(`金币不足，撤销需要 ${price} 金币`);
          return false;
        }
      }
      this.restoreState(this.undoSnapshot);
      this.undoUsed = true;      // 在恢复之后置位（恢复会带回快照里的旧值）
      this.undoSnapshot = null;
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
        this.newGame(this.size);
        return;
      }
      if (btnRestart.dataset.armed === '1') {
        delete btnRestart.dataset.armed;
        btnRestart.textContent = '重新开始';
        btnRestart.classList.remove('danger');
        btnRestart.classList.add('primary');
        this.newGame(this.size);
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

    /* ── 计时 ── */
    tickTimer() {
      if (!this.started || this.over) return;
      const t = fmtTime(this.elapsed());
      if (timeEl.textContent !== t) timeEl.textContent = t;   // 值不变不写 DOM（省后台抖动）
    },
    elapsed() {
      // startTs=0 防御：注入态/异常态不产生天文数字用时
      return this.started && !this.over && this.startTs > 0 ? this.elapsedMs + (Date.now() - this.startTs) : this.elapsedMs;
    },

    /* ── 结算 ── */
    win() {
      // 先取用时再置 over：顺序反了 elapsed() 会返回旧值 0（同 llk 第 70 轮修复）
      this.elapsedMs = this.elapsed();
      this.over = true;
      const n = this.size;
      const g = window.Coins ? window.Coins.gameStats('huarong') : {};
      const bestStepsBefore = g['best' + n + 'Steps'] ?? Infinity;
      const bestTimeBefore = g['best' + n + 'Time'] ?? Infinity;
      const isRecord = this.steps < bestStepsBefore || this.elapsedMs < bestTimeBefore;
      const res = window.Coins
        ? window.Coins.claimGameFinish({ moves: this.steps, score: 0, isRecord })
        : { total: 0 };
      this.coinsEarned += res.total | 0;
      // 统计与成就
      if (window.Coins) {
        g.clears = (g.clears | 0) + 1;
        g['cleared' + n] = (g['cleared' + n] | 0) + 1;
        if (this.steps < bestStepsBefore) g['best' + n + 'Steps'] = this.steps;
        if (this.elapsedMs < bestTimeBefore) g['best' + n + 'Time'] = this.elapsedMs;
        if (!this.undoUsed) g.noUndoClears = (g.noUndoClears | 0) + 1;
        this.newAchievements = window.Coins.commitStats();
      }
      // 弹层
      overlayTitleEl.textContent = '🎉 通关！';
      overlaySubEl.innerHTML =
        `${n}×${n} · <b>${this.steps}</b> 步 · <b>${fmtTime(this.elapsedMs)}</b> · 本局金币 +${this.coinsEarned}` +
        (isRecord ? '<br>🏆 新纪录！' : '') +
        (this.undoUsed ? '' : '<br>✨ 无撤销通关');
      overlayActionsEl.innerHTML = '';
      const again = document.createElement('button');
      again.className = 'primary';
      again.textContent = '再来一局';
      again.addEventListener('click', () => this.newGame(this.size));
      const back = document.createElement('button');
      back.textContent = '回大厅';
      back.addEventListener('click', () => { this.hooks.onBackToHub?.(); });
      overlayActionsEl.append(again, back);
      overlayEl.classList.remove('hidden');
      this.updateHud();
      this.persist();
      window.TBAudio?.play('huarong-win');
      this.hooks.onGameEnd?.({ game: 'huarong', size: n, steps: this.steps, timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord, noUndo: !this.undoUsed });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
    },

    /* ── HUD ── */
    updateHud() {
      const n = this.size;
      stepsEl.textContent = this.steps;
      timeEl.textContent = fmtTime(this.elapsed());
      const g = window.Coins ? window.Coins.gameStats('huarong') : {};
      const bs = g['best' + n + 'Steps'];
      bestEl.textContent = bs != null ? bs + ' 步' : '—';
      coinsEl.textContent = '+' + this.coinsEarned;
      btnUndo.disabled = !this.undoSnapshot || this.over;
      if (btnUndo) btnUndo.textContent = `↩ 撤销 · ${window.Coins ? window.Coins.REWARDS.undoPrice : 50}`;
    },

    /* ── 存档 ── */
    snapshotState() {
      return {
        size: this.size,
        board: this.board.map((row) => row.slice()),
        steps: this.steps,
        elapsedMs: this.elapsed(),
        started: this.started,
        over: this.over,
        undoUsed: this.undoUsed,
        coinsEarned: this.coinsEarned,
      };
    },
    restoreState(s) {
      this.size = s.size;
      this.board = s.board.map((row) => row.slice());
      this.steps = s.steps | 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.started = !!s.started;
      this.startTs = this.started && !s.over ? Date.now() : 0;
      this.over = !!s.over;
      this.undoUsed = !!s.undoUsed;
      this.coinsEarned = s.coinsEarned | 0;
      this.renderBoard();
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
        if (!s || !Array.isArray(s.board) || !s.board.length) return false;
        this.restoreState(s);
        if (s.over) { this.over = true; this.elapsedMs = s.elapsedMs | 0; hideOverlay(); }
        return true;
      } catch (e) { return false; }
    },

    bindInput() {
      document.addEventListener('keydown', (e) => {
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
        const dir = map[e.key];
        if (dir && !document.getElementById('view-huaronggame').classList.contains('hidden')) {
          e.preventDefault();
          this.moveDir(dir);
        }
      });
      boardEl.addEventListener('click', (e) => {
        const t = [...this.tiles.values()].find((t) => t.el === e.target.closest('.hr-tile'));
        if (t) this.moveAt(t.r, t.c);
      });
      btnUndo.addEventListener('click', async () => {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
        if (window.UIConfirm) {
          const ok = await window.UIConfirm('确认撤销一步？', `将花费 ${price} 金币 · 余额 ${window.Coins.state.wallet}`);
          if (!ok) return;
        }
        this.undo(false);
      });
      btnRestart.addEventListener('click', () => this.restartArm());
    },
  };

  function hideOverlay() { overlayEl.classList.add('hidden'); }
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  window.Huarong = H;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__huarong = {
    config: CONFIG,
    snapshot() {
      return {
        size: H.size,
        board: H.board.map((row) => row.slice()),
        steps: H.steps,
        over: H.over,
        busy: H.busy,
        undoUsed: H.undoUsed,
        coinsEarned: H.coinsEarned,
        solved: isSolved(H.board),
        manhattan: manhattan(H.board),
        solvable: isSolvable(H.board),
        elapsedMs: H.elapsed(),
      };
    },
    newGame(size) { return H.newGame(size); },
    moveAt(r, c) { return H.moveAt(r, c); },
    undo(free) { return H.undo(!!free); },
    scrambleBoard, isSolved, isSolvable, manhattan, solvedBoard,
    /** 场景构造：直接装入盘面（0 = 空格） */
    setupBoard(board, { steps = 0, undoUsed = true } = {}) {
      H.size = board.length;
      H.board = board.map((row) => row.slice());
      H.steps = steps;
      H.elapsedMs = 0;
      H.started = steps > 0;
      H.startTs = H.started ? Date.now() - 1000 : 0;   // 注入态也要起表（示意 1s 用时）
      H.over = false;
      H.undoUsed = undoUsed;
      H.undoSnapshot = null;
      H.coinsEarned = 0;
      H.renderBoard();
      H.updateHud();
      hideOverlay();
      H.persist();
    },
  };
})();
