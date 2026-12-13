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

  /** 档位金币表（第 54 轮缩放：个位数级；最高 50 封顶） */
  const LADDER = { 128: 1, 256: 2, 512: 4, 1024: 8, 2048: 20, 4096: 50 };
  function ladderCoins(value) {
    if (value < 128) return 0;
    if (LADDER[value]) return LADDER[value];
    return LADDER[4096];   // 4096 以上封顶 50
  }

  /** 收益与消耗参数（第 54 轮缩放：收入个位数、支出小两位数；调参只改这里） */
  const REWARDS = {
    dailyCycle: [1, 2, 3, 4, 5, 6, 7], // 每日签到 7 天循环；断签回第一天
    perGame: 2,                // 完成一盘保底
    perGameMinMoves: 10,       // 有效移动 ≥10 才发保底（防开局退出刷金币）
    recordBonus: 5,            // 单局刷新历史最高
    revivePrice: 20,           // 失败「后悔一步」
    reviveLimitPerGame: 1,
    undoPrice: 5,              // 撤销一步（重开免费；闯关撤销免费）
    returnBonus: 3,            // 离线回归礼（离开 ≥4 小时）
  };

  /** 每日挑战分数档（预留未启用） */
  const DAILY_TIERS = [
    { score: 3000, coins: 10 },
    { score: 1500, coins: 6 },
    { score: 600, coins: 3 },
    { score: 0, coins: 1 },
  ];

  /** 成就表：达成入"未领取"；金币由玩家在成就页手动领取（第 54 轮）。
   *  game: '2048' 等 = 游戏专属；'global' = 全局（跨游戏） */
  const ACHIEVEMENTS = [
    /* 全局（成就页置顶） */
    { id: 'games-10', name: '初见门径', desc: '累计完成 10 盘游戏', coins: 2, game: 'global', done: (s) => s.games >= 10, progress: (s) => ({ cur: Math.min(s.games | 0, 10), total: 10 }) },
    { id: 'games-100', name: '百盘老手', desc: '累计完成 100 盘游戏', coins: 15, game: 'global', done: (s) => s.games >= 100, progress: (s) => ({ cur: Math.min(s.games | 0, 100), total: 100 }) },
    { id: 'skin-2', name: '换新装', desc: '在免费皮肤之外再解锁 1 款', coins: 3, game: 'global', done: (s) => s.skinsOwned > FREE_SKINS.length, progress: (s) => ({ cur: Number(s.skinsOwned > FREE_SKINS.length), total: 1 }) },
    { id: 'sign-7', name: '七日之约', desc: '累计签到 7 天', coins: 5, game: 'global', done: (s) => s.dailyClaims >= 7, progress: (s) => ({ cur: Math.min(s.dailyClaims | 0, 7), total: 7 }) },
    { id: 'sign-30', name: '月度之约', desc: '累计签到 30 天', coins: 30, game: 'global', done: (s) => s.dailyClaims >= 30, progress: (s) => ({ cur: Math.min(s.dailyClaims | 0, 30), total: 30 }) },
    { id: 'wealth-5000', name: '小有积蓄', desc: '累计获得 1000 金币', coins: 10, game: 'global', done: (s) => s.totalEarned >= 1000 },
    /* 2048 */
    { id: 'tile-256', name: '初登 256', desc: '任意一盘合成 256', coins: 2, game: '2048', done: (s) => s.maxTile >= 256 },
    { id: 'tile-512', name: '登顶 512', desc: '任意一盘合成 512', coins: 4, game: '2048', done: (s) => s.maxTile >= 512 },
    { id: 'tile-1024', name: '千分王者', desc: '任意一盘合成 1024', coins: 8, game: '2048', done: (s) => s.maxTile >= 1024 },
    { id: 'tile-2048', name: '传说 2048', desc: '任意一盘合成 2048', coins: 20, game: '2048', done: (s) => s.maxTile >= 2048 },
    { id: 'tile-4096', name: '4096 传说', desc: '任意一盘合成 4096', coins: 15, game: '2048', done: (s) => s.maxTile >= 4096 },
    { id: 'score-3000', name: '三千分', desc: '单局达到 3000 分', coins: 3, game: '2048', done: (s) => s.bestScore >= 3000 },
    { id: 'score-10000', name: '万分选手', desc: '单局达到 10000 分', coins: 10, game: '2048', done: (s) => s.bestScore >= 10000 },
    { id: 'level-6', name: '关卡过半', desc: '通过第 6 关', coins: 5, game: '2048', done: (s) => s.levelsCleared >= 6 },
    { id: 'level-12', name: '关卡全通', desc: '通过全部 12 关', coins: 15, game: '2048', done: (s) => s.levelsCleared >= 12 },
    /* 数字华容道 */
    { id: 'hr-33', name: '初窥门径', desc: '通关 3×3', coins: 2, game: 'huarong', done: (s) => (s.huarong?.cleared3 ?? 0) > 0 },
    { id: 'hr-44', name: '经典通关', desc: '通关 4×4', coins: 4, game: 'huarong', done: (s) => (s.huarong?.cleared4 ?? 0) > 0 },
    { id: 'hr-55', name: '高手过招', desc: '通关 5×5', coins: 10, game: 'huarong', done: (s) => (s.huarong?.cleared5 ?? 0) > 0 },
    { id: 'hr-fast4', name: '百步穿杨', desc: '4×4 在 100 步内通关', coins: 5, game: 'huarong', done: (s) => (s.huarong?.best4Steps ?? 999) <= 100 },
    { id: 'hr-noundo', name: '一气呵成', desc: '4×4 无撤销通关', coins: 6, game: 'huarong', done: (s) => (s.huarong?.noUndoClears ?? 0) > 0 },
    { id: 'hr-10', name: '十全十美', desc: '累计通关 10 盘', coins: 5, game: 'huarong', done: (s) => (s.huarong?.clears ?? 0) >= 10 },
    /* 数独 */
    { id: 'sd-easy', name: '数独入门', desc: '完成一盘简单数独', coins: 2, game: 'sudoku', done: (s) => (s.sudoku?.clearedEasy ?? 0) > 0 },
    { id: 'sd-medium', name: '渐入佳境', desc: '完成一盘中等数独', coins: 4, game: 'sudoku', done: (s) => (s.sudoku?.clearedMedium ?? 0) > 0 },
    { id: 'sd-hard', name: '逻辑硬仗', desc: '完成一盘困难数独', coins: 8, game: 'sudoku', done: (s) => (s.sudoku?.clearedHard ?? 0) > 0 },
    { id: 'sd-expert', name: '数独大师', desc: '完成一盘专家数独', coins: 15, game: 'sudoku', done: (s) => (s.sudoku?.clearedExpert ?? 0) > 0 },
    { id: 'sd-fast', name: '争分夺秒', desc: '困难及以上 15 分钟内完成', coins: 6, game: 'sudoku', done: (s) => (s.sudoku?.fastHard ?? 0) > 0 },
    { id: 'sd-10', name: '十盘常客', desc: '累计完成 10 盘数独', coins: 5, game: 'sudoku', done: (s) => (s.sudoku?.clears ?? 0) >= 10 },
    /* 学好数学（2026-12-09 新游：限时闯关 + 十类题型训练） */
    { id: 'ms-5', name: '初出茅庐', desc: '限时闯关单局到达第 5 关', coins: 2, game: 'math', done: (s) => (s.math?.bestLevel ?? 0) >= 5, progress: (s) => ({ cur: Math.min(s.math?.bestLevel ?? 0, 5), total: 5 }) },
    { id: 'ms-10', name: '十关快手', desc: '限时闯关单局到达第 10 关', coins: 4, game: 'math', done: (s) => (s.math?.bestLevel ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.math?.bestLevel ?? 0, 10), total: 10 }) },
    { id: 'ms-20', name: '二十关算手', desc: '限时闯关单局到达第 20 关', coins: 8, game: 'math', done: (s) => (s.math?.bestLevel ?? 0) >= 20, progress: (s) => ({ cur: Math.min(s.math?.bestLevel ?? 0, 20), total: 20 }) },
    { id: 'ms-score', name: '万分选手', desc: '学好数学单局得分达到 10,000', coins: 10, game: 'math', done: (s) => (s.math?.bestScore ?? 0) >= 10000 },
    { id: 'ms-100', name: '算式老手', desc: '闯关累计消除 100 组配对', coins: 5, game: 'math', done: (s) => (s.math?.matches ?? 0) >= 100, progress: (s) => ({ cur: Math.min(s.math?.matches ?? 0, 100), total: 100 }) },
    { id: 'ms-types', name: '二十项全能', desc: '二十类题型各完成一组', coins: 10, game: 'math', done: (s) => Object.keys(s.math?.typeSets ?? {}).length >= 20, progress: (s) => ({ cur: Math.min(Object.keys(s.math?.typeSets ?? {}).length, 20), total: 20 }) },
    { id: 'ms-perfect', name: '满分一组', desc: '任意题型一组 10 题全对', coins: 6, game: 'math', done: (s) => (s.math?.perfectSets ?? 0) >= 1 },
    { id: 'ms-streak30', name: '连对三十', desc: '任意无尽模式最长连对达到 30', coins: 6, game: 'math', done: (s) => (s.math?.endlessBestStreak ?? 0) >= 30, progress: (s) => ({ cur: Math.min(s.math?.endlessBestStreak ?? 0, 30), total: 30 }) },
    { id: 'ms-mixed100', name: '混合百题', desc: '混合无尽单局答对 100 题', coins: 8, game: 'math', done: (s) => (s.math?.endlessMixedMax ?? 0) >= 100, progress: (s) => ({ cur: Math.min(s.math?.endlessMixedMax ?? 0, 100), total: 100 }) },
    /* 道法背诵闯关（2026-12-10 新游：挖空递进 5 级 + 碎片收集 + Boss） */
    { id: 'df-frag10', name: '碎片初成', desc: '收集 10 枚知识碎片', coins: 3, game: 'daofa', done: (s) => (s.daofa?.clears ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.daofa?.clears ?? 0, 10), total: 10 }) },
    { id: 'df-frag46', name: '满盒大成', desc: '收齐七上全部 46 枚知识碎片', coins: 15, game: 'daofa', done: (s) => (s.daofa?.clears ?? 0) >= 46, progress: (s) => ({ cur: Math.min(s.daofa?.clears ?? 0, 46), total: 46 }) },
    { id: 'df-boss5', name: '初征 Boss', desc: '通关 5 课 Boss 抽考', coins: 5, game: 'daofa', done: (s) => (s.daofa?.bosses ?? 0) >= 5, progress: (s) => ({ cur: Math.min(s.daofa?.bosses ?? 0, 5), total: 5 }) },
    /* 五子棋 */
    { id: 'gm-first', name: '旗开得胜', desc: '首次战胜 AI', coins: 2, game: 'gomoku', done: (s) => (s.gomoku?.wins ?? 0) > 0 },
    { id: 'gm-win5', name: '五子连营', desc: '累计战胜 AI 5 局', coins: 5, game: 'gomoku', done: (s) => (s.gomoku?.wins ?? 0) >= 5 },
    { id: 'gm-beathard', name: '登峰造极', desc: '击败高级 AI', coins: 10, game: 'gomoku', done: (s) => (s.gomoku?.beatHard ?? 0) > 0 },
    { id: 'gm-streak3', name: '势如破竹', desc: '达成三连胜', coins: 8, game: 'gomoku', done: (s) => (s.gomoku?.bestWinStreak ?? 0) >= 3 },
    { id: 'gm-pvp', name: '以棋会友', desc: '完成一局双人对战', coins: 3, game: 'gomoku', done: (s) => (s.gomoku?.pvpGames ?? 0) > 0 },
    { id: 'gm-fast', name: '速战速决', desc: '30 手内战胜 AI', coins: 5, game: 'gomoku', done: (s) => (s.gomoku?.fastWins ?? 0) > 0 },
    { id: 'gm-skill1', name: '技能初体验', desc: '技能对战中使用一次技能', coins: 2, game: 'gomoku', done: (s) => (s.gomoku?.skillUses ?? 0) >= 1 },
    { id: 'gm-skillwin', name: '技高一筹', desc: '赢得一局技能对战', coins: 3, game: 'gomoku', done: (s) => (s.gomoku?.winsSkill ?? 0) >= 1 },
    { id: 'gm-blast', name: '爆破专家', desc: '使用力拔山兮', coins: 2, game: 'gomoku', done: (s) => (s.gomoku?.blastUses ?? 0) >= 1 },
    { id: 'gm-skill3', name: '技能大师', desc: '赢得 3 局技能对战', coins: 8, game: 'gomoku', done: (s) => (s.gomoku?.winsSkill ?? 0) >= 3 },
    /* 连连看（2026-12-09 下架移除，成就随游戏一并退役） */
    /* 俄罗斯方块 */
    { id: 'tm-line', name: '初露锋芒', desc: '消除第一行', coins: 2, game: 'tetris', done: (s) => (s.tetris?.totalLines ?? 0) > 0 },
    { id: 'tm-100', name: '百行铁臂', desc: '累计消除 100 行', coins: 5, game: 'tetris', done: (s) => (s.tetris?.totalLines ?? 0) >= 100 },
    { id: 'tm-tetris', name: '完美四连', desc: '单次消除 4 行', coins: 6, game: 'tetris', done: (s) => (s.tetris?.tetrisCount ?? 0) > 0 },
    { id: 'tm-tetris5', name: '四连老手', desc: '累计 5 次四行消除', coins: 8, game: 'tetris', done: (s) => (s.tetris?.tetrisCount ?? 0) >= 5 },
    { id: 'tm-level5', name: '节节高升', desc: '单局达到 5 级', coins: 5, game: 'tetris', done: (s) => (s.tetris?.maxLevel ?? 0) >= 5 },
    { id: 'tm-score', name: '万分选手', desc: '单局达到 10,000 分', coins: 10, game: 'tetris', done: (s) => (s.tetris?.bestScore ?? 0) >= 10000 },
    /* 俄罗斯方块新模式（2026-12-09 QA 整改 P1） */
    { id: 'tm-marathon', name: '马拉松通关', desc: '马拉松升到 15 级通关', coins: 12, game: 'tetris', done: (s) => (s.tetris?.marathonWin ?? 0) >= 1 },
    { id: 'tm-lv10', name: '十级方块手', desc: '马拉松达到 10 级', coins: 6, game: 'tetris', done: (s) => (s.tetris?.bestMarathonLevel ?? 0) >= 10 },
    { id: 'tm-timed5k', name: '限时五千分', desc: '限时挑战达到 5,000 分', coins: 6, game: 'tetris', done: (s) => (s.tetris?.bestTimed ?? 0) >= 5000 },
    /* 合成大西瓜（第 59 轮新增） */
    { id: 'sk-16', name: '初尝甜蜜', desc: '合成出柠檬（16 分果）', coins: 2, game: 'suika', done: (s) => (s.suika?.maxFruit ?? 0) >= 16 },
    { id: 'sk-128', name: '渐入佳境', desc: '合成出梨（128 分果）', coins: 4, game: 'suika', done: (s) => (s.suika?.maxFruit ?? 0) >= 128 },
    { id: 'sk-2048', name: '大西瓜', desc: '合成出西瓜（2048 分果）', coins: 10, game: 'suika', done: (s) => (s.suika?.maxFruit ?? 0) >= 2048 },
    { id: 'sk-10', name: '十盘果农', desc: '累计完成 10 盘合成大西瓜', coins: 5, game: 'suika', done: (s) => (s.suika?.games ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.suika?.games ?? 0, 10), total: 10 }) },
    { id: 'sk-coconut', name: '椰子熟了', desc: '合成出椰子（4096 分果）', coins: 6, game: 'suika', done: (s) => (s.suika?.maxFruit ?? 0) >= 4096 },
    { id: 'sk-king', name: '果王', desc: '合成出金西瓜（131072 分果）', coins: 12, game: 'suika', done: (s) => (s.suika?.maxFruit ?? 0) >= 131072 },
    /* 清泉分流（第 75 轮：倒水排序） */
    { id: 'ws-1', name: '初窥泉眼', desc: '通过清泉分流第 1 关', coins: 2, game: 'wsort', done: (s) => (s.wsort?.bestLevel ?? 0) >= 1 },
    { id: 'ws-20', name: '二十清泉', desc: '通过清泉分流第 20 关', coins: 4, game: 'wsort', done: (s) => (s.wsort?.bestLevel ?? 0) >= 20 },
    { id: 'ws-50', name: '泉涌成溪', desc: '通过清泉分流第 50 关', coins: 8, game: 'wsort', done: (s) => (s.wsort?.bestLevel ?? 0) >= 50 },
    { id: 'ws-100', name: '百关清流', desc: '通过清泉分流第 100 关', coins: 15, game: 'wsort', done: (s) => (s.wsort?.bestLevel ?? 0) >= 100 },
    { id: 'ws-fast', name: '快手泉师', desc: '清泉分流 2 分钟内过一关', coins: 4, game: 'wsort', done: (s) => (s.wsort?.fastClears ?? 0) >= 1 },
    { id: 'ws-10', name: '十盘泉客', desc: '累计完成 10 盘清泉分流', coins: 5, game: 'wsort', done: (s) => (s.wsort?.clears ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.wsort?.clears ?? 0, 10), total: 10 }) },
    /* 蓝天大战（第 97 轮：竖版飞行射击） */
    { id: 'af-first', name: '初上云霄', desc: '完成一局蓝天大战', coins: 2, game: 'airfight', done: (s) => (s.airfight?.clears ?? 0) >= 1 },
    { id: 'af-10k', name: '万分王牌', desc: '蓝天大战单局得分 10,000', coins: 4, game: 'airfight', done: (s) => (s.airfight?.bestScore ?? 0) >= 10000 },
    { id: 'af-30k', name: '三万分传说', desc: '蓝天大战单局得分 30,000', coins: 8, game: 'airfight', done: (s) => (s.airfight?.bestScore ?? 0) >= 30000 },
    { id: 'af-5star', name: '五星机师', desc: '累计 5 关三星通关', coins: 5, game: 'airfight', done: (s) => (s.airfight?.threeStars ?? 0) >= 5, progress: (s) => ({ cur: Math.min(s.airfight?.threeStars ?? 0, 5), total: 5 }) },
    { id: 'af-20lv', name: '二十关全通', desc: '通过蓝天大战全部 20 关', coins: 12, game: 'airfight', done: (s) => (s.airfight?.bestLevel ?? 0) >= 20 },
    { id: 'af-1m', name: '百万总分', desc: '蓝天大战累计得分 1,000,000', coins: 10, game: 'airfight', done: (s) => (s.airfight?.totalScore ?? 0) >= 1000000, progress: (s) => ({ cur: Math.min(((s.airfight?.totalScore ?? 0) / 100000) | 0, 10), total: 10 }) },
    /* 诗书闯关（第 113 轮 P0：2 章 20 关 / 25 诗卡） */
    { id: 'poem-first', name: '初入诗门', desc: '通关文言诗词大冒险第 1 关', coins: 2, game: 'poem', done: (s) => (s.poem?.clears ?? 0) >= 1 },
    { id: 'poem-chapter', name: '一章通关', desc: '通关任意一章（10 关）', coins: 4, game: 'poem', done: (s) => (s.poem?.chapters ?? 0) >= 1 },
    { id: 'poem-star3', name: '三星小诗人', desc: '累计 10 个三星关', coins: 10, game: 'poem', done: (s) => (s.poem?.star3Count ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.poem?.star3Count ?? 0, 10), total: 10 }) },
    { id: 'poem-feihua', name: '飞花令全中', desc: '飞花令 BOSS 3 轮全对', coins: 6, game: 'poem', done: (s) => (s.poem?.bossPerfect ?? 0) >= 1 },
    { id: 'poem-cards', name: '诗卡收藏家', desc: '解锁 15 张诗卡', coins: 8, game: 'poem', done: (s) => (s.poem?.cards ?? 0) >= 15, progress: (s) => ({ cur: Math.min(s.poem?.cards ?? 0, 15), total: 15 }) },
    { id: 'poem-100', name: '百题斩', desc: '累计答对 100 题', coins: 8, game: 'poem', done: (s) => (s.poem?.correct ?? 0) >= 100, progress: (s) => ({ cur: Math.min(s.poem?.correct ?? 0, 100), total: 100 }) },
    /* 单词秘境（第 133 轮：英语分类首作，四档×30 层竖版战斗背单词） */
    { id: 'wd-first', name: '初入秘境', desc: '通关单词秘境第 1 层', coins: 2, game: 'word', done: (s) => (s.word?.clears ?? 0) >= 1 },
    { id: 'wd-floor10', name: '十层探秘', desc: '到达第 10 层', coins: 4, game: 'word', done: (s) => (s.word?.bestFloor ?? 0) >= 10 },
    { id: 'wd-boss', name: '屠龙者', desc: '击败龙骷领主', coins: 6, game: 'word', done: (s) => (s.word?.bosses ?? 0) >= 1 },
    { id: 'wd-floor30', name: '登顶秘境', desc: '到达第 30 层', coins: 12, game: 'word', done: (s) => (s.word?.bestFloor ?? 0) >= 30 },
    { id: 'wd-100', name: '百题斩', desc: '累计答对 100 题', coins: 8, game: 'word', done: (s) => (s.word?.correct ?? 0) >= 100, progress: (s) => ({ cur: Math.min(s.word?.correct ?? 0, 100), total: 100 }) },
    { id: 'wd-card30', name: '初集卡册', desc: '集齐 30 张单词卡', coins: 5, game: 'word', done: (s) => (s.word?.cards ?? 0) >= 30, progress: (s) => ({ cur: Math.min(s.word?.cards ?? 0, 30), total: 30 }) },
    { id: 'wd-card100', name: '卡册小成', desc: '集齐 100 张单词卡', coins: 8, game: 'word', done: (s) => (s.word?.cards ?? 0) >= 100, progress: (s) => ({ cur: Math.min(s.word?.cards ?? 0, 100), total: 100 }) },
    { id: 'wd-card300', name: '卡册大成', desc: '集齐 300 张单词卡', coins: 15, game: 'word', done: (s) => (s.word?.cards ?? 0) >= 300, progress: (s) => ({ cur: Math.min(s.word?.cards ?? 0, 300), total: 300 }) },
    { id: 'wd-equipall', name: '装备收藏家', desc: '集齐全部 9 件装备', coins: 10, game: 'word', done: (s) => (s.word?.equips ?? 0) >= 9, progress: (s) => ({ cur: Math.min(s.word?.equips ?? 0, 9), total: 9 }) },
    { id: 'wd-chest10', name: '开箱能手', desc: '开启 10 个宝箱', coins: 5, game: 'word', done: (s) => (s.word?.chests ?? 0) >= 10, progress: (s) => ({ cur: Math.min(s.word?.chests ?? 0, 10), total: 10 }) },
    /* 收藏馆（第 107 轮；瓶中四景已随瓶身皮肤 2026-12-09 移除退役） */
    { id: 'collect-planes', name: '机库满员', desc: '集齐蓝天大战全部 9 款飞机皮肤', coins: 10, game: 'airfight', done: (s) => (s.airfight?.ownedSkins?.length ?? 1) >= 9, progress: (s) => ({ cur: Math.min(s.airfight?.ownedSkins?.length ?? 1, 9), total: 9 }) },
  ];

  /** 皮肤注册表：加新皮肤 = 这里加一项 + app.css 加一段主题
   *  第 54 轮：C/A/H 免费置顶；第 全局改版轮：P/J 补入免费五件套（免兑换、免使用键，点卡即换）；其余 ≤50 金币 */
  const SKINS = [
    { id: 'p', name: '纸艺文具铺', desc: '纸白底色 · 手帐质感', price: 0 },
    { id: 'j', name: '糖果玩具盒', desc: '亮色糖果 · 玩具积木', price: 0 },
    { id: 'k', name: '极光玻璃', desc: '深色玻璃 · 极光流光', price: 25 },
    { id: 'c', name: '玻璃拟态', desc: '半透明玻璃 · 极光渐变', price: 0 },
    { id: 'a', name: '暗色质感', desc: '暗蓝底色 · 青色点缀', price: 0 },
    { id: 'h', name: '樱花奶昔', desc: '樱花淡粉 · 柔和奶白', price: 0 },
    { id: 'b', name: '明亮糖果', desc: '明亮糖果 · 轻快配色', price: 20 },
    { id: 'd', name: '水墨丹青', desc: '宣纸白 · 水墨黑', price: 25 },
    { id: 'e', name: '赛博霓虹', desc: '暗夜紫 · 霓虹蓝', price: 35 },
    { id: 'f', name: '森林晨雾', desc: '森林绿 · 晨雾白', price: 40 },
    { id: 'g', name: '奶油慕斯', desc: '暖奶油 · 柔和淡彩', price: 45 },
    { id: 'i', name: '天空汽水', desc: '晴空蓝 · 清新淡彩', price: 50 },
    { id: 'l', name: '墨竹书简', desc: '竹叶绿 · 书简米白', price: 30 },
    { id: 'm', name: '落日熔金', desc: '深梅紫 · 夕阳橙', price: 35 },
    { id: 'n', name: '敦煌沙金', desc: '暖沙金 · 朱砂红', price: 40 },
    { id: 'tech', name: '晶格终端', desc: '深蓝电路 · 电子青', price: 25 },
    { id: 'orbit', name: '轨道实验室', desc: '银白仪表 · 钴蓝', price: 25 },
    { id: 'ceramic', name: '雨后青瓷', desc: '釉青 · 瓷白', price: 25 },
    { id: 'garden', name: '周末花房', desc: '燕麦纸 · 叶绿与陶红', price: 0 },
    // 后续皮肤在此追加
  ];
  const DEFAULT_SKIN = 'garden';
  SKINS.sort((a, b) => Number(b.id === DEFAULT_SKIN) - Number(a.id === DEFAULT_SKIN) || a.price - b.price);
  const FREE_SKINS = SKINS.filter(s => s.price === 0).map(s => s.id);

  /** ★ 测试期开关：true = 全部皮肤免购买解锁。第 53 轮起默认 false
   *  （测试期也展示金币兑换区；任意皮肤可用「试用」预览）。 */
  let testUnlockAllSkins = false;
  function setTestUnlock(v) { testUnlockAllSkins = !!v; }
  function isTestUnlock() { return testUnlockAllSkins; }

  const state = {
    wallet: 0,
    totalEarned: 0,
    activeSkin: DEFAULT_SKIN,
    ownedSkins: [...FREE_SKINS],
    lastDailyDate: '',   // 'YYYY-MM-DD'
    dailyStreak: 0,      // 连签序号（0 = 第一天）
    stats: { games: 0, maxTile: 0, bestScore: 0, levelsCleared: 0, dailyPlayed: 0, dailyClaims: 0, skinsOwned: 2 },
    unlocked: [],
    claimed: [],                  // 第 54 轮：成就金币手动领取                 // 已解锁成就 id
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
      if (raw) {
      const s = JSON.parse(raw);
      if (typeof s.wallet === 'number') state.wallet = s.wallet;
      if (typeof s.totalEarned === 'number') state.totalEarned = s.totalEarned;
      // 流水原本已保存；启动时也要恢复，否则排行每次重开都会显示空账本。
      state.coinLog = Array.isArray(s.coinLog) ? s.coinLog.filter((e) => e && Number.isFinite(e.t) && Number.isFinite(e.d) && e.d !== 0 && typeof e.r === 'string').slice(-COIN_LOG_MAX) : [];
      if (Array.isArray(s.ownedSkins)) state.ownedSkins = [...new Set([...FREE_SKINS, ...s.ownedSkins])];
      if (typeof s.activeSkin === 'string' && state.ownedSkins.includes(s.activeSkin)) state.activeSkin = s.activeSkin;
      // 旧默认 A 视为未显式选择 → 迁移到新默认 C 玻璃拟态
      if (state.activeSkin === 'a' && !(s.activeSkin === 'a' && Array.isArray(s.ownedSkins) && s.ownedSkins.length > 2)) state.activeSkin = 'c';
      if (typeof s.lastDailyDate === 'string') state.lastDailyDate = s.lastDailyDate;
      if (typeof s.dailyStreak === 'number') state.dailyStreak = s.dailyStreak;
      if (s.stats && typeof s.stats === 'object') Object.assign(state.stats, s.stats);
      if (Array.isArray(s.unlocked)) state.unlocked = s.unlocked;
      if (Array.isArray(s.claimed)) state.claimed = s.claimed;
      if (s.levels && typeof s.levels === 'object') state.levels = s.levels;
      if (typeof s.levelProgress === 'number') state.levelProgress = s.levelProgress;
      if (s.gameLevels && typeof s.gameLevels === 'object') state.gameLevels = s.gameLevels;
      if (typeof s.lastGame === 'string') state.lastGame = s.lastGame;
      if (s.dailyChallenge && typeof s.dailyChallenge === 'object') state.dailyChallenge = s.dailyChallenge;
      }
    } catch (e) { /* 存档损坏时用默认值 */ }
    // 主题镜像校正（无条件执行）：镜像同步写入、永不落后于防抖落库的存档——不一致时以镜像为准
    // （消除「切换主题后立刻刷新，存档未落库被默认值覆盖」的竞态；见 taptmp/test-skin-flash.mjs）
    try {
      const mir = localStorage.getItem('tinybreak.skin');
      if (mir && state.ownedSkins.includes(mir)) state.activeSkin = mir;
    } catch (e) { /* 忽略 */ }
  }
  function save() {
    try { window.TBStorage.set(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
  }

  /* ── 金币流水（第 93 轮：金币统计页数据源）──每笔收支按来源记录，上限 400 条 ── */
  const COIN_LOG_MAX = 400;
  function logCoin(delta, reason) {
    if (!Array.isArray(state.coinLog)) state.coinLog = [];
    state.coinLog.push({ t: Date.now(), d: delta, r: reason || 'other' });
    if (state.coinLog.length > COIN_LOG_MAX) state.coinLog = state.coinLog.slice(-COIN_LOG_MAX);
  }

  function earn(amount, reason) {
    if (!(amount > 0)) return false;
    state.wallet += amount;
    state.totalEarned += amount;
    logCoin(amount, reason);
    save();
    return true;
  }

  function spend(amount, reason) {
    if (!(amount > 0) || state.wallet < amount) return false;
    state.wallet -= amount;
    logCoin(-amount, reason);
    save();
    return true;
  }

  /* 金币统计（第 93 轮）：来源归组 + 占比 */
  function coinSrcLabel(r) {
    r = String(r || 'other');
    if (r.startsWith('achievement')) return '🏆 成就领取';
    if (r === 'game-level' || r.startsWith('level:')) return '🗺 闯关首通';
    if (r === 'game-finish') return '🎮 对局结算';
    if (r === 'record') return '🔁 对局内奖励（破纪录/翻倍）';
    if (r === 'daily') return '📅 每日签到';
    if (r === 'return') return '↩ 回流奖励';
    if (r.startsWith('skin')) return '🎨 主题皮肤';
    if (r === 'af-skin') return '✈️ 飞机皮肤';
    if (r === 'suika-fskin') return '🍎 水果皮肤';
    if (r === 'daily-challenge') return '📅 今日挑战';
    if (r === 'cross') return '🎁 连携奖励';
    if (r === 'level-up') return '⭐ 玩家等级';
    if (r === 'puzzle-clear') return '🧩 技能残局';
    const G = { wsort: '🍶 清泉分流', suika: '🍉 合成大西瓜', hr: '🔀 数字华容道', sd: '🧩 数独', gomoku: '⚫ 五子棋', tetris: '🧱 俄罗斯方块', poem: '📜 文言诗词大冒险', word: '🔤 单词秘境', math: '🎓 学好数学', daofa: '📖 道法背诵闯关' };
    const A = { undo: '撤销', hint: '提示', shuffle: '洗牌', revive: '复活', bomb: '爆破', bottle: '+1 空瓶', style: '瓶身皮肤', skill: '技能', line: '消行', daily: '每日一诗', boss: '首领首通', cards: '集齐诗卡', first: '层首通', chest: '宝箱', review: '冥想复习', 'daily-entry': '今日首进' };
    if (r === 'undo' || r === 'revive') return `🔢 2048 · ${A[r]}`;
    const m = r.match(/^([a-z0-9]+)-(.+)$/);
    if (m) {
      const act = A[m[2]] || (String(m[2]).startsWith('merge') ? '里程碑（合成线）' : m[2]);
      return `${G[m[1]] || m[1]} · ${act}`;
    }
    return r;
  }
  function coinSummary() {
    const log = Array.isArray(state.coinLog) ? state.coinLog : [];
    const groups = { in: new Map(), out: new Map() };
    let totalIn = 0, totalOut = 0, nIn = 0, nOut = 0, tMin = Infinity;
    for (const e of log) {
      const dir = e.d >= 0 ? 'in' : 'out';
      const key = coinSrcLabel(e.r);
      const g = groups[dir].get(key) || { name: key, count: 0, total: 0 };
      g.count++;
      g.total += Math.abs(e.d);
      groups[dir].set(key, g);
      if (dir === 'in') { totalIn += Math.abs(e.d); nIn++; } else { totalOut += Math.abs(e.d); nOut++; }
      if (e.t < tMin) tMin = e.t;
    }
    const sort = (m) => [...m.values()].sort((a, b) => b.total - a.total);
    const days = tMin === Infinity ? 1 : Math.max(1, Math.ceil((Date.now() - tMin) / 86400000));
    return { rows: { in: sort(groups.in), out: sort(groups.out) }, totalIn, totalOut, nIn, nOut, days };
  }

  const SKIN_TRIAL_MS = 60_000;
  let trialSkinId = null;
  let trialDeadline = 0;
  let trialTimer;
  function trialSkin(skinId) {
    if (!SKINS.some((s) => s.id === skinId)) return false;
    if (trialSkinId === skinId && trialDeadline > Date.now()) return false;
    clearTimeout(trialTimer);
    trialSkinId = skinId;
    trialDeadline = Date.now() + SKIN_TRIAL_MS;
    document.documentElement.dataset.skin = skinId;
    trialTimer = setTimeout(syncSkinTrial, SKIN_TRIAL_MS);
    return true;
  }
  function endTrial() {
    if (!trialSkinId) return false;
    clearTimeout(trialTimer);
    trialSkinId = null;
    trialDeadline = 0;
    applySkin();
    window.dispatchEvent(new Event('tinybreak-skin-trial-end'));
    return true;
  }
  function syncSkinTrial() {
    if (trialSkinId && trialDeadline <= Date.now()) endTrial();
  }
  function skinTrialRemaining() { return Math.max(0, Math.ceil((trialDeadline - Date.now()) / 1000)); }
  function inTrial() { return trialSkinId; }
  document.addEventListener('visibilitychange', syncSkinTrial);
  window.addEventListener('pageshow', syncSkinTrial);

  function owns(skinId) { return testUnlockAllSkins || state.ownedSkins.includes(skinId); }

  function buySkin(skinId) {
    const skin = SKINS.find((s) => s.id === skinId);
    if (!skin || owns(skinId)) return { ok: false, reason: '不可兑换' };
    if (!spend(skin.price, 'skin')) return { ok: false, reason: '金币不足' };
    state.ownedSkins.push(skinId);
    save();
    return { ok: true, skin };
  }

  function setSkin(skinId) {
    if (!owns(skinId)) return false;
    state.activeSkin = skinId;
    clearTimeout(trialTimer);
    trialSkinId = null;
    trialDeadline = 0;
    save();
    document.documentElement.dataset.skin = skinId;
    mirrorSkin(skinId);
    return true;
  }

  /** 主题同步镜像（localStorage）：index.html 内联脚本在首帧前同步读取，
   *  避免刷新时「先默认主题后切换」的黑白闪屏（IndexedDB 存档异步就绪补一刀确认） */
  function mirrorSkin(id) {
    try { localStorage.setItem('tinybreak.skin', id); } catch (e) { /* 忽略 */ }
  }
  function applySkin() {
    document.documentElement.dataset.skin = state.activeSkin;
    mirrorSkin(state.activeSkin);
  }

  /** 每日签到：每天首次领取返回 {amount, day}，当天重复领取返回 null */
  /** 签到状态（大厅签到条用；第 56 轮手动签到） */
  function dailyInfo() {
    const today = localDateStr();
    const claimed = state.lastDailyDate === today;
    const day = (state.dailyStreak % REWARDS.dailyCycle.length) + 1;
    return { claimed, day, amount: REWARDS.dailyCycle[day - 1], totalClaims: state.stats.dailyClaims | 0 };
  }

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
        unlockedNow.push({ id: a.id, name: a.name, coins: a.coins });
      }
    }
    if (unlockedNow.length) save();
    return unlockedNow;   // 第 54 轮：只标记达成，金币由玩家手动领取
  }

  /** 手动领取成就金币（成就页"领取"按钮） */
  function claimAchievement(id) {
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a || !state.unlocked.includes(id) || state.claimed.includes(id)) return { ok: false };
    state.claimed.push(id);
    save();
    earn(a.coins, 'achievement:' + id);
    checkAchievements();
    return { ok: true, coins: a.coins };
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
      const amount = REWARDS.returnBonus;
      earn(amount, 'return');
      checkAchievements();
      return { amount };
    }
    return null;
  }

  /** 记录最近在玩（首页"继续"卡）；顺带开一局计时（第 70 轮对局统计） */
  function markLastGame(gameId) {
    state.lastGame = gameId;
    playStart(gameId);
    save();
  }

  /** ── 对局时长统计（第 70 轮）：每局时长/盘数/总时长，设置页可查 ──
   *  生命周期：markLastGame 开局计时 → onGameEnd 或离开游戏视图收单；
   *  时长 <3s 视为误触不计；近 10 局流水留档（playLog） */
  const PLAY_LOG_MAX = 10;
  const PLAY_MIN_MS = 3000;
  let openSession = null;
  function playStart(gameId) {
    openSession = { game: gameId, start: Date.now() };
  }
  function playEnd(gameId, ms) {
    const s = openSession;
    openSession = null;
    const game = gameId || (s && s.game);
    if (!game) return null;
    const dur = Math.round((ms > 0 ? ms : (s ? Date.now() - s.start : 0)));
    if (dur < PLAY_MIN_MS) return null;
    const g = gameStats(game);
    g.playCount = (g.playCount | 0) + 1;
    g.totalPlayMs = (g.totalPlayMs | 0) + dur;
    g.lastPlayMs = dur;
    const log = Array.isArray(g.playLog) ? g.playLog : [];
    log.push({ ms: dur, at: Date.now() });
    g.playLog = log.slice(-PLAY_LOG_MAX);
    save();
    // 连携奖励（第 107 轮）：当日玩满 3 款不同游戏自动 +5 并弹提示
    const cross = crossCheck();
    if (cross.rewarded) {
      save();
      try { window.dispatchEvent(new CustomEvent('tinybreak-toast', { detail: `🎁 连携奖励 +5 金币（今日已玩 ${cross.games} 款游戏）` })); } catch (e) { /* 忽略 */ }
    }
    // 玩家等级（第 108 轮）
    const lvl = levelCheck();
    if (lvl.up > 0) {
      save();
      try { window.dispatchEvent(new CustomEvent('tinybreak-toast', { detail: `⭐ 玩家等级升至 Lv.${lvl.level}！+${lvl.coins} 金币` })); } catch (e) { /* 忽略 */ }
    }
    return dur;
  }
  /** 离开游戏视图时收单（中途退出也计一局） */
  function playEndCurrent() {
    return openSession ? playEnd(openSession.game, 0) : null;
  }
  function playStats(gameId) {
    const g = state.stats[gameId] || {};
    return {
      count: g.playCount | 0,
      totalMs: g.totalPlayMs | 0,
      lastMs: g.lastPlayMs | 0,
      log: Array.isArray(g.playLog) ? g.playLog.slice() : [],
    };
  }

  /** 每游戏闯关进度容器（俄罗斯方块等）：gameLevels('tetris') 直接读 */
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
  /* ── 每日挑战 + 连携奖励（第 107 轮） ── */
  const DC_GAMES = ['2048', 'suika', 'wsort', 'gomoku', 'sudoku', 'huarong', 'tetris', 'airfight', 'poem', 'word', 'math'];
  function todayKey() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function playedToday(gameId) {
    const st = playStats(gameId);
    const t = new Date().toDateString();
    return st.log.some((e) => new Date(e.at).toDateString() === t);
  }
  function dailyChallengeInfo() {
    const dayNo = Math.floor(Date.now() / 86400000);
    // C5 未成年人保护：跳过已隐藏游戏，在可见池内轮换（全隐藏时回落全池防卡死）
    const pool = DC_GAMES.filter((id) => !(window.Guardian && window.Guardian.isGameHidden && window.Guardian.isGameHidden(id)));
    const games = pool.length ? pool : DC_GAMES;
    const game = games[dayNo % games.length];
    return { game, done: playedToday(game), claimed: state.dailyChallengeClaimed === todayKey(), coins: 8 };
  }
  function claimDailyChallenge() {
    const info = dailyChallengeInfo();
    if (!info.done) return { ok: false, reason: '先完成今日挑战' };
    if (info.claimed) return { ok: false, reason: '今日已领取' };
    state.dailyChallengeClaimed = todayKey();
    earn(info.coins, 'daily-challenge');
    return { ok: true, coins: info.coins, game: info.game };
  }
  /** 连携奖励：当日玩满 3 款不同游戏自动 +5（playEnd 时判定） */
  function crossCheck() {
    const n = DC_GAMES.filter((id) => playedToday(id)).length;
    if (n >= 3 && state.crossDate !== todayKey()) {
      state.crossDate = todayKey();
      earn(5, 'cross');
      return { rewarded: true, games: n };
    }
    return { rewarded: false, games: n };
  }
  /** 连携进度（纯查询，无副作用；首页「今日三件」用） */
  function crossInfo() {
    const games = DC_GAMES.filter((id) => playedToday(id)).length;
    return { games, need: 3, done: games >= 3, rewarded: state.crossDate === todayKey(), coins: 5 };
  }

  /* ── 玩家等级（第 108 轮）：总进度折算经验，升级 +5 币/级 ── */
  function playerLevelInfo() {
    const st = state.stats || {};
    const plays = DC_GAMES.reduce((n, id) => n + ((st[id] && st[id].playCount) | 0), 0);
    const levels = ((st.wsort && st.wsort.bestLevel) | 0) + ((st.airfight && st.airfight.bestLevel) | 0) + (state.levelProgress | 0) + ((st.gomoku && Array.isArray(st.gomoku.puzzleDone) ? st.gomoku.puzzleDone.length : 0));
    const xp = plays * 2 + ((state.unlocked && state.unlocked.length) | 0) * 10 + levels * 2;
    const level = Math.floor(xp / 100) + 1;
    return { level, xp, into: xp % 100, need: 100, plays, levels };
  }
  function levelCheck() {
    const info = playerLevelInfo();
    const awarded = state.levelAwarded | 0 || 1;
    if (info.level > awarded) {
      const diff = info.level - awarded;
      state.levelAwarded = info.level;
      earn(diff * 5, 'level-up');
      return { up: diff, coins: diff * 5, level: info.level };
    }
    return { up: 0, level: info.level };
  }

  window.Coins = {
    /** 引导初始化：从数据库载入存档（须在 TBStorage.init 之后调用） */
    init() { load(); applySkin(); },
    STORAGE_KEY,
    SKINS,
    REWARDS,
    coinSummary,
    earn,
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
    dailyInfo,
    claimGameFinish,
    claimAchievement,
    FREE_SKINS,
    DEFAULT_SKIN,
    skinTrialRemaining,
    syncSkinTrial,
    setTestUnlock,
    isTestUnlock,
    trialSkin,
    endTrial,
    inTrial,
    recordGameEnd,
    checkAchievements,
    gameStats,
    commitStats,
    claimLevelClear,
    gameLevels,
    claimGameLevel,
    resetGameLevel,
    markLastGame,
    playStart,
    playEnd,
    playEndCurrent,
    playStats,
    claimReturnBonus,
    payLevelReplay,
    resetLevels,
    restartLevelProgress,
    claimDailyChallenge,
    dailyChallengeInfo,
    crossInfo,
    crossCheck,
    playerLevelInfo,
    levelCheck,
    /** 测试/调试钩子（verify 用；正常游玩不得调用） */
    debugGrant(amount) { state.wallet += amount; state.totalEarned += amount; save(); return state.wallet; },
  };
})();
