/**
 * 应用壳：大厅 / 皮肤商店 / 设置 / 视图切换 / 提示
 * （小游戏盒 · 业务逻辑层；皮肤注册表与钱包见 coins.js）
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const viewHub = $('#view-hub');
  const viewModes = $('#view-modes');
  const viewGame = $('#view-game');
  const toastEl = $('#toast');

  /* ── 提示条 ── */
  let toastTimer = null;
  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2200);
  }

  /* ── 视图切换：view-<name> 通用切换 ── */
  function showView(name) {
    if (name !== 'wsortgame' && !$('#view-wsortgame').classList.contains('hidden')) window.GameWsort.pause();
    if (name === 'hub') window.TBAudio.stopAll();
    // 退出视图清除技能特效和提示条；皮肤试用由独立倒计时管理。
    try {
      window.Coins.syncSkinTrial();
      $('#toast')?.classList.add('hidden');
      window.GameGomoku && window.GameGomoku.clearFx && window.GameGomoku.clearFx();
    } catch (e) { /* 忽略 */ }
    for (const v of document.querySelectorAll('#app > div[id^="view-"]')) {
      v.classList.toggle('hidden', v.id !== 'view-' + name);
    }
    // 第 110 轮：大厅自带迷你身份条，外层面头在 hub 隐藏（切页签与返回大厅两条路径都要管）
    const hubHd = document.querySelector('#view-hub > header');
    if (hubHd) hubHd.classList.toggle('hidden', name === 'hub');
    if (name === 'game') window.Game2048.layout(true);
    if (name === 'huaronggame') window.Huarong.layout(true);
    if (name === 'suikagame' && window.GameSuika) window.GameSuika.resize();
    // 第 70 轮：离开游戏视图收单对局时长（中途退出也计一局）
    const GAME_VIEWS = new Set(['game', 'huaronggame', 'sudokugame', 'gomokugame', 'tetrisgame', 'suikagame', 'wsortgame', 'poemgame', 'wordgame', 'mathgame', 'mathtype', 'daofagame']);
    if (!GAME_VIEWS.has(name) && window.Coins && window.Coins.playEndCurrent) window.Coins.playEndCurrent();
    if (name !== 'game' && name !== 'huaronggame') renderHub();
    if (name === 'poem' && window.GamePoem) window.GamePoem.render();
    if (name === 'word' && window.GameWord) window.GameWord.render();
    if (name === 'daofa' && window.GameDaofa) window.GameDaofa.render();
    if (name === 'math' && window.GameMath) window.GameMath.renderMenu();
    if (name === 'mathtypes' && window.GameMath) window.GameMath.renderTypesGrid();
    // 第 115 轮：离开蓝天大战即暂停（原先 rAF 常驻、子弹声在后台/返回后持续——用户反馈）
    if (name !== 'airfightgame' && window.GameAirfight && window.GameAirfight.pause) window.GameAirfight.pause();
    if (name === 'modes') {
      $('#modes-coin').textContent = window.Coins.state.wallet.toLocaleString('en-US');
    }
    if (name === 'huarong') renderHuarongMenu();
    if (name === 'sudoku') renderSudokuMenu();
  }

  /* ── 数独难度菜单（含最佳用时） ── */
  function renderSudokuMenu() {
    const g = window.Coins.gameStats('sudoku');
    $('#sd-menu-coin').textContent = window.Coins.state.wallet.toLocaleString('en-US');
    const base = {
      easy: '唯余/排除即可解 · 首通 +30',
      medium: '需要数对技巧 · 首通 +60',
      hard: '指向排除/X-Wing · 首通 +120',
      expert: '高级技巧/试数 · 首通 +250',
    };
    for (const d of ['easy', 'medium', 'hard', 'expert']) {
      const bt = g['best' + d + 'Time'];
      $('#sd-rec-' + d).innerHTML = bt != null ? `最佳用时：<b>${fmtMs(bt)}</b>` : base[d];
    }
  }

  /* ── 华容道尺寸菜单（含最佳纪录） ── */
  function renderHuarongMenu() {
    const g = window.Coins.gameStats('huarong');
    $('#hr-menu-coin').textContent = window.Coins.state.wallet.toLocaleString('en-US');
    for (const n of [3, 4, 5]) {
      const bs = g['best' + n + 'Steps'], bt = g['best' + n + 'Time'];
      const el = $('#hr-rec-' + n);
      const base = { 3: '8 块 · 儿童与新手友好', 4: '15 块 · 140 年经典推盘', 5: '24 块 · 空间推理硬仗' }[n];
      el.innerHTML = (bs != null || bt != null)
        ? `最佳：<b>${bs != null ? bs + ' 步' : '—'}</b> / <b>${bt != null ? fmtMs(bt) : '—'}</b>`
        : base;
    }
  }
  function fmtMs(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  /* ── 成就（按游戏分标签，标签由成就表动态生成） ── */
  /* ── 成就页（第 54 轮改版）：全局置顶 → 分类 → 游戏 → 详情；金币手动领取 ── */
  const ACH_CATS = [
    { cat: 'xuexi', name: '学习' },
    { cat: 'you', name: '游戏' },
  ];
  let achDetail = null;

  function claimableAchievements() {
    const { ACHIEVEMENTS, state } = window.Coins;
    const unlocked = new Set(state.unlocked || []);
    const claimed = new Set(state.claimed || []);
    const visibleGames = new Set(visibleDefs().map(({ id }) => id));
    return ACHIEVEMENTS.filter(({ id, game }) => unlocked.has(id) && !claimed.has(id) && (game === 'global' || visibleGames.has(game)));
  }

  $('#ach-claim-all').addEventListener('click', () => {
    let count = 0, coins = 0;
    for (const { id } of claimableAchievements()) {
      const result = window.Coins.claimAchievement(id);
      if (result.ok) { count++; coins += result.coins; }
    }
    renderHub();
    if (count) showToast(`已领取 ${count} 项成就奖励 · +${coins} 金币`);
  });

  function renderAchList() {
    const A = window.Coins.ACHIEVEMENTS;
    const st = window.Coins.state;
    const unlocked = new Set(st.unlocked || []);
    const claimed = new Set(st.claimed || []);
    $('#ach-tabs').innerHTML = '';   // 旧分页芯片退役（改分层导航）
    const eligible = claimableAchievements();
    const unclaimed = eligible.length;
    const bulk = $('#ach-claim-all');
    bulk.disabled = unclaimed === 0;
    bulk.textContent = unclaimed ? `一键领取（${unclaimed}）` : '一键领取';
    const suffix = unclaimed ? ` · ${unclaimed} 待领取` : '';
    const achCountEl = $('#ach-count');
    if (achCountEl) achCountEl.textContent = `${unlocked.size} / ${A.length} ›${suffix}`;
    $('#ach-total').textContent = `${unlocked.size} / ${A.length}${suffix}`;

    const list = $('#ach-list');
    list.innerHTML = '';

    // 成就进度（第 56 轮：如 七日之约 3/7）
    const achView = { ...st.stats, skinsOwned: st.ownedSkins.length, totalEarned: st.totalEarned };

    // ★ 待领取红点数字（第 55 轮）：菜单总数 + 各游戏卡分计数
    const unclaimedByGame = {};
    for (const a of A) {
      if (unlocked.has(a.id) && !claimed.has(a.id)) unclaimedByGame[a.game] = (unclaimedByGame[a.game] | 0) + 1;
    }
    const tabBadge = $('#ach-tab-badge');
    if (tabBadge) {
      tabBadge.textContent = unclaimed;
      tabBadge.classList.toggle('hidden', !unclaimed);
    }

    const rowOf = (a) => {
      const done = unlocked.has(a.id);
      const got = claimed.has(a.id);
      const row = document.createElement('div');
      row.className = 'ach-item' + (done ? ' done' : '');
      const prog = (!done && a.progress) ? a.progress(achView) : null;
      row.innerHTML = `
        <div class="ach-ico">${done ? '🏆' : '🔒'}</div>
        <div class="ach-meta">
          <div class="ach-name">${a.name}${prog ? ` <span class="ach-prog">${prog.cur}/${prog.total}</span>` : ''}</div>
          <div class="ach-desc">${a.desc}</div>
        </div>`;
      const side = document.createElement('div');
      side.className = 'ach-reward';
      if (!done) {
        side.innerHTML = `<span class="badge">+${a.coins}</span><span class="ach-state">未达成</span>`;
      } else if (got) {
        side.innerHTML = `<span class="badge">+${a.coins}</span><span class="ach-state">已领取</span>`;
      } else {
        const b = document.createElement('button');
        b.className = 'ach-claim';
        b.dataset.id = a.id;
        b.textContent = `领取 +${a.coins}`;
        b.addEventListener('click', () => {
          const r = window.Coins.claimAchievement(a.id);
          if (r.ok) showToast(`🎁 成就金币 +${r.coins}`);
          renderHub();
        });
        side.appendChild(b);
      }
      row.appendChild(side);
      return row;
    };

    if (achDetail) {
      const back = document.createElement('button');
      back.className = 'chip';
      back.id = 'ach-back';
      back.textContent = '‹ 返回';
      back.addEventListener('click', () => { achDetail = null; renderAchList(); });
      list.appendChild(back);
      const t = document.createElement('div');
      t.className = 'sec-title';
      const gdef = visibleDefs().find((g) => g.id === achDetail);
      if (!gdef) { achDetail = null; renderAchList(); return; }
      t.innerHTML = `<span>${gdef ? gdef.name : achDetail}成就</span>`;
      list.appendChild(t);
      for (const a of A.filter((x) => x.game === achDetail)) list.appendChild(rowOf(a));
      return;
    }

    const t0 = document.createElement('div');
    t0.className = 'sec-title';
    const gUn = unclaimedByGame.global | 0;
    t0.innerHTML = `<span>全局${gUn ? ` <span class="card-badge inline">${gUn}</span>` : ''}</span><span class="sec-more">跨游戏 · 置顶</span>`;
    list.appendChild(t0);
    for (const a of A.filter((x) => x.game === 'global')) list.appendChild(rowOf(a));

    for (const c of ACH_CATS) {
      const games = visibleDefs().filter((g) => g.cat === c.cat);
      if (!games.length) continue;
      const t = document.createElement('div');
      t.className = 'sec-title';
      t.innerHTML = `<span>${c.name}</span>`;
      list.appendChild(t);
      const grid = document.createElement('div');
      grid.className = 'grid2';
      for (const g of games) {
        const items = A.filter((x) => x.game === g.id);
        const done = items.filter((x) => unlocked.has(x.id)).length;
        const card = document.createElement('div');
        card.className = 'game-card';
        card.dataset.game = g.id;
        card.setAttribute('role', 'button');
        const un = unclaimedByGame[g.id] | 0;
        card.innerHTML = `<div class="em">${g.em}</div><div class="nm">${g.name}</div><div class="ds">${done} / ${items.length} 枚达成</div><div class="best">点开领取金币</div>${un ? `<div class="card-badge">${un}</div>` : ''}`;
        card.addEventListener('click', () => { achDetail = g.id; renderAchList(); });
        grid.appendChild(card);
      }
      list.appendChild(grid);
    }
  }

  /* ── 通用确认对话框（撤销等操作必须玩家确认） ── */
  let pendingConfirm = null;
  function confirmAction(title, sub) {
    return new Promise((resolve) => {
      $('#confirm-title').textContent = title;
      $('#confirm-sub').textContent = sub;
      $('#confirm-dialog').classList.remove('hidden');
      pendingConfirm = resolve;
    });
  }
  function settleConfirm(v) {
    $('#confirm-dialog').classList.add('hidden');
    const p = pendingConfirm;
    pendingConfirm = null;
    p?.(v);
  }
  $('#confirm-yes').addEventListener('click', () => settleConfirm(true));
  $('#confirm-no').addEventListener('click', () => settleConfirm(false));
  window.UIConfirm = confirmAction;

  /* ── 通用关卡提示（闯关模式：继续/重新开始/取消） ── */
  let pendingLvlp = null;
  function levelPrompt(title, sub) {
    return new Promise((resolve) => {
      $('#lvlp-title').textContent = title;
      $('#lvlp-sub').textContent = sub;
      $('#lvlp-dialog').classList.remove('hidden');
      pendingLvlp = resolve;
    });
  }
  function settleLvlp(v) {
    $('#lvlp-dialog').classList.add('hidden');
    const p = pendingLvlp;
    pendingLvlp = null;
    p?.(v);
  }
  $('#lvlp-continue').addEventListener('click', () => settleLvlp('continue'));
  $('#lvlp-restart').addEventListener('click', () => settleLvlp('restart'));
  $('#lvlp-cancel').addEventListener('click', () => settleLvlp('cancel'));
  window.UILevelPrompt = levelPrompt;

  /* ── 首页方案 B：分类芯片 + 双列卡片 + 最近在玩（分类改版：学习/游戏两大类 + 学习类卡片科目角标） ── */
  const GAME_DEFS = [
    { id: 'poem', go: 'poem', cat: 'xuexi', sub: '语文', em: '📜', name: '学好语文', desc: '小学、初中、高中 · 课标内容', tag: '推荐' },
    { id: 'math', go: 'math', cat: 'xuexi', sub: '数学', em: '🎓', name: '学好数学', desc: '限时冲关 + 二十类题型', tag: '推荐' },
    { id: 'word', go: 'word', cat: 'xuexi', sub: '英语', em: '🔤', name: '单词秘境', desc: '小学、初中、高中 · 闯关背词', tag: '推荐' },
    { id: 'daofa', go: 'daofa', cat: 'xuexi', sub: '道法', em: '📖', name: '道法修行', desc: '七上 1–10 课 · 挖空背诵 · 全文默写', tag: '推荐' },
    { id: 'sudoku', go: 'sudoku', cat: 'xuexi', sub: '数学', em: '🧩', name: '数独 9×9', desc: '四档难度 · 逻辑推理' },
    { id: 'huarong', go: 'huarong', cat: 'xuexi', sub: '数学', em: '🔀', name: '数字华容道', desc: '滑块归位 · 双纪录' },
    { id: '2048', go: 'modes', cat: 'you', em: '🔢', name: '2048', desc: '经典合成 · 闯关 12 关' },
    { id: 'suika', go: 'suika', cat: 'you', em: '🍉', name: '合成大西瓜', desc: '物理堆叠 · 两两合成', tag: '最热' },
    { id: 'gomoku', go: 'gomoku', cat: 'you', em: '⚫', name: '五子棋', desc: '三档 AI · 同机双人' },
    { id: 'wsort', go: 'wsort', cat: 'you', em: '🍶', name: '清泉分流', desc: '倒水排序 · 200 关可解保证' },
    { id: 'tetris', go: 'tetris', cat: 'you', em: '🧱', name: '俄罗斯方块', desc: '经典无尽 · 消行金币' },
    { id: 'airfight', go: 'airfight', cat: 'you', em: '✈️', name: '蓝天大战', desc: '竖版弹幕 · 无尽+闯关' },
  ];
  let currentCat = 'all';
  /* C3 未成年人保护：全 App 可见游戏过滤（除设置管理面板外统一走这里） */
  const visibleDefs = () => (window.Guardian ? window.Guardian.visibleGames(GAME_DEFS) : GAME_DEFS);

  function gameBadge(id) {
    // 第 76 轮：每卡显示已玩盘数（用户要求"每个游戏方块都显示玩了多少盘"）
    const base = gameBadgeBase(id);
    const ps = window.Coins.playStats(id);
    return `${base} · 已玩 ${ps.count} 盘`;
  }
  function gameBadgeBase(id) {
    const S = window.Coins.state.stats;
    const g = S[id] || {};
    switch (id) {
      case '2048': return (S.bestScore | 0) > 0 ? `🏆 最高 ${S.bestScore.toLocaleString('en-US')}` : '首次合成 ≥128 得金币';
      case 'sudoku': {
        const ts = ['bestEasyTime', 'bestMediumTime', 'bestHardTime', 'bestExpertTime'].map((k) => g[k] | 0).filter((v) => v > 0);
        return ts.length ? `🏆 最快 ${fmtMs(Math.min(...ts))}` : '首次通关得金币';
      }
      case 'huarong': return (g.bestSteps | 0) > 0 ? `🏆 最少 ${g.bestSteps} 步` : '步数/用时双纪录';
      case 'gomoku': return (g.wins | 0) > 0 ? `🏆 胜 ${g.wins} 局` : '五连取胜得金币';
      case 'tetris': return (g.bestLines | 0) > 0 ? `🏆 最高 ${g.bestLines} 行` : '消行得金币';
      case 'suika': return (g.bestScore | 0) > 0 ? `🏆 最高 ${g.bestScore.toLocaleString('en-US')}` : '合成大西瓜得金币';
    case 'gomoku': return (g.wins | 0) > 0 ? `🏆 胜 ${g.wins} 局 · 残局 ${((g.puzzleDone || []).length)} / 10` : '五连取胜得金币';
      case 'wsort': return (g.bestLevel | 0) > 0 ? `🏆 已过 ${g.bestLevel} 关` : '倒水排序 · 可解保证';
      case 'airfight': return (g.bestScore | 0) > 0 ? `🏆 最高 ${g.bestScore.toLocaleString('en-US')} 分` : '竖版弹幕 · 无尽+闯关';
      case 'poem': return (g.clears | 0) > 0 ? `🏆 已过 ${g.clears} 关 · 诗卡 ${g.cards | 0}` : '五模式 · 飞花令 · 收诗卡';
      case 'math': return (g.bestLevel | 0) > 0 ? `🏆 最高第 ${g.bestLevel} 关 · 训练 ${Object.keys(g.typeSets || {}).length} 类` : '限时冲关 · 二十类题型训练';
      case 'word': return (g.clears | 0) > 0 ? `🏆 已过 ${g.clears} 层 · 掌握 ${((window.GameWord && window.GameWord.state && Object.values(window.GameWord.state.mastery).filter((m) => m.lv >= 3).length) || 0)} 词` : '四档词库 · 极光列车 · 错词本';
      case 'daofa': return (g.clears | 0) > 0 ? `🏆 碎片 ${g.clears} · Boss ${g.bosses | 0}` : '挖空递进 5 级 · 排序 · 快答 · 名句';
      default: return '';
    }
  }

  function renderGames() {
    const grid = $('#game-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const vis = visibleDefs();
    const lastDef = vis.find((d) => d.id === window.Coins.state.lastGame);
    if (lastDef && currentCat === 'all') {
      const c = document.createElement('div');
      c.className = 'game-card gc-continue';
      c.dataset.go = lastDef.go;
      c.innerHTML = `<div class="em">${lastDef.em}</div><div><div class="nm">最近在玩 · ${lastDef.name}</div><div class="ds">${gameBadge(lastDef.id)}</div></div><div class="go">继续</div>`;
      grid.appendChild(c);
    }
    for (const d of vis) {
      if (currentCat !== 'all' && d.cat !== currentCat) continue;
      const el = document.createElement('div');
      el.className = 'game-card';
      el.id = 'row-' + d.id;
      el.dataset.go = d.go;
      el.dataset.game = d.id;
      el.setAttribute('role', 'button');
      el.innerHTML = `<div class="em">${d.em}</div><div class="nm">${d.name}${d.tag ? `<span class="tag">${d.tag}</span>` : ''}</div><div class="ds">${d.desc}</div><div class="best">${gameBadge(d.id)}</div>${d.sub ? `<span class="cat-badge">${d.sub}</span>` : ''}`;
      grid.appendChild(el);
    }
    // 空分类占位（英语暂无游戏）：显示敬请期待，不出 data-game
    if (currentCat !== 'all' && !grid.querySelector('[data-game]')) {
      const ph = document.createElement('div');
      ph.className = 'game-card gc-empty';
      ph.innerHTML = `<div class="em">🔤</div><div class="nm">敬请期待</div><div class="ds">单词游戏开发中，下一款就来</div>`;
      grid.appendChild(ph);
    }
  }

  $('#game-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    for (const c of $('#game-chips').querySelectorAll('.chip')) c.classList.toggle('on', c === chip);
    currentCat = chip.dataset.cat;
    renderGames();
  });
  $('#game-grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-go]');
    if (!card) return;
    const go = card.dataset.go;
    if (go.startsWith('tab:')) switchTab(go.slice(4));
    else {
      showView(go);
      if (go === 'gomoku' && window.__gmResetMenu) window.__gmResetMenu();   // 进五子棋菜单回到"选择玩法"层
    }
  });

  /* ── 大厅渲染 ── */
  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /* ── 模式上下文行（第 11 轮：经典无选项；关卡只显进度；每日 4×4） ── */
  function renderModeContext() {
    const g = window.Game2048;
    const C = window.Coins;
    const ctx = $('#mode-context');
    // 撤销价签：经典收费 / 闯关免费（重开始终免费）
    $('#btn-undo').textContent = g.mode === 'classic' ? `↩ 撤销一步 · ${C.REWARDS.undoPrice}` : '↩ 撤销一步';
    // 闯关模式不显示分数格（金币格保留）
    const showScores = g.mode !== 'level';
    $('#box-score').classList.toggle('hidden', !showScores);
    $('#box-best').classList.toggle('hidden', !showScores);

    if (g.mode === 'classic') {
      ctx.innerHTML = `<div class="ctx-text">经典 · 4×4 · 没有终点 —— 追击最大方块与最高分</div>`;
    } else if (g.mode === 'level') {
      const L = window.__game2048.LEVELS;
      const cfg = g.levelCfg || L[g.levelIndex];
      ctx.innerHTML = `
        <div class="ctx-text">第 <b>${g.levelIndex + 1}</b> 关 / 共 <b>${L.length}</b> 关 · 目标 <b>${cfg.target}</b> · 限 <b>${cfg.moves}</b> 步（已用 <b id="ctx-used">${g.moveCount}</b>）· 首通 <b>+${cfg.coins}</b> 金币</div>`;
    } else if (g.mode === 'daily') {
      const done = window.Coins.state.dailyChallenge[todayStr()];
      ctx.innerHTML = `<div class="ctx-text">每日挑战 · 固定 <b>4×4</b> · 今日种子（全球同盘） · ${done ? `今日已结算：<b>${done.score}</b> 分 / +${done.coins} 金币` : '首局结束按分数结算金币（3000 分 → 150）'}</div>`;
    }
  }

  function renderHub() {
    const s = window.Coins.state;
    $('#wallet-value').textContent = s.wallet.toLocaleString('en-US');
    $('#wallet-delta').textContent = `累计获得 ${s.totalEarned.toLocaleString('en-US')}`;
    $('#coin-pill-value').textContent = s.wallet.toLocaleString('en-US');
    $('#modes-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#hr-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#hr-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#sd-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#sd-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#gm-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#gm-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#tt-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#tt-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#suika-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#suika-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#ws-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#ws-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#af-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#af-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#skin-wallet').textContent = `余额 ${s.wallet.toLocaleString('en-US')}`;
    const ttl = window.GameTetris && window.GameTetris.records ? window.GameTetris.records() : null;
    if (ttl) {
      $('#tt-info').textContent = `最高分 ${ttl.bestScore.toLocaleString('en-US')} · 最高 ${ttl.bestLines} 行 · 马拉松 ${ttl.bestMarathonLevel | 0} 级 · 限时 ${(ttl.bestTimed | 0).toLocaleString('en-US')}`;
    }
    const ski = window.GameSuika && window.GameSuika.records ? window.GameSuika.records() : null;
    if (ski) {
      $('#suika-info').textContent = `最高分 ${ski.bestScore.toLocaleString('en-US')} · 累计 ${ski.games} 盘`;
      $('#suika-best-easy').textContent = `最高 ${ski.bestEasy.toLocaleString('en-US')}`;
      $('#suika-best-medium').textContent = `最高 ${ski.bestMedium.toLocaleString('en-US')}`;
      $('#suika-best-hard').textContent = `最高 ${ski.bestHard.toLocaleString('en-US')}`;
    }
    const wsr = window.GameWsort && window.GameWsort.records ? window.GameWsort.records() : null;
    if (wsr) {
      $('#wsort-info').textContent = `已通过 ${wsr.bestLevel} / ${window.__wsort ? window.__wsort.config.levelCount : 200} 关`;
    }
    const afr = window.GameAirfight && window.GameAirfight.records ? window.GameAirfight.records() : null;
    if (afr) {
      $('#airfight-info').textContent = afr.bestScore > 0 ? `最高 ${afr.bestScore.toLocaleString('en-US')} 分 · 三星 ${afr.threeStars} 关` : '最高 0 分';
    }
    renderDaily();
    renderPlayerLevel();
    // 第 111 轮：首页「最常玩/玩得最久」统计带撤下（信息移入设置-游戏统计页）
    // 每日签到（第 56 轮手动签到；第 110 轮首页并进「今日三件」卡，设置页保留 7 天点阵）
    const di = window.Coins.dailyInfo();
    const dsDots = Array.from({ length: 7 }, (_, i) => `<i class="${i < di.day ? 'on' : ''}">${i + 1}</i>`).join('');
    const dss = $('#daily-strip-set');
    if (dss) {
      dss.innerHTML = `
        <div class="ds-day">📅 第 ${di.day}/7 天 · 累计 ${di.totalClaims} 天</div>
        <div class="ds-dots">${dsDots}</div>
        <div class="ds-state">${di.claimed ? '今日已签 ✓' : '今日未签 · 去首页签到'}</div>`;
    }
    renderHubSign();
    renderWeeklyCard();
    if ($('#hub-col-count')) {
      const ownedTheme = (window.Coins.SKINS || []).filter((k) => window.Coins.owns(k.id)).length;
      const ownedFruit = (window.GameSuika && window.GameSuika.ownedFruitSkins ? window.GameSuika.ownedFruitSkins().length : 1);
      const ownedPlane = (window.GameAirfight ? window.GameAirfight.records().ownedSkins.length : 1);
      const ownedCards = (window.GamePoem ? window.GamePoem.cardsOwned().length : 0);
      const totalCards = (window.GamePoem ? window.GamePoem.totalCards() : 25);
      $('#hub-col-count').textContent = `${ownedTheme + ownedFruit + ownedPlane + ownedCards} / ${(window.Coins.SKINS || []).length + 5 + 9 + totalCards}`;
    }
    renderGames();
    renderSkins();
    renderAchList();
    guardianRenderState();
    const skin = window.Coins.SKINS.find((x) => x.id === s.activeSkin);
    $('#active-skin-name').textContent = (skin ? skin.name : '') + ' ›';
  }

  /* ── 飞机皮肤商店（第 102 轮）：9 款——3 免费 + 6 金币，缩略图卡片 ── */
  function renderAfSkins() {
    const box = $('#af-skins');
    if (!box || !window.GameAirfight) return;
    const rec = window.GameAirfight.records();
    box.innerHTML = '';
    for (const st of window.GameAirfight.skins) {
      const owned = rec.ownedSkins.includes(st.id);
      const el = document.createElement('button');
      el.className = 'ws-style' + (rec.activeSkin === st.id ? ' on' : '');
      el.innerHTML =
        `<img class="af-skin-img" src="img/${st.id}.png" alt="${st.name}">` +
        `<div><div class="nm">${st.name}</div><div class="pr">${rec.activeSkin === st.id ? '使用中' : owned ? '已拥有 · 点击换上' : st.price === 0 ? '免费' : `${st.price} 金币解锁`}</div></div>`;
      el.addEventListener('click', () => { window.GameAirfight.useSkin(st.id); renderSkins(); });
      box.appendChild(el);
    }
  }

  /* ── 今日挑战（第 107 轮）：9 款轮换，完成一局 +8 币（第 110 轮升为首页主横幅） ── */
  function renderDaily() {
    const box = $('#daily-challenge');
    if (!box || !window.Coins || !window.Coins.dailyChallengeInfo) return;
    const info = window.Coins.dailyChallengeInfo();
    const def = GAME_DEFS.find((d) => d.id === info.game);
    const stateTxt = info.claimed ? '今日已领 ✓' : info.done ? '已完成 · 可领取' : '玩一局即完成';
    box.innerHTML =
      `<div class="dc-rib"><div class="dc-k">今日挑战 · ${visibleDefs().length} 款轮换</div>` +
      `<div class="dc-1">${def ? def.name : ''} · 玩一局</div>` +
      `<div class="dc-2">${stateTxt} · +${info.coins} 金币</div></div>` +
      `<span class="dc-fx">${def ? def.em : '🎮'}</span>` +
      `<button class="dc-btn" id="dc-claim">${info.claimed ? '已领 ✓' : info.done ? '领取' : '去玩 →'}</button>`;
    box.querySelector('#dc-claim').addEventListener('click', () => {
      if (info.claimed) return;
      if (info.done) {
        const r = window.Coins.claimDailyChallenge();
        showToast(r.ok ? `📅 今日挑战 +${r.coins} 金币` : (r.reason || '未完成'));
        renderHub();
      } else if (def) {
        showView(def.go);
        showToast(`去玩「${def.name}」一局，回来领 +${info.coins} 金币`);
      }
    });
  }

  /* ── 首页签到按钮（第 110 轮 C 案：签到回到头部胶囊，7 天点阵留设置页） ── */
  function renderHubSign() {
    const label = $('#hub-sign-label');
    if (!label || !window.Coins) return;
    const di = window.Coins.dailyInfo();
    label.textContent = di.claimed ? '已签 ✓' : `签到 +${di.amount}`;
    $('#hub-sign')?.classList.toggle('done', di.claimed);
  }

  /* ── 本周战绩卡（第 110 轮 C 案）：盘数/时长/金币 + 战报按钮 ── */
  function weeklyStats() {
    const weekAgo = Date.now() - 7 * 86400000;
    let topGame = null, topMs = 0, totalMs = 0, totalPlays = 0;
    for (const d of visibleDefs()) {
      const ps = window.Coins.playStats(d.id);
      const inWeek = ps.log.filter((e) => e.at >= weekAgo);
      const ms = inWeek.reduce((n, e) => n + e.ms, 0);
      totalMs += ms; totalPlays += inWeek.length;
      if (ms > topMs) { topMs = ms; topGame = d; }
    }
    let inc = 0, out = 0;
    for (const e of (window.Coins.state.coinLog || [])) {
      if (e.t < weekAgo) continue;
      if (e.d >= 0) inc += e.d; else out += -e.d;
    }
    return { totalPlays, totalMs, inc, out, topGame, topMs };
  }
  function renderWeeklyCard() {
    const box = $('#weekly-card');
    if (!box || !window.Coins) return;
    const w = weeklyStats();
    const mins = Math.round(w.totalMs / 60000);
    const net = w.inc - w.out;
    box.innerHTML =
      `<div class="wk-col">` +
        `<div class="wki"><div class="k">本周盘数</div><div class="v">${w.totalPlays}<small>盘</small></div></div>` +
        `<div class="wki"><div class="k">本周时长</div><div class="v">${mins}<small>分</small></div></div>` +
        `<div class="wki"><div class="k">金币</div><div class="v">${net >= 0 ? '+' : ''}${net.toLocaleString('en-US')}</div><div class="s">${w.totalPlays ? `收 +${w.inc.toLocaleString('en-US')} · 支 -${w.out.toLocaleString('en-US')}` : '这周还没玩'}</div></div>` +
      `</div>` +
      `<button class="rbtn" id="wk-report">战报</button>`;
    box.querySelector('#wk-report')?.addEventListener('click', () => weeklyReport());
  }

  /* ── 收藏馆摘要（第 107 轮；第 113 轮：诗卡并入计数） ── */
  function renderCollection() {
    const box = $('#collection-summary');
    if (!box || !window.Coins) return;
    const themes = (window.Coins.SKINS || []).length;
    const af = window.GameAirfight ? window.GameAirfight.records() : { ownedSkins: ['plane-player'] };
    const cards = window.GamePoem ? window.GamePoem.cardsOwned().length : 0;
    const cardsTotal = window.GamePoem ? window.GamePoem.totalCards() : 25;
    box.innerHTML =
      `<div class="col-title">🏆 收藏馆</div>` +
      `<div class="col-row"><span>🎨 主题皮肤</span><b>${themes} 款可选</b></div>` +
      (window.Guardian && window.Guardian.isGameHidden('airfight') ? '' : `<div class="col-row"><span>✈️ 飞机皮肤</span><b>${af.ownedSkins.length} / 9</b></div>`) +
      (window.Guardian && window.Guardian.isGameHidden('poem') ? '' : `<div class="col-row"><span>📜 诗书诗卡</span><b>${cards} / ${cardsTotal}</b></div>`) +
      `<div class="col-hint">集齐套装解锁成就：机库满员 · 诗卡收藏家</div>`;
  }

  let skinCountdownTimer;
  function updateSkinCountdown() {
    clearTimeout(skinCountdownTimer);
    const btn = $('#skin-list [data-countdown]');
    const remain = window.Coins.skinTrialRemaining();
    if (!btn || !remain) return;
    btn.textContent = `试用 ${Math.floor(remain / 60)}:${String(remain % 60).padStart(2, '0')}`;
    skinCountdownTimer = setTimeout(updateSkinCountdown, 250);
  }
  window.addEventListener('tinybreak-skin-trial-end', renderSkins);

  function animateSkinSelection(id, select) {
    if (window.TBUIMotion) window.TBUIMotion.switchSkin(id, select);
    else select();
  }

  function renderSkins() {
    renderAfSkins();
    renderCollection();
    renderFruitSkins();
    // C3 皮肤页：飞机/水果页签随所属游戏隐藏（主题皮肤恒在）
    const planeTab = document.querySelector('#skin-tabs [data-skin="plane"]');
    const fruitTab = document.querySelector('#skin-tabs [data-skin="fruit"]');
    if (planeTab) planeTab.classList.toggle('hidden', !!(window.Guardian && window.Guardian.isGameHidden('airfight')));
    if (fruitTab) fruitTab.classList.toggle('hidden', !!(window.Guardian && window.Guardian.isGameHidden('suika')));
    $('#skin-hint').textContent = '免费皮肤可直接使用。付费皮肤可免费试用 1 分钟，切换页面也能体验，到时自动恢复原主题。';
    const list = $('#skin-list');
    list.innerHTML = '';
    for (const skin of window.Coins.SKINS) {
      const owned = window.Coins.owns(skin.id);
      const active = window.Coins.state.activeSkin === skin.id;
      const card = document.createElement('div');
      const isFree = window.Coins.FREE_SKINS.includes(skin.id);
      card.className = 'skin-card' + (active ? ' active' : '') + (isFree && !active ? ' clickable' : '');
      if (isFree && !active) {
        card.addEventListener('click', () => animateSkinSelection(skin.id, () => {
          window.Coins.setSkin(skin.id);
          renderHub();
          showToast(`已切换主题：${skin.name}`);
        }));
      }
      card.innerHTML = `
        <div class="skin-preview pv-${skin.id}"><i></i><i></i><i></i><i></i></div>
        <div class="skin-meta">
          <div class="game-name">${skin.name}${skin.id === window.Coins.DEFAULT_SKIN ? ' <span class="badge">默认</span>' : ''}</div>
          <div class="game-desc">${skin.desc}</div>
        </div>`;
      const row = document.createElement('div');
      row.className = 'skin-actions';
      if (active) {
        const b = document.createElement('button');
        b.className = 'skin-btn';
        b.textContent = '使用中';
        b.disabled = true;
        row.appendChild(b);
      } else if (isFree) {
        const use = document.createElement('button');
        use.className = 'skin-btn';
        use.dataset.act = 'use';
        use.textContent = '免费使用';
        row.appendChild(use);
      } else {
        // 试用期间按钮显示剩余时间；同一款不反复重置计时。
        const trial = document.createElement('button');
        trial.className = 'skin-btn ghost';
        trial.dataset.act = 'trial';
        trial.textContent = '试用';
        if (window.Coins.inTrial() === skin.id) {
          trial.dataset.countdown = '';
          trial.disabled = true;
        }
        trial.addEventListener('click', () => animateSkinSelection(skin.id, () => {
          if (!window.Coins.trialSkin(skin.id)) return;
          renderSkins();
          showToast(`试用中：${skin.name} · 1 分钟`);
        }));
        row.appendChild(trial);
        if (owned) {
          const use = document.createElement('button');
          use.className = 'skin-btn';
          use.dataset.act = 'use';
          use.textContent = '使用';
          use.addEventListener('click', () => animateSkinSelection(skin.id, () => {
            window.Coins.setSkin(skin.id);
            renderHub();
            showToast(`已切换主题：${skin.name}`);
          }));
          row.appendChild(use);
        } else {
          const buy = document.createElement('button');
          buy.className = 'skin-btn';
          buy.dataset.act = 'buy';
          buy.textContent = `兑换 ${skin.price.toLocaleString('en-US')}`;
          buy.addEventListener('click', () => buyFlow(buy, skin));
          row.appendChild(buy);
        }
      }
      card.appendChild(row);
      list.appendChild(card);
    }
    updateSkinCountdown();
  }

  /** 两段确认兑换（防误触，与重开按钮同原则） */
  function buyFlow(btn, skin) {
    if (btn.dataset.armed === '1') {
      delete btn.dataset.armed;
      const res = window.Coins.buySkin(skin.id);
      if (res.ok) {
        animateSkinSelection(skin.id, () => {
          window.Coins.setSkin(skin.id);
          renderHub();
          showToast(`已兑换并切换：${skin.name}（-${skin.price.toLocaleString('en-US')} 金币）`);
        });
      } else {
        showToast(res.reason);
        renderHub();
      }
    } else {
      btn.dataset.armed = '1';
      btn.textContent = `确认兑换 ${skin.price.toLocaleString('en-US')}？`;
      btn.classList.add('danger');
      setTimeout(() => {
        if (btn.dataset.armed === '1') {
          delete btn.dataset.armed;
          btn.classList.remove('danger');
          btn.textContent = `兑换 ${skin.price.toLocaleString('en-US')}`;
        }
      }, 3000);
    }
  }

  /* ── 标签页 ── */
  /* ── 游戏统计（第 70 轮）：设置页查每游盘数/总时长/近 10 局流水 ── */
  function fmtDur(ms) {
    const s = Math.round(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h > 0) return `${h} 小时 ${m} 分`;
    if (m > 0) return `${m} 分 ${sec} 秒`;
    return `${sec} 秒`;
  }
  /** 首页统计带用：时间取整到分（第 76 轮用户要求） */
  function fmtDurMin(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return '<1 分';
    const h = Math.floor(m / 60), mm = m % 60;
    return h > 0 ? `${h} 小时 ${mm} 分` : `${m} 分`;
  }
  /* ── 游戏统计独立页（第 93 轮；第 111 轮：四格汇总 + 列表按时长降序 + 占比条） ── */
  let rankingPane = 'stats';
  let statSort = 'count';
  let skinBackTab = 'settings';
  function renderRanking() {
    for (const b of document.querySelectorAll('[data-ranking]')) {
      const selected = b.dataset.ranking === rankingPane;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', selected);
    }
    $('#ranking-caption').textContent = rankingPane === 'stats' ? '我的游玩记录' : '我的金币账本';
    $('#panel-stats').classList.toggle('hidden', rankingPane !== 'stats');
    $('#panel-coins').classList.toggle('hidden', rankingPane !== 'coins');
    if (rankingPane === 'stats') renderPlayStats();
    else renderCoinStats();
  }

  function renderPlayStats() {
    const box = $('#stats-rows');
    if (!box) return;
    box.innerHTML = '';
    let tCount = 0, tMs = 0, top = null, long = null;
    for (const d of visibleDefs()) {
      const st = window.Coins.playStats(d.id);
      tCount += st.count;
      tMs += st.totalMs;
      if (!top || st.count > top.st.count) top = { def: d, st };
      if (!long || st.totalMs > long.st.totalMs) long = { def: d, st };
    }
    $('#ss-count').textContent = tCount + ' 盘';
    $('#ss-time').textContent = fmtDurMin(tMs);
    // 🏅 最常玩（盘数最多）/ ⏱ 玩得最久（时长最长）——第 111 轮自首页迁入
    $('#ss-top').textContent = top && top.st.count ? `${top.def.em} ${top.def.name}` : '—';
    $('#ss-top-sub').textContent = top && top.st.count ? `${top.st.count} 盘 · 按盘数最多` : '按盘数最多';
    $('#ss-long').textContent = long && long.st.totalMs ? `${long.def.em} ${long.def.name}` : '—';
    $('#ss-long-sub').textContent = long && long.st.totalMs ? `${fmtDurMin(long.st.totalMs)} · 按累计时长` : '按累计时长';
    for (const b of document.querySelectorAll('[data-stat-sort]')) {
      const selected = b.dataset.statSort === statSort;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', selected);
    }
    const tie = statSort === 'count' ? 'totalMs' : 'count';
    const sorted = visibleDefs().map((d) => ({ def: d, st: window.Coins.playStats(d.id) }))
      .sort((a, b) => b.st[statSort] - a.st[statSort] || b.st[tie] - a.st[tie]);
    const max = sorted[0]?.st[statSort] || 0;
    for (const [index, { def: d, st }] of sorted.entries()) {
      const row = document.createElement('div');
      row.className = 'ps-row';
      row.dataset.game = d.id;
      const avg = st.count ? Math.round(st.totalMs / st.count) : 0;
      const when = (at) => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      row.innerHTML =
        `<div class="ps-head"><span class="ranking-number">${st.count || st.totalMs ? index + 1 : '—'}</span><div class="ps-mid"><div class="ps-name">${d.em} ${d.name}</div>` +
        `<div class="ps-badge">${gameBadgeBase(d.id)}</div></div>` +
        `<div class="ps-right"><div class="ps-cnt">${st.count ? st.count + ' 盘' : '暂无记录'}</div>` +
        `<div class="ps-dur">${st.count ? `共 ${fmtDur(st.totalMs)} · 均 ${fmtDur(avg)}` : '点行看流水'}</div></div><span class="ps-arrow">›</span></div>` +
        (st.count ? `<div class="ps-bar"><i style="width:${max ? Math.round((st[statSort] / max) * 100) : 0}%"></i></div>` : '') +
        `<div class="ps-log hidden">${st.log.length ? st.log.slice().reverse().map((e) => `用时 <b>${fmtDur(e.ms)}</b> · ${when(e.at)}`).join('<br>') : '暂无流水'}</div>`;
      row.addEventListener('click', () => row.querySelector('.ps-log').classList.toggle('hidden'));
      box.appendChild(row);
    }
  }

  /* ── 金币统计（第 93 轮）：双标签（支出/收入），来源归组 + 占比条 ── */
  let coinTab = 'in';
  function renderCoinStats() {
    const sum = window.Coins.coinSummary();
    $('#coins-coin').textContent = window.Coins.state.wallet.toLocaleString('en-US');
    const lifetimeIncome = Math.max(sum.totalIn, window.Coins.state.totalEarned || 0);
    $('#ranking-income').textContent = lifetimeIncome.toLocaleString('en-US');
    // 钱包从 0 起步，所有入账都计入 totalEarned；差额可恢复累计支出，不能恢复来源明细。
    const lifetimeExpense = Math.max(sum.totalOut, (window.Coins.state.totalEarned || 0) - window.Coins.state.wallet);
    $('#ranking-expense').textContent = lifetimeExpense.toLocaleString('en-US');
    $('#ranking-ledger-note').classList.toggle('hidden', lifetimeIncome === sum.totalIn && lifetimeExpense === sum.totalOut);
    $('#ranking-period').textContent = sum.nIn + sum.nOut ? `近 ${sum.days} 天` : '暂无记录';
    // 老版本若已经覆盖了流水，只显示可核实的累计收入，不伪造分项。
    const sBox = $('#coin-sum');
    const rBox = $('#coin-rows');
    const isOut = coinTab === 'out';
    $('#coin-tab-out').classList.toggle('on', isOut);
    $('#coin-tab-in').classList.toggle('on', !isOut);
    $('#coin-tab-out').setAttribute('aria-pressed', isOut);
    $('#coin-tab-in').setAttribute('aria-pressed', !isOut);
    const total = isOut ? sum.totalOut : sum.totalIn;
    const count = isOut ? sum.nOut : sum.nIn;
    sBox.innerHTML =
      `<div><div class="cs-k">${isOut ? '累计消耗' : '累计收益'}</div>` +
      `<div class="cs-big ${isOut ? 'out' : 'in'}">${total.toLocaleString('en-US')}</div></div>` +
      `<div class="cs-rt">共 ${count} 笔<br>日均 ${Math.round(total / sum.days)} 币 · ${sum.days} 天</div>`;
    const rows = (isOut ? sum.rows.out : sum.rows.in).filter((g) => {
      // C3 隐藏游戏的金币来源行一并隐藏
      return !GAME_DEFS.some((d) => window.Guardian && window.Guardian.isGameHidden(d.id) && g.name.includes(d.name));
    });
    rBox.innerHTML = rows.map((g) => {
      const pct = total ? (g.total / total) * 100 : 0;
      return `<div class="coin-row"><div class="cr-top"><span class="cr-name">${g.name}</span>` +
        `<span class="cr-amt ${isOut ? 'out' : 'in'}">${isOut ? '-' : '+'}${g.total.toLocaleString('en-US')}</span></div>` +
        `<div class="cr-meta"><span>${g.count} 次 · 均 ${Math.round(g.total / g.count)} 币</span><span>占 ${pct.toFixed(1)}%</span></div>` +
        `<div class="cr-bar"><i class="${isOut ? 'out' : 'in'}" style="width:${pct.toFixed(1)}%"></i></div></div>`;
    }).join('') || `<div class="ps-log">${isOut ? '暂无可显示的支出明细' : '暂无可显示的收入明细'}</div>`;
  }

  /* 连携奖励等引擎侧弹提示（第 107 轮） */
  window.addEventListener('tinybreak-toast', (e) => showToast(e.detail));

  /* ── 清泉分流瓶身皮肤选择器（第 75 轮） ── */
  /* ── 玩家等级条（第 108 轮） ── */
  function renderPlayerLevel() {
    const box = $('#player-level');
    if (!box || !window.Coins || !window.Coins.playerLevelInfo) return;
    const info = window.Coins.playerLevelInfo();
    box.innerHTML = `<span class="pl-lv">⭐ Lv.${info.level}</span>` +
      `<div class="pl-bar"><i style="width:${Math.round((info.into / info.need) * 100)}%"></i></div>` +
      `<span class="pl-xp">${info.into}/${info.need} XP</span>`;
  }

  /* ── 果园图鉴（第 108 轮） ── */
  function renderFruitBook() {
    const grid = $('#fb-grid');
    if (!grid || !window.GameSuika || !window.GameSuika.book) return;
    const b = window.GameSuika.book();
    $('#fb-info').textContent = `见过 ${b.seen.length} / 17 · 合成过 ${b.made.length} / 17`;
    $('#fb-coin').textContent = (window.Coins.state.wallet | 0).toLocaleString('en-US');
    grid.innerHTML = b.table.map((f) => {
      const seen = b.seen.includes(f.value);
      const made = b.made.includes(f.value);
      const idx = Math.round(Math.log2(f.value));
      const sk = window.GameSuika.fruitSkin();
      const suf = sk && sk !== 'classic' ? '-' + sk : '';
      return `<div class="fb-tile${seen ? ' seen' : ''}"><img src="img/fruit-${idx}${suf}.png?v=2.1" alt=""><div class="fv">${f.value.toLocaleString('en-US')}${made ? ' ★' : ''}</div><div class="fn">${f.name}</div></div>`;
    }).join('');
  }

  /* ── 技能残局选关（第 108 轮） ── */
  function renderPuzzles() {
    const grid = $('#gm-puzzles');
    if (!grid || !window.__gomoku || !window.__gomoku.puzzles) return;
    const done = window.__gomoku.puzzleDone();
    grid.innerHTML = window.__gomoku.puzzles().map((p) =>
      `<button class="pz-card${done.includes(p.id) ? ' done' : ''}" data-pz="${p.id}">` +
      `<div class="pz-n">${done.includes(p.id) ? '✅ ' : ''}${p.id}. ${p.name}</div>` +
      `<div class="pz-h">参考 ${p.par} 步 · ${p.hint}</div></button>`).join('');
    grid.querySelectorAll('[data-pz]').forEach((el) => el.addEventListener('click', () => {
      window.GameGomoku.newGame({ mode: 'puzzle', skills: true, puzzleIndex: Number(el.dataset.pz) });
      showView('gomokugame');
    }));
  }

  /* ── 本周战报卡片（第 108 轮；第 111 轮视觉美化：柔光渐变+玻璃面板卡） ── */
  function weeklyReport() {
    const { totalPlays, totalMs, inc, out, topGame, topMs } = weeklyStats();
    const weekAgo = Date.now() - 7 * 86400000;
    const cv = document.createElement('canvas');
    cv.width = 750; cv.height = 1000;
    const x = cv.getContext('2d');
    // 底：对角渐变 + 两团柔光
    const g = x.createLinearGradient(0, 0, 750, 1000);
    g.addColorStop(0, '#232a5c'); g.addColorStop(.55, '#4c2f9e'); g.addColorStop(1, '#7c3aed');
    x.fillStyle = g; x.fillRect(0, 0, 750, 1000);
    for (const [cx, cy, r, c] of [[640, 90, 300, '255,196,110'], [90, 900, 320, '80,190,255']]) {
      const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, `rgba(${c},.22)`); rg.addColorStop(1, `rgba(${c},0)`);
      x.fillStyle = rg; x.fillRect(0, 0, 750, 1000);
    }
    const rr = (px, py, w, h, r) => {
      x.beginPath();
      x.moveTo(px + r, py);
      x.arcTo(px + w, py, px + w, py + h, r);
      x.arcTo(px + w, py + h, px, py + h, r);
      x.arcTo(px, py + h, px, py, r);
      x.arcTo(px, py, px + w, py, r);
      x.closePath();
    };
    x.textAlign = 'center';
    x.fillStyle = 'rgba(255,255,255,.72)'; x.font = '24px sans-serif';
    x.fillText('🧩 碎片小盒 TinyBreak', 375, 88);
    x.fillStyle = '#fff'; x.font = 'bold 54px sans-serif';
    x.fillText('本周战报', 375, 152);
    // 日期胶囊
    const now = new Date(), ago = new Date(weekAgo);
    const dateTxt = `${ago.getMonth() + 1}.${ago.getDate()} - ${now.getMonth() + 1}.${now.getDate()}`;
    rr(225, 185, 300, 52, 26);
    x.fillStyle = 'rgba(255,255,255,.14)'; x.fill();
    x.strokeStyle = 'rgba(255,255,255,.22)'; x.lineWidth = 1.5; x.stroke();
    x.fillStyle = 'rgba(255,255,255,.92)'; x.font = '27px sans-serif';
    x.textBaseline = 'middle';
    x.fillText(`📅 ${dateTxt}`, 375, 212);
    // 玻璃面板统计卡
    const cards = [
      ['🎮', '总对局', `${totalPlays} 盘`, false],
      ['⏱', '游玩时长', fmtDurMin(totalMs), false],
      ['🏆', '玩得最多', topGame ? `${topGame.name} · ${Math.round(topMs / 60000)} 分` : '这周还没玩', true],
      ['💰', '金币收入', inc > 0 ? `+${inc.toLocaleString('en-US')}` : '0', false],
      ['💸', '金币支出', out > 0 ? `-${out.toLocaleString('en-US')}` : '0', false],
    ];
    let y = 272;
    for (const [em, k, v, hl] of cards) {
      rr(60, y, 630, 104, 24);
      x.fillStyle = hl ? 'rgba(255,205,110,.16)' : 'rgba(255,255,255,.08)'; x.fill();
      x.strokeStyle = hl ? 'rgba(255,205,110,.40)' : 'rgba(255,255,255,.15)'; x.lineWidth = 1.5; x.stroke();
      x.beginPath(); x.arc(118, y + 52, 30, 0, Math.PI * 2);
      x.fillStyle = hl ? 'rgba(255,205,110,.28)' : 'rgba(255,255,255,.13)'; x.fill();
      x.fillStyle = '#fff'; x.font = '28px sans-serif'; x.textAlign = 'center';
      x.fillText(em, 118, y + 53);
      x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,.72)'; x.font = '25px sans-serif';
      x.fillText(k, 172, y + 53);
      x.textAlign = 'right'; x.fillStyle = '#fff'; x.font = 'bold 33px sans-serif';
      x.fillText(v, 638, y + 53);
      y += 120;
    }
    // 页脚
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(110, 908); x.lineTo(640, 908); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.55)'; x.font = '24px sans-serif';
    x.fillText('TinyBreak · 离线小游戏合集', 375, 952);
    $('#weekly-img').src = cv.toDataURL('image/png');
    $('#weekly-overlay').classList.remove('hidden');
  }

  /* ── 皮肤分类标签页（第 109 轮）：APP/飞机/水果/瓶身 四类整合 ── */
  function showSkinTab(kind) {
    $('#skin-list').classList.toggle('hidden', kind !== 'app');
    $('#af-skins').classList.toggle('hidden', kind !== 'plane');
    $('#fruit-skins').classList.toggle('hidden', kind !== 'fruit');
    for (const btn of document.querySelectorAll('#skin-tabs .chip')) {
      btn.classList.toggle('on', btn.dataset.skin === kind);
    }
    if (kind === 'fruit') renderFruitSkins();
    if (kind === 'plane') renderAfSkins();
  }

  /* ── 水果皮肤（第 109 轮引入，第 110 轮改真·套系立绘 5 款 / 2 免费） ── */
  function fruitSetPreview(st) {
    return 'img/set-' + st.id + '.png?v=2.1';
  }
  function renderFruitSkins() {
    const box = $('#fruit-skins');
    if (!box || !window.GameSuika || !window.GameSuika.fruitSets) return;
    const active = window.GameSuika.fruitSkin();
    const owned = window.GameSuika.ownedFruitSkins();
    box.innerHTML = '';
    for (const st of window.GameSuika.fruitSets) {
      const isOwned = owned.includes(st.id);
      const el = document.createElement('button');
      el.className = 'ws-style' + (active === st.id ? ' on' : '');
      el.dataset.fset = st.id;
      let pr;
      if (active === st.id) pr = st.isDefault ? '默认皮肤 · 使用中' : '使用中';
      else if (isOwned) pr = st.isDefault ? '默认皮肤 · 点击换上' : '已拥有 · 点击换上';
      else pr = st.price === 0 ? '免费 · 点击解锁' : `${st.price} 金币解锁`;
      el.innerHTML =
        `<img class="fruit-set-img" src="${fruitSetPreview(st)}" alt="${st.name}">` +
        `<div><div class="nm">${st.name}${st.isDefault ? '<span class="fs-def">默认</span>' : ''}</div><div class="pr">${pr}</div></div>`;
      el.addEventListener('click', () => { window.GameSuika.setFruitSkin(st.id); renderFruitSkins(); renderSkins(); });
      box.appendChild(el);
    }
  }

  function switchTab(name) {
    if (name === 'hub') window.TBAudio.stopAll();
    window.Coins.syncSkinTrial();
    if (name === 'ranking') rankingPane = 'stats';
    for (const id of ['hub', 'achievements', 'skins', 'settings', 'ranking']) {
      $('#panel-' + id).classList.toggle('hidden', id !== name);
    }
    // 第 109 轮：hub 用渐变 hero 头（F 案），其余页保留原头
    const hd = document.querySelector('#view-hub > header');
    if (hd) hd.classList.toggle('hidden', name === 'hub');
    const tabName = name === 'skins' ? skinBackTab : name;
    for (const tab of document.querySelectorAll('#tabbar .tab')) {
      tab.classList.toggle('on', tab.dataset.tab === tabName);
    }
    if (name === 'skins' || name === 'hub' || name === 'achievements') renderHub();
    if (name === 'settings') renderHub();
    if (name === 'ranking') {
      $('#panel-ranking').scrollTop = 0;
      renderRanking();
    }
  }

  /* ── 事件绑定（首页卡片由 #game-grid 委托处理，见上） ── */
  for (const b of document.querySelectorAll('[data-ranking]')) b.addEventListener('click', () => {
    rankingPane = b.dataset.ranking;
    renderRanking();
  });
  for (const b of document.querySelectorAll('[data-stat-sort]')) b.addEventListener('click', () => {
    statSort = b.dataset.statSort;
    renderPlayStats();
  });
  $('#skins-back').addEventListener('click', () => switchTab(skinBackTab));
  // 第 108 轮：果园图鉴 / 技能残局 / 周报
  $('#suika-book-open').addEventListener('click', () => { renderFruitBook(); showView('fruitbook'); });
  $('#fb-back').addEventListener('click', () => showView('suika'));
  $('#gm-puzzle-open').addEventListener('click', () => {
    const grid = $('#gm-puzzles');
    grid.classList.toggle('hidden');
    if (!grid.classList.contains('hidden')) renderPuzzles();
  });
  $('#weekly-btn').addEventListener('click', () => weeklyReport());
  $('#weekly-close').addEventListener('click', () => $('#weekly-overlay').classList.add('hidden'));
  $('#skin-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-skin]');
    if (btn) showSkinTab(btn.dataset.skin);
  });
  // 第 110 轮：首页头部去掉冗余 ⚙️（设置已在底栏 tab + 外层面头），给 Lv 进度条留宽度
  // 第 110 轮：收藏馆从首页横幅降级为头部小徽章（点进皮肤店，那里有完整收藏摘要）
  $('#btn-collection')?.addEventListener('click', () => { skinBackTab = 'hub'; switchTab('skins'); showSkinTab('app'); });
  // 第 110 轮：首页头部签到胶囊（7 天点阵留设置页）
  $('#hub-sign')?.addEventListener('click', () => {
    const r = window.Coins.claimDaily();
    if (r) showToast(`📅 签到成功 +${r.amount} 金币（第 ${r.day} 天）`);
    else showToast('今日已签过了 ✓');
    renderHub();
  });
  $('#coin-tab-out').addEventListener('click', () => { coinTab = 'out'; renderCoinStats(); });
  $('#coin-tab-in').addEventListener('click', () => { coinTab = 'in'; renderCoinStats(); });
  $('#btn-modes-back').addEventListener('click', () => showView('hub'));
  $('#btn-back').addEventListener('click', () => showView('modes'));
  $('#hr-menu-back').addEventListener('click', () => showView('hub'));
  $('#hr-back').addEventListener('click', () => showView('huarong'));
  $('#hr-size-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    window.Huarong.newGame(Number(card.dataset.size));
    showView('huaronggame');
  });
  $('#sd-menu-back').addEventListener('click', () => showView('hub'));
  $('#sd-back').addEventListener('click', () => showView('sudoku'));
  $('#sd-diff-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    window.Sudoku.newGame(card.dataset.diff);
    showView('sudokugame');
  });
  $('#gm-menu-back').addEventListener('click', () => showView('hub'));
  $('#gm-back').addEventListener('click', () => showView('gomoku'));
  $('#gm-variant-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    const gv = card.dataset.gv;
    $('#gm-variant-grid').classList.add('hidden');
    $('#gm-sub-back').classList.remove('hidden');
    const classic = gv === 'classic';
    $('#gm-mode-grid').classList.toggle('hidden', !classic);
    $('#gm-skill-grid').classList.toggle('hidden', classic);
    $('#gm-sub-title').textContent = classic ? '经典五子棋' : '技能五子棋';
  });
  $('#gm-sub-back').addEventListener('click', () => resetGomokuMenu());
  function resetGomokuMenu() {
    $('#gm-variant-grid').classList.remove('hidden');
    $('#gm-mode-grid').classList.add('hidden');
    $('#gm-skill-grid').classList.add('hidden');
    $('#gm-sub-back').classList.add('hidden');
    $('#gm-sub-title').textContent = '选择玩法';
  }
  window.__gmResetMenu = resetGomokuMenu;
  const gmStartHandler = (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    const g = card.dataset.gmode || 'ai-easy';
    let opts;
    if (g === 'pvp') opts = { mode: 'pvp', aiLevel: 'easy' };
    else if (g === 'skill-ai') opts = { mode: 'ai', aiLevel: 'medium', skills: true };
    else if (g === 'skill-pvp') opts = { mode: 'pvp', aiLevel: 'easy', skills: true };
    else opts = { mode: 'ai', aiLevel: g.replace('ai-', '') };
    window.GameGomoku.newGame(opts);
    showView('gomokugame');
    window.GameGomoku.persist();
    renderHub();
  };
  $('#gm-mode-grid').addEventListener('click', gmStartHandler);
  $('#gm-skill-grid').addEventListener('click', gmStartHandler);
  $('#tt-menu-back').addEventListener('click', () => showView('hub'));
  $('#tt-back').addEventListener('click', () => showView('tetris'));
  $('#tt-start').addEventListener('click', () => {
    window.GameTetris.newGame('endless');
    showView('tetrisgame');
    renderHub();
  });
  $('#tt-marathon').addEventListener('click', () => {
    window.GameTetris.newGame('marathon');
    showView('tetrisgame');
    renderHub();
  });
  $('#tt-timed').addEventListener('click', () => {
    window.GameTetris.newGame('timed');
    showView('tetrisgame');
    renderHub();
  });
  $('#suika-menu-back').addEventListener('click', () => showView('hub'));
  $('#suika-back').addEventListener('click', () => showView('suika'));
  // 第 69 轮：三档难度卡（委托监听；模式上下文交给 GameSuika 自管）
  $('#suika-modes').addEventListener('click', (e) => {
    const card = e.target.closest('[data-mode]');
    if (!card) return;
    window.GameSuika.newGame(card.dataset.mode);
    showView('suikagame');
    renderHub();
  });
  // ── 清泉分流（第 75 轮） ──
  $('#ws-menu-back').addEventListener('click', () => showView('hub'));
  $('#ws-back').addEventListener('click', () => showView('wsort'));
  $('#wsort-start').addEventListener('click', async () => {
    if (pendingLvlp) return;
    const game = window.GameWsort;
    if (game.campaignInProgress()) {
      const level = game.currentLevel();
      const choice = await levelPrompt(`继续第 ${level + 1} 关？`, '继续会保留当前棋盘；重新开始只重置本关。');
      if (choice === 'cancel' || $('#view-wsort').classList.contains('hidden')) return;
      if (choice === 'continue') game.resumeCampaign();
      else game.newGame(level);
    } else {
      game.newGame(game.records().bestLevel | 0);
    }
    showView('wsortgame');
  });
  $('#ws-start-workshop').addEventListener('click', () => {
    const rec = window.GameWsort.records();
    if ((rec.bestLevel | 0) < 200) { showToast('🏭 无尽工坊：通关全部 200 关后解锁'); return; }
    window.GameWsort.newGame((Math.floor(Math.random() * 1000000) + 1000), { workshop: true });
    showView('wsortgame');
    renderHub();
  });
  $('#ws-next').addEventListener('click', () => {
    window.GameWsort.newGame(Math.min(199, window.GameWsort.currentLevel() + 1));
    renderHub();
  });
  $('#ws-to-hub').addEventListener('click', () => showView('hub'));
  // ── 蓝天大战（第 97 轮） ──
  $('#af-menu-back').addEventListener('click', () => showView('hub'));
  $('#af-back').addEventListener('click', () => showView('airfight'));
  $('#af-start-endless').addEventListener('click', () => {
    window.GameAirfight.newGame('endless');
    showView('airfightgame');
    renderHub();
  });
  $('#af-start-levels').addEventListener('click', () => {
    const rec = window.GameAirfight.records();
    window.GameAirfight.newGame('levels', Math.min(19, rec.bestLevel | 0));
    showView('airfightgame');
    renderHub();
  });
  $('#af-again').addEventListener('click', () => {
    const s = window.__airfight.snapshot();
    window.GameAirfight.newGame(s.mode, s.levelIndex);
    renderHub();
  });
  $('#af-to-hub').addEventListener('click', () => showView('hub'));
  $('#btn-to-settings').addEventListener('click', () => switchTab('settings'));
  $('#row-audio').addEventListener('click', () => {
    window.TBAudio.setEnabled(!window.TBAudio.enabled);
    $('#audio-toggle').textContent = window.TBAudio.enabled ? '开' : '关';
    if (window.TBAudio.enabled) window.TBAudio.play('tap');
  });

  /* ── 未成年人保护模式（开发清单 C1~C6，2026-12-09） ── */
  function guardianRenderState() {
    const on = window.Guardian && window.Guardian.isEnabled();
    const el = $('#guardian-state');
    if (el) el.textContent = on ? '已开启 ›' : '未开启 ›';
    const badge = $('#guardian-badge');
    if (badge) badge.classList.toggle('hidden', !on);
  }
  function guardianDialog(title, sub, bodyHtml, actionsHtml, wire) {
    $('#gd-title').innerHTML = title;
    $('#gd-sub').innerHTML = sub;
    $('#gd-body').innerHTML = bodyHtml;
    $('#gd-actions').innerHTML = actionsHtml;
    $('#guardian-dialog').classList.remove('hidden');
    if (wire) wire();
  }
  function guardianClose() { $('#guardian-dialog').classList.add('hidden'); }
  function guardianSetup() {
    guardianDialog('设置密码', '请输入 4-6 位数字密码（两次一致）',
      `<input class="gd-pin" id="gd-pin1" type="tel" inputmode="numeric" maxlength="6" placeholder="设置密码">
       <input class="gd-pin" id="gd-pin2" type="tel" inputmode="numeric" maxlength="6" placeholder="再次输入密码">
       <div class="gd-hint">密码仅保存在本机，忘记无法找回</div>`,
      '<button class="primary" id="gd-ok">确认开启</button><button id="gd-cancel">取消</button>',
      () => {
        $('#gd-cancel').addEventListener('click', guardianClose);
        $('#gd-ok').addEventListener('click', () => {
          const p1 = $('#gd-pin1').value.trim();
          const p2 = $('#gd-pin2').value.trim();
          if (p1 !== p2) { showToast('两次输入不一致'); return; }
          const r = window.Guardian.enable(p1);
          if (!r.ok) { showToast(r.reason || '设置失败'); return; }
          guardianRenderState();
          renderHub();
          guardianManage();
        });
      });
  }
  let gdDraft = null;   // C2 管理面板草稿：点「保存」才生效（返回放弃改动）
  function guardianManage() {
    if (!gdDraft) gdDraft = window.Guardian.hiddenMap();
    const rows = GAME_DEFS.map((d) => {
      const off = !!gdDraft[d.id];
      return `<div class="gd-row"><span class="gd-em">${d.em}</span><span class="gd-name">${d.name}</span>` +
        `<button class="gd-switch${off ? '' : ' on'}" data-game="${d.id}" aria-label="${d.name} 开关"></button></div>`;
    }).join('');
    guardianDialog('🛡 未成年人保护模式', '关闭的游戏在首页/皮肤页/成就/统计/周报等全部隐藏（本页除外）· 改动点「保存」生效',
      `<div class="gd-list">${rows}</div>`,
      '<button class="primary" id="gd-save">保存</button><button class="gd-danger" id="gd-exit">关闭未成年人保护模式</button><button id="gd-cancel">返回</button>',
      () => {
        $('#gd-cancel').addEventListener('click', () => { gdDraft = null; guardianClose(); });
        $('#gd-exit').addEventListener('click', () => { gdDraft = null; guardianExit(); });
        $('#gd-save').addEventListener('click', () => {
          window.Guardian.applyHidden(gdDraft);
          gdDraft = null;
          guardianRenderState();
          renderGames(); renderAchList(); renderSkins(); renderDaily(); renderHub();
          showToast('未成年人保护设置已保存');
          guardianManage();
        });
        $('#gd-body').querySelectorAll('.gd-switch').forEach((b) => b.addEventListener('click', () => {
          const id = b.dataset.game;
          gdDraft[id] = !gdDraft[id];
          b.classList.toggle('on', !gdDraft[id]);   // 开=游戏可见
          window.TBAudio && window.TBAudio.play('tap');
        }));
      });
  }
  function guardianExit() {
    guardianDialog('关闭未成年人保护模式', '请输入密码验证',
      `<input class="gd-pin" id="gd-pin1" type="tel" inputmode="numeric" maxlength="6" placeholder="请输入密码">
       <div class="gd-hint gd-warn">关闭后所有游戏将恢复显示，下次开启需重新设置密码</div>`,
      '<button class="gd-danger" id="gd-ok">确认关闭</button><button id="gd-cancel">取消</button>',
      () => {
        $('#gd-cancel').addEventListener('click', () => guardianManage());
        $('#gd-ok').addEventListener('click', () => {
          const r = window.Guardian.disable($('#gd-pin1').value.trim());
          if (!r.ok) { showToast(r.reason || '密码错误'); return; }
          guardianClose();
          guardianRenderState();
          renderGames(); renderAchList(); renderSkins(); renderDaily(); renderHub();
          showToast('未成年人保护模式已关闭');
        });
      });
  }
  $('#row-guardian').addEventListener('click', () => {
    window.TBAudio && window.TBAudio.play('tap');
    if (window.Guardian.isEnabled()) guardianManage();
    else guardianSetup();
  });
  $('#row-to-skins').addEventListener('click', () => { skinBackTab = 'settings'; switchTab('skins'); showSkinTab('app'); });
  $('#ach-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    achGameTab = btn.dataset.game;
    renderAchList();
  });
  for (const tab of document.querySelectorAll('#tabbar .tab')) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  }
  function startMode(mode, levelIndex) {
    window.Game2048.newGame({
      mode,
      levelIndex: levelIndex ?? (mode === 'level' ? window.Coins.state.levelProgress : 0),
      dailyDate: todayStr(),
    });
    showView('game');
    renderModeContext();
  }

  $('#view-modes .mode-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    const mode = card.dataset.mode;
    // 闯关已有进度 → 提示 继续 / 重新开始（免费）
    if (mode === 'level' && window.Coins.state.levelProgress > 0) {
      $('#lp-sub').textContent = `当前进度：第 ${window.Coins.state.levelProgress + 1} 关 / 共 12 关（已通关 ${window.Coins.state.levelProgress} 关）`;
      $('#level-prompt').classList.remove('hidden');
      return;
    }
    startMode(mode);
  });

  $('#lp-continue').addEventListener('click', () => {
    $('#level-prompt').classList.add('hidden');
    const g = window.Game2048;
    const snap = window.__game2048.snapshot();
    const progress = window.Coins.state.levelProgress;
    // 进行中的闯关局直接续盘；否则开当前进度关
    if (g.mode === 'level' && !snap.over && !snap.won && g.levelIndex === progress) {
      showView('game');
      renderModeContext();
    } else {
      startMode('level', progress);
    }
  });

  $('#lp-restart').addEventListener('click', () => {
    $('#level-prompt').classList.add('hidden');
    window.Coins.restartLevelProgress();   // 进度回第 1 关；星记录保留（防重开刷奖励）
    startMode('level', 0);
    showToast('已重新开始闯关（从第 1 关）');
    renderHub();
  });

  /* ── 金币提示（游戏内飘字） ── */
  const coinToast = $('#coin-toast');
  let coinToastTimer = null;
  function showCoinToast(value, amount) {
    window.TBAudio?.play('coin');
    coinToast.innerHTML = `🏆 首次合成 ${value}！ <b>+${amount} 金币</b>`;
    coinToast.classList.remove('hidden');
    clearTimeout(coinToastTimer);
    coinToastTimer = setTimeout(() => coinToast.classList.add('hidden'), 2600);
    renderHub();
  }

  /* ── 启动：数据库就绪后引导（TBStorage/IndexedDB） ── */
  TBStorage.init().then(() => {
  window.Coins.init();
  window.Guardian.boot();   // 保护模式存档须在缓存就绪后载入
  if (window.Muyu) window.Muyu.boot();   // 电子木鱼存档同理（TBStorage 就绪后）
  if (window.Update) window.Update.boot();   // 更新与诊断（延迟后台上报，不卡首屏）
  window.TBAudio.init();
  const audioToggleEl = $('#audio-toggle');
  if (audioToggleEl) audioToggleEl.textContent = window.TBAudio.enabled ? '开' : '关';
  window.Game2048.init({
    onGameStart() { window.Coins.markLastGame('2048'); renderModeContext(); },
    onCoinMerge(value, amount) {
      showCoinToast(value, amount);
      showToast(`+${amount} 金币（首次合成 ${value}）`);
    },
    onGameEnd({ reward, isRecord, coinsEarned, mode, level, stars, daily, tier, already }) {
      window.Coins.playEnd();
      renderHub();
      renderModeContext();
      const parts = [];
      if (reward > 0) parts.push(`奖励 +${reward}`);
      if (isRecord) parts.push('🏆 新纪录');
      if (mode === 'level' && stars) parts.push(`★ ×${stars}`);
      if (mode === 'daily' && daily) parts.push(already ? '今日已结算' : `每日结算（档 ${tier}）`);
      showToast(parts.length ? `${parts.join(' · ')}｜本局共 +${coinsEarned} 金币` : `本局共 +${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onRevive(price) {
      renderHub();
      showToast(`↩ 后悔一步成功（-${price} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onScore() {
      $('#coin-pill-value').textContent = window.Coins.state.wallet.toLocaleString('en-US');
      const used = document.getElementById('ctx-used');
      if (used && window.Game2048.levelCfg) used.textContent = window.Game2048.moveCount;
    },
    onBackToHub() { showView('hub'); },
  });
  renderModeContext();
  renderHub();

  /* ── 数字华容道 ── */
  window.Huarong.init({
    onGameStart() { window.Coins.markLastGame('huarong'); },
    onGameEnd({ size, steps, coinsEarned, isRecord, noUndo }) {
      window.Coins.playEnd();
      renderHub();
      showToast(`🎉 华容道 ${size}×${size} 通关：${steps} 步${isRecord ? ' · 🏆 新纪录' : ''}${noUndo ? ' · ✨ 无撤销' : ''}｜本局 +${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });

  /* ── 学好数学（2026-12-09 新游） ── */
  window.GameMath.init({
    onGameStart() { window.Coins.markLastGame('math'); },
    onGameEnd({ game, maxLevel, score, mistakes, trainType, coinsEarned, isRecord }) {
      window.Coins.playEnd();
      renderHub();
      const where = trainType ? `题型训练 ${trainType}` : `限时闯关到达第 ${maxLevel} 关 · 错误 ${mistakes}`;
      showToast(`🎓 学好数学：${where} · 得分 ${score.toLocaleString('en-US')}${isRecord ? ' · 🏆 新纪录' : ''}｜+${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });

  /* ── 数独 ── */
  window.Sudoku.init({
    onGameStart() { window.Coins.markLastGame('sudoku'); },
    onGameEnd({ difficulty, timeMs, coinsEarned, isRecord }) {
      window.Coins.playEnd();
      renderHub();
      showToast(`🎉 数独${{ easy: '简单', medium: '中等', hard: '困难', expert: '专家' }[difficulty]}完成：${fmtMs(timeMs)}${isRecord ? ' · 🏆 最快' : ''}｜本局 +${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });

  /* ── 五子棋 ── */
  window.GameGomoku.init({
    onGameStart() { window.Coins.markLastGame('gomoku'); renderHub(); },
    onGameEnd({ winner, mode, aiLevel, moves, timeMs, coinsEarned, isRecord }) {
      window.Coins.playEnd();
      renderHub();
      const name = { easy: '普通', medium: '中级', hard: '高级' }[aiLevel] || '';
      const res = winner === 0 ? '平局' : mode === 'pvp' ? (winner === 1 ? '黑方胜' : '白方胜') : (winner === 1 ? '🎉 你赢了' : '😔 AI 获胜');
      showToast(`${res} · ${mode === 'pvp' ? '双人对战' : `人机·${name}`} ${moves} 手${isRecord ? ' · 🏆 新纪录' : ''}${coinsEarned ? `｜本局 +${coinsEarned} 金币` : ''}`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });
  $('#gm-again').addEventListener('click', () => {
    // 第 68 轮：显式携带技能/模式上下文（修"技能局再来一局变经典"）
    window.GameGomoku.newGame({ mode: window.GameGomoku.mode, aiLevel: window.GameGomoku.aiLevel, skills: window.GameGomoku.skillMode });
  });
  $('#gm-to-hub').addEventListener('click', () => showView('hub'));

  /* ── 俄罗斯方块 ── */
  window.GameTetris.init({
    onGameStart() { window.Coins.markLastGame('tetris'); renderHub(); },
    onGameEnd({ score, lines, level, coinsEarned, isRecord }) {
      window.Coins.playEnd();
      renderHub();
      showToast(`🧱 俄罗斯方块结束：${score.toLocaleString('en-US')} 分 · 消除 ${lines} 行 · ${level} 级${isRecord ? ' · 🏆 新纪录' : ''}${coinsEarned ? `｜本局 +${coinsEarned} 金币` : ''}`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });
  $('#tt-again').addEventListener('click', () => {
    window.GameTetris.newGame();
    renderHub();
  });
  $('#tt-to-hub').addEventListener('click', () => showView('hub'));

  /* ── 合成大西瓜（第 59 轮新增） ── */
  window.GameSuika.init({
    onGameStart() { window.Coins.markLastGame('suika'); renderHub(); },
    onGameEnd({ score, merges, coinsEarned, isRecord }) {
      window.Coins.playEnd();
      renderHub();
      showToast(`🍉 合成大西瓜结束：${score.toLocaleString('en-US')} 分 · 合成 ${merges} 次${isRecord ? ' · 🏆 新纪录' : ''}${coinsEarned ? `｜本局 +${coinsEarned} 金币` : ''}`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });
  $('#suika-again').addEventListener('click', () => {
    window.GameSuika.newGame();
    renderHub();
  });
  $('#suika-to-hub').addEventListener('click', () => showView('hub'));

  /* ── 蓝天大战（第 97 轮） ── */
  /* ── 诗书闯关（第 10 款，P0） ── */
  if (window.GamePoem) window.GamePoem.init({
    onToast(msg) { showToast(msg); },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onGameEnd() { renderHub(); },
  });

  /* ── 道法背诵闯关（第 12 款） ── */
  if (window.GameDaofa) window.GameDaofa.init();

  window.GameAirfight.init({
    onGameStart() { window.Coins.markLastGame('airfight'); renderHub(); },
    onGameEnd({ mode, levelIndex, score, coinsEarned }) {
      renderHub();
      showToast(`✈️ 蓝天大战：${score.toLocaleString('en-US')} 分${mode === 'levels' ? ` · 第 ${levelIndex + 1} 关` : ''}｜本局 +${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });

  /* ── 清泉分流（第 75 轮） ── */
  window.GameWsort.init({
    onGameStart() { window.Coins.markLastGame('wsort'); renderHub(); },
    onGameEnd({ levelIndex, moves, star, coinsEarned }) {
      renderHub();
      showToast(`🍶 清泉分流第 ${levelIndex + 1} 关完成：${moves} 步 · ${'★'.repeat(star)}${'☆'.repeat(3 - star)}｜本局 +${coinsEarned} 金币`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });

  /* 每日签到：第 56 轮改手动——大厅「签到条」点击领取（不再静默自动领） */
  /* 离线回归礼：离开 ≥4 小时回来领取 */
  const rb = window.Coins.claimReturnBonus();
  if (rb) showToast(`🎁 离线回归礼 +${rb.amount} 金币`);
  window.TBIntro?.init();
  }).catch((e) => {
    console.error('存储初始化失败：', e);
    window.Coins.init();   // 兜底：内存模式仍可玩（仅不落盘）
    window.TBIntro?.init({ autoPlay: false });
  });

  /* 第 74 轮：屏幕方向锁定——AndroidManifest android:screenOrientation="portrait" 为主，
     此处 Web 兜底（部分 WebView 支持 screen.orientation.lock，失败静默） */
  try {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => { /* 忽略 */ });
  } catch (e) { /* 忽略 */ }

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__gamebox = {    showView,
    switchTab,
    renderHub,
    showToast,
    get coins() { return window.Coins.state; },
    skins: window.Coins.SKINS,
    buySkin: (id) => window.Coins.buySkin(id),
    setSkin: (id) => window.Coins.setSkin(id),
    activeSkin: () => document.documentElement.dataset.skin,
  };
})();
