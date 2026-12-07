/* ═══════════════════════════════════════════════════════════════════
 * 水果合成（suika）—— 物理堆叠合成，第 8 款游戏（第 59 轮拍板立项）
 *
 * 玩法：点/触投放水果 → 物理堆叠 → 两同级相触合成高一级 →
 *       追求合成大西瓜与高分；任一水果停在危险线上方 1.5 秒判负。
 * 水果链 11 级：樱桃(2)→草莓(4)→葡萄(8)→柠檬(16)→橘子(32)→苹果(64)→
 *               梨(128)→桃子(256)→菠萝(512)→哈密瓜(1024)→西瓜(2048)。
 *
 * 金币（对齐第 54 轮经济口径）：
 *   合成里程碑（每盘每档首次，即时入账）16→1 · 32→2 · 64→4 · 128→8 · 256→20 · 512+→50
 *   每盘保底 +2（落果 ≥10）· 破纪录 +5（settle 经 Coins.claimGameFinish）。
 *
 * 物理：固定步长 1/120s，圆-圆冲量法 + 位置修正；数值全部在 CONFIG。
 * 设计依据：docs/水果合成-设计与参数.md（调参留痕写回该文档）。
 * ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── URL 调试参数（同 game2048 约定）：?seed=42 固定种子、?fast=1 加速 ── */
  const params = new URLSearchParams(location.search);
  const SEED = params.has('seed') ? (parseInt(params.get('seed'), 10) | 0) : null;
  const FAST = params.get('fast') === '1';
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let rng = SEED != null ? mulberry32(SEED) : Math.random;

  /* ── 玩法/物理参数（可调，改动请记入设计文档调参记录） ── */
  const CONFIG = {
    storageKey: 'suika.state.v1',
    W: 360, H: 580,               // 逻辑画布（第 62 轮 600→580：宽高比配屏，两侧贴边+下探按钮上沿）
    dangerY: 133,                 // 危险线（距顶部 px≈箱高 23%；第 63 轮用户反馈"线再往上"174→133）
    dangerMs: 1500,               // 越线持续判负
    dangerFlashMs: 500,           // 判负前闪烁警告
    dangerSpeed: 140,             // |v| 低于此值视作"停在线上"
    gravity: 2800,                // px/s²（第 88 轮重量旋钮 2200→2800：真机"还嫌轻"，砸落更实）
    tiltLateralBoost: 1.6,        // 第 94 轮：横向提速（1.15→1.6，用户"滚动还是慢"）
    restitution: 0.05,
    friction: 0.28,               // 第 63 轮定标值（第 94 轮试 0.24 实测 hard 0/3 变软→回退；滚动提速由 tiltLateralBoost 承担）
    fixedDt: 1 / 120,
    maxSubSteps: 4,
    sleepSpeed: 8,                // 低于此速度强阻尼帮助稳定
    maxSpeed: 2500,
    dropCooldownMs: 420,
    bombCost: 10,                 // 第 68 轮：爆破技能——炸掉选中水果的金币价
    tiltMaxDeg: 36,               // 第 68 轮：重力感应最大倾角（超出钳制，保可控）
    tiltGain: 1.7,                // 第 74 轮：倾斜增益——修正"重力反应慢"（原 1:1 映射滚不动）
    spawnMaxLevel: 5,             // 可投放的最低 5 级
    spawnWeights: [12, 20, 26, 24, 18], // 第 63 轮回退：大果过量反而简单（合成清场快）且西瓜不稀有；判负改由摩擦承担
    milestoneCoins: { 16: 1, 32: 2, 64: 4, 128: 8, 256: 20, 512: 50 }, // 512 及以上一档
    maxLevel: 11,
  };

  /* ── 水果链（数值=等级分；半径 px。第 63 轮物理果径 ×1.08 抬填充高度；
       第 69 轮扩至 17 级：初级用前 11 级（樱桃→西瓜，零改动），中级 15 级、
       高级 17 级在西瓜之上延伸顶果——链长即难度（合成稀释）） ── */
  const FRUITS = [
    { name: '樱桃', value: 2, r: 17, color: '#e5484d', emoji: '🍒' },
    { name: '草莓', value: 4, r: 24, color: '#ee5a6b', emoji: '🍓' },
    { name: '葡萄', value: 8, r: 30, color: '#8e5bd8', emoji: '🍇' },
    { name: '柠檬', value: 16, r: 36, color: '#f5d33f', emoji: '🍋' },
    { name: '橘子', value: 32, r: 43, color: '#f79226', emoji: '🍊' },
    { name: '苹果', value: 64, r: 52, color: '#e8443a', emoji: '🍎' },
    { name: '梨', value: 128, r: 59, color: '#c6d64a', emoji: '🍐' },
    { name: '桃子', value: 256, r: 67, color: '#f7a1c4', emoji: '🍑' },
    { name: '菠萝', value: 512, r: 78, color: '#f2c33c', emoji: '🍍' },
    { name: '哈密瓜', value: 1024, r: 89, color: '#8fd14f', emoji: '🍈' },
    { name: '西瓜', value: 2048, r: 103, color: '#4faf52', emoji: '🍉' },
    { name: '椰子', value: 4096, r: 110, color: '#8b5a2b', emoji: '🥥' },
    { name: '菠萝蜜', value: 8192, r: 116, color: '#a5c24e', emoji: '🍈' },
    { name: '火龙果', value: 16384, r: 121, color: '#e85d9e', emoji: '🌺' },
    { name: '山竹', value: 32768, r: 125, color: '#6b3fa0', emoji: '🍇' },
    { name: '榴莲', value: 65536, r: 128, color: '#c9b037', emoji: '🌰' },
    { name: '金西瓜', value: 131072, r: 131, color: '#f2c94c', emoji: '🍉' },
  ];

  /* ── 难度档（第 69 轮）：链长即难度——链越长同级配对越稀、堆得越快 ── */
  const MODES = {
    // 第 88 轮：easy 休闲承诺回正（物理修复使堆更实后 easy 3/3 判负，基线是 0/3"无压力"）——
    // 危险线上移留余量 + 投果偏小减缓堆高；medium/hard 保持硬核
    easy: { key: 'easy', name: '初级', chain: 11, desc: '经典 11 种 · 合成大西瓜', dangerY: 102, spawnWeights: [26, 28, 26, 14, 6] },
    medium: { key: 'medium', name: '中级', chain: 15, desc: '进阶 15 种 · 顶果椰子', dangerY: 150 }, // 第 94 轮重定标
    hard: { key: 'hard', name: '高级', chain: 17, desc: '大师 17 种 · 顶果金西瓜', dangerY: 185, dangerMs: 900 }, // 第 94 轮重定标：线入堆顶带 + 判负 900ms（峰短也能抓住）
  };
  function chainLen() { return (MODES[S.mode] || MODES.easy).chain; }
  function dangerY() { return (MODES[S.mode] || MODES.easy).dangerY ?? CONFIG.dangerY; }
  function spawnWeights() { return (MODES[S.mode] || MODES.easy).spawnWeights || CONFIG.spawnWeights; }
  const W = CONFIG.W, H = CONFIG.H;

  /* ── 水果精灵图（第 61 轮：生图 API 立绘替换 emoji 位图；未就绪时回落色盘+emoji）
     第 110 轮：真·套系——每套 17 张独立立绘（classic 无后缀），按当前皮肤取图，废弃 canvas filter ── */
  const FRUIT_IMG_CACHE = new Map();
  function skinId() { return (window.Coins?.state?.stats?.suika?.fruitSkin) || 'classic'; }
  function fruitImgSrc(idx, setId) {
    const suf = setId && setId !== 'classic' ? '-' + setId : '';
    return 'img/fruit-' + (idx + 1) + suf + '.png?v=2.1';
  }
  function fruitImg(idx, setId) {
    const key = (setId || 'classic') + ':' + idx;
    let img = FRUIT_IMG_CACHE.get(key);
    if (!img) {
      img = new Image();
      img.onload = () => render();
      img.src = fruitImgSrc(idx, setId || 'classic');
      FRUIT_IMG_CACHE.set(key, img);
    }
    return img;
  }

  /* ── DOM ── */
  const canvas = document.getElementById('suika-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const viewEl = document.getElementById('view-suikagame');
  const overlayEl = document.getElementById('suika-overlay');
  const overlayBigEl = document.getElementById('suika-overlay-big');
  const overlaySubEl = document.getElementById('suika-overlay-sub');
  const scoreEl = document.getElementById('suika-score');
  const maxIconEl = document.getElementById('suika-max-icon');
  const nextIconEl = document.getElementById('suika-next-icon');
  const earnEl = document.getElementById('suika-earn');
  const bestEl = document.getElementById('suika-best');
  const bombBtn = document.getElementById('suika-bomb');
  const btnRestart = document.getElementById('suika-restart');

  function hideOverlay() { overlayEl && overlayEl.classList.add('hidden'); }

  /* ── 运行状态 ── */
  let lastImpactSfx = 0; // 落地声节流（第 87 轮）
  function wakeAll() { for (const f of S.fruits) { f.sleeping = false; f.sleepT = 0; } }
  const S = {
    fruits: [], score: 0, drops: 0, coinsEarned: 0,
    queue: [], pointerX: W / 2,
    runMilestones: new Set(), dangerMs: 0,
    maxFruit: 2, totalMerges: 0,
    mode: 'easy',
    over: false, started: false, startTs: 0, elapsedMs: 0,
    hooks: {}, newAchievements: null,
    lastDropTs: 0,
    tiltGamma: 0,
    bombArmed: false, particles: [], shakeMs: 0,
  };

  function fruitRadius(level) { return FRUITS[Math.min(Math.max(level, 1), chainLen()) - 1].r; }
  function randomSpawnLevel() {
    const w = spawnWeights();
    const total = w.reduce((a, b) => a + b, 0);
    let roll = rng() * total;
    for (let i = 0; i < CONFIG.spawnMaxLevel; i++) {
      roll -= w[i];
      if (roll <= 0) return i + 1;
    }
    return CONFIG.spawnMaxLevel;
  }
  function makeFruit(level, x, y, vx = 0, vy = 0) {
    return { level, x, y, vx, vy, r: fruitRadius(level), age: 0, noMerge: false, anim: 1, squash: 0 };
  }

  /* ── 物理：固定步长（第 68 轮：重力向量随手机倾斜旋转，无传感器时退化为恒定重力） ── */
  function stepPhysics(dt) {
    // 第 87 轮"真空飘感"修正①：倾斜只加横向重力、竖直重力恒定——
    // 原向量旋转使手机拿歪时落速降为 cos(θ)（20° 手倾 → 慢 17%），水果发飘
    const gRad = (S.tiltGamma * Math.PI) / 180;
    const gx = CONFIG.gravity * Math.sin(gRad) * CONFIG.tiltLateralBoost;
    const gxCur = Number.isFinite(gx) ? gx : 0;
    const gyCur = CONFIG.gravity;
    for (const f of S.fruits) {
      // NaN 防御（第 94 轮）：坐标一旦非有限值立即复位，不让坏值毒化整场物理
      if (!Number.isFinite(f.x) || !Number.isFinite(f.y)) { f.x = W / 2; f.y = H / 2; f.vx = 0; f.vy = 0; }
      if (f.sleeping) continue; // 睡眠果不受重力、不动（作静态体）；被接触即唤醒
      f.noMerge = false;
      f.age += dt;
      if (f.anim > 0) f.anim = Math.max(0, f.anim - dt * 3);
      if (f.squash > 0) f.squash = Math.max(0, f.squash - dt * 3.2); // 落地压扁回弹
      f.vx += gxCur * dt;
      f.vy += gyCur * dt;
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > CONFIG.maxSpeed) { f.vx *= CONFIG.maxSpeed / sp; f.vy *= CONFIG.maxSpeed / sp; }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      // 墙壁/地面
      if (f.x - f.r < 0) { f.x = f.r; f.vx = Math.abs(f.vx) * CONFIG.restitution; }
      if (f.x + f.r > W) { f.x = W - f.r; f.vx = -Math.abs(f.vx) * CONFIG.restitution; }
      if (f.y + f.r > H) {
        const impact = Math.abs(f.vy);
        f.y = H - f.r;
        f.vy = -Math.abs(f.vy) * CONFIG.restitution;
        f.vx *= 0.80;
        // 第 87 轮"重量感"：硬着陆压扁 + 落地声（真空感的第三宗——落地毫无反馈）
        if (impact > 380) {
          f.squash = Math.min(1, impact / 1000);
          if (performance.now() - lastImpactSfx > 160) {
            lastImpactSfx = performance.now();
            window.TBAudio?.play('stone', { rate: 1.3 });
          }
        }
      }
      // 低速强阻尼帮助堆叠稳定
      if (Math.hypot(f.vx, f.vy) < CONFIG.sleepSpeed) { f.vx *= 0.85; f.vy *= 0.85; }
      // 睡眠（第 94 轮）：低速 0.45s 入睡——静置零微动，根治"抖动/悬浮"体感；接触/合成/爆破/投果/倾斜变化即唤醒
      if (Math.hypot(f.vx, f.vy) < 10) {
        f.sleepT = (f.sleepT || 0) + dt;
        if (f.sleepT > 0.45) { f.sleeping = true; f.vx = 0; f.vy = 0; }
      } else f.sleepT = 0;
    }

    // 圆-圆碰撞 + 合同检测
    const merges = [];
    for (let i = 0; i < S.fruits.length; i++) {
      const a = S.fruits[i];
      for (let j = i + 1; j < S.fruits.length; j++) {
        const b = S.fruits[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const overlap = a.r + b.r - dist;
        if (overlap <= 0) continue;
        // 合成：同级相触即合成（一触即合，Suika 口径）。第 65 轮修复：
        // 原 overlap>0.5 阈值会把慢速贴近的同级果反复弹开（每步位移 <0.5px 永远够不到阈值），
        // 表现为"两个水果碰不到就被挤开"。
        if (a.level === b.level && !a.noMerge && !b.noMerge && overlap > 0) {
          merges.push([a, b]);
          continue;
        }
        // 睡眠唤醒门（第 94 轮）：被实质接触（>0.3px）唤醒并参与物理；微重叠跳过
        if (a.sleeping || b.sleeping) {
          if (overlap > 0.3) { a.sleeping = false; b.sleeping = false; a.sleepT = 0; b.sleepT = 0; }
          else continue;
        }
        const nx = dx / dist, ny = dy / dist;
        // 质量按 r⁴（第 68 轮：面积/体积量纲下小果仍能挤动大果）
        const ma = (a.r * a.r) * (a.r * a.r), mb = (b.r * b.r) * (b.r * b.r), mt = ma + mb;
        // 第 94 轮：静置微重叠（≤0.15px）不再做位置修正——它是"突然抖动/重力失效"的元凶：
        // 重力每步压出 ~0.1px 接触余量，修正/补偿循环逐帧推回=净抖动，且把重力净位移吃光。
        // 冲量（速度）仍照常处理保持堆叠稳定。
        const corr = overlap > 0.15 ? Math.min(overlap * 0.8, 0.5) : 0; // 限幅 0.5px/步（第 94 轮：消弹跳）
        // 准静态近似：质量比 ≥4:1 时位置修正全由小果承担（大果作静态碰撞体），
        // 消除小果逐帧蠕变挤动大果的残余位移（r⁴ 后仍有 5.5px 累计）
        if (ma >= mb * 4) {
          b.x += nx * corr; b.y += ny * corr;
        } else if (mb >= ma * 4) {
          a.x -= nx * corr; a.y -= ny * corr;
        } else {
          a.x -= nx * corr * (mb / mt); a.y -= ny * corr * (mb / mt);
          b.x += nx * corr * (ma / mt); b.y += ny * corr * (ma / mt);
        }
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const jimp = -(1 + CONFIG.restitution) * vn / (1 / ma + 1 / mb);
          a.vx -= (jimp / ma) * nx; a.vy -= (jimp / ma) * ny;
          b.vx += (jimp / mb) * nx; b.vy += (jimp / mb) * ny;
          // 切向摩擦
          const tvx = rvx - vn * nx, tvy = rvy - vn * ny;
          a.vx += tvx * CONFIG.friction * (mb / mt); a.vy += tvy * CONFIG.friction * (mb / mt);
          b.vx -= tvx * CONFIG.friction * (ma / mt); b.vy -= tvy * CONFIG.friction * (ma / mt);
          // 硬碰压扁（重量感）
          if (-vn > 380) {
            const sq = Math.min(1, -vn / 1100);
            if (sq > (a.squash || 0)) a.squash = sq;
            if (sq > (b.squash || 0)) b.squash = sq;
          }
        }
      }
    }

    // 处理合成（每果每步至多一次）
    if (merges.length) {
      const used = new Set();
      for (const [a, b] of merges) {
        if (used.has(a) || used.has(b)) continue;
        used.add(a); used.add(b);
        doMerge(a, b);
      }
      S.fruits = S.fruits.filter((f) => !f.dead);
      persist(); // 过滤死果后再存档（否则存进待删果）
    }

    // 步末收敛（第 74 轮）：箱壁感知分离 交替迭代——修正"水果重合"bug：
    // ① 准静态修正把挤压全压给小果、被挤进箱底/墙角后钳制又拉回 → 压进邻果（倾斜推堆同理）；
    // ② 分离时若移动方被墙/底挡住，差额当场转给对方——大果+箱壁的几何卡死由大果补位，
    //    箱底同级小果对自行消化（无兜底误伤，D 场景大果蠕变照旧被准静态挡住）
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      for (let i = 0; i < S.fruits.length; i++) {
        const a = S.fruits[i];
        for (let j = i + 1; j < S.fruits.length; j++) {
          const b = S.fruits[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.001;
          const overlap = a.r + b.r - dist;
          if (overlap <= 0.25) continue; // 第 94 轮：静置余量（≤0.25px）不进收敛循环——微抖源
          if (a.sleeping || b.sleeping) continue; // 睡眠果不参与收敛（主碰撞循环负责唤醒）
          moved = true;
          const nx = dx / dist, ny = dy / dist;
          const ma = (a.r * a.r) * (a.r * a.r), mb = (b.r * b.r) * (b.r * b.r), mt = ma + mb;
          let sa, sb; // 沿法线的分离量（a 向 -n、b 向 +n）
          if (ma >= mb * 4) { sa = 0; sb = overlap; }
          else if (mb >= ma * 4) { sa = overlap; sb = 0; }
          else { sa = overlap * (mb / mt); sb = overlap * (ma / mt); }
          const applyMove = (f, amt) => {
            const a2 = Math.max(-1.5, Math.min(1.5, amt)); // 限幅 1.5px/次（第 94 轮：消弹跳，卡死几轮内解完）
            const bx = f.x, by = f.y;
            f.x += nx * a2; f.y += ny * a2;
            if (f.x - f.r < 0) f.x = f.r;
            if (f.x + f.r > W) f.x = W - f.r;
            if (f.y + f.r > H) f.y = H - f.r;
            return Math.hypot(f.x - bx, f.y - by);
          };
          const gotB = applyMove(b, sb);
          const gotA = applyMove(a, -sa);
          const shortB = sb - gotB, shortA = sa - gotA;
          // 第 87 轮"悬浮"修正②（v2）：只对真实卡死（差额 >0.3px）做全额补偿（含纵向）——
          // 静置接触的微穿插（每步 ~0.15px）不补偿，否则每步把上方大果顶起 = 反重力悬浮；
          // 只转横向的 v1 方案又解决不了纵向卡死（G 场景残留 -8.9px），故按深度分界
          if (shortB > 0.3) applyMove(a, -shortB);
          if (shortA > 0.3) applyMove(b, shortA);
        }
      }
      if (!moved) break;
    }

    // 危险线判定：存在 age>1s 的果子顶在线上方即计时（age 天然排除飞掠的投放果；
    // 不看速度——活堆顶的大果抖动会让速度条件长期凑不齐，第 63 轮修正）。
    // 短闪断（合成生成新果 age 清零等）不清零，线区安全超过 600ms 才复位。
    let danger = false;
    for (const f of S.fruits) {
      if (f.y - f.r < dangerY() && f.age > 1.0) {
        danger = true;
        break;
      }
    }
    if (danger) {
      S.dangerMs += dt * 1000;
      S.safeMs = 0;
      if (S.dangerMs >= ((MODES[S.mode] || MODES.easy).dangerMs ?? CONFIG.dangerMs) && !S.over) settleGameOver();
    } else {
      S.safeMs = (S.safeMs || 0) + dt * 1000;
      if (S.safeMs > 600) S.dangerMs = 0;
    }
  }

  /* 果园图鉴（第 108 轮）：见过/合成过双记录 */
  function markFruit(levelIdx, made) {
    if (!window.Coins) return;
    const g = window.Coins.gameStats('suika');
    const v = FRUITS[Math.min(Math.max(levelIdx | 0, 1), FRUITS.length) - 1].value;
    const seen = Array.isArray(g.fruitSeen) ? g.fruitSeen : [];
    if (!seen.includes(v)) { seen.push(v); g.fruitSeen = seen; }
    if (made) {
      const mv = Array.isArray(g.fruitMade) ? g.fruitMade : [];
      if (!mv.includes(v)) { mv.push(v); g.fruitMade = mv; }
    }
  }

  function doMerge(a, b) {
    wakeAll(); // 合成改变堆构 → 全员唤醒（第 94 轮睡眠系统）
    markFruit(a.level, false);
    markFruit(b.level, false);
    a.dead = b.dead = true;
    const lv = a.level + 1;
    const ma = (a.r * a.r) * (a.r * a.r), mb = (b.r * b.r) * (b.r * b.r), mt = ma + mb;
    const x = (a.x * ma + b.x * mb) / mt, y = (a.y * ma + b.y * mb) / mt;
    const vx = (a.vx + b.vx) / 2 * 0.4, vy = (a.vy + b.vy) / 2 * 0.4;
    S.totalMerges++;
    if (lv > chainLen()) {
      // 顶果相触同消 + 奖励分（初级=两西瓜同消 2048，规则不变）
      const bonus = FRUITS[chainLen() - 1].value;
      S.score += bonus;
      window.TBAudio?.play('win');
      S.hooks.onToast?.('✨ 顶果同消 +' + bonus);
      return;
    }
    const f = makeFruit(lv, x, y, vx, vy);
    f.noMerge = true;
    S.fruits.push(f);
    markFruit(lv, true); // 合成出的果记入图鉴（第 108 轮）
    const val = FRUITS[lv - 1].value;
    S.score += val;
    if (val > S.maxFruit) S.maxFruit = val;
    window.TBAudio?.play('merge', { rate: Math.min(2.4, 2 ** ((lv - 1) * 1.5 / 12)) }); // 合成音高随果级递增（品类惯例）
    creditMilestone(val);
    if (val === 2048) {
      window.TBAudio?.play('win');
      S.hooks.onToast?.('🍉 合成大西瓜！');
    }
    render();
  }

  /* ── 合成里程碑（每盘每档首次，即时入账，对齐 2048 里程碑形态） ── */
  function milestoneTier(v) {
    if (v >= 512) return 512;
    return CONFIG.milestoneCoins[v] ? v : 0;
  }
  function creditMilestone(v) {
    const tier = milestoneTier(v);
    if (!tier || S.runMilestones.has(tier)) return;
    S.runMilestones.add(tier);
    const coins = CONFIG.milestoneCoins[tier] || 0;
    if (coins > 0 && window.Coins) {
      window.Coins.earn(coins, 'suika-merge:' + tier);
      S.coinsEarned += coins;
      window.TBAudio?.play('coin');
    }
  }

  /* ── 投放 ── */
  function drop(x) {
    if (S.over || !S.started || !S.queue.length) return false;
    const now = Date.now();
    const cd = FAST ? 0 : CONFIG.dropCooldownMs;
    if (now - S.lastDropTs < cd) return false;
    S.lastDropTs = now;
    const level = S.queue.shift();
    S.queue.push(randomSpawnLevel());
    const r = fruitRadius(level);
    const px = Math.min(Math.max(x, r + 1), W - r - 1);
    S.fruits.push(makeFruit(level, px, r + 6));
    wakeAll(); // 新果入箱 → 全员唤醒（第 94 轮睡眠系统）
    markFruit(level, false);
    S.drops++;
    window.TBAudio?.play('stone', { rate: 1.25 - (level - 1) * 0.07 }); // 落地音随果径变低
    render();
    persist();
    return true;
  }

  /* ── 结算（照 tetris.settleGameOver 契约） ── */
  function settleGameOver() {
    S.over = true;
    S.elapsedMs = S.started ? Date.now() - S.startTs : S.elapsedMs;
    let isRecord = false;
    if (window.Coins) {
      const g = window.Coins.gameStats('suika');
      g.games = (g.games | 0) + 1;
      g.totalMerges = (g.totalMerges | 0) + S.totalMerges;
      g.drops = (g.drops | 0) + S.drops;
      if (S.maxFruit > (g.maxFruit | 0)) g.maxFruit = S.maxFruit;
      let recParts = [];
      if (!(g.bestScore > 0) || S.score > (g.bestScore | 0)) {
        g.bestScore = S.score;
        recParts.push('积分');
        isRecord = true;
      }
      // 第 69 轮：分档最高分（链长不同不可比）
      const modeKey = 'best_' + S.mode;
      if (!(g[modeKey] > 0) || S.score > (g[modeKey] | 0)) {
        g[modeKey] = S.score;
        if (!recParts.length) { recParts.push('本档最高'); isRecord = true; }
      }
      S._recParts = recParts;
      const res = window.Coins.claimGameFinish({ moves: S.drops, score: S.score, isRecord });
      S.coinsEarned += res.total | 0;
      S.newAchievements = window.Coins.commitStats();
    }
    persist();
    render();
    if (overlayBigEl) overlayBigEl.textContent = '游戏结束';
    if (overlaySubEl) {
      overlaySubEl.innerHTML =
        `积分 <b>${S.score.toLocaleString('en-US')}</b> · 合成 <b>${S.totalMerges}</b> 次 · ` +
        `最大果 <b>${fruitName(S.maxFruit)}</b> · 本局金币 +${S.coinsEarned}` +
        (isRecord ? `<br>🏆 新纪录：${(S._recParts || []).join(' / ')}` : '');
    }
    overlayEl && overlayEl.classList.remove('hidden');
    window.TBAudio?.play('error');
    S.hooks.onGameEnd?.({
      game: 'suika', score: S.score, merges: S.totalMerges, drops: S.drops,
      maxFruit: S.maxFruit, timeMs: S.elapsedMs, coinsEarned: S.coinsEarned, isRecord,
    });
    if (S.newAchievements?.length) S.hooks.onAchievements?.(S.newAchievements);
  }

  function fruitName(v) {
    const i = FRUITS.findIndex((f) => f.value === v);
    return i >= 0 ? FRUITS[i].name : String(v);
  }

  /* ── 渲染 ── */
  function render() {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    // 容器
    ctx.fillStyle = 'rgba(127,127,127,0.10)';
    roundRect(0, 0, W, H, 14);
    ctx.fill();
    // 危险线
    const warning = S.dangerMs > CONFIG.dangerMs - CONFIG.dangerFlashMs && S.dangerMs > 0;
    ctx.save();
    ctx.strokeStyle = warning ? 'rgba(230,60,60,0.95)' : 'rgba(230,60,60,0.45)';
    ctx.lineWidth = warning ? 3 : 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(0, dangerY());
    ctx.lineTo(W, dangerY());
    ctx.stroke();
    ctx.restore();
    // 果实（爆破震屏层：果与粒子一起抖）
    ctx.save();
    if (S.shakeMs > 0) {
      const k = (S.shakeMs / 250) * 6;
      ctx.translate((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
    }
    for (const f of S.fruits) drawFruit(f.x, f.y, f.level, f.anim, 1, f.squash || 0);
    for (const p of S.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // 当前投放果 + 引导线
    if (!S.over && S.started && S.queue.length) {
      const level = S.queue[0];
      const r = fruitRadius(level);
      const x = Math.min(Math.max(S.pointerX, r + 1), W - r - 1);
      ctx.save();
      ctx.strokeStyle = 'rgba(127,127,127,0.35)';
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(x, r * 2 + 10);
      ctx.lineTo(x, H);
      ctx.stroke();
      ctx.restore();
      drawFruit(x, r + 6, level, 0);
    }
    // HUD 格（第 68 轮：最大果/下一个图标化置顶，最高转小字）
    if (scoreEl) scoreEl.textContent = S.score.toLocaleString('en-US');
    if (earnEl) earnEl.textContent = '+' + S.coinsEarned;
    const rec = Svc.records();
    if (bestEl) bestEl.textContent = '最高 ' + Math.max(rec.bestScore, S.score).toLocaleString('en-US');
    const lvOf = (v) => Math.min(chainLen() - 1, Math.max(0, Math.round(Math.log2(v)) - 1));
    if (maxIconEl) {
      const idx = lvOf(S.maxFruit);
      const key = skinId() + ':' + idx;
      if (maxIconEl.dataset.lv != key) { maxIconEl.dataset.lv = key; maxIconEl.src = fruitImgSrc(idx, skinId()); }
    }
    if (nextIconEl && S.queue.length > 1) {
      const idx2 = Math.min(chainLen() - 1, Math.max(0, S.queue[1] - 1));
      const key2 = skinId() + ':' + idx2;
      if (nextIconEl.dataset.lv != key2) { nextIconEl.dataset.lv = key2; nextIconEl.src = fruitImgSrc(idx2, skinId()); }
    }
  }

  function drawFruit(x, y, level, anim, mul = 1, squash = 0) {
    const idx = Math.min(Math.max(level, 1), chainLen()) - 1;
    const fr = FRUITS[idx];
    const scale = (1 + (anim > 0 ? anim * 0.18 : 0)) * mul;
    const r = fr.r * scale;
    const img = fruitImg(idx, skinId());
    if (img && img.complete && img.naturalWidth > 0) {
      // 精灵图（RGBA）：按碰撞圈满幅绘制 +2% 微叠——物理接触处图边相接，
      // 消除"果与果之间有间隙、看着像没碰撞"的视觉脱节（第 66 轮）
      const dr = r * 1.02;
      // 第 87 轮：落地压扁（重量感）——横向胀、纵向压，squash 由碰撞冲量驱动后衰减
      const rx = dr * (1 + 0.13 * squash), ry = dr * (1 - 0.17 * squash);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.30)';
      ctx.shadowBlur = r * 0.30;
      ctx.shadowOffsetY = r * 0.10;
      ctx.drawImage(img, x - rx, y - ry, rx * 2, ry * 2);
      ctx.restore();
      return;
    }
    // 兜底：色盘 + emoji
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fr.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();
    ctx.font = Math.round(r * 1.15) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fr.emoji, x, y + r * 0.06);
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ── 爆破技能（第 68 轮）：消耗金币炸掉选中水果 ── */
  function detonate(f) {
    wakeAll(); // 爆破冲击 → 全员唤醒（第 94 轮睡眠系统）
    if (!window.Coins || !window.Coins.spend(CONFIG.bombCost, 'suika-bomb')) {
      S.hooks.onToast?.('金币不足，爆破需要 ' + CONFIG.bombCost + ' 金币');
      return false;
    }
    S.fruits = S.fruits.filter((x) => x !== f);
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + rng() * 0.5;
      const sp = 180 + rng() * 260;
      S.particles.push({
        x: f.x, y: f.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
        r: 5 + rng() * 8, life: 0.55, maxLife: 0.55,
        color: FRUITS[f.level - 1].color,
      });
    }
    S.shakeMs = 250;
    window.TBAudio?.play('skill-blast');
    S.hooks.onToast?.('💣 爆破！-' + CONFIG.bombCost + ' 金币');
    render();
    persist();
    return true;
  }

  /* ── rAF 主循环（视图隐藏/后台自动暂停物理） ── */
  let lastTs = 0, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    const hidden = !viewEl || viewEl.classList.contains('hidden') || document.hidden;
    const dtMs = lastTs ? Math.min(50, ts - lastTs) : 16;
    lastTs = ts;
    if (hidden) { acc = 0; return; }
    // 爆破粒子/震屏衰减（真实时间）
    if (S.particles.length) {
      const dtSec = dtMs / 1000;
      for (const p of S.particles) {
        p.x += p.vx * dtSec; p.y += p.vy * dtSec;
        p.vy += 800 * dtSec;
        p.life -= dtSec;
      }
      S.particles = S.particles.filter((p) => p.life > 0);
    }
    if (S.shakeMs > 0) S.shakeMs = Math.max(0, S.shakeMs - dtMs);
    if (!S.over && S.started) {
      acc += dtMs / 1000;
      let steps = 0;
      while (acc >= CONFIG.fixedDt && steps < CONFIG.maxSubSteps) {
        stepPhysics(CONFIG.fixedDt);
        acc -= CONFIG.fixedDt;
        steps++;
      }
      if (acc > 0.25) acc = 0;
    }
    render();
  }

  /* ── 存档 ── */
  function snapshotState() {
    return {
      fruits: S.fruits.map((f) => ({ level: f.level, x: f.x, y: f.y, vx: f.vx, vy: f.vy })),
      score: S.score, drops: S.drops, coinsEarned: S.coinsEarned,
      queue: S.queue.slice(), runMilestones: Array.from(S.runMilestones),
      dangerMs: S.dangerMs, maxFruit: S.maxFruit, totalMerges: S.totalMerges,
      over: S.over, started: S.started, elapsedMs: S.elapsedMs,
      mode: S.mode,
    };
  }
  function restoreState(s) {
    S.mode = MODES[s.mode] ? s.mode : 'easy';
    S.fruits = (s.fruits || []).map((f) => {
      const level = f.level | 0;
      return makeFruit(level, +f.x || 0, +f.y || 0, +f.vx || 0, +f.vy || 0);
    });
    S.score = s.score | 0;
    S.drops = s.drops | 0;
    S.coinsEarned = s.coinsEarned | 0;
    S.queue = Array.isArray(s.queue) && s.queue.length ? s.queue.map((l) => l | 0) : [randomSpawnLevel(), randomSpawnLevel()];
    S.runMilestones = new Set(Array.isArray(s.runMilestones) ? s.runMilestones : []);
    S.dangerMs = s.dangerMs | 0;
    S.maxFruit = s.maxFruit | 0 || 2;
    S.totalMerges = s.totalMerges | 0;
    S.over = !!s.over;
    S.started = !!s.started;
    S.elapsedMs = s.elapsedMs | 0;
    render();
  }

  /* ── 公开接口 ── */
  const Svc = {
    init(hooks) {
      S.hooks = hooks || {};
      this.resize();
      if (!S.started) {
        if (!restore()) Svc.newGame();
      }
      bindInput();
      requestAnimationFrame(frame);
      // 第 68 轮：重力感应——转动手机，水果跟随倾斜滚动（iOS 需手势授权，失败静默降级）
      const onTilt = (e) => {
        if (typeof e.gamma === 'number' && !Number.isNaN(e.gamma)) {
          // 第 94 轮：三值中位数 + EMA——孤立毛刺全杀、真实倾斜 ~60ms 跟上
          // （毛刺猛跳会让水果集体横抖 = "抖动/重力失效"体感）
          const raw = e.gamma;
          S.tiltBuf = S.tiltBuf || [];
          S.tiltBuf.push(raw);
          if (S.tiltBuf.length > 3) S.tiltBuf.shift();
          const sorted = S.tiltBuf.slice().sort((a, b) => a - b);
          const med = sorted[Math.floor(sorted.length / 2)];
          const target = Math.max(-CONFIG.tiltMaxDeg, Math.min(CONFIG.tiltMaxDeg, med * CONFIG.tiltGain));
          const prev = Number.isFinite(S.tiltGamma) ? S.tiltGamma : 0;
          S.tiltGamma = prev + (target - prev) * 0.45;
          // 倾斜有实质变化 → 唤醒全部睡眠果（否则睡果不吃倾斜重力）
          if (Math.abs(S.tiltGamma - (S.wakeGamma || 0)) > 1.2) {
            S.wakeGamma = S.tiltGamma;
            wakeAll();
          }
        }
      };
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        document.addEventListener('click', () => {
          DeviceOrientationEvent.requestPermission().then((r) => {
            if (r === 'granted') window.addEventListener('deviceorientation', onTilt);
          }).catch(() => { /* 静默降级 */ });
        }, { once: true });
      } else {
        window.addEventListener('deviceorientation', onTilt);
      }
      window.addEventListener('resize', () => this.resize());
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) persist();
      });
    },
    resize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render();
    },
    newGame(mode) {
      // 第 69 轮：三档难度；模式上下文显式保留（重开不丢档，五子棋教训）
      S.mode = MODES[mode] ? mode : (MODES[S.mode] ? S.mode : 'easy');
      S.fruits = [];
      S.score = 0; S.drops = 0; S.coinsEarned = 0;
      S.queue = [randomSpawnLevel(), randomSpawnLevel()];
      S.pointerX = W / 2;
      S.runMilestones = new Set();
      S.dangerMs = 0;
      S.maxFruit = 2; S.totalMerges = 0;
      S.over = false; S.started = true;
      S.startTs = Date.now(); S.elapsedMs = 0;
      S.lastDropTs = 0;
      hideOverlay();
      render();
      persist();
      S.hooks.onGameStart?.();
    },
    drop,
    records() {
      const g = window.Coins?.state?.stats?.suika;
      return {
        bestScore: (g?.bestScore | 0),
        bestEasy: (g?.best_easy | 0),
        bestMedium: (g?.best_medium | 0),
        bestHard: (g?.best_hard | 0),
        games: (g?.games | 0),
        maxFruit: (g?.maxFruit | 0),
      };
    },
    render, persist,
  };

  function persist() {
    try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(snapshotState())); } catch (e) { /* 忽略 */ }
  }
  function restore() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey);
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.fruits) || s.fruits.some((f) => !(f.level >= 1 && f.level <= FRUITS.length))) return false;
      restoreState(s);
      return true;
    } catch (e) { return false; }
  }

  /* ── 输入：拖动落点、松手投放（鼠标悬停+点击等价）；爆破瞄准态点果引爆 ── */
  function bindInput() {
    if (!canvas) return;
    const evX = (e) => {
      const rect = canvas.getBoundingClientRect();
      return (e.clientX - rect.left) * (W / rect.width);
    };
    const evY = (e) => {
      const rect = canvas.getBoundingClientRect();
      return (e.clientY - rect.top) * (H / rect.height);
    };
    canvas.addEventListener('pointermove', (e) => {
      S.pointerX = evX(e);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (S.over || viewEl.classList.contains('hidden')) return;
      const x = evX(e), y = evY(e);
      S.pointerX = x;
      if (S.bombArmed) {
        // 瞄准态：点果引爆（就近命中），点空取消
        S.bombArmed = false;
        if (bombBtn) { bombBtn.classList.remove('armed'); bombBtn.textContent = '💣 爆破 ' + CONFIG.bombCost; }
        let hit = null, bestD = Infinity;
        for (const f of S.fruits) {
          const d = Math.hypot(f.x - x, f.y - y);
          if (d <= f.r * 1.05 && d < bestD) { hit = f; bestD = d; }
        }
        if (hit) detonate(hit);
        return;
      }
      drop(x);
    });
    if (bombBtn) {
      bombBtn.addEventListener('click', () => {
        if (S.over || !S.started) return;
        if (S.bombArmed) {
          S.bombArmed = false;
          bombBtn.classList.remove('armed');
          bombBtn.textContent = '💣 爆破 ' + CONFIG.bombCost;
          return;
        }
        const wallet = (window.Coins && window.Coins.state && window.Coins.state.wallet) | 0;
        if (wallet < CONFIG.bombCost) {
          S.hooks.onToast?.(`金币不足，爆破需要 ${CONFIG.bombCost} 金币`);
          return;
        }
        S.bombArmed = true;
        bombBtn.classList.add('armed');
        bombBtn.textContent = '💣 点水果爆破';
        S.hooks.onToast?.(`点选一个水果把它炸掉（消耗 ${CONFIG.bombCost} 金币），点空白取消`);
      });
    }
    if (btnRestart) {
      btnRestart.addEventListener('click', (e) => {
        // 第 68 轮：终局一键重开（进行中仍保留两段确认防误触）
        if (S.over) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          Svc.newGame();
          return;
        }
        if (e.currentTarget.classList.contains('armed')) {
          btnRestart.classList.remove('armed');
          btnRestart.textContent = '重新开始';
          Svc.newGame();
        } else {
          btnRestart.classList.add('armed');
          btnRestart.textContent = '确定重开？';
          clearTimeout(S._restartT);
          S._restartT = setTimeout(() => {
            btnRestart.classList.remove('armed');
            btnRestart.textContent = '重新开始';
          }, 2600);
        }
      });
    }
  }

  /* 水果皮肤（第 109 轮引入，第 110 轮改为真·套系立绘）：
     5 套 × 17 果独立美术，classic 默认皮肤置顶；未拥有的套系进店解锁 */
  const FRUIT_SETS = [
    { id: 'classic', name: '经典原色', price: 0, isDefault: true },
    { id: 'candy', name: '糖果甜心', price: 0 },
    { id: 'gold', name: '暗金岁月', price: 15 },
    { id: 'ocean', name: '深海蔚蓝', price: 25 },
    { id: 'neon', name: '霓虹幻彩', price: 40 },
  ];
  function setFruitSkin(id) {
    const st = FRUIT_SETS.find((x) => x.id === id);
    if (!st || !window.Coins) return false;
    const g = window.Coins.gameStats('suika');
    const owned = Array.isArray(g.ownedFruitSkins) ? g.ownedFruitSkins : ['classic'];
    const equip = () => { g.fruitSkin = id; window.Coins.commitStats(); render(); };
    if (owned.includes(id)) { equip(); window.TBAudio?.play('tap'); S.hooks.onToast?.(`🍎 已换上「${st.name}」`); return true; }
    if (window.Coins.spend(st.price, 'suika-fskin')) {
      g.ownedFruitSkins = owned.concat([id]);
      equip();
      window.TBAudio?.play('win');
      S.hooks.onToast?.(`🍎 解锁并换上「${st.name}」（-${st.price} 金币）`);
      return true;
    }
    S.hooks.onToast?.(`解锁「${st.name}」需要 ${st.price} 金币`);
    return false;
  }

  /* 果园图鉴（第 108 轮）：全 17 果的见过/合成过记录 */
  Svc.book = function book() {
    const g = window.Coins?.state?.stats?.suika || {};
    return {
      table: FRUITS.map((f) => ({ value: f.value, name: fruitName(f.value) })),
      seen: Array.isArray(g.fruitSeen) ? g.fruitSeen : [],
      made: Array.isArray(g.fruitMade) ? g.fruitMade : [],
    };
  };
  Svc.fruitSets = FRUIT_SETS;
  Svc.setFruitSkin = setFruitSkin;
  Svc.fruitSkin = () => (window.Coins?.state?.stats?.suika?.fruitSkin) || 'classic';
  Svc.ownedFruitSkins = () => (window.Coins?.state?.stats?.suika?.ownedFruitSkins) || ['classic'];
  window.GameSuika = Svc;

  /* ═══════ 测试接口（verify/探针使用；盲玩不允许调用） ═══════ */
  window.__suika = {
    config: CONFIG,
    fruits: FRUITS,
    snapshot() {
      return {
        fruits: S.fruits.map((f) => ({ level: f.level, x: f.x, y: f.y, vx: f.vx, vy: f.vy, squash: f.squash || 0, sleeping: !!f.sleeping })),
        score: S.score, drops: S.drops, coinsEarned: S.coinsEarned,
        queue: S.queue.slice(), runMilestones: Array.from(S.runMilestones),
        dangerMs: S.dangerMs, maxFruit: S.maxFruit, totalMerges: S.totalMerges,
        over: S.over, started: S.started, fx: S.particles.length, mode: S.mode,
      };
    },
    records() { return Svc.records(); },
    modes: MODES,
    chainLen() { return chainLen(); },
    newGame() { return Svc.newGame(); },
    drop(x) { return drop(x); },
    setPointer(x) { S.pointerX = x; },
    /** 同步推进物理 ms 毫秒（固定步长，确定性） */
    step(ms) {
      const n = Math.round((ms / 1000) / CONFIG.fixedDt);
      for (let i = 0; i < n && !S.over; i++) stepPhysics(CONFIG.fixedDt);
      render();
      return S.over;
    },
    /** 直接摆盘（verify 构造合成交汇/溢出判负用） */
    setupState(opts = {}) {
      S.mode = MODES[opts.mode] ? opts.mode : (MODES[S.mode] ? S.mode : 'easy');
      S.fruits = (opts.fruits || []).map((f) => makeFruit(f.level | 0, +f.x || 0, +f.y || 0, +f.vx || 0, +f.vy || 0));
      S.score = opts.score | 0;
      S.drops = opts.drops | 0;
      S.coinsEarned = opts.coinsEarned | 0;
      S.queue = Array.isArray(opts.queue) && opts.queue.length ? opts.queue.map((l) => l | 0) : [randomSpawnLevel(), randomSpawnLevel()];
      S.runMilestones = new Set(opts.runMilestones || []);
      S.dangerMs = opts.dangerMs | 0;
      S.maxFruit = opts.maxFruit | 0 || Math.max(2, ...S.fruits.map((f) => FRUITS[f.level - 1].value));
      S.totalMerges = opts.totalMerges | 0;
      S.over = false; S.started = true;
      S.startTs = Date.now(); S.elapsedMs = 0;
      S.lastDropTs = 0;
      hideOverlay();
      render();
      persist();
    },
    settleNow() { return settleGameOver(); },
  };
})();
