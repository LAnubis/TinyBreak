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
    undoPrice: 50,             // 经典模式撤销一步（重开免费；闯关模式撤销免费）
  };

  /** 每日挑战分数档（当日首局结算一次） */
  const DAILY_TIERS = [
    { score: 3000, coins: 150 },
    { score: 1500, coins: 100 },
    { score: 600, coins: 60 },
    { score: 0, coins: 20 },
  ];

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
    { id: 'tile-4096', name: '4096 传说', desc: '任意一盘合成 4096', coins: 300, game: '2048', done: (s) => s.maxTile >= 4096 },
    { id: 'games-10', name: '初见门径', desc: '累计完成 10 盘游戏', coins: 50, game: 'global', done: (s) => s.games >= 10 },
    { id: 'games-100', name: '百盘老手', desc: '累计完成 100 盘游戏', coins: 500, game: 'global', done: (s) => s.games >= 100 },
    { id: 'skin-2', name: '换新装', desc: '解锁 3 款皮肤', coins: 50, game: 'global', done: (s) => s.skinsOwned >= 3 },
    { id: 'sign-7', name: '七日之约', desc: '累计签到 7 天', coins: 150, game: 'global', done: (s) => s.dailyClaims >= 7 },
    { id: 'wealth-5000', name: '小有积蓄', desc: '累计获得 5000 金币', coins: 200, game: 'global', done: (s) => s.totalEarned >= 5000 },
    /* ── 数字华容道（huarong）── 首通金币即成就奖励（30/80/200） */
    { id: 'hr-33', name: '初窥门径', desc: '数字华容道通关 3×3', coins: 30, game: 'huarong', done: (s) => (s.huarong?.cleared3 ?? 0) > 0 },
    { id: 'hr-44', name: '经典通关', desc: '数字华容道通关 4×4', coins: 80, game: 'huarong', done: (s) => (s.huarong?.cleared4 ?? 0) > 0 },
    { id: 'hr-55', name: '高手过招', desc: '数字华容道通关 5×5', coins: 200, game: 'huarong', done: (s) => (s.huarong?.cleared5 ?? 0) > 0 },
    { id: 'hr-fast4', name: '百步穿杨', desc: '4×4 在 100 步内通关', coins: 100, game: 'huarong', done: (s) => (s.huarong?.best4Steps ?? 999) <= 100 },
    { id: 'hr-noundo', name: '一气呵成', desc: '4×4 无撤销通关', coins: 150, game: 'huarong', done: (s) => (s.huarong?.noUndoClears ?? 0) > 0 },
    { id: 'hr-10', name: '十全十美', desc: '数字华容道累计通关 10 盘', coins: 100, game: 'huarong', done: (s) => (s.huarong?.clears ?? 0) >= 10 },
    /* ── 数独（sudoku）── 首通金币即成就奖励（30/60/120/250） */
    { id: 'sd-easy', name: '数独入门', desc: '完成一盘简单数独', coins: 30, game: 'sudoku', done: (s) => (s.sudoku?.clearedEasy ?? 0) > 0 },
    { id: 'sd-medium', name: '渐入佳境', desc: '完成一盘中等数独', coins: 60, game: 'sudoku', done: (s) => (s.sudoku?.clearedMedium ?? 0) > 0 },
    { id: 'sd-hard', name: '逻辑硬仗', desc: '完成一盘困难数独', coins: 120, game: 'sudoku', done: (s) => (s.sudoku?.clearedHard ?? 0) > 0 },
    { id: 'sd-expert', name: '数独大师', desc: '完成一盘专家数独', coins: 250, game: 'sudoku', done: (s) => (s.sudoku?.clearedExpert ?? 0) > 0 },
    { id: 'sd-fast', name: '争分夺秒', desc: '困难及以上 15 分钟内完成', coins: 150, game: 'sudoku', done: (s) => (s.sudoku?.fastHard ?? 0) > 0 },
    { id: 'sd-10', name: '十盘常客', desc: '累计完成 10 盘数独', coins: 100, game: 'sudoku', done: (s) => (s.sudoku?.clears ?? 0) >= 10 },
    { id: 'gm-first', name: '旗开得胜', desc: '首次战胜 AI', coins: 50, game: 'gomoku', done: (s) => (s.gomoku?.wins ?? 0) > 0 },
    { id: 'gm-win5', name: '五子连营', desc: '累计战胜 AI 5 局', coins: 100, game: 'gomoku', done: (s) => (s.gomoku?.wins ?? 0) >= 5 },
    { id: 'gm-beathard', name: '登峰造极', desc: '击败高级 AI', coins: 150, game: 'gomoku', done: (s) => (s.gomoku?.beatHard ?? 0) > 0 },
    { id: 'gm-streak3', name: '势如破竹', desc: '达成三连胜', coins: 150, game: 'gomoku', done: (s) => (s.gomoku?.bestWinStreak ?? 0) >= 3 },
    { id: 'gm-pvp', name: '以棋会友', desc: '完成一局双人对战', coins: 80, game: 'gomoku', done: (s) => (s.gomoku?.pvpGames ?? 0) > 0 },
    { id: 'gm-fast', name: '速战速决', desc: '30 手内战胜 AI', coins: 120, game: 'gomoku', done: (s) => (s.gomoku?.fastWins ?? 0) > 0 },
    { id: 'gm-skill1', name: '技能初体验', desc: '技能对战中使用一次技能', coins: 50, game: 'gomoku', done: (s) => (s.gomoku?.skillUses ?? 0) >= 1 },
    { id: 'gm-skillwin', name: '技高一筹', desc: '赢得一局技能对战', coins: 80, game: 'gomoku', done: (s) => (s.gomoku?.winsSkill ?? 0) >= 1 },
    { id: 'gm-blast', name: '爆破专家', desc: '使用力拔山兮', coins: 60, game: 'gomoku', done: (s) => (s.gomoku?.blastUses ?? 0) >= 1 },
    { id: 'gm-skill3', name: '技能大师', desc: '赢得 3 局技能对战', coins: 150, game: 'gomoku', done: (s) => (s.gomoku?.winsSkill ?? 0) >= 3 },
    { id: 'mg-first', name: '初出茅庐', desc: '通过合成小厨房第 1 关', coins: 30, game: 'merge', done: (s) => (s.merge?.clears ?? 0) >= 1 },
    { id: 'mg-5', name: '小试牛刀', desc: '完成 5 个订单', coins: 80, game: 'merge', done: (s) => (s.merge?.clears ?? 0) >= 5 },
    { id: 'mg-12', name: '厨神之路', desc: '完成全部 12 个订单', coins: 200, game: 'merge', done: (s) => (s.merge?.clears ?? 0) >= 12 },
    { id: 'mg-tier', name: '巅峰料理', desc: '合成出 6 级蛋糕', coins: 120, game: 'merge', done: (s) => (s.merge?.bestTier ?? 0) >= 6 },
    { id: 'mg-merge100', name: '合成达人', desc: '累计合成 100 次', coins: 100, game: 'merge', done: (s) => (s.merge?.merged ?? 0) >= 100 },
    { id: 'mg-eco', name: '精打细算', desc: '省料 30% 通关一次', coins: 90, game: 'merge', done: (s) => (s.merge?.goodClears ?? 0) >= 1 },
    { id: 'lk-easy', name: '初窥门径', desc: '完成一盘简单连连看', coins: 30, game: 'llk', done: (s) => (s.llk?.clearedEasy ?? 0) > 0 },
    { id: 'lk-medium', name: '渐入佳境', desc: '完成一盘中等连连看', coins: 60, game: 'llk', done: (s) => (s.llk?.clearedMedium ?? 0) > 0 },
    { id: 'lk-hard', name: '眼疾手快', desc: '完成一盘困难连连看', coins: 120, game: 'llk', done: (s) => (s.llk?.clearedHard ?? 0) > 0 },
    { id: 'lk-expert', name: '火眼金睛', desc: '完成一盘专家连连看', coins: 250, game: 'llk', done: (s) => (s.llk?.clearedExpert ?? 0) > 0 },
    { id: 'lk-fast', name: '一目十行', desc: '2 分钟内完成一盘', coins: 100, game: 'llk', done: (s) => (s.llk?.fastClears ?? 0) > 0 },
    { id: 'lk-10', name: '消除常客', desc: '累计完成 10 盘连连看', coins: 100, game: 'llk', done: (s) => (s.llk?.clears ?? 0) >= 10 },
    { id: 'tm-line', name: '初露锋芒', desc: '消除第一行', coins: 30, game: 'tetris', done: (s) => (s.tetris?.totalLines ?? 0) > 0 },
    { id: 'tm-100', name: '百行铁臂', desc: '累计消除 100 行', coins: 100, game: 'tetris', done: (s) => (s.tetris?.totalLines ?? 0) >= 100 },
    { id: 'tm-tetris', name: '完美四连', desc: '单次消除 4 行', coins: 120, game: 'tetris', done: (s) => (s.tetris?.tetrisCount ?? 0) > 0 },
    { id: 'tm-tetris5', name: '四连老手', desc: '累计 5 次四行消除', coins: 150, game: 'tetris', done: (s) => (s.tetris?.tetrisCount ?? 0) >= 5 },
    { id: 'tm-level5', name: '节节高升', desc: '单局达到 5 级', coins: 120, game: 'tetris', done: (s) => (s.tetris?.maxLevel ?? 0) >= 5 },
    { id: 'tm-score', name: '万分选手', desc: '单局达到 10,000 分', coins: 150, game: 'tetris', done: (s) => (s.tetris?.bestScore ?? 0) >= 10000 },
  ];

  /** 皮肤注册表：加新皮肤 = 这里加一项 + app.css 加一段主题 */
  const SKINS = [
    { id: 'a', name: '暗色质感', desc: 'Midnight Neon · 经典暗色', price: 0 },
    { id: 'b', name: '明亮糖果', desc: 'Candy Pop · 轻快全年龄', price: 2000 },
    { id: 'c', name: '玻璃拟态', desc: 'Glass Aurora · 默认主题', price: 0 },
    { id: 'd', name: '水墨丹青', desc: 'Ink Wash · 宣纸墨韵', price: 2500 },
    { id: 'e', name: '赛博霓虹', desc: 'Cyber Neon · 暗夜紫电', price: 3500 },
    { id: 'f', name: '森林晨雾', desc: 'Forest Mist · 青葱自然', price: 4500 },
    { id: 'g', name: '奶油慕斯', desc: 'Cream Mousse · 暖奶油淡彩', price: 5000 },
    { id: 'h', name: '樱花奶昔', desc: 'Sakura Milkshake · 樱花淡粉', price: 5500 },
    { id: 'i', name: '天空汽水', desc: 'Sky Soda · 晴空淡蓝', price: 6000 },
    // 后续皮肤在此追加
  ];

  /** ★ 测试期开关：true = 全部皮肤免购买解锁（当前 debug 测试）。
   *  正式版打包前必须改为 false（金币兑换生效）。 */
  let testUnlockAllSkins = true;
  function setTestUnlock(v) { testUnlockAllSkins = !!v; }
  function isTestUnlock() { return testUnlockAllSkins; }

  const state = {
    wallet: 0,
    totalEarned: 0,
    activeSkin: 'c',               // 默认皮肤：玻璃拟态
    ownedSkins: ['a', 'c'],        // A/C 双免费（C 为默认）
    lastDailyDate: '',   // 'YYYY-MM-DD'
    dailyStreak: 0,      // 连签序号（0 = 第一天）
    stats: { games: 0, maxTile: 0, bestScore: 0, levelsCleared: 0, dailyPlayed: 0, dailyClaims: 0, skinsOwned: 2 },
    unlocked: [],                 // 已解锁成就 id
    levels: {},                   // { [levelIndex]: stars }（2048 闯关）
    levelProgress: 0,             // 关卡线性进度：下一关索引（不可跳关）
    gameLevels: {},               // 每游戏闯关进度：{ [gameId]: { progress, cleared:{idx:1} } }
    lastGame: null,               // 最近在玩（首页"继续"卡）
    lastSeenAt: 0,                // 离线回归礼判定
    dailyChallenge: {},           // { [date]: { score, coins } }
  };

  function localDateStr(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function load() {
    try {
      const raw = window.TBStorage.get(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s.wallet === 'number') state.wallet = s.wallet;
      if (typeof s.totalEarned === 'number') state.totalEarned = s.totalEarned;
      if (Array.isArray(s.ownedSkins) && s.ownedSkins.includes('a')) state.ownedSkins = s.ownedSkins;
      if (typeof s.activeSkin === 'string' && state.ownedSkins.includes(s.activeSkin)) state.activeSkin = s.activeSkin;
      // 旧默认 A 视为未显式选择 → 迁移到新默认 C 玻璃拟态
      if (state.activeSkin === 'a' && !(s.activeSkin === 'a' && Array.isArray(s.ownedSkins) && s.ownedSkins.length > 2)) state.activeSkin = 'c';
      if (Array.isArray(s.ownedSkins) && s.ownedSkins.length) state.ownedSkins = Array.from(new Set([...s.ownedSkins, 'a', 'c']));
      if (typeof s.lastDailyDate === 'string') state.lastDailyDate = s.lastDailyDate;
      if (typeof s.dailyStreak === 'number') state.dailyStreak = s.dailyStreak;
      if (s.stats && typeof s.stats === 'object') Object.assign(state.stats, s.stats);
      if (Array.isArray(s.unlocked)) state.unlocked = s.unlocked;
      if (s.levels && typeof s.levels === 'object') state.levels = s.levels;
      if (typeof s.levelProgress === 'number') state.levelProgress = s.levelProgress;
      if (s.gameLevels && typeof s.gameLevels === 'object') state.gameLevels = s.gameLevels;
      if (typeof s.lastGame === 'string') state.lastGame = s.lastGame;
      if (s.dailyChallenge && typeof s.dailyChallenge === 'object') state.dailyChallenge = s.dailyChallenge;
    } catch (e) { /* 存档损坏时用默认值 */ }
  }
  function save() {
    try { window.TBStorage.set(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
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

  function owns(skinId) { return testUnlockAllSkins || state.ownedSkins.includes(skinId); }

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

  /** 各游戏统计容器（成就判定数据源）：gameStats('huarong') 直接改，改完 commitStats() */
  function gameStats(gameId) {
    if (!state.stats[gameId] || typeof state.stats[gameId] !== 'object') state.stats[gameId] = {};
    return state.stats[gameId];
  }
  function commitStats() {
    save();
    return checkAchievements();
  }

  /** 关卡首通：固定奖励（越难越多，金额见 LEVELS[].coins）；只在首次通关发放，重打/补星不发 */
  /** 离线回归礼：离开 ≥4 小时回来领金币（第 48 轮留存机制） */
  function claimReturnBonus() {
    const now = Date.now();
    const last = state.lastSeenAt | 0;
    state.lastSeenAt = now;
    save();
    if (last && now - last >= 4 * 3600 * 1000) {
      const amount = 50;
      earn(amount, 'return');
      checkAchievements();
      return { amount };
    }
    return null;
  }

  /** 记录最近在玩（首页"继续"卡） */
  function markLastGame(gameId) {
    state.lastGame = gameId;
    save();
  }

  /** 每游戏闯关进度容器（连连看/俄罗斯方块等）：gameLevels('llk') 直接读 */
  function gameLevels(gameId) {
    if (!state.gameLevels[gameId]) state.gameLevels[gameId] = { progress: 0, cleared: {} };
    return state.gameLevels[gameId];
  }

  /** 闯关首通结算：首次通关发 coins（线性推进，不可跳关） */
  function claimGameLevel(gameId, levelIndex, coins) {
    const gl = gameLevels(gameId);
    const first = !gl.cleared[levelIndex];
    if (first) {
      gl.cleared[levelIndex] = 1;
      if (levelIndex >= gl.progress) gl.progress = levelIndex + 1;
      save();
      if (coins > 0) earn(coins, 'game-level');
      checkAchievements();
    }
    return { first, coins: first ? coins : 0, progress: gl.progress };
  }

  /** 闯关进度重置（重新开始：成就/金币/首通记录不回退） */
  function resetGameLevel(gameId) {
    const gl = gameLevels(gameId);
    gl.progress = 0;
    save();
  }

  function claimLevelClear(levelIndex, stars, coins) {
    const prev = state.levels[levelIndex] | 0;
    const firstClear = prev === 0;
    if (stars > prev) state.levels[levelIndex] = stars;
    if (levelIndex >= state.levelProgress) state.levelProgress = levelIndex + 1;
    state.stats.levelsCleared = Object.keys(state.levels).length;
    save();
    const total = firstClear ? (coins | 0) : 0;
    if (total > 0) earn(total, 'level:' + levelIndex);
    return { total, stars: state.levels[levelIndex] };
  }

  /** 重打已通关的关卡：已下线（第 12 轮），保留函数位以免存档字段漂移 */
  function payLevelReplay() { return false; }
  /** 重置全部关卡进度：已下线（第 12 轮） */
  function resetLevels() { return false; }
  /** 闯关「重新开始」：进度回第 1 关；星记录与首通奖励保留（防重开刷奖励） */
  function restartLevelProgress() {
    state.levelProgress = 0;
    save();
    return true;
  }

  /** 每日挑战：模式已下线（第 12 轮），保留函数位 */
  function claimDailyChallenge() { return { coins: 0, tier: null, already: true }; }

  window.Coins = {
    /** 引导初始化：从数据库载入存档（须在 TBStorage.init 之后调用） */
    init() { load(); applySkin(); },
    STORAGE_KEY,
    SKINS,
    REWARDS,
    ACHIEVEMENTS,
    DAILY_TIERS,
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
    setTestUnlock,
    isTestUnlock,
    recordGameEnd,
    checkAchievements,
    gameStats,
    commitStats,
    claimLevelClear,
    gameLevels,
    claimGameLevel,
    resetGameLevel,
    markLastGame,
    claimReturnBonus,
    payLevelReplay,
    resetLevels,
    restartLevelProgress,
    claimDailyChallenge,
    /** 测试/调试钩子（verify 用；正常游玩不得调用） */
    debugGrant(amount) { state.wallet += amount; state.totalEarned += amount; save(); return state.wallet; },
  };
})();
