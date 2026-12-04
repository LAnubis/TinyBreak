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
    levelReplayPrice: 50,      // 重打已通关的关卡（刷星）
    levelResetPrice: 2000,     // 重置全部关卡进度（> 全部首通奖励 1440，防刷）
  };

  /** 每日挑战分数档（当日首局结算一次） */
  const DAILY_TIERS = [
    { score: 3000, coins: 150 },
    { score: 1500, coins: 100 },
    { score: 600, coins: 60 },
    { score: 0, coins: 20 },
  ];
  /** 关卡首通奖励（按星数） */
  const LEVEL_REWARDS = [0, 50, 80, 120];   // stars 0..3

  /** 成就表：达成即自动入账并提示。game: '2048' = 游戏专属；'global' = 全局（跨游戏） */
  const ACHIEVEMENTS = [
    { id: 'tile-256', name: '初登 256', desc: '任意一盘合成 256', coins: 50, game: '2048', done: (s) => s.maxTile >= 256 },
    { id: 'tile-512', name: '登顶 512', desc: '任意一盘合成 512', coins: 100, game: '2048', done: (s) => s.maxTile >= 512 },
    { id: 'tile-1024', name: '千分王者', desc: '任意一盘合成 1024', coins: 200, game: '2048', done: (s) => s.maxTile >= 1024 },
    { id: 'tile-2048', name: '传说 2048', desc: '任意一盘合成 2048', coins: 500, game: '2048', done: (s) => s.maxTile >= 2048 },
    { id: 'score-3000', name: '三千分', desc: '单局达到 3000 分', coins: 100, game: '2048', done: (s) => s.bestScore >= 3000 },
    { id: 'score-10000', name: '万分选手', desc: '单局达到 10000 分', coins: 300, game: '2048', done: (s) => s.bestScore >= 10000 },
    { id: 'level-6', name: '关卡过半', desc: '通过第 6 关', coins: 150, game: '2048', done: (s) => s.levelsCleared >= 6 },
    { id: 'level-12', name: '关卡全通', desc: '通过全部 12 关', coins: 500, game: '2048', done: (s) => s.levelsCleared >= 12 },
    { id: 'daily-3', name: '三日之约', desc: '累计完成 3 次每日挑战', coins: 100, game: '2048', done: (s) => s.dailyPlayed >= 3 },
    { id: 'games-10', name: '初见门径', desc: '累计完成 10 盘游戏', coins: 50, game: 'global', done: (s) => s.games >= 10 },
    { id: 'games-100', name: '百盘老手', desc: '累计完成 100 盘游戏', coins: 500, game: 'global', done: (s) => s.games >= 100 },
    { id: 'skin-2', name: '换新装', desc: '解锁 2 款皮肤', coins: 50, game: 'global', done: (s) => s.skinsOwned >= 2 },
    { id: 'sign-7', name: '七日之约', desc: '累计签到 7 天', coins: 150, game: 'global', done: (s) => s.dailyClaims >= 7 },
    { id: 'wealth-5000', name: '小有积蓄', desc: '累计获得 5000 金币', coins: 200, game: 'global', done: (s) => s.totalEarned >= 5000 },
  ];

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
    stats: { games: 0, maxTile: 0, bestScore: 0, levelsCleared: 0, dailyPlayed: 0, dailyClaims: 0, skinsOwned: 1 },
    unlocked: [],                 // 已解锁成就 id
    levels: {},                   // { [levelIndex]: stars }
    levelProgress: 0,             // 关卡线性进度：下一关索引（不可跳关）
    dailyChallenge: {},           // { [date]: { score, coins } }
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
      if (s.stats && typeof s.stats === 'object') Object.assign(state.stats, s.stats);
      if (Array.isArray(s.unlocked)) state.unlocked = s.unlocked;
      if (s.levels && typeof s.levels === 'object') state.levels = s.levels;
      if (typeof s.levelProgress === 'number') state.levelProgress = s.levelProgress;
      if (s.dailyChallenge && typeof s.dailyChallenge === 'object') state.dailyChallenge = s.dailyChallenge;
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
    state.stats.dailyClaims += 1;
    save();
    earn(amount, 'daily');
    checkAchievements();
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

  /** 对局终局入账统计（成就判定的数据源） */
  function recordGameEnd({ maxTile = 0, score = 0 } = {}) {
    state.stats.games += 1;
    if (maxTile > state.stats.maxTile) state.stats.maxTile = maxTile;
    if (score > state.stats.bestScore) state.stats.bestScore = score;
    save();
    return checkAchievements();
  }

  /** 成就检查：返回本次新解锁列表 [{id, name, coins}] */
  function checkAchievements() {
    const view = { ...state.stats, skinsOwned: state.ownedSkins.length, totalEarned: state.totalEarned };
    const unlockedNow = [];
    for (const a of ACHIEVEMENTS) {
      if (!state.unlocked.includes(a.id) && a.done(view)) {
        state.unlocked.push(a.id);
        earn(a.coins, 'achievement:' + a.id);
        unlockedNow.push({ id: a.id, name: a.name, coins: a.coins });
      }
    }
    if (unlockedNow.length) save();
    return unlockedNow;
  }

  /** 关卡首通：按星数一次性奖励（补差额只发一次）；通关推进线性进度 */
  function claimLevelClear(levelIndex, stars) {
    const prev = state.levels[levelIndex] | 0;
    if (stars <= prev) {
      if (levelIndex >= state.levelProgress) state.levelProgress = levelIndex + 1;
      save();
      return { total: 0, stars: prev };
    }
    const total = LEVEL_REWARDS[stars] - LEVEL_REWARDS[prev];  // 补星差额，只补一次
    state.levels[levelIndex] = stars;
    if (levelIndex >= state.levelProgress) state.levelProgress = levelIndex + 1;
    state.stats.levelsCleared = Object.keys(state.levels).length;
    save();
    if (total > 0) earn(total, 'level:' + levelIndex);
    return { total, stars };
  }

  /** 重打已通关的关卡：扣费门槛（奖励仍按星级差额，无刷） */
  function payLevelReplay() {
    return spend(REWARDS.levelReplayPrice, 'level-replay');
  }

  /** 重置全部关卡进度：清星与进度（扣费 > 全部首通奖励总额，无刷） */
  function resetLevels() {
    if (!spend(REWARDS.levelResetPrice, 'level-reset')) return false;
    state.levels = {};
    state.levelProgress = 0;
    state.stats.levelsCleared = 0;
    save();
    return true;
  }

  /** 每日挑战：当日首局按分数档结算一次；返回 {coins, tier}（已结算为 0） */
  function claimDailyChallenge(score, dateStr) {
    const today = dateStr || localDateStr();
    if (state.dailyChallenge[today]) return { coins: 0, tier: null, already: true };
    const tier = DAILY_TIERS.find((t) => score >= t.score);
    state.dailyChallenge[today] = { score, coins: tier.coins };
    state.stats.dailyPlayed += 1;
    save();
    earn(tier.coins, 'daily-challenge');
    checkAchievements();
    return { coins: tier.coins, tier: tier.score, already: false };
  }

  load();

  window.Coins = {
    STORAGE_KEY,
    SKINS,
    REWARDS,
    ACHIEVEMENTS,
    DAILY_TIERS,
    LEVEL_REWARDS,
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
    recordGameEnd,
    checkAchievements,
    claimLevelClear,
    payLevelReplay,
    resetLevels,
    claimDailyChallenge,
    /** 测试/调试钩子（verify 用；正常游玩不得调用） */
    debugGrant(amount) { state.wallet += amount; state.totalEarned += amount; save(); return state.wallet; },
  };
})();
