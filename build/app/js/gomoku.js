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
  /* 技能残局（第 108 轮）：静态残局——对手不动，玩家连走/用技能连成五。
     1=玩家（黑） 2=对手（白，摆设）；par=参考步数；首次破解每关 +3 币 */
  const PUZZLES = [
    { id: 1, name: '直捣黄龙', par: 1, hint: '四子连线，一步封喉', board: [[7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1]] },
    { id: 2, name: '双路抉择', par: 2, hint: '两组三连，各补一子', board: [[7, 3, 1], [7, 4, 1], [7, 5, 1], [11, 4, 1], [11, 5, 1], [11, 6, 1]] },
    { id: 3, name: '见缝插针', par: 1, hint: '一头被堵，走另一头', board: [[7, 2, 2], [7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1]] },
    { id: 4, name: '破壁', par: 2, hint: '挡路子紧贴——💥 炸它旁边的空位（十字波及它）', board: [[7, 2, 2], [7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1]], skill: 'blast' },
    { id: 5, name: '移形换影', par: 2, hint: '🌪 飞沙走石搬走挡路子', board: [[7, 2, 2], [7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1]], skill: 'move' },
    { id: 6, name: '一击必杀', par: 1, hint: '边角四连，落子即胜', board: [[3, 9, 2], [3, 10, 1], [3, 11, 1], [3, 12, 1], [3, 13, 1]] },
    { id: 7, name: '双龙出海', par: 1, hint: '两头四连任选其一', board: [[5, 2, 1], [5, 3, 1], [5, 4, 1], [5, 5, 1], [12, 8, 1], [12, 9, 1], [12, 10, 1], [12, 11, 1]] },
    { id: 8, name: '声东击西', par: 2, hint: '两组被堵四连——💥 旁敲侧击开一头', board: [[7, 2, 2], [7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1], [11, 2, 2], [11, 3, 1], [11, 4, 1], [11, 5, 1], [11, 6, 1], [2, 12, 2], [13, 2, 2]], skill: 'blast' },
    { id: 9, name: '拨云见日', par: 2, hint: '对手重兵把守——🌪 搬走挡路子', board: [[7, 2, 2], [7, 3, 1], [7, 4, 1], [7, 5, 1], [7, 6, 1], [6, 2, 2], [8, 2, 2], [5, 12, 2]], skill: 'move' },
    { id: 10, name: '终极试炼', par: 2, hint: '三线全堵——💥 旁击开路 + 落子封喉', board: [[3, 2, 2], [3, 3, 1], [3, 4, 1], [3, 5, 1], [3, 6, 1], [8, 2, 2], [8, 3, 1], [8, 4, 1], [8, 5, 1], [8, 6, 1], [12, 2, 2], [12, 3, 1], [12, 4, 1], [12, 5, 1], [12, 6, 1], [2, 12, 2], [13, 12, 2]], skill: 'blast' },
  ];

  const CONFIG = {

    size: 15,                        // 棋盘 15×15（用户定稿）
    storageKey: 'gomoku.state.v1',
    freeUndos: 3,                    // 每局免费悔棋次数
    aiDelayMs: { easy: 260, medium: 340, hard: 460 },   // AI 应手节奏（含"思考感"）
    searchDepth: { easy: 0, medium: 2, hard: 4 },       // 搜索深度：普通不搜
    candidateK: 6,                   // 每层候选点宽度
    /* ⚡ 技能对战（第 45 轮；第 50 轮调经济：初值/增速放慢，防技能刷屏拖死对局） */
    skillManaStart: 20,
    skillManaGain: 10,
    skillManaCap: 200,
    skills: [
      { id: 'rewind', icon: '⏪', name: '时光倒流', cost: 40, desc: '双方各退一手' },
      { id: 'blast', icon: '💥', name: '力拔山兮', cost: 60, desc: '炸毁十字五格' },
      { id: 'move', icon: '🌪', name: '飞沙走石', cost: 100, desc: '搬走对手一子' },
      { id: 'freeze', icon: '🧊', name: '静如止水', cost: 140, desc: '对手跳过一手' },
    ],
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
    // 2. 堵对方一步成五（普通档 35% 漏堵 —— 新手也要赢得着）
    for (const cd of near) {
      board[cd.r][cd.c] = opp;
      const w = makesFive(board, cd.r, cd.c, opp);
      board[cd.r][cd.c] = 0;
      if (w) {
        if (level === 'easy' && Math.random() < 0.35) break;   // 看漏了
        return cd;
      }
    }

    const defW = level === 'easy' ? 0.2 : 0.95;
    const depth = CONFIG.searchDepth[level] ?? 0;
    const cands = candidates(board, me, depth > 0 ? CONFIG.candidateK : 10, defW);
    if (!cands.length) return near[0];

    if (depth === 0) {
      // 普通档：top-10 均匀随机 —— 只顾自己连线、不做防守陷阱（像刚会规则的新手）
      return cands[Math.floor(Math.random() * Math.min(10, cands.length))];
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
  const skillBarEl = document.getElementById('gm-skills');
  const manaFillEl = document.getElementById('gm-mana-fill');
  const manaTextEl = document.getElementById('gm-mana-text');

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
    /* ⚡ 技能对战 */
    skillMode: false,
    mana: { 1: CONFIG.skillManaStart, 2: CONFIG.skillManaStart },
    skipNext: false,
    pendingSkill: null,      // 'blast' | 'move'（瞄准中）
    pendingPick: null,       // 飞沙走石：已选中的对手子
    skillUses: 0,
    blastUses: 0,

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
      this.skillMode = !!opts.skills;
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
      this.mana = { 1: CONFIG.skillManaStart, 2: CONFIG.skillManaStart };
      this.skipNext = false;
      this.pendingSkill = null;
      this.pendingPick = null;
      this.skillUses = 0;
      this.blastUses = 0;
      // 技能残局（第 108 轮）：静态残局——对手不动，玩家连走/用技能（重置之后装盘）
      this.puzzleIndex = (opts.puzzleIndex | 0) > 0 ? (opts.puzzleIndex | 0) : -1;
      if (this.puzzleIndex > 0) {
        const pz = PUZZLES[this.puzzleIndex - 1] || PUZZLES[0];
        this.board = Array.from({ length: N }, () => new Array(N).fill(0));
        this.moves = [];
        for (const [r, c, p] of pz.board) {
          if (r >= 0 && r < N && c >= 0 && c < N) {
            this.board[r][c] = p;
            this.moves.push({ r, c, player: p });
          }
        }
        this.turn = 1;
        this.skillMode = true;
        this.mana = { 1: 9999, 2: 0 };
        this.puzzlePar = pz.par;
        this.puzzleName = pz.name;
      }
      this.clearFx();
      hideOverlay();
      this.rerender();
      this.updateHud();
      this.persist();
      this.hooks.onGameStart?.({ game: 'gomoku', mode: this.mode, aiLevel: this.aiLevel, skills: this.skillMode });
    },

    placeAt(r, c) {
      if (this.over || this.thinking || !inB(r, c) || this.board[r][c] !== 0) return false;
      if (!this.started) { this.started = true; this.startTs = Date.now(); }
      const me = this.turn;
      this.board[r][c] = me;
      this.moves.push({ r, c, player: me });
      if (this.skillMode) this.mana[me] = Math.min(CONFIG.skillManaCap, this.mana[me] + CONFIG.skillManaGain);
      this.renderStone(r, c, me);
      window.TBAudio?.play('stone');
      if (makesFive(this.board, r, c, me)) return this.settleWin(me);
      if (this.moves.length >= N * N) return this.settleWin(0);
      this.turn = 3 - me;
      if (this.mode === 'puzzle') this.turn = me; // 残局：对手不动，玩家连走
      if (this.skillMode && this.skipNext) {
        this.skipNext = false;
        this.turn = me;                       // 静如止水：对手跳过一手
        this.hooks.onToast?.('🧊 静如止水生效：对手跳过一手');
      }
      this.persist();
      this.updateHud();
      if (this.mode === 'ai' && this.turn === 2) this.scheduleAi();
      return true;
    },

    /* ── ⚡ 技能（回合内免费动作：先放技能再落子；内力消耗见 CONFIG.skills） ── */
    canUseSkill(id) {
      const s = CONFIG.skills.find((x) => x.id === id);
      return !!(s && this.skillMode && !this.over && this.mana[this.turn] >= s.cost);
    },

    useSkill(id, target) {
      if (!this.canUseSkill(id)) return false;
      const s = CONFIG.skills.find((x) => x.id === id);
      const p = this.turn;
      const who = (this.mode === 'ai' && p === 2) ? '🤖 对手 · ' : '';
      const removeStone = (r, c) => {
        this.board[r][c] = 0;
        const key = r * N + c;
        this.stones.get(key)?.remove();
        this.stones.delete(key);
      };
      if (id === 'rewind') {
        let n = 0;
        while (n < 2 && this.moves.length) {
          const m = this.moves.pop();
          removeStone(m.r, m.c);
          n++;
        }
        // 回合不变（技能是自己回合内的免费动作）——重算行棋方曾致对局卡死
        this.mana[p] -= s.cost;
        this.playSkillFx('rewind', null);
        window.TBAudio?.play('skill-whoosh');
        this.showSkillBanner(`${who}⏪ 时光倒流 · 双方各退一手`);
      } else if (id === 'freeze') {
        this.skipNext = true;
        this.mana[p] -= s.cost;
        this.playSkillFx('freeze', null);
        window.TBAudio?.play('skill-freeze');
        this.showSkillBanner(`${who}🧊 静如止水 · 对手跳过一手`);
      } else if (id === 'blast') {
        if (!target || !inB(target.r, target.c)) return false;
        for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = target.r + dr, c = target.c + dc;
          if (inB(r, c)) removeStone(r, c);
        }
        this.mana[p] -= s.cost;
        this.blastUses += 1;
        this.playSkillFx('blast', target);
        window.TBAudio?.play('skill-blast');
        boardEl.classList.remove('fx-shake');
        void boardEl.offsetWidth;
        boardEl.classList.add('fx-shake');
        setTimeout(() => boardEl.classList.remove('fx-shake'), 260);
        this.showSkillBanner(`${who}💥 力拔山兮`);
      } else if (id === 'move') {
        const from = target && target.from, to = target && target.to;
        if (!from || !to || !inB(from.r, from.c) || !inB(to.r, to.c)) return false;
        const v = this.board[from.r][from.c];
        if (!v || v === p || this.board[to.r][to.c] !== 0) return false;   // 只能搬对手的子到空位
        removeStone(from.r, from.c);
        this.board[to.r][to.c] = v;
        this.renderStone(to.r, to.c, v);
        this.mana[p] -= s.cost;
        this.playSkillFx('move', from);
        this.playSkillFx('move', to);
        window.TBAudio?.play('skill-whoosh');
        this.showSkillBanner(`${who}🌪 飞沙走石`);
        if (makesFive(this.board, to.r, to.c, v)) return this.settleWin(v);   // 搬出五连也算（罕见彩蛋）
      } else return false;
      this.skillUses += 1;
      this.pendingSkill = null;
      this.pendingPick = null;
      this.persist();
      this.updateHud();
      return true;
    },

    /** 退出清场：技能特效/横幅/瞄准态/幽灵全部清除（第 51 轮"干干净净"） */
    clearFx() {
      this.pendingSkill = null;
      this.pendingPick = null;
      const b = document.getElementById('gm-skill-banner');
      if (b) { b.classList.remove('show'); b.textContent = ''; }
      const fx = document.getElementById('gm-fx');
      if (fx) {
        clearTimeout(this._flashT);
        fx.classList.remove('flash');
        fx.style.background = 'none';
        fx.innerHTML = '';
      }
      if (ghostEl) ghostEl.className = 'gm-ghost hidden';
      if (boardEl) boardEl.classList.remove('fx-shake');
    },

    /** 技能发动提示：屏幕中央横幅（AI/玩家均用） */
    showSkillBanner(text) {
      const b = document.getElementById('gm-skill-banner');
      if (!b) return;
      b.textContent = text;
      b.classList.remove('show');
      void b.offsetWidth;
      b.classList.add('show');
    },

    /** 技能发动动画：pos=目标点扩散环；无 pos=整盘闪光 */
    playSkillFx(kind, pos) {
      const fx = document.getElementById('gm-fx');
      if (!fx) return;
      if (pos) {
        const el = document.createElement('div');
        el.className = 'gm-fx-ring ' + kind;
        el.style.left = (((pos.c + 1) / (N + 1)) * 100) + '%';
        el.style.top = (((pos.r + 1) / (N + 1)) * 100) + '%';
        fx.appendChild(el);
        setTimeout(() => el.remove(), 650);
      } else {
        fx.style.background = kind === 'freeze'
          ? 'radial-gradient(circle at 50% 40%, rgba(147, 197, 253, .85), rgba(59, 130, 246, 0) 70%)'
          : 'radial-gradient(circle at 50% 40%, rgba(192, 132, 252, .75), rgba(109, 40, 217, 0) 70%)';
        fx.classList.remove('flash');
        void fx.offsetWidth;
        fx.classList.add('flash');
        // 动画结束必须清内联背景，否则光效残留屏幕（第 50 轮修复）
        clearTimeout(this._flashT);
        this._flashT = setTimeout(() => {
          fx.classList.remove('flash');
          fx.style.background = 'none';
        }, 650);
      }
    },

    /** AI 技能策略（回合内、落子前）：威胁驱动 + 概率触发 */
    aiSkillDecision() {
      if (!this.skillMode || this.over) return;
      const me = 2, opp = 1;
      const m = this.mana[me];
      if (m >= 140 && Math.random() < 0.7) {
        for (const cd of candidates(this.board, me, 3, 0.9)) {
          if (cd.s >= 1e4) { this.useSkill('freeze'); return; }   // 自己有成型攻击 → 连下两手
        }
      }
      if (m >= 60 && Math.random() < 0.6) {
        const oppBest = candidates(this.board, opp, 1, 0)[0];
        if (oppBest && oppBest.s >= 1e4) { this.useSkill('blast', { r: oppBest.r, c: oppBest.c }); return; }   // 炸对手威胁中心
      }
      if (m >= 100 && Math.random() < 0.6) {
        const mine = candidates(this.board, me, 1, 0)[0];
        if (mine && mine.s >= 1e5) {
          for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
              if (this.board[r][c] === opp) {
                const to = this.findFarEmpty();
                if (to) { this.useSkill('move', { from: { r, c }, to }); return; }   // 搬走挡路子
              }
            }
          }
        }
      }
      if (m >= 40 && Math.random() < 0.35) {
        const oppBest = candidates(this.board, opp, 1, 0)[0];
        if (oppBest && oppBest.s >= 1e4) this.useSkill('rewind');
      }
    },

    findFarEmpty() {
      for (let ring = 6; ring >= 2; ring--) {
        const r = 7 + (Math.random() < 0.5 ? -ring : ring);
        const c = 7 + (Math.random() < 0.5 ? -ring : ring);
        if (inB(r, c) && this.board[r][c] === 0) return { r, c };
      }
      return null;
    },

    scheduleAi() {
      this.thinking = true;
      this.updateHud();
      const delay = CONFIG.aiDelayMs[this.aiLevel] ?? 300;
      setTimeout(() => {
        if (this.over) { this.thinking = false; return; }
        this.aiSkillDecision();
        const cd = pickMove(this.board, 2, this.aiLevel);
        this.thinking = false;
        if (cd) this.placeAt(cd.r, cd.c);
        else this.updateHud();
      }, delay);
    },

    settleWin(winner) {
      // 残局破解（第 108 轮）：首破 +3 币
      if (this.mode === 'puzzle' && winner === 1 && window.Coins) {
        const g = window.Coins.gameStats('gomoku');
        const done = Array.isArray(g.puzzleDone) ? g.puzzleDone : [];
        if (!done.includes(this.puzzleIndex)) {
          done.push(this.puzzleIndex);
          g.puzzleDone = done;
          window.Coins.earn(3, 'puzzle-clear');
          this.coinsEarned += 3;
        }
      }
      this.elapsedMs = this.elapsed();   // 先取用时再置 over（同 llk 第 70 轮修复）
      this.over = true;
      this.winner = winner;
      this.thinking = false;
      let isRecord = false;
      if (window.Coins) {
        const g = window.Coins.gameStats('gomoku');
        g.totalMoves = (g.totalMoves | 0) + this.moves.length;
        g.skillUses = (g.skillUses | 0) + this.skillUses;
        g.blastUses = (g.blastUses | 0) + this.blastUses;
        if (this.skillMode && winner === 1 && this.mode === 'ai') g.winsSkill = (g.winsSkill | 0) + 1;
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
      window.TBAudio?.play('win');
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
      window.TBAudio?.play('move');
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
      if (skillBarEl) {
        skillBarEl.classList.toggle('hidden', !this.skillMode);
        if (this.skillMode) {
          const m = this.mana[this.turn] | 0;
          if (manaFillEl) manaFillEl.style.width = Math.round((m / CONFIG.skillManaCap) * 100) + '%';
          if (manaTextEl) manaTextEl.textContent = `内力 ${m}`;
          for (const s of CONFIG.skills) {
            const btn = document.getElementById('gm-sk-' + s.id);
            if (btn) {
              btn.classList.toggle('afford', m >= s.cost && !this.over);
              btn.classList.toggle('aiming', this.pendingSkill === s.id);
            }
          }
        }
      }
      statusEl.textContent = this.over
        ? (this.winner === 0 ? '平局' : this.mode === 'pvp' ? (this.winner === 1 ? '黑方胜' : '白方胜') : (this.winner === 1 ? '你赢了' : 'AI 胜'))
        : this.thinking ? 'AI 思考中…'
        : this.mode === 'puzzle' ? `残局「${this.puzzleName || ''}」· 参考 ${this.puzzlePar || '?'} 步`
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
        skillMode: this.skillMode,
        mana: { 1: this.mana[1], 2: this.mana[2] },
        skipNext: this.skipNext,
        skillUses: this.skillUses, blastUses: this.blastUses,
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
      this.skillMode = !!s.skillMode;
      this.mana = { 1: s.mana?.[1] | 0 || CONFIG.skillManaStart, 2: s.mana?.[2] | 0 || CONFIG.skillManaStart };
      this.skipNext = !!s.skipNext;
      this.skillUses = s.skillUses | 0;
      this.blastUses = s.blastUses | 0;
      this.pendingSkill = null;
      this.pendingPick = null;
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
        // 第 82 轮：只认四条边线围成的网格区（±0.15 步容差）——
        // 边框与最外格线之间的半步"死亡带"曾把盘外点击吸附到边缘列（"棋子放到棋盘外面"）
        if (x < step * 0.85 || x > step * (N + 0.15) || y < step * 0.85 || y > step * (N + 0.15)) return null;
        const c = Math.round(x / step - 1), r = Math.round(y / step - 1);
        return { r, c };
      };
      boardEl.addEventListener('click', (e) => {
        const p = pick(e);
        if (!p) return;
        const { r, c } = p;
        if (!inB(r, c)) return;
        // ⚡ 技能瞄准流程：爆炸=点目标；飞沙=先点对手子再点空位
        if (this.skillMode && this.pendingSkill) {
          if (this.pendingSkill === 'blast') { this.useSkill('blast', { r, c }); return; }
          if (this.pendingSkill === 'move') {
            if (!this.pendingPick) {
              if (this.board[r][c] !== 0 && this.board[r][c] !== this.turn) {
                this.pendingPick = { r, c };
                this.hooks.onToast?.('🌪 已选中棋子，点击空位放置');
                this.updateHud();
              } else {
                this.hooks.onToast?.('请点对手的棋子（再点技能卡取消）');
              }
              return;
            }
            this.useSkill('move', { from: this.pendingPick, to: { r, c } });
            return;
          }
        }
        this.placeAt(r, c);
      });
      // 落子预览（桌面指针）
      boardEl.addEventListener('mousemove', (e) => {
        if (this.over || this.thinking || !ghostEl) return;
        const p = pick(e);
        if (p && inB(p.r, p.c) && this.board[p.r][p.c] === 0) {
          ghostEl.style.left = (((p.c + 1) / (N + 1)) * 100) + '%';
          ghostEl.style.top = (((p.r + 1) / (N + 1)) * 100) + '%';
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
        // 第 68 轮：终局一键重开；重开显式携带技能/模式上下文（修"技能局重开变经典"）
        const restart = () => this.newGame({ mode: this.mode, aiLevel: this.aiLevel, skills: this.skillMode });
        if (this.over) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          restart();
          return;
        }
        if (e.currentTarget.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          restart();
        } else this.restartArm();
      });
      // ⚡ 技能按钮：爆炸/飞沙进入瞄准态；时光倒流/静如止水即时释放
      for (const s of CONFIG.skills) {
        document.getElementById('gm-sk-' + s.id)?.addEventListener('click', () => {
          if (!this.skillMode || this.over || this.thinking) return;
          if ((this.mana[this.turn] | 0) < s.cost) {
            this.hooks.onToast?.(`内力不足：${s.name} 需 ${s.cost}，当前 ${this.mana[this.turn]}`);
            return;
          }
          if (s.id === 'blast' || s.id === 'move') {
            this.pendingSkill = this.pendingSkill === s.id ? null : s.id;
            this.pendingPick = null;
            this.updateHud();
            if (this.pendingSkill) {
              this.hooks.onToast?.(s.id === 'blast' ? '💥 点棋盘目标释放 · 再点技能卡取消' : '🌪 先点对手的棋子 · 再点技能卡取消');
            }
          } else {
            this.useSkill(s.id);
          }
        });
      }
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
        started: G.started, elapsedMs: G.elapsedMs,
        skillMode: G.skillMode, mana: { 1: G.mana[1], 2: G.mana[2] },
        skipNext: G.skipNext, pendingSkill: G.pendingSkill, pendingPick: G.pendingPick,
        skillUses: G.skillUses, blastUses: G.blastUses,
      };
    },
    newGame(opts) { return G.newGame(opts); },
    placeAt(r, c) { return G.placeAt(r, c); },
    /** 技能接口（verify 用） */
    useSkill(id, target) { return G.useSkill(id, target); },
    canUseSkill(id) { return G.canUseSkill(id); },
    aiSkillOnce() { return G.aiSkillDecision(); },
    setMana(p, v) { G.mana[p] = v; G.updateHud(); G.persist(); },
    undo(free) { return G.undo(free); },
    /** 直接摆盘（verify 用）：board=15 行数组（0/1/2） */
    setupBoard(board, turn = 1, opts = {}) {
      G.newGame({ mode: opts.mode || 'pvp', aiLevel: opts.aiLevel || 'easy', skills: !!opts.skills });
      G.board = board.map((row) => row.slice());
      G.moves = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (G.board[r][c]) G.moves.push({ r, c, player: G.board[r][c] });
      G.turn = turn;
      G.started = true;
      G.startTs = Date.now() - 1000;   // 注入态也要起表（示意 1s 用时）
      G.over = false;
      G.winner = 0;
      G.rerender();
      G.updateHud();
      G.persist();
    },
    puzzles() { return PUZZLES.map((p) => ({ id: p.id, name: p.name, par: p.par, hint: p.hint })); },
    puzzleDone() { return Array.isArray(window.Coins?.state?.stats?.gomoku?.puzzleDone) ? window.Coins.state.stats.gomoku.puzzleDone : []; },
    /** AI 决策（纯逻辑单测用） */
    aiMove(level) { return pickMove(G.board, 2, level || G.aiLevel); },
    makesFiveAt(r, c, p) { return makesFive(G.board, r, c, p); },
  };
})();
