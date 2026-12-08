/* ═══════════════════════════════════════════════════════════════════
 *  蓝天大战（airfight）—— 竖版飞行射击，休闲第 9 款
 *  第 97 轮交付（第 96 轮调研 + 拍板：A 双轨 / 三选一进首版 / 命名蓝天大战）
 *
 *  玩法：单指拖动移动、自动开火；三档敌机 100/500/3000 分（1:5:30 街机骨架）；
 *        炸弹清屏（场上拾取，上限 3）；残骸短暂有碰撞（街机细节）。
 *  模式：无尽（1 命制）+ 闯关 20 关（三星当次达标即时授予——修 1945 被骂的强制重打）。
 *  局内成长：每 5 波三选一（火力/移速/炸弹+1）。
 *  经济（第 96 轮定稿）：💣 炸弹补给 8 币 / 🛡 护盾 3 秒 15 币 / ✨ 火力升满 10 币 /
 *        复活 20 币（一次）；闯关首通 min(5, 1+⌊关/5⌋)。
 *  设计依据：docs/飞机大战-调研与融合方案.md
 * ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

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
  let rngState = SEED != null ? SEED >>> 0 : (Date.now() & 0xffffffff) >>> 0;
  const rng = () => { rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0; return rngState / 4294967296; };

  const CONFIG = {
    storageKey: 'airfight.state.v1',
    W: 360, H: 580,
    levelCount: 20,
    playerSpeed: 320, fireInterval: 0.16,
    bombMax: 3, bombCost: 8, shieldCost: 15, laserCost: 20, // 第 101 轮：复活/金币火力撤除（火力只来自 ⚡ 拾取）
    shieldMs: 3000,
    upgradeEveryWaves: 5,
  };

  /* 三档敌机（1:5:30 分值街机骨架）+ 残骸短暂有碰撞 */
  const ENEMY = {
    e1: { r: 14, hp: 1, score: 100, speed: 105, drop: 0.03, wreckMs: 250 },
    e2: { r: 22, hp: 5, score: 500, speed: 72, drop: 0.10, wreckMs: 350, shootEvery: 2.1 },
    e3: { r: 36, hp: 20, score: 3000, speed: 40, drop: 0.40, wreckMs: 500, shootEvery: 1.5 },
  };

  /* ── DOM ── */
  const viewEl = document.getElementById('view-airfightgame');
  const canvas = document.getElementById('af-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const overlayEl = document.getElementById('af-overlay');
  const overlayBigEl = document.getElementById('af-overlay-big');
  const overlaySubEl = document.getElementById('af-overlay-sub');
  const upgEl = document.getElementById('af-upgrade');
  const scoreEl = document.getElementById('af-score');
  const waveEl = document.getElementById('af-wave');
  const bombsEl = document.getElementById('af-bombs');
  const earnEl = document.getElementById('af-earn');

  /* 飞机皮肤（第 102 轮）：9 款——3 免费（苍穹/赤焰/雪鸮）+ 6 金币 */
  const SKINS = [
    { id: 'plane-player', name: '苍穹', price: 0 },
    { id: 'skin-2', name: '赤焰', price: 0 },
    { id: 'skin-3', name: '雪鸮', price: 0 },
    { id: 'skin-4', name: '翠影', price: 20 },
    { id: 'skin-5', name: '暗夜', price: 30 },
    { id: 'skin-6', name: '鎏金', price: 45 },
    { id: 'skin-7', name: '紫电', price: 60 },
    { id: 'skin-8', name: '樱花', price: 80 },
    { id: 'skin-9', name: '龙纹', price: 100 },
  ];
  function useSkin(id) {
    const st = SKINS.find((x) => x.id === id);
    if (!st || !window.Coins) return false;
    const g = window.Coins.gameStats('airfight');
    const owned = Array.isArray(g.ownedSkins) ? g.ownedSkins : ['plane-player'];
    const equip = () => {
      g.activeSkin = id;
      window.Coins.commitStats();
      S.activeSkin = id;
      render();
    };
    if (owned.includes(id)) {
      equip();
      window.TBAudio?.play('tap');
      S.hooks.onToast?.(`✈️ 已换上「${st.name}」`);
      return true;
    }
    if (window.Coins.spend(st.price, 'af-skin')) {
      g.ownedSkins = owned.concat([id]);
      equip();
      window.TBAudio?.play('win');
      S.hooks.onToast?.(`✈️ 解锁并换上「${st.name}」（-${st.price} 金币）`);
      return true;
    }
    S.hooks.onToast?.(`解锁「${st.name}」需要 ${st.price} 金币`);
    return false;
  }

  /* ── 精灵（生图管线；未就绪回落矢量绘制） ── */
  const IMGS = {};
  for (const n of ['plane-player', 'plane-e1', 'plane-e2', 'plane-e3', 'plane-bg', ...SKINS.map((s) => s.id)]) {
    const img = new Image();
    img.src = 'img/' + n + '.png';
    img.onload = () => { IMGS[n] = img; };
    IMGS[n] = null;
  }

  /* ── 状态 ── */
  const S = {
    mode: 'endless', levelIndex: 0,
    running: false, over: false, started: false,
    /* 第 115 轮：离场/切后台暂停——原先 rAF 常驻、S.running 不停，返回后子弹声持续（用户反馈） */
    player: { x: CONFIG.W / 2, y: CONFIG.H - 90, power: 1, speedMul: 1, shieldMs: 0, alive: true },
    bullets: [], enemyBullets: [], enemies: [], pickups: [], particles: [], fx: [],
    score: 0, wave: 1, kills: 0, hits: 0, bombs: 1, coinsEarned: 0,
    spawnT: 0, fireT: 0, levelQuota: 0, levelDone: false,
    revived: false, shakeMs: 0,
    elapsedMs: 0, startTs: 0,
    upgPending: false,
    hooks: {}, newAchievements: null,
    _restartT: null,
  };

  /* ── 关卡配置（20 关：波数/刷怪节奏/敌型权重渐进） ── */
  function levelCfg(li) {
    const waves = 3 + Math.floor(li / 2);
    return {
      waves,
      spawnEvery: Math.max(0.45, 1.15 - li * 0.03),
      w1: Math.max(30, 85 - li * 3), w2: li >= 2 ? 12 + li * 2 : 0, w3: li >= 4 ? 3 + li : 0,
    };
  }

  /* ═══════ 实体生成 ═══════ */
  // 第 105 轮：波次升温——初速 55%、约 7 波爬到全速；开局节奏慢热（用户："一开始太快/太多"）
  function warmScale() { return Math.min(1, 0.55 + (S.wave - 1) * 0.075); }
  function maxEnemies() { return Math.min(14, 3 + Math.floor((S.wave - 1) / 2)); }
  function spawnEnemy(type, x, y) {
    const def = ENEMY[type];
    const sx = x != null ? x : 24 + rng() * (CONFIG.W - 48);
    const e = {
      type, x: sx, y: y != null ? y : -def.r - 4, r: def.r, hp: def.hp, score: def.score,
      vy: def.speed * warmScale() * (1 + (S.wave - 1) * 0.02), vx: (rng() - 0.5) * 30,
      shootT: def.shootEvery ? def.shootEvery * (0.6 + rng() * 0.8) : 0,
      dead: false, wreckMs: 0,
    };
    S.enemies.push(e);
    return e;
  }
  function spawnPickup(x, y, kind) {
    // 第 99 轮"吃东西"：💣炸弹/⚡火力/🛡护盾/⭐加分 四种拾取
    const kinds = ['bomb', 'power', 'star', 'shield'];
    const k = kind || kinds[Math.floor(rng() * kinds.length)];
    S.pickups.push({ x, y, r: 11, vy: 55, kind: k });
  }
  function burst(x, y, color, n = 12) {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, sp = 60 + rng() * 220;
      S.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + rng() * 0.3, max: 0.8, color });
    }
  }

  /* ═══════ 逻辑步 ═══════ */
  function step(dt) {
    if (!S.running || S.over || S.upgPending) return;
    const p = S.player;
    if (p.shieldMs > 0) p.shieldMs = Math.max(0, p.shieldMs - dt * 1000);
    // 自动开火
    S.fireT -= dt;
    if (S.fireT <= 0 && p.alive) {
      S.fireT = CONFIG.fireInterval;
      const pw = p.power;
      const mk = (dx, vy = -520) => S.bullets.push({ x: p.x + dx, y: p.y - 18, vx: 0, vy, r: 4 });
      if (pw === 1) mk(0);
      else if (pw === 2) { mk(-8); mk(8); }
      else if (pw === 3) { mk(0); mk(-11, -500); mk(11, -500); }
      else { mk(0); mk(-11, -500); mk(11, -500); mk(-20, -430); mk(20, -430); }
      // ① 发射口焰（60ms 金白光斑）
      S.fx.push({ type: 'muzzle', x: p.x, y: p.y - 22, t: 0.06, dur: 0.06, seed: rng() * 6 });
      window.TBAudio?.play('tap', { rate: 1.9 });
    }
    // 刷怪（第 105 轮：慢热开局——同屏上限随波次放宽、出生间隔先疏后密）
    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      const cfg = levelCfg(S.levelIndex);
      const endless = S.mode === 'endless';
      const alive = S.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);
      if ((endless || S.kills < S.levelQuota) && alive < maxEnemies()) {
        S.spawnT = cfg.spawnEvery * (2.0 - warmScale()) * (endless ? Math.max(0.6, 1 - (S.wave - 1) * 0.04) : 1);
        const w1 = cfg.w1, w2 = cfg.w2 + (endless ? S.wave * 2 : 0), w3 = cfg.w3 + (endless ? S.wave : 0);
        const roll = rng() * (w1 + w2 + w3);
        spawnEnemy(roll < w1 ? 'e1' : roll < w1 + w2 ? 'e2' : 'e3');
      } else if (alive >= maxEnemies()) {
        S.spawnT = 0.4; // 满员就等
      }
    }
    // 玩家子弹
    for (const b of S.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      for (const e of S.enemies) {
        if (e.dead) continue;
        const dx = b.x - e.x, dy = b.y - e.y;
        if (dx * dx + dy * dy < (e.r + b.r) ** 2) {
          b.dead = true; e.hp -= 1;
          burst(b.x, b.y, '#ffd27a', 3);
          // ③ 命中爆花（120ms：白芯闪 → 8 向光线）
          S.fx.push({ type: 'spark', x: b.x, y: b.y, t: 0.12, dur: 0.12, seed: rng() * 6 });
          if (e.hp <= 0) {
            e.dead = true; e.wreckMs = ENEMY[e.type].wreckMs;
            S.kills++;
            S.score += e.score + (S.wave - 1) * 10;
            burst(e.x, e.y, e.type === 'e3' ? '#b18cff' : '#ff9a6a', e.type === 'e3' ? 26 : 12);
            window.TBAudio?.play('skill-blast', { rate: e.type === 'e1' ? 1.7 : e.type === 'e2' ? 1.3 : 0.9 });
            if (rng() < ENEMY[e.type].drop) spawnPickup(e.x, e.y);
            if (S.mode === 'endless' && S.kills % 10 === 0) onWaveUp();
            if (S.mode === 'levels' && S.kills >= S.levelQuota && !S.levelDone) levelComplete();
          }
          break;
        }
      }
    }
    // 敌机
    for (const e of S.enemies) {
      if (e.dead) { e.wreckMs -= dt * 1000; continue; }
      e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.x < e.r || e.x > CONFIG.W - e.r) e.vx *= -1;
      const def = ENEMY[e.type];
      if (def.shootEvery) {
        e.shootT -= dt;
        if (e.shootT <= 0 && e.y > 20 && e.y < CONFIG.H * 0.6) {
          e.shootT = def.shootEvery * (0.8 + rng() * 0.5);
          const ang = Math.atan2(p.y - e.y, p.x - e.x);
          const sp = 175;
          S.enemyBullets.push({ x: e.x, y: e.y + e.r * 0.6, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 5, kind: e.type === 'e3' ? 'purple' : 'red' });
        }
      }
      // 残骸/本体碰撞（街机细节：残骸短暂有碰撞判定）
      const dx = p.x - e.x, dy = p.y - e.y;
      if (dx * dx + dy * dy < (e.r + 10) ** 2) hitPlayer(e.dead ? 1 : 2);
      if (e.y > CONFIG.H + 60) e.dead = true, e.wreckMs = 0;
    }
    S.enemies = S.enemies.filter((e) => !e.dead || e.wreckMs > 0);
    // 敌弹
    for (const b of S.enemyBullets) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      const dx = p.x - b.x, dy = p.y - b.y;
      if (dx * dx + dy * dy < (b.r + 9) ** 2) { b.dead = true; hitPlayer(1); }
    }
    S.enemyBullets = S.enemyBullets.filter((b) => !b.dead && b.y < CONFIG.H + 20);
    // 拾取（第 99 轮"吃东西"：四种道具各有实效）
    for (const k of S.pickups) {
      k.y += k.vy * dt;
      const dx = p.x - k.x, dy = p.y - k.y;
      if (dx * dx + dy * dy < (k.r + 16) ** 2) {
        k.dead = true;
        if (k.kind === 'bomb') {
          if (S.bombs < CONFIG.bombMax) S.bombs++;
          S.hooks.onToast?.('💣 炸弹 +1');
        } else if (k.kind === 'power') {
          if (p.power < 4) {
            p.power++;
            // ④ 升级瞬间：弹种色环外扩
            S.fx.push({ type: 'levelup', x: p.x, y: p.y, t: 0.5, dur: 0.5, color: '#7fe7ff' });
            S.hooks.onToast?.(`⚡ 火力 Lv.${p.power} · 子弹变化！`);
          } else { S.score += 300; S.hooks.onToast?.('⚡ 火力已满 +300 分'); }
        } else if (k.kind === 'shield') {
          p.shieldMs = CONFIG.shieldMs;
          S.hooks.onToast?.('🛡 护盾 3 秒');
        } else {
          S.score += 500;
          S.hooks.onToast?.('⭐ +500 分');
        }
        S.score += 50;
        window.TBAudio?.play('coin', { rate: k.kind === 'power' ? 1.35 : 1.1 });
      }
    }
    S.pickups = S.pickups.filter((k) => !k.dead && k.y < CONFIG.H + 20);
    // 粒子 + 动效衰减
    for (const pt of S.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt; }
    S.particles = S.particles.filter((pt) => pt.life > 0);
    for (const f of S.fx) f.t -= dt;
    S.fx = S.fx.filter((f) => f.t > 0);
    if (S.shakeMs > 0) S.shakeMs = Math.max(0, S.shakeMs - dt * 1000);
    S.bullets = S.bullets.filter((b) => !b.dead && b.y > -20);
    S.elapsedMs = S.started && !S.over ? Date.now() - S.startTs : S.elapsedMs;
  }

  function hitPlayer(dmg) {
    const p = S.player;
    if (p.shieldMs > 0) return;
    S.hits += dmg;
    burst(p.x, p.y, '#ff7a6a', 10);
    window.TBAudio?.play('error', { rate: 1.2 });
    if (S.hits >= 3) {
      p.alive = false;
      burst(p.x, p.y, '#ffd27a', 26);
      S.shakeMs = 260;
      window.TBAudio?.play('skill-blast', { rate: 0.8 });
      settleGameOver();
    }
  }

  function onWaveUp() {
    S.wave++;
    if (S.wave % CONFIG.upgradeEveryWaves === 0) showUpgrade();
    window.TBAudio?.play('line');
  }

  function levelComplete() {
    S.levelDone = true;
    S.over = true;
    S.running = false;
    const star = S.hits === 0 ? 3 : S.hits <= 3 ? 2 : 1;
    let firstCoins = 0;
    if (window.Coins) {
      const g = window.Coins.gameStats('airfight');
      g.clears = (g.clears | 0) + 1;
      if (S.levelIndex + 1 > (g.bestLevel | 0)) g.bestLevel = S.levelIndex + 1;
      g['stars' + (S.levelIndex + 1)] = Math.max(star, g['stars' + (S.levelIndex + 1)] | 0);
      if (star === 3) g.threeStars = (g.threeStars | 0) + 1;
      const lv = window.Coins.claimGameLevel('airfight', S.levelIndex, Math.min(5, 1 + Math.floor((S.levelIndex + 1) / 5)));
      firstCoins = lv.coins;
      S.coinsEarned += lv.coins;
      const res = window.Coins.claimGameFinish({ moves: S.wave, score: S.score, isRecord: star === 3 });
      S.coinsEarned += res.total | 0;
      S.newAchievements = window.Coins.commitStats();
    }
    persist();
    render();
    if (overlayBigEl) overlayBigEl.textContent = S.levelIndex >= CONFIG.levelCount - 1 ? '🎉 二十关全通！' : `🎉 第 ${S.levelIndex + 1} 关通关！`;
    if (overlaySubEl) {
      overlaySubEl.innerHTML =
        `得分 <b>${S.score.toLocaleString('en-US')}</b> · 击破 <b>${S.kills}</b> · 中弹 <b>${S.hits}</b> · 星级 <b>${'★'.repeat(star)}${'☆'.repeat(3 - star)}</b> · 本局金币 +${S.coinsEarned}` +
        (firstCoins ? `<br>🎁 首通奖励 +${firstCoins}` : '');
    }
    if (overlayEl) overlayEl.classList.remove('hidden');
    window.TBAudio?.play('win');
    S.hooks.onGameEnd?.({ game: 'airfight', mode: S.mode, levelIndex: S.levelIndex, score: S.score, star, coinsEarned: S.coinsEarned });
    if (S.newAchievements?.length) S.hooks.onAchievements?.(S.newAchievements);
  }

  function settleGameOver() {
    S.over = true;
    S.running = false;
    S.elapsedMs = Date.now() - S.startTs;
    let isRecord = false;
    if (window.Coins) {
      const g = window.Coins.gameStats('airfight');
      g.totalScore = (g.totalScore | 0) + S.score;
      g.kills = (g.kills | 0) + S.kills;
      if (S.mode === 'endless' && S.score > (g.bestScore | 0)) { g.bestScore = S.score; isRecord = true; }
      const res = window.Coins.claimGameFinish({ moves: S.wave, score: S.score, isRecord });
      S.coinsEarned += res.total | 0;
      S.newAchievements = window.Coins.commitStats();
    }
    persist();
    render();
    if (overlayBigEl) overlayBigEl.textContent = '💥 坠机！';
    if (overlaySubEl) {
      overlaySubEl.innerHTML = `得分 <b>${S.score.toLocaleString('en-US')}</b> · 坚持 <b>${S.wave}</b> 波 · 击破 <b>${S.kills}</b> · 本局金币 +${S.coinsEarned}`;
    }
    if (overlayEl) overlayEl.classList.remove('hidden');
    S.hooks.onGameEnd?.({ game: 'airfight', mode: S.mode, levelIndex: S.levelIndex, score: S.score, wave: S.wave, coinsEarned: S.coinsEarned });
    if (S.newAchievements?.length) S.hooks.onAchievements?.(S.newAchievements);
  }

  /* ── 三选一升级 ── */
  function showUpgrade() {
    S.upgPending = true;
    if (!upgEl) return;
    upgEl.classList.remove('hidden');
    const opts = [
      { id: 'power', txt: '🔥 火力 +1' },
      { id: 'speed', txt: '💨 移速 +20%' },
      { id: 'bomb', txt: '💣 炸弹上限 +1 且补满' },
    ];
    upgEl.innerHTML = '<div class="big">波次奖励 · 三选一</div>' + opts.map((o) => `<button data-upg="${o.id}">${o.txt}</button>`).join('');
  }
  function pickUpgrade(id) {
    if (id === 'power') S.player.power = Math.min(4, S.player.power + 1);
    if (id === 'speed') S.player.speedMul = Math.min(1.8, S.player.speedMul + 0.2);
    if (id === 'bomb') { S.bombs = CONFIG.bombMax; }
    S.upgPending = false;
    if (upgEl) upgEl.classList.add('hidden');
    window.TBAudio?.play('win');
    render();
  }

  /* ── 道具（金币制） ── */
  function useBomb() {
    if (!S.running || S.over) return false;
    if (S.bombs <= 0) {
      // 炸弹补给：8 币
      if (window.Coins && window.Coins.spend(CONFIG.bombCost, 'af-bomb')) {
        S.bombs = 1; S.coinsEarned -= CONFIG.bombCost;
        window.TBAudio?.play('coin');
        S.hooks.onToast?.(`💣 炸弹补给（-${CONFIG.bombCost} 金币）`);
        render();
        return true;
      }
      S.hooks.onToast?.('没有炸弹了（补给 8 金币）');
      return false;
    }
    S.bombs--;
    S.shakeMs = 320;
    // 第 101 轮：炸弹特效炫化——全屏闪 + 三重冲击环 + 双色粒子雨
    S.fx.push({ type: 'flash', t: 0.35, dur: 0.35 });
    for (let i = 0; i < 3; i++) S.fx.push({ type: 'shock', x: S.player.x, y: S.player.y, t: 0.5 + i * 0.12, dur: 0.5, seed: i });
    for (const e of S.enemies) {
      if (e.dead) continue;
      e.hp -= 8;
      if (e.hp <= 0) {
        e.dead = true; e.wreckMs = ENEMY[e.type].wreckMs;
        S.kills++; S.score += e.score;
        burst(e.x, e.y, '#ffd27a', 18);
        S.fx.push({ type: 'spark', x: e.x, y: e.y, t: 0.14, dur: 0.14, seed: rng() * 6 });
        if (S.mode === 'levels' && S.kills >= S.levelQuota && !S.levelDone) levelComplete();
      }
    }
    S.enemyBullets = [];
    burst(S.player.x, S.player.y, '#7fe7ff', 30);
    burst(S.player.x, S.player.y, '#ffd27a', 24);
    window.TBAudio?.play('skill-blast');
    window.TBAudio?.play('win', { rate: 1.5 });
    if (S.mode === 'endless') while (S.kills > 0 && S.kills % 10 === 0 && S.wave < 1 + Math.floor(S.kills / 10)) onWaveUp();
    render();
    return true;
  }
  function useShield() {
    if (!S.running || S.over) return false;
    if (window.Coins && window.Coins.spend(CONFIG.shieldCost, 'af-shield')) {
      S.player.shieldMs = CONFIG.shieldMs;
      S.coinsEarned -= CONFIG.shieldCost;
      window.TBAudio?.play('skill-freeze');
      S.hooks.onToast?.(`🛡 护盾 3 秒（-${CONFIG.shieldCost} 金币）`);
      return true;
    }
    S.hooks.onToast?.(`护盾需要 ${CONFIG.shieldCost} 金币`);
    return false;
  }
  function useLaser() {
    // 第 101 轮：⚡ 激光（20 币）——全高光束扫射玩家所在列，炫目且救命
    if (!S.running || S.over) return false;
    if (window.Coins && window.Coins.spend(CONFIG.laserCost, 'af-laser')) {
      S.coinsEarned -= CONFIG.laserCost;
      const p = S.player;
      S.fx.push({ type: 'laser', x: p.x, t: 0.5, dur: 0.5 });
      for (const e of S.enemies) {
        if (e.dead) continue;
        if (Math.abs(e.x - p.x) < 48) {
          e.hp -= 10;
          if (e.hp <= 0) {
            e.dead = true; e.wreckMs = ENEMY[e.type].wreckMs;
            S.kills++; S.score += e.score;
            burst(e.x, e.y, '#7fe7ff', 16);
            S.fx.push({ type: 'spark', x: e.x, y: e.y, t: 0.14, dur: 0.14, seed: rng() * 6 });
            if (S.mode === 'levels' && S.kills >= S.levelQuota && !S.levelDone) levelComplete();
          }
        }
      }
      S.shakeMs = 180;
      window.TBAudio?.play('skill-blast', { rate: 1.5 });
      S.hooks.onToast?.(`⚡ 激光扫射（-${CONFIG.laserCost} 金币）`);
      render();
      return true;
    }
    S.hooks.onToast?.(`激光需要 ${CONFIG.laserCost} 金币`);
    return false;
  }

  /* ═══════ 渲染 ═══════ */
  function drawPlane(x, y, r, imgName, color, up) {
    const img = IMGS[imgName];
    if (img) {
      // 美术已定朝向（玩家机头朝上、敌机机头朝下）——原样绘制，不再旋转
      ctx.save();
      ctx.translate(x, y);
      ctx.drawImage(img, -r * 1.35, -r * 1.35, r * 2.7, r * 2.7);
      ctx.restore();
      return;
    }
    // 矢量回落（生图未就绪）
    ctx.save();
    ctx.translate(x, y);
    if (!up) ctx.rotate(Math.PI);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3); ctx.lineTo(r, r); ctx.lineTo(0, r * 0.5); ctx.lineTo(-r, r);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(-r * 0.18, -r * 0.6, r * 0.36, r * 1.1);
    ctx.restore();
  }
  /* ── 子弹绘制（第 100 轮设计稿实装）：白芯 + 同色辉光 + 尾焰拖尾 三层 ── */
  const BULLET_STYLE = {
    1: { core: 'rgba(185,243,255,.95)', main: '#2fd0ff', glow: 'rgba(47,208,255,.85)', w: 6, h: 15 },
    2: { core: 'rgba(216,255,233,.95)', main: '#2fe6a8', glow: 'rgba(47,230,168,.85)', w: 7, h: 17 },
    3: { core: 'rgba(255,243,200,.95)', main: '#ffc23c', glow: 'rgba(255,194,60,.9)', w: 9, h: 21 },
    4: { core: 'rgba(255,227,246,.95)', main: '#ff7ad9', glow: 'rgba(255,122,217,.9)', w: 13, h: 23 },
  };
  function drawBullet(b, pw, ts) {
    const st = BULLET_STYLE[pw] || BULLET_STYLE[1];
    const pulse = 1 + 0.1 * Math.sin(ts * 12 + b.x * 0.05);
    // ② 尾焰拖尾（渐隐光带）
    const g = ctx.createLinearGradient(0, b.y + 2, 0, b.y + 34);
    g.addColorStop(0, st.glow);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(b.x - st.w * 0.35, b.y + 2, st.w * 0.7, 32);
    // 辉光 + 弹体
    ctx.shadowColor = st.main;
    ctx.shadowBlur = 10 * pulse;
    ctx.fillStyle = st.main;
    ctx.beginPath();
    ctx.roundRect(b.x - st.w / 2, b.y - st.h / 2, st.w, st.h, st.w / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // 白芯
    ctx.fillStyle = st.core;
    ctx.beginPath();
    ctx.roundRect(b.x - st.w * 0.16, b.y - st.h * 0.38, st.w * 0.32, st.h * 0.62, st.w * 0.16);
    ctx.fill();
    if (pw === 4) {
      // Lv4 电弧环
      ctx.strokeStyle = 'rgba(255,150,230,.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, st.w * 0.95, st.h * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  function drawFx(ts) {
    for (const f of S.fx) {
      const k = Math.min(1, Math.max(0, f.t / f.dur));
      if (f.type === 'muzzle') {
        const r = 10 + (1 - k) * 8;
        const g = ctx.createRadialGradient(f.x, f.y, 1, f.x, f.y, r);
        g.addColorStop(0, 'rgba(255,244,200,.95)');
        g.addColorStop(0.5, 'rgba(255,190,80,.55)');
        g.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.fill();
      } else if (f.type === 'spark') {
        const r = 5 + (1 - k) * 16;
        ctx.globalAlpha = k;
        const g = ctx.createRadialGradient(f.x, f.y, 1, f.x, f.y, r + 6);
        g.addColorStop(0, '#fff');
        g.addColorStop(0.35, 'rgba(255,215,140,.9)');
        g.addColorStop(1, 'rgba(255,120,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(f.x, f.y, r + 6, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,225,160,.85)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + f.seed;
          ctx.beginPath();
          ctx.moveTo(f.x + Math.cos(a) * r * 0.5, f.y + Math.sin(a) * r * 0.5);
          ctx.lineTo(f.x + Math.cos(a) * (r + 10 * (1 - k)), f.y + Math.sin(a) * (r + 10 * (1 - k)));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (f.type === 'levelup') {
        const r = (1 - k) * 46;
        ctx.globalAlpha = k;
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.type === 'flash') {
        // 炸弹全屏闪
        ctx.globalAlpha = k * 0.55;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, CONFIG.W, CONFIG.H);
        ctx.globalAlpha = 1;
      } else if (f.type === 'shock') {
        // 炸弹冲击环（双色交替）
        const r = (1 - k) * CONFIG.W * 0.92;
        ctx.globalAlpha = k * 0.85;
        ctx.strokeStyle = f.seed % 2 ? '#7fe7ff' : '#ffd27a';
        ctx.lineWidth = 4 * k + 1;
        ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.type === 'laser') {
        // 激光：全高双层光柱
        const w = 30 + 26 * k;
        const g = ctx.createLinearGradient(f.x - w, 0, f.x + w, 0);
        g.addColorStop(0, 'rgba(127,231,255,0)');
        g.addColorStop(0.5, `rgba(160,240,255,${0.8 * k})`);
        g.addColorStop(1, 'rgba(127,231,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(f.x - w, 0, w * 2, CONFIG.H);
        ctx.fillStyle = `rgba(255,255,255,${0.9 * k})`;
        ctx.fillRect(f.x - 3, 0, 6, CONFIG.H);
      }
    }
  }
  function render() {
    if (!ctx) return;
    const W = CONFIG.W, H = CONFIG.H;
    const ts = performance.now() / 1000;
    ctx.save();
    if (S.shakeMs > 0) ctx.translate((rng() - 0.5) * 6, (rng() - 0.5) * 6);
    // 背景
    if (IMGS['plane-bg']) ctx.drawImage(IMGS['plane-bg'], 0, 0, W, H);
    else { ctx.fillStyle = '#0d1424'; ctx.fillRect(0, 0, W, H); }
    // 拾取（"吃东西"图标）
    for (const k of S.pickups) {
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText({ bomb: '💣', power: '⚡', shield: '🛡', star: '⭐' }[k.kind] || '💣', k.x, k.y);
    }
    // 敌机
    for (const e of S.enemies) {
      const alpha = e.dead ? Math.max(0, e.wreckMs / ENEMY[e.type].wreckMs) : 1;
      ctx.globalAlpha = alpha;
      drawPlane(e.x, e.y, e.r, 'plane-' + e.type, e.type === 'e1' ? '#e5484d' : e.type === 'e2' ? '#f79226' : '#8e5bd8', false);
      if (e.dead) { ctx.globalAlpha = alpha * 0.5; ctx.fillStyle = '#ffb46a'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1.4 - alpha * 0.4), 0, Math.PI * 2); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    // 子弹（第 100 轮：三层结构白芯+辉光+尾焰，随火力变色变形态）
    for (const b of S.bullets) drawBullet(b, S.player.power, ts);
    // 敌弹（猩红光弹 / 紫电环绕弹）
    for (const b of S.enemyBullets) {
      if (b.kind === 'purple') {
        const g = ctx.createRadialGradient(b.x - 2, b.y - 2, 1, b.x, b.y, 12);
        g.addColorStop(0, '#e7d2ff'); g.addColorStop(0.45, '#a86aff'); g.addColorStop(1, 'rgba(91,35,183,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(b.x, b.y, 12, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(190,150,255,.7)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -ts * 30;
        ctx.beginPath(); ctx.arc(b.x, b.y, 16, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const g = ctx.createRadialGradient(b.x - 1.5, b.y - 1.5, 1, b.x, b.y, 9);
        g.addColorStop(0, '#ffd2c2'); g.addColorStop(0.5, '#ff6a4a'); g.addColorStop(1, 'rgba(183,44,23,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(b.x, b.y, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,230,.9)';
        ctx.beginPath(); ctx.arc(b.x - 1, b.y - 1, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 玩家
    const p = S.player;
    if (p.alive) {
      const skinId = S.activeSkin && IMGS[S.activeSkin] ? S.activeSkin : 'plane-player';
      drawPlane(p.x, p.y, 18, skinId, '#2ee6c6', true);
      if (p.shieldMs > 0) {
        ctx.strokeStyle = 'rgba(127,231,255,.8)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // 粒子 + 动效层
    for (const pt of S.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    drawFx(ts);
    ctx.restore();
  }

  function renderHud() {
    const scoreE = document.getElementById('af-score');
    const waveE = document.getElementById('af-wave');
    if (scoreE) scoreE.textContent = S.score.toLocaleString('en-US');
    if (waveE) waveE.textContent = S.mode === 'levels' ? `${S.kills}/${S.levelQuota}` : `第 ${S.wave} 波`;
    const bb = document.getElementById('af-bomb');
    if (bb && bb.querySelector('span')) bb.querySelector('span').textContent = S.bombs > 0 ? `投弹 ×${S.bombs}` : `补给 · ${CONFIG.bombCost}`;
    // 右栏战况（第 101 轮）
    const stats = document.getElementById('af-rail-stats');
    if (stats) {
      const pw = S.player.power;
      const glyph = ['', '▮', '▮▮', '▮▮▮', '▮▮▮▮▮'][pw] || '';
      stats.innerHTML =
        `<div class="af-stat"><div class="k">击落</div><div class="v">${S.kills}</div></div>` +
        `<div class="af-stat"><div class="k">子弹 Lv.${pw}</div><div class="v bullet lv${pw}">${glyph}</div></div>` +
        `<div class="af-stat"><div class="k">护盾</div><div class="v">${S.player.shieldMs > 0 ? Math.ceil(S.player.shieldMs / 1000) + 's' : '—'}</div></div>` +
        `<div class="af-stat"><div class="k">中弹</div><div class="v">${S.hits}/3</div></div>` +
        `<div class="af-stat"><div class="k">本局金币</div><div class="v">${(S.coinsEarned >= 0 ? '+' : '') + S.coinsEarned}</div></div>`;
    }
  }

  /* ═══════ 主循环 ═══════ */
  let lastTs = 0, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!S.running) { lastTs = ts; return; }
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    acc += dt;
    const fixed = 1 / 60;
    while (acc >= fixed) { step(fixed); acc -= fixed; }
    render();
    renderHud();
  }

  /* ═══════ 存档 ═══════ */
  function snapshotState() {
    return {
      mode: S.mode, levelIndex: S.levelIndex,
      player: { ...S.player }, bullets: S.bullets, enemyBullets: S.enemyBullets,
      enemies: S.enemies, pickups: S.pickups,
      score: S.score, wave: S.wave, kills: S.kills, hits: S.hits,
      bombs: S.bombs, coinsEarned: S.coinsEarned,
      levelQuota: S.levelQuota, levelDone: S.levelDone,
      revived: S.revived, over: S.over, started: S.started, running: false,
      elapsedMs: S.elapsedMs,
    };
  }
  function persist() {
    try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(snapshotState())); } catch (e) { /* 忽略 */ }
  }
  function restore() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey);
      if (!raw) return false;
      const s = JSON.parse(raw);
      if (!s || !s.player) return false;
      Object.assign(S, s);
      S.running = false;
      S.startTs = S.started && !S.over ? Date.now() - S.elapsedMs : 0;
      render(); renderHud();
      return true;
    } catch (e) { return false; }
  }
  function hideOverlay() { overlayEl && overlayEl.classList.add('hidden'); }

  /* ═══════ 对外 ═══════ */
  function newGame(mode, levelIndex = 0) {
    S.mode = mode === 'levels' ? 'levels' : 'endless';
    S.levelIndex = Math.min(Math.max(levelIndex | 0, 0), CONFIG.levelCount - 1);
    const cfg = levelCfg(S.levelIndex);
    S.player = { x: CONFIG.W / 2, y: CONFIG.H - 90, power: 1, speedMul: 1, shieldMs: 1500, alive: true };
    S.bullets = []; S.enemyBullets = []; S.enemies = []; S.pickups = []; S.particles = [];
    S.score = 0; S.wave = 1; S.kills = 0; S.hits = 0;
    S.bombs = 1; S.coinsEarned = 0;
    S.spawnT = 0.6; S.fireT = 0;
    S.levelQuota = S.mode === 'levels' ? cfg.waves * 8 : 0;
    S.levelDone = false;
    S.revived = false;
    S.over = false; S.started = true; S.running = true;
    S.startTs = Date.now(); S.elapsedMs = 0;
    S.upgPending = false;
    if (upgEl) upgEl.classList.add('hidden');
    hideOverlay();
    rngState = (SEED != null ? SEED : (Date.now() & 0xffffffff)) >>> 0;
    render(); renderHud();
    persist();
    S.hooks.onGameStart?.();
    window.TBAudio?.play('tap');
  }

  const W = {
    init(hooks) {
      S.hooks = hooks || {};
      S.activeSkin = (window.Coins?.state?.stats?.airfight?.activeSkin) || 'plane-player';
      if (!restore()) newGame('endless', 0);
      // 拖动移动（手指按住跟随）
      let dragging = false;
      const toLocal = (e) => {
        const rect = canvas.getBoundingClientRect();
        return { x: (e.clientX - rect.left) * (CONFIG.W / rect.width), y: (e.clientY - rect.top) * (CONFIG.H / rect.height) };
      };
      canvas.addEventListener('pointerdown', (e) => {
        if (!S.running) return;
        dragging = true;
        const pt = toLocal(e);
        S.player.x = Math.max(18, Math.min(CONFIG.W - 18, pt.x));
        S.player.y = Math.max(40, Math.min(CONFIG.H - 24, pt.y));
        render();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!dragging || !S.running) return;
        const pt = toLocal(e);
        S.player.x = Math.max(18, Math.min(CONFIG.W - 18, pt.x));
        S.player.y = Math.max(40, Math.min(CONFIG.H - 24, pt.y));
      });
      window.addEventListener('pointerup', () => { dragging = false; });
      // 键盘（桌面测试）
      window.addEventListener('keydown', (e) => {
        if (!S.running || !viewEl || viewEl.classList.contains('hidden')) return;
        const k = e.key;
        const stepPx = 18;
        if (k === 'ArrowLeft' || k === 'a') S.player.x = Math.max(18, S.player.x - stepPx);
        if (k === 'ArrowRight' || k === 'd') S.player.x = Math.min(CONFIG.W - 18, S.player.x + stepPx);
        if (k === 'ArrowUp' || k === 'w') S.player.y = Math.max(40, S.player.y - stepPx);
        if (k === 'ArrowDown' || k === 's') S.player.y = Math.min(CONFIG.H - 24, S.player.y + stepPx);
      });
      document.getElementById('af-bomb')?.addEventListener('click', () => useBomb());
      document.getElementById('af-shield')?.addEventListener('click', () => useShield());
      document.getElementById('af-laser')?.addEventListener('click', () => useLaser());
      // 第 101 轮：底部只留重开（两段确认防误触；终局一键）
      const rb = document.getElementById('af-restart');
      rb?.addEventListener('click', () => {
        if (S.over) { rb.textContent = '重新开始'; newGame(S.mode, S.levelIndex); return; }
        if (rb.dataset.armed === '1') {
          delete rb.dataset.armed; rb.textContent = '重新开始';
          newGame(S.mode, S.levelIndex);
        } else {
          rb.dataset.armed = '1';
          rb.textContent = '确定重开？';
          setTimeout(() => { if (rb.dataset.armed === '1') { delete rb.dataset.armed; rb.textContent = '重新开始'; } }, 2600);
        }
      });
      upgEl?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-upg]');
        if (b) pickUpgrade(b.dataset.upg);
      });
      requestAnimationFrame(frame);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) window.GameAirfight?.pause?.();   // 切后台暂停（否则子弹声在后台继续）
        else { persist(); window.GameAirfight?.resume?.(); }
      });
    },
    /* 离场/切后台暂停；回到可见的游戏页才恢复（导航离场不自动恢复） */
    pause() {
      if (S.running) { S.running = false; S.autoResume = true; persist(); }
    },
    resume() {
      if (S.autoResume && !S.over && S.started && !document.hidden
        && viewEl && !viewEl.classList.contains('hidden')) {
        S.running = true;
      }
      S.autoResume = false;
    },
    newGame,
    useBomb, useShield, useLaser,
    skins: SKINS,
    useSkin,
    records() {
      const g = window.Coins?.state?.stats?.airfight || {};
      return {
        bestScore: g.bestScore | 0, totalScore: g.totalScore | 0,
        kills: g.kills | 0, bestLevel: g.bestLevel | 0,
        clears: g.clears | 0, threeStars: g.threeStars | 0,
        ownedSkins: Array.isArray(g.ownedSkins) ? g.ownedSkins : ['plane-player'],
        activeSkin: g.activeSkin || 'plane-player',
      };
    },
    render,
  };
  window.GameAirfight = W;

  /* ═══════ 测试接口（verify/探针；盲玩不允许调用） ═══════ */
  window.__airfight = {
    config: CONFIG,
    snapshot() {
      return {
        mode: S.mode, levelIndex: S.levelIndex,
        player: { ...S.player },
        score: S.score, wave: S.wave, kills: S.kills, hits: S.hits,
        bombs: S.bombs, coinsEarned: S.coinsEarned,
        enemies: S.enemies.map((e) => ({ type: e.type, x: e.x, y: e.y, hp: e.hp, dead: e.dead })),
        bullets: S.bullets.length, enemyBullets: S.enemyBullets.length,
        over: S.over, running: S.running, levelQuota: S.levelQuota, levelDone: S.levelDone,
      };
    },
    records() { return W.records(); },
    newGame(mode, li) { return newGame(mode, li); },
    step(ms) {
      const n = Math.ceil(ms / (1000 / 60));
      for (let i = 0; i < n && !S.over; i++) step(1 / 60);
      render(); renderHud();
      return snapshotStateLite();
    },
    movePlayer(x, y) { S.player.x = x; S.player.y = y; render(); },
    spawnEnemy(type, x, y) {
      return spawnEnemy(type, x, y);
    },
    spawnPickup(kind, x, y) {
      spawnPickup(x ?? S.player.x, y ?? S.player.y - 60, kind);
      render();
    },
    useBomb, useShield, useLaser,
    useSkin,
    pickUpgrade,
    setScore(v) { S.score = v | 0; renderHud(); },
    setupState(opts = {}) {
      Object.assign(S, {
        mode: opts.mode || S.mode, levelIndex: opts.levelIndex | 0,
        score: opts.score | 0, wave: opts.wave | 0 || 1, kills: opts.kills | 0, hits: opts.hits | 0,
        bombs: opts.bombs ?? 1, coinsEarned: opts.coinsEarned | 0,
        levelQuota: opts.levelQuota | 0, levelDone: false,
        over: false, started: true, running: true, revived: false,
        bullets: [], enemyBullets: [], pickups: [], particles: [], fx: [],
        enemies: [],
        startTs: Date.now(), elapsedMs: 0,
      });
      S.player = { x: CONFIG.W / 2, y: CONFIG.H - 90, power: opts.power | 0 || 1, speedMul: 1, shieldMs: opts.shieldMs | 0, alive: true };
      for (const e of opts.enemies || []) spawnEnemy(e.type, e.x, e.y);
      hideOverlay();
      render(); renderHud();
      persist();
    },
    settleNow() { settleGameOver(); return snapshotStateLite(); },
    completeLevel() { levelComplete(); return snapshotStateLite(); },
  };
  function snapshotStateLite() {
    return {
      score: S.score, wave: S.wave, kills: S.kills, hits: S.hits, bombs: S.bombs,
      over: S.over, running: S.running, enemies: S.enemies.length,
      px: Math.round(S.player.x), py: Math.round(S.player.y), power: S.player.power,
    };
  }
})();
