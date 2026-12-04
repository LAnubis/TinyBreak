/**
 * 应用壳：大厅 / 皮肤商店 / 设置 / 视图切换 / 提示
 * （小游戏盒 · 业务逻辑层；皮肤注册表与钱包见 coins.js）
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const viewHub = $('#view-hub');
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

  /* ── 视图切换 ── */
  function showView(name) {
    const game = name === 'game';
    viewGame.classList.toggle('hidden', !game);
    viewHub.classList.toggle('hidden', game);
    if (game) {
      window.Game2048.layout(true);   // 从隐藏到可见需要重算几何
    } else {
      renderHub();
    }
  }

  /* ── 大厅渲染 ── */
  function renderHub() {
    const s = window.Coins.state;
    $('#wallet-value').textContent = s.wallet.toLocaleString('en-US');
    $('#wallet-delta').textContent = `累计获得 ${s.totalEarned.toLocaleString('en-US')}`;
    $('#coin-pill-value').textContent = s.wallet.toLocaleString('en-US');
    $('#skin-wallet').textContent = `余额 ${s.wallet.toLocaleString('en-US')}`;
    renderSkins();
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
    for (const id of ['hub', 'skins', 'settings']) {
      $('#panel-' + id).classList.toggle('hidden', id !== name);
    }
    for (const tab of document.querySelectorAll('#tabbar .tab')) {
      tab.classList.toggle('on', tab.dataset.tab === name);
    }
    if (name === 'skins' || name === 'hub') renderHub();
  }

  /* ── 事件绑定 ── */
  $('#row-2048').addEventListener('click', () => showView('game'));
  $('#btn-back').addEventListener('click', () => showView('hub'));
  $('#btn-to-settings').addEventListener('click', () => switchTab('settings'));
  $('#row-to-skins').addEventListener('click', () => switchTab('skins'));
  for (const tab of document.querySelectorAll('#tabbar .tab')) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  }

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
    onCoinMerge(value, amount) {
      showCoinToast(value, amount);
      showToast(`+${amount} 金币（首次合成 ${value}）`);
    },
    onGameEnd({ reward, isRecord, coinsEarned }) {
      renderHub();
      const parts = [];
      if (reward > 0) parts.push(`对局奖励 +${reward}`);
      if (isRecord) parts.push('🏆 新纪录 +100');
      showToast(parts.length ? `${parts.join(' · ')}｜本局共 +${coinsEarned} 金币` : `本局共 +${coinsEarned} 金币`);
    },
    onRevive(price) {
      renderHub();
      showToast(`↩ 后悔一步成功（-${price} 金币）`);
    },
    onScore() { $('#coin-pill-value').textContent = window.Coins.state.wallet.toLocaleString('en-US'); },
    onBackToHub() { showView('hub'); },
  });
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
