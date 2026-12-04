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

  /* ── 视图切换：大厅 ⇄ 模式选择 ⇄ 游戏 ── */
  function showView(name) {
    viewHub.classList.toggle('hidden', name !== 'hub');
    viewModes.classList.toggle('hidden', name !== 'modes');
    viewGame.classList.toggle('hidden', name !== 'game');
    if (name === 'game') {
      window.Game2048.layout(true);   // 从隐藏到可见需要重算几何
    } else {
      renderHub();
    }
    if (name === 'modes') {
      $('#modes-coin').textContent = window.Coins.state.wallet.toLocaleString('en-US');
    }
  }

  /* ── 成就（按游戏分标签） ── */
  let achGameTab = '2048';
  function renderAchList() {
    const A = window.Coins.ACHIEVEMENTS;
    const unlocked = window.Coins.state.unlocked;
    $('#ach-count').textContent = `${unlocked.length} / ${A.length} ›`;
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
    // 关卡模式不显示分数格（金币格保留）
    const showScores = g.mode !== 'level';
    $('#box-score').classList.toggle('hidden', !showScores);
    $('#box-best').classList.toggle('hidden', !showScores);

    if (g.mode === 'classic') {
      ctx.innerHTML = `<div class="ctx-text">经典 · 4×4 · 没有终点 —— 追击最大方块与最高分</div>`;
    } else if (g.mode === 'level') {
      const L = window.__game2048.LEVELS;
      const cfg = g.levelCfg || L[g.levelIndex];
      const remain = Math.max(0, cfg.moves - g.moveCount);
      const progress = C.state.levelProgress;
      ctx.innerHTML = `
        <div class="ctx-text">第 <b>${g.levelIndex + 1}</b> 关 / 共 <b>${L.length}</b> 关 · 目标 <b>${cfg.target}</b> · 限 <b>${cfg.moves}</b> 步（已用 <b id="ctx-used">${g.moveCount}</b>）· 首通 <b>+${cfg.coins}</b> 金币</div>
        <div class="lv-actions">
          <button id="lv-replay">↻ 重打已通关 · ${C.REWARDS.levelReplayPrice}</button>
          <button id="lv-reset">🗑 重置全部 · ${C.REWARDS.levelResetPrice}</button>
        </div>
        <div class="level-strip hidden" id="lv-picker">
          ${L.map((l, i) => {
            const st = C.state.levels[i] | 0;
            return st ? `<button class="lv-cell cleared" data-lv="${i}">L${i + 1}<span class="st">${'★'.repeat(st)}</span></button>` : '';
          }).join('')}
        </div>`;
      // 重打选择器：展开已通关格（点格两段确认）
      const picker = ctx.querySelector('#lv-picker');
      ctx.querySelector('#lv-replay').addEventListener('click', () => picker.classList.toggle('hidden'));
      for (const b of picker.querySelectorAll('.lv-cell')) {
        const i = Number(b.dataset.lv);
        b.addEventListener('click', () => {
          if (b.dataset.armed === '1') {
            delete b.dataset.armed;
            if (C.payLevelReplay()) {
              g.newGame({ mode: 'level', levelIndex: i });
              renderModeContext();
              showToast(`已付费重打第 ${i + 1} 关（-${C.REWARDS.levelReplayPrice} 金币）`);
            } else showToast('金币不足');
            renderHub();
          } else {
            b.dataset.armed = '1';
            showToast(`重打第 ${i + 1} 关需 ${C.REWARDS.levelReplayPrice} 金币，再点一次确认`);
            setTimeout(() => { if (b.dataset.armed === '1') { delete b.dataset.armed; renderModeContext(); } }, 3000);
          }
        });
      }
      // 重置全部进度（两段确认）
      const resetBtn = ctx.querySelector('#lv-reset');
      resetBtn.addEventListener('click', () => {
        if (resetBtn.dataset.armed === '1') {
          delete resetBtn.dataset.armed;
          if (C.resetLevels()) {
            g.newGame({ mode: 'level', levelIndex: 0 });
            showToast(`已重置全部关卡进度（-${C.REWARDS.levelResetPrice} 金币）`);
          } else showToast('金币不足');
          renderModeContext();
          renderHub();
        } else {
          resetBtn.dataset.armed = '1';
          resetBtn.classList.add('danger');
          resetBtn.textContent = `确认重置？-${C.REWARDS.levelResetPrice}`;
          setTimeout(() => { if (resetBtn.dataset.armed === '1') renderModeContext(); }, 3000);
        }
      });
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
    $('#skin-wallet').textContent = `余额 ${s.wallet.toLocaleString('en-US')}`;
    renderSkins();
    renderAchList();
    const skin = window.Coins.SKINS.find((x) => x.id === s.activeSkin);
    $('#active-skin-name').textContent = (skin ? skin.name : '') + ' ›';
  }

  function renderSkins() {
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

  /* ── 事件绑定 ── */
  $('#row-2048').addEventListener('click', () => showView('modes'));
  $('#btn-modes-back').addEventListener('click', () => showView('hub'));
  $('#btn-back').addEventListener('click', () => showView('modes'));
  $('#btn-to-settings').addEventListener('click', () => switchTab('settings'));
  $('#row-to-skins').addEventListener('click', () => switchTab('skins'));
  $('#row-to-ach').addEventListener('click', () => switchTab('achievements'));
  $('#ach-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    achGameTab = btn.dataset.game;
    renderAchList();
  });
  for (const tab of document.querySelectorAll('#tabbar .tab')) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  }
  $('#view-modes .mode-grid').addEventListener('click', (e) => {
    const card = e.target.closest('.mode-card');
    if (!card) return;
    const mode = card.dataset.mode;
    window.Game2048.newGame({
      mode,
      levelIndex: mode === 'level' ? window.Coins.state.levelProgress : 0,
      dailyDate: todayStr(),
    });
    showView('game');
    renderModeContext();
  });

  /* ── 金币提示（游戏内飘字） ── */
  const coinToast = $('#coin-toast');
  let coinToastTimer = null;
  function showCoinToast(value, amount) {
    coinToast.innerHTML = `🏆 首次合成 ${value}！ <b>+${amount} 金币</b>`;
    coinToast.classList.remove('hidden');
    clearTimeout(coinToastTimer);
    coinToastTimer = setTimeout(() => coinToast.classList.add('hidden'), 2600);
    renderHub();
  }

  /* ── 启动 ── */
  window.Coins.applySkin();
  window.Game2048.init({
    onGameStart() { renderModeContext(); },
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
    onScore() {
      $('#coin-pill-value').textContent = window.Coins.state.wallet.toLocaleString('en-US');
      const used = document.getElementById('ctx-used');
      if (used && window.Game2048.levelCfg) used.textContent = window.Game2048.moveCount;
    },
    onBackToHub() { showView('hub'); },
  });
  renderModeContext();
  renderHub();

  /* 每日签到：当天首次打开自动领取 */
  const daily = window.Coins.claimDaily();
  if (daily) showToast(`📅 今日签到 +${daily.amount} 金币（第 ${daily.day} 天）`);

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
