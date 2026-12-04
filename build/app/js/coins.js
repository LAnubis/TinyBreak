/**
 * 金币服务 + 皮肤注册表（小游戏盒 · 全局共享）
 * ═══════════════════════════════════════════════
 * 规则（产品方向讨论 §4 定稿）：
 * · 钱包全局共享，跨游戏、跨对局累积
 * · 收入：2048 单盘内「首次」合成 ≥128 的每个档位发放阶梯金币
 * · 支出：皮肤兑换（A 默认免费；B/C 兑换；皮肤库可持续扩充）
 * · 皮肤纯视觉，不影响玩法数值
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'gamebox:coins:v1';

  /** 档位金币表（阶梯定值，Q5=C；4096 起每档翻倍，Q6b） */
  const LADDER = { 128: 10, 256: 25, 512: 50, 1024: 100, 2048: 250, 4096: 500 };
  function ladderCoins(value) {
    if (value < 128) return 0;
    if (LADDER[value]) return LADDER[value];
    // 4096 以上：每升一档（×2）翻倍
    let v = 4096, coins = LADDER[4096];
    while (v < value) { v *= 2; coins *= 2; }
    return coins;
  }

  /** 皮肤注册表：加新皮肤 = 这里加一项 + app.css 加一段主题 */
  const SKINS = [
    { id: 'a', name: '暗色质感', desc: 'Midnight Neon · 默认主题', price: 0 },
    { id: 'b', name: '明亮糖果', desc: 'Candy Pop · 轻快全年龄', price: 2000 },
    { id: 'c', name: '玻璃拟态', desc: 'Glass Aurora · 极光渐变', price: 3000 },
    // 后续皮肤在此追加
  ];

  const state = {
    wallet: 0,
    totalEarned: 0,
    ownedSkins: ['a'],
    activeSkin: 'a',
  };

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s.wallet === 'number') state.wallet = s.wallet;
      if (typeof s.totalEarned === 'number') state.totalEarned = s.totalEarned;
      if (Array.isArray(s.ownedSkins) && s.ownedSkins.includes('a')) state.ownedSkins = s.ownedSkins;
      if (typeof s.activeSkin === 'string' && state.ownedSkins.includes(s.activeSkin)) state.activeSkin = s.activeSkin;
    } catch (e) { /* 存档损坏时用默认值 */ }
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
  }

  function earn(amount, reason) {
    if (!(amount > 0)) return false;
    state.wallet += amount;
    state.totalEarned += amount;
    save();
    return true;
  }

  function spend(amount, reason) {
    if (!(amount > 0) || state.wallet < amount) return false;
    state.wallet -= amount;
    save();
    return true;
  }

  function owns(skinId) { return state.ownedSkins.includes(skinId); }

  function buySkin(skinId) {
    const skin = SKINS.find((s) => s.id === skinId);
    if (!skin || owns(skinId)) return { ok: false, reason: '不可兑换' };
    if (!spend(skin.price)) return { ok: false, reason: '金币不足' };
    state.ownedSkins.push(skinId);
    save();
    return { ok: true, skin };
  }

  function setSkin(skinId) {
    if (!owns(skinId)) return false;
    state.activeSkin = skinId;
    save();
    document.documentElement.dataset.skin = skinId;
    return true;
  }

  function applySkin() { document.documentElement.dataset.skin = state.activeSkin; }

  load();

  window.Coins = {
    STORAGE_KEY,
    SKINS,
    get state() { return state; },
    ladderCoins,
    earn,
    spend,
    owns,
    buySkin,
    setSkin,
    applySkin,
    /** 测试/调试钩子：直接加币（verify 用；正常游玩不得调用） */
    debugGrant(amount) { state.wallet += amount; state.totalEarned += amount; save(); return state.wallet; },
  };
})();
