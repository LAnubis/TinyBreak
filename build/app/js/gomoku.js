/**
 * ═══════════════════════════════════════════════════════════════
 *  五子棋 · Gomoku —— 碎片小盒
 * ═══════════════════════════════════════════════════════════════
 *  玩法：15×15 自由规则（无禁手）；黑先；先连五者胜。
 *  模式：人机三档（普通/中级/高级）+ 同机双人。
 *  AI ：棋型评分表 + 极小化极大（Alpha-Beta 剪枝）；难度 = 搜索深度 + 候选宽度。
 *  悔棋：每局免费 3 次，超出 50 金币/次（弹窗确认）；人机悔一回合（两子），双人悔一子。
 *  测试接口：window.__gomoku（盲玩验收不允许调用）
 */
(() => {
  'use strict';

  /* ═══════════════════════════ 参数（手感目标：可量化、集中管理） ═══════════════════════════ */
  const CONFIG = {
    size: 15,                        // 棋盘 15×15（用户定稿）
    storageKey: 'gomoku.state.v1',
    freeUndos: 3,                    // 每局免费悔棋次数
    aiDelayMs: { easy: 260, medium: 340, hard: 460 },   // AI 应手节奏（含"思考感"）
    searchDepth: { easy: 0, medium: 2, hard: 4 },       // 搜索深度：普通不搜
    candidateK: 6,                   // 每层候选点宽度
  };

  const N = CONFIG.size;
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

  /* ═══════════════════════════ 棋型评分表（AI 的"棋感"来源） ═══════════════════════════
   * 9 格窗口（落点为中心）逐方向匹配；'X'己方 '.'空 'B'阻挡（对手子与边界同视为阻挡）。 */
  const PATTERNS = [
    ['XXXXX', 1e7],                   // 五连（必胜）
    ['.XXXX.', 1e6],                  // 活四
    ['.XXXXB', 1e5], ['BXXXX.', 1e5], // 冲四
    ['.XXX.', 1e4],                   // 活三
    ['.XX.X.', 8e3], ['.X.XX.', 8e3], // 跳活三
    ['BXXX.', 1e3], ['.XXXB', 1e3],   // 眠三
    ['.XX.', 8e2],                    // 活二
    ['.X.X.', 6e2],                   // 跳二
    ['BXX.', 1e2], ['.XXB', 1e2],     // 眠二
    ['.X.', 1e1],                     // 活一
  ];

  function inB(r, c) { return r >= 0 && r < N && c >= 0 && c < N; }

  function makesFive(board, r, c, p) {
    for (const [dr, dc] of DIRS) {
      let n = 1;
      for (let k = 1; k <= 4; k++) { const rr = r + dr * k, cc = c + dc * k; if (inB(rr, cc) && board[rr][cc] === p) n++; else break; }
      for (let k = 1; k <= 4; k++) { const rr = r - dr * k, cc = c - dc * k; if (inB(rr, cc) && board[rr][cc] === p) n++; else break; }
      if (n >= 5) return true;
    }
    return false;
  }

  function dirScore(board, r, c, dr, dc, p) {
    let win = '';
    for (let k = -4; k <= 4; k++) {
      if (k === 0) { win += 'X'; continue; }
      const rr = r + dr * k, cc = c + dc * k;
      if (!inB(rr, cc)) { win += 'B'; continue; }
      const v = board[rr][cc];
      win += v === 0 ? '.' : v === p ? 'X' : 'B';
    }
    for (const [pat, score] of PATTERNS) if (win.includes(pat)) return score;
    return 0;
  }

  /** 落点估值：四方向棋型求和 + 双威胁加成 */
  function pointScore(board, r, c, p) {
    const s = [0, 0, 0, 0];
    for (let d = 0; d < 4; d++) s[d] = dirScore(board, r, c, DIRS[d][0], DIRS[d][1], p);
    s.sort((a, b) => b - a);
    let total = s[0] + s[1] * 0.5 + s[2] * 0.25 + s[3] * 0.1;
    if (s[0] >= 1e5 && s[1] >= 1e5) total = Math.max(total, 2e6);   // 双四
    else if (s[0] >= 1e5 && s[1] >= 1e3) total = Math.max(total, 8e5); // 四三
    else if (s[0] >= 1e4 && s[1] >= 1e4) total = Math.max(total, 5e5); // 双活三
    return total;
  }

  function hasNeighbor(board, r, c, range) {
    for (let dr = -range; dr <= range; dr++) {
      for (let dc = -range; dc <= range; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (inB(rr, cc) && board[rr][cc] !== 0) return true;
      }
    }
    return false;
  }

  /** 候选点：只考虑有邻子的空位（剪枝），按 攻+防 估值排序取前 K */
  function candidates(board, p, k, defW) {
    const opp = 3 - p;
    const list = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (board[r][c] !== 0 || !hasNeighbor(board, r, c, 2)) continue;
        const s = pointScore(board, r, c, p) + pointScore(board, r, c, opp) * defW;
        list.push({ r, c, s });
      }
    }
    if (!list.length) return board[7][7] === 0 ? [{ r: 7, c: 7, s: 0 }] : [];
    list.sort((a, b) => b.s - a.s);
    return list.slice(0, k);
  }

  /** 极小化极大（返回值恒为 me 视角）；每步按"着法分"累积逼近 */
  function minimax(board, depth, player, me, alpha, beta) {
    if (depth === 0) return 0;
    const cands = candidates(board, player, CONFIG.candidateK, 0.9);
    if (!cands.length) return 0;
    let best = player === me ? -Infinity : Infinity;
    for (const cd of cands) {
      board[cd.r][cd.c] = player;
      let v;
      if (makesFive(board, cd.r, cd.c, player)) {
        v = (player === me ? 1 : -1) * (1e8 + depth * 1000);
      } else {
        v = minimax(board, depth - 1, 3 - player, me, alpha, beta) + (player === me ? 1 : -1) * cd.s * 0.55;
      }
      board[cd.r][cd.c] = 0;
      if (player === me) { if (v > best) best = v; if (best > alpha) alpha = best; }
      else { if (v < best) best = v; if (best < beta) beta = best; }
      if (alpha >= beta) break;
    }
    return best;
  }

  /** AI 决策：成五 → 堵五 → 档位策略 */
  function pickMove(board, me, level) {
    const opp = 3 - me;
    const near = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (board[r][c] === 0 && hasNeighbor(board, r, c, 2)) near.push({ r, c });
    if (!near.length) return board[7][7] === 0 ? { r: 7, c: 7 } : { r: (N - 1) >> 1, c: (N - 1) >> 1 };

    // 1. 我方一步成五
    for (const cd of near) {
      board[cd.r][cd.c] = me;
      const w = makesFive(board, cd.r, cd.c, me);
      board[cd.r][cd.c] = 0;
      if (w) return cd;
    }
    // 2. 堵对方一步成五
    for (const cd of near) {
      board[cd.r][cd.c] = opp;
      const w = makesFive(board, cd.r, cd.c, opp);
      board[cd.r][cd.c] = 0;
      if (w) return cd;
    }

    const defW = level === 'easy' ? 0.55 : 0.95;
    const depth = CONFIG.searchDepth[level] ?? 0;
    const cands = candidates(board, me, depth > 0 ? CONFIG.candidateK : 5, defW);
    if (!cands.length) return near[0];

    if (depth === 0) {
      // 普通档：top-5 加权随机（不把新手打死）
      const weights = [0.45, 0.25, 0.15, 0.1, 0.05];
      let r = Math.random();
      for (let i = 0; i < cands.length; i++) {
        r -= weights[i] ?? 0.02;
        if (r <= 0) return cands[i];
      }
      return cands[0];
    }

    let best = null, bestV = -Infinity;
    for (const cd of cands) {
      board[cd.r][cd.c] = me;
      let v;
      if (makesFive(board, cd.r, cd.c, me)) v = 1e9;
      else v = cd.s * 0.55 + minimax(board, depth - 1, opp, me, -1e18, 1e18);
      board[cd.r][cd.c] = 0;
      if (v > bestV) { bestV = v; best = cd; }
    }
    return best || cands[0];
  }

  /* ═══════════════════════════ DOM ═══════════════════════════ */
  const $ = (s) => document.querySelector(s);
  const boardEl = document.getElementById('gm-board');
  const stonesEl = document.getElementById('gm-stones');
  const ghostEl = document.getElementById('gm-ghost');
  const statusEl = document.getElementById('gm-status');
  const timeEl = document.getElementById('gm-time');
  const undoLeftEl = document.getElementById('gm-undo-left');
  const coinsEl = document.getElementById('gm-coins');
  const overlayEl = document.getElementById('gm-overlay');
  const overlayBigEl = document.getElementById('gm-overlay-big');
  const overlaySubEl = document.getElementById('gm-overlay-sub');
  const btnUndo = document.getElementById('gm-undo');
  const btnRestart = document.getElementById('gm-restart');

  /* ═══════════════════════════ 游戏状态 ═══════════════════════════ */
  const G = {
    hooks: {},
    board: [],
    turn: 1,                 // 1=黑（先手/玩家） 2=白
    mode: 'ai',              // 'ai' | 'pvp'
    aiLevel: 'easy',
    moves: [],               // [{r, c, player}]
    undoUsed: 0,
    over: false,
    winner: 0,
    started: false,
    startTs: 0,
    elapsedMs: 0,
    coinsEarned: 0,
    thinking: false,
    newAchievements: null,
    stones: new Map(),

    init(hooks) {
      this.hooks = hooks || {};
      this.buildBoard();
      this.restore() || this.newGame({ mode: 'ai', aiLevel: 'easy' });
      this.bindInput();
      setInterval(() => this.tickTimer(), 500);
    },

    /* ── 布局：格线 + 石子层（% 定位，分辨率无关） ── */
    buildBoard() {
      if (!boardEl || boardEl.dataset.ready) return;
      boardEl.dataset.ready = '1';
      const lineCls = ['gm-line-h', 'gm-line-v'];
      for (let i = 0; i < N; i++) {
        for (let d = 0; d < 2; d++) {
          const l = document.createElement('div');
          l.className = lineCls[d];
          l.style[d === 0 ? 'top' : 'left'] = (((i + 1) / (N + 1)) * 100) + '%';
          boardEl.appendChild(l);
        }
      }
      // 星位（4 个 + 天元）
      for (const [r, c] of [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]]) {
        const st = document.createElement('div');
        st.className = 'gm-star';
        st.style.left = (((c + 1) / (N + 1)) * 100) + '%';
        st.style.top = (((r + 1) / (N + 1)) * 100) + '%';
        boardEl.appendChild(st);
      }
    },

    renderStone(r, c, player, pop = true) {
      const el = document.createElement('div');
      el.className = 'gm-stone p' + player + (pop ? ' pop' : '');
      el.style.left = (((c + 1) / (N + 1)) * 100) + '%';
      el.style.top = (((r + 1) / (N + 1)) * 100) + '%';
      stonesEl.appendChild(el);
      this.stones.set(r * N + c, el);
      if (pop) setTimeout(() => el.classList.remove('pop'), 130);
    },

    rerender() {
      stonesEl.innerHTML = '';
      this.stones.clear();
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.board[r][c]) this.renderStone(r, c, this.board[r][c], false);
    },

    /* ── 对局流程 ── */
    newGame(opts = {}) {
      if (opts.mode) this.mode = opts.mode;
      if (opts.aiLevel) this.aiLevel = opts.aiLevel;
      this.board = Array.from({ length: N }, () => new Array(N).fill(0));
      this.turn = 1;
      this.moves = [];
      this.undoUsed = 0;
      this.over = false;
      this.winner = 0;
      this.started = false;
      this.startTs = 0;
      this.elapsedMs = 0;
      this.coinsEarned = 0;
      this.thinking = false;
      this.newAchievements = null;
      hideOverlay();
      this.rerender();
      this.updateHud();
      this.persist();
      this.hooks.onGameStart?.({ game: 'gomoku', mode: this.mode, aiLevel: this.aiLevel });
    },

    placeAt(r, c) {
      if (this.over || this.thinking || !inB(r, c) || this.board[r][c] !== 0) return false;
      if (!this.started) { this.started = true; this.startTs = Date.now(); }
      this.board[r][c] = this.turn;
      this.moves.push({ r, c, player: this.turn });
      this.renderStone(r, c, this.turn);
      if (makesFive(this.board, r, c, this.turn)) return this.settleWin(this.turn);
      if (this.moves.length >= N * N) return this.settleWin(0);
      this.turn = 3 - this.turn;
      this.persist();
      this.updateHud();
      if (this.mode === 'ai' && this.turn === 2) this.scheduleAi();
      return true;
    },

    scheduleAi() {
      this.thinking = true;
      this.updateHud();
      const delay = CONFIG.aiDelayMs[this.aiLevel] ?? 300;
      setTimeout(() => {
        if (this.over) { this.thinking = false; return; }
        const cd = pickMove(this.board, 2, this.aiLevel);
        this.thinking = false;
        if (cd) this.placeAt(cd.r, cd.c);
        else this.updateHud();
      }, delay);
    },

    settleWin(winner) {
      this.over = true;
      this.winner = winner;
      this.thinking = false;
      this.elapsedMs = this.elapsed();
      let isRecord = false;
      if (window.Coins) {
        const g = window.Coins.gameStats('gomoku');
        g.totalMoves = (g.totalMoves | 0) + this.moves.length;
        if (this.mode === 'pvp') {
          g.pvpGames = (g.pvpGames | 0) + 1;
        } else if (winner === 1) {
          g.wins = (g.wins | 0) + 1;
          g.winStreak = (g.winStreak | 0) + 1;
          g.bestWinStreak = Math.max(g.bestWinStreak | 0, g.winStreak);
          if (this.aiLevel === 'hard') g.beatHard = (g.beatHard | 0) + 1;
          if (this.moves.length <= 30) g.fastWins = (g.fastWins | 0) + 1;
          if (!(g.bestWinMoves > 0) || this.moves.length < (g.bestWinMoves | 0)) {
            isRecord = true;
            g.bestWinMoves = this.moves.length;
          }
        } else {
          g.losses = (g.losses | 0) + 1;
          g.winStreak = 0;
        }
        const res = window.Coins.claimGameFinish({ moves: this.moves.length, score: 0, isRecord });
        this.coinsEarned += res.total | 0;
        this.newAchievements = window.Coins.commitStats();
      }
      this.persist();
      this.updateHud();
      // 弹层
      const name = { easy: '普通', medium: '中级', hard: '高级' }[this.aiLevel];
      if (winner === 0) {
        overlayBigEl.textContent = '🤝 平局';
        overlaySubEl.innerHTML = `满盘无连五 · 用时 <b>${fmtTime(this.elapsedMs)}</b>`;
      } else if (this.mode === 'pvp') {
        overlayBigEl.textContent = `🎉 ${winner === 1 ? '黑方' : '白方'}获胜！`;
        overlaySubEl.innerHTML = `双人对战 · 共 <b>${this.moves.length}</b> 手 · 用时 <b>${fmtTime(this.elapsedMs)}</b>`;
      } else if (winner === 1) {
        overlayBigEl.textContent = '🎉 你赢了！';
        overlaySubEl.innerHTML =
          `人机·${name} · <b>${this.moves.length}</b> 手 · 用时 <b>${fmtTime(this.elapsedMs)}</b> · 本局金币 +${this.coinsEarned}` +
          (isRecord ? '<br>🏆 最少手数新纪录！' : '');
      } else {
        overlayBigEl.textContent = '😔 AI 获胜';
        overlaySubEl.innerHTML = `人机·${name} · 共 <b>${this.moves.length}</b> 手 · 再接再厉！`;
      }
      overlayEl.classList.remove('hidden');
      this.hooks.onGameEnd?.({
        game: 'gomoku', winner, mode: this.mode, aiLevel: this.aiLevel,
        moves: this.moves.length, timeMs: this.elapsedMs, coinsEarned: this.coinsEarned, isRecord,
      });
      if (this.newAchievements?.length) this.hooks.onAchievements?.(this.newAchievements);
      return true;
    },

    /** 悔棋：人机悔一回合（两子），双人悔一子；3 次免费，超出收费 */
    undo(free = true) {
      if (this.over || !this.moves.length || this.thinking) return false;
      const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
      const hasFree = this.undoUsed < CONFIG.freeUndos;
      if (!hasFree && !free) {
        if (!window.Coins || window.Coins.state.wallet < price) {
          this.hooks.onToast?.(`金币不足，悔棋需要 ${price} 金币`);
          return false;
        }
        window.Coins.spend(price, 'gomoku-undo');
        this.hooks.onToast?.(`已花费 ${price} 金币悔棋`);
      }
      this.undoUsed += 1;
      const pops = (this.mode === 'ai' && this.moves.length >= 2) ? 2 : 1;
      for (let k = 0; k < pops; k++) {
        const m = this.moves.pop();
        this.board[m.r][m.c] = 0;
        this.turn = m.player;
        const key = m.r * N + m.c;
        this.stones.get(key)?.remove();
        this.stones.delete(key);
      }
      this.persist();
      this.updateHud();
      return true;
    },

    restartArm() {
      if (!btnRestart) return;
      btnRestart.classList.add('armed');
      btnRestart.textContent = '确定重开？';
      clearTimeout(this._restartT);
      this._restartT = setTimeout(() => {
        btnRestart.classList.remove('armed');
        btnRestart.textContent = '重新开始';
      }, 2600);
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
      const freeLeft = Math.max(0, CONFIG.freeUndos - this.undoUsed);
      statusEl.textContent = this.over
        ? (this.winner === 0 ? '平局' : this.mode === 'pvp' ? (this.winner === 1 ? '黑方胜' : '白方胜') : (this.winner === 1 ? '你赢了' : 'AI 胜'))
        : this.thinking ? 'AI 思考中…'
        : this.mode === 'pvp' ? (this.turn === 1 ? '轮到黑方' : '轮到白方')
        : (this.turn === 1 ? '轮到你（黑）' : 'AI 落子…');
      timeEl.textContent = fmtTime(this.elapsed());
      undoLeftEl.textContent = freeLeft > 0 ? `剩 ${freeLeft} 次免费` : '50 金币/次';
      coinsEl.textContent = '+' + this.coinsEarned;
      if (btnUndo) btnUndo.textContent = freeLeft > 0 ? `↩ 悔棋 · 免费 ${freeLeft} 次` : `↩ 悔棋 · ${window.Coins ? window.Coins.REWARDS.undoPrice : 50} 金币`;
    },

    /* ── 存档 ── */
    snapshotState() {
      return {
        board: this.board.map((row) => row.slice()),
        turn: this.turn, mode: this.mode, aiLevel: this.aiLevel,
        moves: this.moves.slice(),
        undoUsed: this.undoUsed, over: this.over, winner: this.winner,
        started: this.started, elapsedMs: this.elapsedMs, coinsEarned: this.coinsEarned,
      };
    },
    restoreState(s) {
      this.board = s.board.map((row) => row.slice());
      this.turn = s.turn | 0 || 1;
      this.mode = s.mode === 'pvp' ? 'pvp' : 'ai';
      this.aiLevel = ['easy', 'medium', 'hard'].includes(s.aiLevel) ? s.aiLevel : 'easy';
      this.moves = Array.isArray(s.moves) ? s.moves.slice() : [];
      this.undoUsed = s.undoUsed | 0;
      this.over = !!s.over;
      this.winner = s.winner | 0;
      this.started = !!s.started;
      this.startTs = this.started && !s.over ? Date.now() : 0;
      this.elapsedMs = s.elapsedMs | 0;
      this.coinsEarned = s.coinsEarned | 0;
      this.rerender();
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
        if (!s || !Array.isArray(s.board) || s.board.length !== N) return false;
        this.restoreState(s);
        if (s.over) hideOverlay();
        return true;
      } catch (e) { return false; }
    },

    /* ── 输入 ── */
    bindInput() {
      const pick = (e) => {
        const rect = boardEl.getBoundingClientRect();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        const step = rect.width / (N + 1);
        const c = Math.round(x / step - 1), r = Math.round(y / step - 1);
        return { r, c };
      };
      boardEl.addEventListener('click', (e) => {
        const { r, c } = pick(e);
        if (inB(r, c)) this.placeAt(r, c);
      });
      // 落子预览（桌面指针）
      boardEl.addEventListener('mousemove', (e) => {
        if (this.over || this.thinking || !ghostEl) return;
        const { r, c } = pick(e);
        if (inB(r, c) && this.board[r][c] === 0) {
          ghostEl.style.left = (((c + 1) / (N + 1)) * 100) + '%';
          ghostEl.style.top = (((r + 1) / (N + 1)) * 100) + '%';
          ghostEl.className = 'gm-ghost p' + this.turn;
        } else ghostEl.className = 'gm-ghost hidden';
      });
      boardEl.addEventListener('mouseleave', () => { if (ghostEl) ghostEl.className = 'gm-ghost hidden'; });

      btnUndo.addEventListener('click', async () => {
        const price = window.Coins ? window.Coins.REWARDS.undoPrice : 50;
        const freeLeft = Math.max(0, CONFIG.freeUndos - this.undoUsed);
        if (window.UIConfirm) {
          const ok = await window.UIConfirm(
            '确认悔棋一步？',
            freeLeft > 0 ? `本次免费 · 本局剩余 ${freeLeft} 次` : `将花费 ${price} 金币 · 余额 ${window.Coins.state.wallet}`,
          );
          if (!ok) return;
        }
        this.undo(false);
      });
      btnRestart.addEventListener('click', (e) => {
        if (e.target.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          this.newGame();
        } else this.restartArm();
      });
    },
  };

  function hideOverlay() { overlayEl.classList.add('hidden'); }
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  window.GameGomoku = G;

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__gomoku = {
    config: CONFIG,
    snapshot() {
      return {
        size: N,
        board: G.board.map((row) => row.slice()),
        turn: G.turn, mode: G.mode, aiLevel: G.aiLevel,
        moves: G.moves.length, over: G.over, winner: G.winner,
        busy: G.thinking, undoUsed: G.undoUsed, coinsEarned: G.coinsEarned,
      };
    },
    newGame(opts) { return G.newGame(opts); },
    placeAt(r, c) { return G.placeAt(r, c); },
    undo(free) { return G.undo(free); },
    /** 直接摆盘（verify 用）：board=15 行数组（0/1/2） */
    setupBoard(board, turn = 1, opts = {}) {
      G.newGame({ mode: opts.mode || 'pvp', aiLevel: opts.aiLevel || 'easy' });
      G.board = board.map((row) => row.slice());
      G.moves = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (G.board[r][c]) G.moves.push({ r, c, player: G.board[r][c] });
      G.turn = turn;
      G.started = true;
      G.startTs = Date.now();
      G.over = false;
      G.winner = 0;
      G.rerender();
      G.updateHud();
      G.persist();
    },
    /** AI 决策（纯逻辑单测用） */
    aiMove(level) { return pickMove(G.board, 2, level || G.aiLevel); },
    makesFiveAt(r, c, p) { return makesFive(G.board, r, c, p); },
  };
})();
