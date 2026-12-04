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

  /** 收益与消耗参数（第 7 轮定稿；调参只改这里） */
  const REWARDS = {
    dailyCycle: [30, 40, 50, 60, 80, 100, 150], // 每日签到 7 天循环；断签回第一天
    perGame: 30,               // 完成一盘保底
    perGameMinMoves: 10,       // 有效移动 ≥10 步才发保底（防开局退出刷金币）
    recordBonus: 100,          // 单局刷新历史最高分
    revivePrice: 200,          // 失败「后悔一步」
    reviveLimitPerGame: 1,
  };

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
    lastDailyDate: '',   // 'YYYY-MM-DD'
    dailyStreak: 0,      // 连签序号（0 = 第一天）
  };

  function localDateStr(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s.wallet === 'number') state.wallet = s.wallet;
      if (typeof s.totalEarned === 'number') state.totalEarned = s.totalEarned;
      if (Array.isArray(s.ownedSkins) && s.ownedSkins.includes('a')) state.ownedSkins = s.ownedSkins;
      if (typeof s.activeSkin === 'string' && state.ownedSkins.includes(s.activeSkin)) state.activeSkin = s.activeSkin;
      if (typeof s.lastDailyDate === 'string') state.lastDailyDate = s.lastDailyDate;
      if (typeof s.dailyStreak === 'number') state.dailyStreak = s.dailyStreak;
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

  /** 每日签到：每天首次领取返回 {amount, day}，当天重复领取返回 null */
  function claimDaily(dateStr) {
    const today = dateStr || localDateStr();
    if (state.lastDailyDate === today) return null;
    if (state.lastDailyDate) {
      const prev = new Date(state.lastDailyDate + 'T00:00:00');
      const cur = new Date(today + 'T00:00:00');
      const gap = Math.round((cur - prev) / 86400000);
      state.dailyStreak = gap === 1 ? state.dailyStreak + 1 : 0;   // 断签回第一天
    }
    const day = state.dailyStreak % REWARDS.dailyCycle.length;
    const amount = REWARDS.dailyCycle[day];
    state.lastDailyDate = today;
    save();
    earn(amount, 'daily');
    return { amount, day: day + 1 };
  }

  /** 对局结算：完成一盘保底 + 刷新纪录奖；返回 {total, breakdown} */
  function claimGameFinish({ moves, score, isRecord }) {
    const breakdown = [];
    if ((moves | 0) >= REWARDS.perGameMinMoves) breakdown.push({ reason: 'game-finish', amount: REWARDS.perGame });
    if (isRecord) breakdown.push({ reason: 'record', amount: REWARDS.recordBonus });
    let total = 0;
    for (const b of breakdown) { total += b.amount; earn(b.amount, b.reason); }
    return { total, breakdown };
  }

  load();

  window.Coins = {
    STORAGE_KEY,
    SKINS,
    REWARDS,
    get state() { return state; },
    ladderCoins,
    earn,
    spend,
    owns,
    buySkin,
    setSkin,
    applySkin,
    claimDaily,
    claimGameFinish,
    /** 测试/调试钩子（verify 用；正常游玩不得调用） */
    debugGrant(amount) { state.wallet += amount; state.totalEarned += amount; save(); return state.wallet; },
  };
})();
