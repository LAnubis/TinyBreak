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
    for (const v of document.querySelectorAll('#app > div[id^="view-"]')) {
      v.classList.toggle('hidden', v.id !== 'view-' + name);
    }
    if (name === 'game') window.Game2048.layout(true);
    if (name === 'huaronggame') window.Huarong.layout(true);
    if (name !== 'game' && name !== 'huaronggame') renderHub();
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
  let achGameTab = '2048';
  function renderAchTabs() {
    const games = [...new Set(window.Coins.ACHIEVEMENTS.map((a) => a.game))];
    const labels = { 2048: '2048', global: '全局', huarong: '华容道', sudoku: '数独', gomoku: '五子棋', llk: '连连看', tetris: '方块', merge: '合成' };
    $('#ach-tabs').innerHTML = games
      .map((g) => `<button class="chip${g === achGameTab ? ' on' : ''}" data-game="${g}">${labels[g] || g}</button>`)
      .join('');
  }
  function renderAchList() {
    renderAchTabs();
    const A = window.Coins.ACHIEVEMENTS;
    const unlocked = window.Coins.state.unlocked;
    const achCountEl = $('#ach-count');
    if (achCountEl) achCountEl.textContent = `${unlocked.length} / ${A.length} ›`;
    $('#ach-total').textContent = `${unlocked.length} / ${A.length}`;
    for (const b of document.querySelectorAll('#ach-tabs .chip')) {
      b.classList.toggle('on', b.dataset.game === achGameTab);
    }
    const list = $('#ach-list');
    const items = A.filter((a) => a.game === achGameTab);
    list.innerHTML = items.length ? '' : '<div class="hint">该游戏暂无成就，敬请期待</div>';
    for (const a of items) {
      const done = unlocked.includes(a.id);
      const item = document.createElement('div');
      item.className = 'ach-item' + (done ? ' done' : '');
      item.innerHTML = `
        <div class="ach-ico">${done ? '🏆' : '🔒'}</div>
        <div class="ach-meta">
          <div class="ach-name">${a.name}</div>
          <div class="ach-desc">${a.desc}</div>
        </div>
        <div class="ach-reward">${done ? '✓ +' + a.coins : '+' + a.coins + ' 金币'}</div>`;
      list.appendChild(item);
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

  /* ── 首页方案 B：分类芯片 + 双列卡片 + 最近在玩 ── */
  const GAME_DEFS = [
    { id: '2048', go: 'modes', cat: 'zhi', em: '🔢', name: '2048', desc: '经典合成 · 闯关 12 关' },
    { id: 'sudoku', go: 'sudoku', cat: 'zhi', em: '🧩', name: '数独 9×9', desc: '四档难度 · 逻辑推理' },
    { id: 'huarong', go: 'huarong', cat: 'zhi', em: '🔀', name: '数字华容道', desc: '滑块归位 · 双纪录' },
    { id: 'gomoku', go: 'gomoku', cat: 'qi', em: '⚫', name: '五子棋', desc: '三档 AI · 同机双人' },
    { id: 'llk', go: 'llk', cat: 'xian', em: '🔗', name: '连连看', desc: '可解保证 · 提示洗牌', tag: '100 关' },
    { id: 'merge', go: 'merge', cat: 'xian', em: '🍰', name: '合成小厨房', desc: '合成食材 · 完成订单', tag: '12 关' },
    { id: 'tetris', go: 'tetris', cat: 'xian', em: '🧱', name: '俄罗斯方块', desc: '经典无尽 · 消行金币' },
  ];
  let currentCat = 'all';

  function gameBadge(id) {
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
      case 'llk': {
        const p = window.Coins.gameLevels('llk').progress | 0;
        return p > 0 ? `已通过 ${p} / 100 关` : '100 关 · 首通得金币';
      }
      case 'tetris': return (g.bestLines | 0) > 0 ? `🏆 最高 ${g.bestLines} 行` : '消行得金币';
      default: return '';
    }
  }

  function renderGames() {
    const grid = $('#game-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const lastDef = GAME_DEFS.find((d) => d.id === window.Coins.state.lastGame);
    if (lastDef && currentCat === 'all') {
      const c = document.createElement('div');
      c.className = 'game-card gc-continue';
      c.dataset.go = lastDef.go;
      c.innerHTML = `<div class="em">${lastDef.em}</div><div><div class="nm">最近在玩 · ${lastDef.name}</div><div class="ds">${gameBadge(lastDef.id)}</div></div><div class="go">继续</div>`;
      grid.appendChild(c);
    }
    for (const d of GAME_DEFS) {
      if (currentCat !== 'all' && d.cat !== currentCat) continue;
      const el = document.createElement('div');
      el.className = 'game-card';
      el.id = 'row-' + d.id;
      el.dataset.go = d.go;
      el.dataset.game = d.id;
      el.setAttribute('role', 'button');
      el.innerHTML = `<div class="em">${d.em}</div><div class="nm">${d.name}${d.tag ? `<span class="tag">${d.tag}</span>` : ''}</div><div class="ds">${d.desc}</div><div class="best">${gameBadge(d.id)}</div>`;
      grid.appendChild(el);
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
    $('#llk-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#llk-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#tt-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#tt-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#mg-menu-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#mg-coin').textContent = s.wallet.toLocaleString('en-US');
    $('#skin-wallet').textContent = `余额 ${s.wallet.toLocaleString('en-US')}`;
    const lkl = window.GameLLK && window.GameLLK.levelInfo ? window.GameLLK.levelInfo() : null;
    if (lkl) {
      $('#llk-level-info').textContent = `第 ${lkl.next + 1} 关 / 共 ${lkl.total} 关`;
      $('#llk-level-desc').textContent = `已通过 ${lkl.cleared} 关 · 首通得金币 · 全部可解保证`;
    }
    const ttl = window.GameTetris && window.GameTetris.records ? window.GameTetris.records() : null;
    if (ttl) {
      $('#tt-info').textContent = `最高分 ${ttl.bestScore.toLocaleString('en-US')} · 最高 ${ttl.bestLines} 行`;
    }
    const mgl = window.MergeGame && window.MergeGame.levelInfo ? window.MergeGame.levelInfo() : null;
    if (mgl) {
      $('#mg-level-info').textContent = `第 ${mgl.next + 1} 关 / 共 ${mgl.total} 关`;
      $('#mg-level-desc').textContent = `已通过 ${mgl.cleared} 关 · 合成食材完成订单`;
    }
    renderGames();
    renderSkins();
    renderAchList();
    const skin = window.Coins.SKINS.find((x) => x.id === s.activeSkin);
    $('#active-skin-name').textContent = (skin ? skin.name : '') + ' ›';
  }

  function renderSkins() {
    $('#skin-hint').textContent = window.Coins.isTestUnlock()
      ? '测试期：全部皮肤已解锁、免费切换（正式版需金币兑换）。皮肤只改变视觉，不影响玩法数值。'
      : '皮肤只改变视觉，不影响玩法与数值；后续将持续加入新皮肤。';
    const list = $('#skin-list');
    list.innerHTML = '';
    for (const skin of window.Coins.SKINS) {
      const owned = window.Coins.owns(skin.id);
      const active = window.Coins.state.activeSkin === skin.id;
      const card = document.createElement('div');
      card.className = 'skin-card' + (active ? ' active' : '');
      card.innerHTML = `
        <div class="skin-preview pv-${skin.id}"><i></i><i></i><i></i><i></i></div>
        <div class="skin-meta">
          <div class="game-name">${skin.name}</div>
          <div class="game-desc">${skin.desc}</div>
        </div>`;
      const btn = document.createElement('button');
      btn.className = 'skin-btn';
      if (active) {
        btn.textContent = '使用中';
        btn.disabled = true;
      } else if (owned) {
        btn.textContent = '使用';
        btn.addEventListener('click', () => {
          window.Coins.setSkin(skin.id);
          renderHub();
          showToast(`已切换主题：${skin.name}`);
        });
      } else {
        btn.textContent = `兑换 ${skin.price.toLocaleString('en-US')}`;
        btn.addEventListener('click', () => buyFlow(btn, skin));
      }
      card.appendChild(btn);
      list.appendChild(card);
    }
  }

  /** 两段确认兑换（防误触，与重开按钮同原则） */
  function buyFlow(btn, skin) {
    if (btn.dataset.armed === '1') {
      delete btn.dataset.armed;
      const res = window.Coins.buySkin(skin.id);
      if (res.ok) {
        window.Coins.setSkin(skin.id);
        showToast(`已兑换并切换：${skin.name}（-${skin.price.toLocaleString('en-US')} 金币）`);
      } else {
        showToast(res.reason);
      }
      renderHub();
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
  function switchTab(name) {
    for (const id of ['hub', 'achievements', 'skins', 'settings']) {
      $('#panel-' + id).classList.toggle('hidden', id !== name);
    }
    for (const tab of document.querySelectorAll('#tabbar .tab')) {
      tab.classList.toggle('on', tab.dataset.tab === name);
    }
    if (name === 'skins' || name === 'hub' || name === 'achievements') renderHub();
  }

  /* ── 事件绑定（首页卡片由 #game-grid 委托处理，见上） ── */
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
  $('#llk-menu-back').addEventListener('click', () => showView('hub'));
  $('#llk-back').addEventListener('click', () => showView('llk'));
  $('#llk-start').addEventListener('click', async () => {
    const info = window.GameLLK.levelInfo();
    let choice = 'continue';
    // 无进度或仍在第一关 → 直接开局，不打扰（第 49 轮）
    if (info.next > 0 && window.UILevelPrompt) {
      choice = await window.UILevelPrompt(`第 ${info.next + 1} 关`, `已通过 ${info.cleared} / ${info.total} 关 · 首通得金币`);
      if (choice === 'cancel') return;
      if (choice === 'restart') window.Coins.resetGameLevel('llk');
    }
    window.GameLLK.newGame(choice === 'restart' ? 0 : info.next);
    showView('llkgame');
    renderHub();
  });
  $('#tt-menu-back').addEventListener('click', () => showView('hub'));
  $('#tt-back').addEventListener('click', () => showView('tetris'));
  $('#tt-start').addEventListener('click', () => {
    window.GameTetris.newGame();
    showView('tetrisgame');
    renderHub();
  });
  $('#btn-to-settings').addEventListener('click', () => switchTab('settings'));
  $('#row-audio').addEventListener('click', () => {
    window.TBAudio.setEnabled(!window.TBAudio.enabled);
    $('#audio-toggle').textContent = window.TBAudio.enabled ? '开' : '关';
    if (window.TBAudio.enabled) window.TBAudio.play('tap');
  });
  $('#row-to-skins').addEventListener('click', () => switchTab('skins'));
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

  /* ── 数独 ── */
  window.Sudoku.init({
    onGameStart() { window.Coins.markLastGame('sudoku'); },
    onGameEnd({ difficulty, timeMs, coinsEarned, isRecord }) {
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
    window.GameGomoku.newGame();
  });
  $('#gm-to-hub').addEventListener('click', () => showView('hub'));
  /* ── 连连看 ── */
  window.GameLLK.init({
    onGameStart() { window.Coins.markLastGame('llk'); renderHub(); },
    onGameEnd({ levelIndex, timeMs, coinsEarned, isRecord }) {
      renderHub();
      showToast(`🎉 连连看第 ${levelIndex + 1} 关完成：${fmtMs(timeMs)}${isRecord ? ' · 🏆 最快' : ''}${coinsEarned ? `｜本局 +${coinsEarned} 金币` : ''}`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });
  $('#llk-next').addEventListener('click', () => {
    window.GameLLK.nextLevel();
    renderHub();
  });
  $('#llk-to-hub').addEventListener('click', () => showView('hub'));

  /* ── 合成小厨房 ── */
  window.MergeGame.init({
    onGameStart() { window.Coins.markLastGame('merge'); renderHub(); },
    onGameEnd({ levelIndex, merges, spawnsUsed, coinsEarned, isRecord }) {
      renderHub();
      showToast(`🍰 合成小厨房第 ${levelIndex + 1} 关：合成 ${merges} 次 · 用料 ${spawnsUsed}${isRecord ? ' · 🏆 最省' : ''}${coinsEarned ? `｜+${coinsEarned} 金币` : ''}`);
    },
    onAchievements(list) {
      renderHub();
      for (const a of list) showToast(`🏆 成就解锁：${a.name}（+${a.coins} 金币）`);
    },
    onToast(msg) { showToast(msg); },
    onBackToHub() { showView('hub'); },
  });
  $('#mg-menu-back').addEventListener('click', () => showView('hub'));
  $('#mg-back').addEventListener('click', () => showView('merge'));
  $('#mg-start').addEventListener('click', async () => {
    const info = window.MergeGame.levelInfo();
    let choice = 'continue';
    // 无进度或仍在第一关 → 直接开局，不打扰（第 49 轮）
    if (info.next > 0 && window.UILevelPrompt) {
      choice = await window.UILevelPrompt(`第 ${info.next + 1} 关`, `已通过 ${info.cleared} / ${info.total} 关 · 首通得金币`);
      if (choice === 'cancel') return;
      if (choice === 'restart') window.Coins.resetGameLevel('merge');
    }
    window.MergeGame.newGame(choice === 'restart' ? 0 : info.next);
    showView('mergegame');
    renderHub();
  });
  $('#mg-next').addEventListener('click', () => {
    window.MergeGame.nextLevel();
    renderHub();
  });
  $('#mg-again').addEventListener('click', () => {
    window.MergeGame.newGame(window.MergeGame.levelIndex);
  });
  $('#mg-to-hub').addEventListener('click', () => showView('hub'));

  /* ── 俄罗斯方块 ── */
  window.GameTetris.init({
    onGameStart() { window.Coins.markLastGame('tetris'); renderHub(); },
    onGameEnd({ score, lines, level, coinsEarned, isRecord }) {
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

  /* 每日签到：当天首次打开自动领取 */
  const daily = window.Coins.claimDaily();
  if (daily) showToast(`📅 今日签到 +${daily.amount} 金币（第 ${daily.day} 天）`);
  /* 离线回归礼：离开 ≥4 小时回来领取 */
  const rb = window.Coins.claimReturnBonus();
  if (rb) showToast(`🎁 离线回归礼 +${rb.amount} 金币`);
  }).catch((e) => {
    console.error('存储初始化失败：', e);
    window.Coins.init();   // 兜底：内存模式仍可玩（仅不落盘）
  });

  /* ═══════ 测试接口（verify 使用；盲玩不允许调用） ═══════ */
  window.__gamebox = {
    showView,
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
