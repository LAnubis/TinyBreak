/**
 * 数独 9×9 · 游戏模块
 * ═══════════════════════════════════════════════
 * 规格（docs/数独-立项调查.md 定稿）：
 * · 9×9 四难度（题库技巧分级：easy/medium/hard/expert），题库预生成 + 唯一解校验
 * · 笔记：手动开关 + 自动填候选；错误检查开关（默认开，冲突标红）；撤销 50/次；计时
 * · 首通金币 = 成就奖励（简单 30 / 中等 60 / 困难 120 / 专家 250）
 *
 * 测试接口：window.__sudoku（盲玩验收不允许调用）
 */
(function () {
  'use strict';

  const CONFIG = {
    undoPrice: null,            // 取 Coins.REWARDS.undoPrice（统一 50）
    storageKey: 'g-sudoku:v1',
  };
  const FULL = 0b111111111;
  const DIFFS = ['easy', 'medium', 'hard', 'expert'];
  const DIFF_NAMES = { easy: '简单', medium: '中等', hard: '困难', expert: '专家' };

  function popcount(m) { let n = 0; while (m) { m &= m - 1; n++; } return n; }
  function unitOf(i) { const r = Math.floor(i / 9), c = i % 9; return { r, c, box: Math.floor(r / 3) * 3 + Math.floor(c / 3) }; }
  const PEERS = (() => {
    const p = Array.from({ length: 81 }, () => new Set());
    for (let r = 0; r < 9; r++) for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) {
      if (a !== b) { p[r * 9 + a].add(r * 9 + b); p[a * 9 + r].add(b * 9 + r); }
    }
    for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
      const cells = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push((br * 3 + r) * 9 + (bc * 3 + c));
      for (const i of cells) for (const j of cells) if (i !== j) p[i].add(j);
    }
    return p.map((s) => [...s]);
  })();

  /** 空格候选数（约束排除） */
  function candidatesFor(grid, idx) {
    if (grid[idx]) return 0;
    let mask = FULL;
    for (const j of PEERS[idx]) if (grid[j]) mask &= ~(1 << (grid[j] - 1));
    return mask;
  }
  function isConflicting(grid, idx) {
    const v = grid[idx];
    if (!v) return false;
    return PEERS[idx].some((j) => grid[j] === v);
  }

  /* ═══════ DOM ═══════ */
  const boardEl = document.getElementById('sd-board');
  const diffEl = document.getElementById('sd-diff');
  const timeEl = document.getElementById('sd-time');
  const errEl = document.getElementById('sd-errors');
  const coinsEl = document.getElementById('sd-coins');
  const overlayEl = document.getElementById('sd-overlay');
  const overlayTitleEl = document.getElementById('sd-overlay-title');
  const overlaySubEl = document.getElementById('sd-overlay-sub');
  const overlayActionsEl = document.getElementById('sd-overlay-actions');
  const btnUndo = document.getElementById('sd-undo');
  const btnRestart = document.getElementById('sd-restart');
  const btnNotes = document.getElementById('sd-notes');
  const btnAuto = document.getElementById('sd-auto');
  const btnError = document.getElementById('sd-error-toggle');

  const S = {
    hooks: {},
    difficulty: 'easy',
    puzzleIdx: 0,
    given: [],           // 81，题面线索
    grid: [],            // 81，当前填数
    notes: [],           // 81 bitmask
    selected: -1,
    notesMode: false,
    errorCheck: true,
    entries: 0,
    elapsedMs: 0,
    startTs: 0,
    started: false,
    over: false,
    undoUsed: false,
    undoStack: [],
    coinsEarned: 0,
    cells: [],
    _timer: null,

    init(hooks) {
      this.hooks = hooks || {};
      this.restore() || this.newGame('easy');
      this.bindInput();
      this._timer = setInterval(() => this.tickTimer(), 500);
    },

    /* ── 新局 ── */
    newGame(difficulty, puzzleIdx) {
      this.difficulty = difficulty ?? this.difficulty;
      const list = window.SUDOKU_BANK?.puzzles?.[this.difficulty] ?? [];
      this.puzzleIdx = puzzleIdx ?? Math.floor(Math.random() * Math.max(1, list.length));
      const puzzle = (list[this.puzzleIdx] ?? '0'.repeat(81)).split('').map(Number);
      this.given = puzzle.slice();
      this.grid = puzzle.slice();
      this.notes = Array(81).fill(0);
      this.selected = -1;
      this.notesMode = false;
      this.entries = 0;
      this.elapsedMs = 0;
      this.startTs = 0;
      this.started = false;
      this.over = false;
      this.undoUsed = false;
      this.undoStack = [];
      this.coinsEarned = 0;
      this.buildBoard();
      this.render();
      this.updateHud();
      hideOverlay();
      this.persist();
      this.hooks.onGameStart?.({ game: 'sudoku', difficulty: this.difficulty });
    },

    buildBoard() {
      boardEl.innerHTML = '';
      this.cells = [];
      for (let i = 0; i < 81; i++) {
        const cell = document.createElement('div');
        cell.className = 'sd-cell';
        cell.dataset.i = i;
        const val = document.createElement('div');
        val.className = 'sd-val';
        cell.appendChild(val);
        const note = document.createElement('div');
        note.className = 'sd-note';
        for (let k = 0; k < 9; k++) {
          const n = document.createElement('span');
          note.appendChild(n);
        }
        cell.appendChild(note);
        boardEl.appendChild(cell);
        this.cells.push(cell);
      }
    },

    render() {
      const sel = this.selected;
      const selVal = sel >= 0 ? this.grid[sel] : 0;
      const selUnit = sel >= 0 ? unitOf(sel) : null;
      for (let i = 0; i < 81; i++) {
        const cell = this.cells[i];
        const v = this.grid[i];
        const valEl = cell.firstChild;
        const noteEl = cell.lastChild;
        const given = this.given[i] > 0;
        valEl.textContent = v || '';
        cell.className = 'sd-cell';
        if (given) cell.classList.add('given');
        else if (v) cell.classList.add('filled');
        if (v && this.errorCheck && isConflicting(this.grid, i)) cell.classList.add('error');
        if (i === sel) cell.classList.add('sel');
        else if (selVal && v === selVal) cell.classList.add('same');
        if (selUnit) {
          const u = unitOf(i);
          if (i !== sel && (u.r === selUnit.r || u.c === selUnit.c || u.box === selUnit.box)) cell.classList.add('hl');
        }
        // 笔记
        if (!v && this.notes[i]) {
          noteEl.style.display = 'grid';
          const bits = this.notes[i];
          for (let k = 0; k < 9; k++) noteEl.children[k].textContent = (bits & (1 << k)) ? (k + 1) : '';
        } else {
          noteEl.style.display = 'none';
        }
      }
    },

    /* ── 操作 ── */
    select(i) {
      if (this.over) return;
      this.selected = i;
      this.render();
    },
    input(digit) {
      if (this.over || this.selected < 0) return false;
      const i = this.selected;
      if (this.given[i]) return false;
      this.undoStack.push({ i, value: this.grid[i], notes: this.notes[i] });
      if (this.notesMode) {
        this.notes[i] ^= 1 << (digit - 1);
        this.grid[i] = 0;
      } else {
        this.grid[i] = this.grid[i] === digit ? 0 : digit;
        this.notes[i] = 0;
        if (this.grid[i]) this.entries += 1;
      }
      this.afterEdit();
      return true;
    },
    erase() {
      if (this.over || this.selected < 0) return false;
      const i = this.selected;
      if (this.given[i] || (!this.grid[i] && !this.notes[i])) return false;
      this.undoStack.push({ i, value: this.grid[i], notes: this.notes[i] });
      this.grid[i] = 0;
      this.notes[i] = 0;
      this.afterEdit();
      return true;
    },
    afterEdit() {
      if (!this.started) { this.started = true; this.startTs = Date.now(); }
      this.render();
      this.updateHud();
      this.persist();
      if (this.grid.every((v) => v > 0) && !this.grid.some((v, i) => isConflicting(this.grid, i))) this.win();
    },
    toggleNotes() {
      this.notesMode = !this.notesMode;
      btnNotes.classList.toggle('on', this.notesMode);
    },
    autoNotes() {
      if (this.over) return;
      this.undoStack.push({ i: -1, value: 0, notes: 0, snapshotNotes: this.notes.slice() });
      for (let i = 0; i < 81; i++) {
        if (!this.grid[i]) this.notes[i] = candidatesFor(this.grid, i);
      }
      this.afterEdit();
    },
    toggleErrorCheck() {
      this.errorCheck = !this.errorCheck;
      btnError.textContent = this.errorCheck ? '⚠ 错误检查：开' : '⚠ 错误检查：关';
      btnError.classList.toggle('on', this.errorCheck);
      this.render();
    },

    /* ── 撤销（统一收费） ── */
    undo() {
      if (this.over || !this.undoStack.length) return false;
      const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
      if (!window.Coins || !window.Coins.spend(price, 'sd-undo')) {
        this.hooks.onToast?.(`金币不足，撤销需要 ${price} 金币`);
        return false;
      }
      this.undoUsed = true;
      const last = this.undoStack.pop();
      if (last.snapshotNotes) this.notes = last.snapshotNotes;
      else { this.grid[last.i] = last.value; this.notes[last.i] = last.notes; }
      this.render();
      this.updateHud();
      this.persist();
      return true;
    },

    restartArm() {
      if (btnRestart.dataset.armed === '1') {
        delete btnRestart.dataset.armed;
        btnRestart.textContent = '重新开始';
        btnRestart.classList.remove('danger');
        btnRestart.classList.add('primary');
        this.newGame(this.difficulty);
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
      if (timeEl.textContent !== t) timeEl.textContent = t;   // 值不变不写 DOM
    },
    elapsed() { return this.started && !this.over ? this.elapsedMs + (Date.now() - this.startTs) : this.elapsedMs; },

    /* ── 结算 ── */
    win() {
      this.over = true;
      this.elapsedMs = this.elapsed();
      const d = this.difficulty;
      const g = window.Coins ? window.Coins.gameStats('sudoku') : {};
      const bestBefore = g['best' + d + 'Time'] ?? Infinity;
      const isRecord = this.elapsedMs < bestBefore;
      const res = window.Coins
        ? window.Coins.claimGameFinish({ moves: this.entries, score: 0, isRecord })
        : { total: 0 };
      this.coinsEarned += res.total | 0;
      if (window.Coins) {
        g.clears = (g.clears | 0) + 1;
        g['cleared' + d[0].toUpperCase() + d.slice(1)] = (g['cleared' + d[0].toUpperCase() + d.slice(1)] | 0) + 1;
        if (isRecord) g['best' + d + 'Time'] = this.elapsedMs;
        if (!this.undoUsed && (d === 'hard' || d === 'expert')) g.noUndoHard = (g.noUndoHard | 0) + 1;
        this.newAchievements = window.Coins.commitStats();
      }
      overlayTitleEl.textContent = '🎉 数独完成！';
      overlaySubEl.innerHTML =
        `${DIFF_NAMES[d]} · <b>${fmtTime(this.elapsedMs)}</b> · 填数 <b>${this.entries}</b> · 本局金币 +${this.coinsEarned}` +
        (isRecord ? '<br>🏆 最快纪录！' : '') +
        (this.undoUsed ? '' : '<br>✨ 无撤销完成');
      overlayActionsEl.innerHTML = '';
      const again = document.createElement('button');
      again.className = 'primary';
      again.textContent = '再来一局';
      again.addEventListener('click', () => this.newGame(d));
      const back = document.createElement('button');
      back.textContent = '回大厅';
      back.addEventListener('click', () => { this.hooks.onBackToHub?.(); });
      overlayActionsEl.append(again, back);
      overlayEl.classList.remove('hidden');
      this.updateHud();
      this.persist();
      this.hooks.onGameEnd?.({ game: 'sudoku', difficulty: d, timeMs: this.elapsedMs, entries: this.entries, coinsEarned: this.coinsEarned, isRecord, noUndo: !this.undoUsed });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
    },

    /* ── HUD ── */
    updateHud() {
      diffEl.textContent = DIFF_NAMES[this.difficulty];
      timeEl.textContent = fmtTime(this.elapsed());
      const errs = this.errorCheck ? this.grid.reduce((n, v, i) => n + (v && isConflicting(this.grid, i) ? 1 : 0), 0) : 0;
      errEl.textContent = this.errorCheck ? (errs ? `${errs} 处冲突` : '无冲突') : '检查关';
      coinsEl.textContent = '+' + this.coinsEarned;
      btnUndo.disabled = !this.undoStack.length || this.over;
      this.updatePad();
    },

    /** 数字键余量提示：3（2）= 数字 3 还剩 2 个待填；归零置灰 */
    updatePad() {
      const counts = Array(10).fill(0);
      for (const v of this.grid) if (v) counts[v]++;
      for (const b of document.querySelectorAll('#sd-pad button[data-d]')) {
        const d = Number(b.dataset.d);
        const left = 9 - counts[d];
        b.textContent = `${d}（${left}）`;
        b.classList.toggle('done', left <= 0);
      }
    },

    /* ── 存档 ── */
    snapshotState() {
      return {
        difficulty: this.difficulty, puzzleIdx: this.puzzleIdx,
        given: this.given.slice(), grid: this.grid.slice(), notes: this.notes.slice(),
        entries: this.entries, elapsedMs: this.elapsed(), started: this.started,
        over: this.over, undoUsed: this.undoUsed, coinsEarned: this.coinsEarned,
        errorCheck: this.errorCheck,
      };
    },
    restoreState(s) {
      this.difficulty = s.difficulty;
      this.puzzleIdx = s.puzzleIdx | 0;
      this.given = s.given.slice();
      this.grid = s.grid.slice();
      this.notes = s.notes.slice();
      this.entries = s.entries | 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.started = !!s.started;
      this.startTs = this.started && !s.over ? Date.now() : 0;
      this.over = !!s.over;
      this.undoUsed = !!s.undoUsed;
      this.coinsEarned = s.coinsEarned | 0;
      this.errorCheck = s.errorCheck !== false;
      this.undoStack = [];
      this.selected = -1;
      this.buildBoard();
      this.render();
      this.updateHud();
    },
    persist() {
      try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(this.snapshotState())); } catch (e) { /* 忽略 */ }
    },
    restore() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKey);
        if (!raw) return false;
        const s = JSON.parse(raw);
        if (!s || !Array.isArray(s.grid) || s.grid.length !== 81) return false;
        this.restoreState(s);
        return true;
      } catch (e) { return false; }
    },

    bindInput() {
      boardEl.addEventListener('click', (e) => {
        const cell = e.target.closest('.sd-cell');
        if (cell) this.select(Number(cell.dataset.i));
      });
      const pad = document.getElementById('sd-pad');
      pad.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.d) this.input(Number(b.dataset.d));
        else if (b.dataset.erase !== undefined) this.erase();
      });
      btnNotes.addEventListener('click', () => this.toggleNotes());
      btnAuto.addEventListener('click', () => this.autoNotes());
      btnError.addEventListener('click', () => this.toggleErrorCheck());
      btnUndo.addEventListener('click', async () => {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
        if (window.UIConfirm) {
          const ok = await window.UIConfirm('确认撤销一步？', `将花费 ${price} 金币 · 余额 ${window.Coins.state.wallet}`);
          if (!ok) return;
        }
        this.undo();
      });
      btnRestart.addEventListener('click', () => this.restartArm());
    },
  };

  function hideOverlay() { overlayEl.classList.add('hidden'); }
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  window.Sudoku = S;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__sudoku = {
    config: CONFIG,
    DIFFS,
    snapshot() {
      return {
        difficulty: S.difficulty, puzzleIdx: S.puzzleIdx,
        grid: S.grid.slice(), given: S.given.slice(), notes: S.notes.slice(),
        selected: S.selected, notesMode: S.notesMode, errorCheck: S.errorCheck,
        entries: S.entries, over: S.over, undoUsed: S.undoUsed, coinsEarned: S.coinsEarned,
        conflicts: S.grid.reduce((n, v, i) => n + (v && isConflicting(S.grid, i) ? 1 : 0), 0),
      };
    },
    newGame(difficulty, puzzleIdx) { return S.newGame(difficulty, puzzleIdx); },
    select(i) { return S.select(i); },
    input(d) { return S.input(d); },
    undo() { return S.undo(); },
    candidatesFor,
    isConflicting,
    /** 场景构造：直接装入题面（81 字符，0 为空） */
    setupPuzzle(puzzleStr, difficulty = 'easy') {
      S.difficulty = difficulty;
      S.puzzleIdx = 0;
      const puzzle = puzzleStr.split('').map(Number);
      S.given = puzzle.slice();
      S.grid = puzzle.slice();
      S.notes = Array(81).fill(0);
      S.entries = 0;
      S.elapsedMs = 0;
      S.started = false;
      S.startTs = 0;
      S.over = false;
      S.undoUsed = false;
      S.undoStack = [];
      S.coinsEarned = 0;
      S.selected = -1;
      S.buildBoard();
      S.render();
      S.updateHud();
      hideOverlay();
      S.persist();
    },
    /** 题库校验用：解计数（唯一解断言） */
    countSolutions(puzzleStr, limit = 2) {
      const g = puzzleStr.split('').map(Number);
      let count = 0;
      const rec = () => {
        if (count >= limit) return;
        let best = -1, bestMask = 0, bestN = 10;
        for (let i = 0; i < 81; i++) {
          if (g[i]) continue;
          const m = candidatesFor(g, i);
          if (m === 0) return;
          const n = popcount(m);
          if (n < bestN) { best = i; bestMask = m; bestN = n; if (n === 1) break; }
        }
        if (best === -1) { count++; return; }
        for (let d = 1; d <= 9; d++) {
          if (bestMask & (1 << (d - 1))) { g[best] = d; rec(); g[best] = 0; if (count >= limit) return; }
        }
      };
      rec();
      return count;
    },
  };
})();
