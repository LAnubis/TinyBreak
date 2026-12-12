/**
 * ═══════════════════════════════════════════════════════════════
 *  单词秘境（word）—— 竖版战斗闯关背单词（首页「英语」分类）
 * ═══════════════════════════════════════════════════════════════
 *  核心循环（2026-12-08 修订：每层 20 题 / 5 次答错判负）：
 *    选档（小学/初中/高中/混合）→ 30 层 → 预习密室（3 词卡）
 *    → 20 题战斗流（战斗 5 → 战斗 5 → 宝箱拼写 1 → 终战 9；BOSS 层终战=龙骷）
 *    → 层尾冥想复习 → 下一层
 *  学习闭环：错词进错词本强制重现、掌握度 0~3、间隔回炉、先学后测
 *  装备（方案 A 极简）：武器/护符/靴子 3 槽 + 固定词条；耐久每 20 点 +1 次容错
 *  失败轻惩罚：战败只回本层，装备金币全保留
 *  存档：TBStorage 'tinybreak.word'；金币统计走 Coins.gameStats('word')
 */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const PACK = window.WordPack;
  const WORDS = PACK.words;
  const TIER_NAME = PACK.tierName;

  /* ── 调参表（手感数值全在这，改动记录在 docs/产品方向讨论 §9） ── */
  const CONFIG = {
    storageKey: 'tinybreak.word',
    floors: 30,
    floorQuestions: 20,           // 每层 20 题
    failWrongs: 5,                // 5 次答错判负 = 5 条命
    waveQuotas: [5, 5, 1, 9],     // 遭遇题量：战斗/战斗/宝箱拼写/终战（BOSS 层终战=龙骷）
    waveMobHpPerQ: 26,            // 路段阻力 = 题量 × 此值，沿用旧装备数值
    trainMoveMs: 880,             // 答对后的列车反馈；答错不移动
    trainStopMs: 440,
    reviveHearts: 3,              // 复活回 3 命
    heroDmgBase: 18,              // 答对伤害 = base + 词长×2 + 攻击词条
    heroDmgPerLen: 2,
    bossSpellBonus: 1.5,          // BOSS 战拼写题伤害倍率（词长=伤害爽点）
    // A2 题型配比（%，外露可调；实机调优只改这里）
    typeMix: { meaning: 45, fill: 35, spell: 20 },
    bossSpellPct: 70,             // BOSS 战拼写题占比（%）
    floorWords: 16,               // 每层词池
    preyWords: 3,                 // 预习密室新词数
    wrongWeight: 3,               // 错词出题权重
    recentAvoid: 6,               // 近 N 题避让
    masteryMax: 3,                // 掌握阈值
    masteryGap: [10 * 60e3, 24 * 3600e3, 3 * 24 * 3600e3], // 掌握度间隔回炉
    wrongCap: 120,
    hintPrice: 2, hintFreeDaily: 3,   // 提示 2 币 3 免费/日
    revivePrice: 20,              // 战败复活
    meditateDailyCoins: 3,        // 冥想每日发币次数封顶（防刷）
    meditateCoins: 2,
    chestCoins: [2, 5],
    chestEquipRate: 0.35,
    bossEquipRate: 1,
    // B2 称号阶梯（按掌握词数解锁；学者/大师另加正确率门槛）
    titles: [
      { name: '见习学员', need: 0 },
      { name: '单词菜鸟', need: 30 },
      { name: '单词学徒', need: 100 },
      { name: '单词达人', need: 500 },
      { name: '单词学霸', need: 1500 },
      { name: '单词学者', need: 2500, acc: 0.9 },
      { name: '单词大师', need: 3000, acc: 0.95 },
    ],
    // 装备词条池（方案 A 固定池；power 用于比较，数值只影响战斗）
    equipPool: {
      weapon: [
        { name: '秘银长剑', atk: 4, crit: 4, power: 12 },
        { name: '焰纹大剑', atk: 6, power: 12 },
        { name: '风语细剑', atk: 2, crit: 8, power: 12 },
      ],
      amulet: [
        { name: '荆棘护符', counter: 5, hp: 20, power: 12 },
        { name: '静心护符', hp: 40, power: 12 },
        { name: '雾隐护符', dodge: 4, hp: 20, power: 12 },
      ],
      boots: [
        { name: '疾风之靴', dodge: 4, atk: 2, power: 12 },
        { name: '磐石之靴', hp: 20, dodge: 2, power: 12 },
        { name: '逐光之靴', crit: 6, dodge: 2, power: 12 },
      ],
    },
  };

  /* ── 存档 ── */
  function defaultState() {
    return {
      v: 1,
      progress: { primary: 0, junior: 0, senior: 0, mixed: 0 },
      mastery: {},                 // idx -> { lv, wrong, next }
      wrong: [],                   // 错词本（idx，最近在前）
      equip: { weapon: null, amulet: null, boots: null },
      bag: [],
      owned: [],                   // B4 装备图鉴：曾获得的装备名（去重）
      hints: { date: '', free: 0 },
      meditate: { date: '', n: 0 },
      daily: { date: '', first: false },
      lastDay: '',
      stats: { clears: 0, bosses: 0, correct: 0, answered: 0, chests: 0, spells: 0, reviews: 0, bestStreak: 0, streak: 0, daysPlayed: 0 },
    };
  }
  let S = defaultState();
  function load() {
    try {
      const raw = window.TBStorage.get(CONFIG.storageKey);
      if (raw) S = Object.assign(defaultState(), JSON.parse(raw));
    } catch (e) { /* 内存模式 */ }
  }
  function save() {
    syncStats();
    try { window.TBStorage.set(CONFIG.storageKey, JSON.stringify(S)); } catch (e) { /* 内存模式 */ }
  }
  /** 同步金币/成就系统统计（成就 done 函数读 Coins.gameStats('word')） */
  function syncStats() {
    if (!window.Coins || !window.Coins.gameStats) return;
    const g = window.Coins.gameStats('word');
    g.clears = S.stats.clears;
    g.bosses = S.stats.bosses;
    g.correct = S.stats.correct;
    g.answered = S.stats.answered;
    g.chests = S.stats.chests;
    g.spells = S.stats.spells;
    g.bestFloor = Math.max(0, ...Object.values(S.progress));
    g.mastered = masteredCount();
    g.cards = masteredCount();                 // B5 单词卡 = 掌握的词
    g.equips = S.owned.length;                 // B4 装备图鉴收集数
    if (window.Coins.commitStats) window.Coins.commitStats();
  }
  load();

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function syncDaily() {
    const t = todayStr();
    if (S.hints.date !== t) S.hints = { date: t, free: CONFIG.hintFreeDaily };
    if (S.meditate.date !== t) S.meditate = { date: t, n: 0 };
    if (S.daily.date !== t) S.daily = { date: t, first: false };
    if (S.lastDay !== t) { S.lastDay = t; S.stats.daysPlayed++; save(); }   // B1 累计学习天数
  }

  /* ── 词池 ── */
  const byTier = { primary: [], junior: [], senior: [] };
  WORDS.forEach((w, i) => byTier[w.t].push(i));
  const allIdx = WORDS.map((_, i) => i);
  function tierPool(tier) { return tier === 'mixed' ? allIdx : (byTier[tier] || allIdx); }

  /* ── 掌握度 / 错词本 ── */
  function mget(idx) {
    if (!S.mastery[idx]) S.mastery[idx] = { lv: 0, wrong: false, next: 0 };
    return S.mastery[idx];
  }
  function masteryUp(idx) {
    const m = mget(idx);
    if (m.lv < CONFIG.masteryMax) m.lv++;
    m.next = Date.now() + (CONFIG.masteryGap[Math.min(m.lv, 2)] || CONFIG.masteryGap[2]);
  }
  function masteryDown(idx) {
    const m = mget(idx);
    m.lv = Math.max(0, m.lv - 1);
    m.wrong = true;
    m.next = 0;
    if (!S.wrong.includes(idx)) S.wrong.unshift(idx);
    if (S.wrong.length > CONFIG.wrongCap) S.wrong.length = CONFIG.wrongCap;
  }
  function masteredCount() {
    return Object.values(S.mastery).filter((m) => m.lv >= CONFIG.masteryMax).length;
  }
  /* B2 称号阶梯：按掌握词数（学者/大师另加正确率门槛）取最高达成档 */
  function titleInfo() {
    const mastered = masteredCount();
    const acc = S.stats.answered ? S.stats.correct / S.stats.answered : 0;
    let idx = 0;
    for (let i = 0; i < CONFIG.titles.length; i++) {
      const t = CONFIG.titles[i];
      if (mastered >= t.need && acc >= (t.acc || 0)) idx = i;
    }
    const cur = CONFIG.titles[idx];
    const next = CONFIG.titles[idx + 1] || null;
    return { mastered, acc, idx, cur, next };
  }

  /* ── 出题引擎 ── */
  const rnd = (n) => Math.floor(Math.random() * n);
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function pickWords(tier, n, opts = {}) {
    const pool = tierPool(tier).filter((i) => !opts.exclude || !opts.exclude.has(i));
    const due = pool.filter((i) => (S.mastery[i] ? S.mastery[i].next <= Date.now() : true));
    const src = due.length >= n ? due : pool;
    const weighted = [];
    for (const i of src) {
      const w = (S.wrong.includes(i) ? CONFIG.wrongWeight : 1) * (mget(i).lv < CONFIG.masteryMax ? 1 : 0.3);
      for (let k = 0; k < w; k++) weighted.push(i);
    }
    const out = [];
    const used = new Set();
    while (out.length < n && used.size < src.length) {
      const i = weighted[rnd(weighted.length)];
      if (used.has(i)) continue;
      used.add(i);
      out.push(i);
    }
    return out;
  }
  function distractorMeanings(idx, tier) {
    const pool = tierPool(tier).filter((i) => i !== idx && WORDS[i].m !== WORDS[idx].m);
    const out = [];
    const used = new Set([WORDS[idx].m]);
    const src = WORDS[idx];
    // A1 干扰项近义去重（规则化）：释义包含/共享字串 + 源词同根；不足 3 个再放宽只保互异
    const pass = (i) => !tooSimilar(src.w, src.m, WORDS[i].w, WORDS[i].m);
    let guard = 0;
    while (out.length < 3 && guard++ < 400) {
      const i = pool[rnd(pool.length)];
      if (used.has(WORDS[i].m) || !pass(i)) continue;
      used.add(WORDS[i].m);
      out.push(WORDS[i].m);
    }
    if (out.length < 3) {                       // 放宽档：只做精确去重
      guard = 0;
      while (out.length < 3 && guard++ < 400) {
        const i = pool[rnd(pool.length)];
        if (used.has(WORDS[i].m)) continue;
        used.add(WORDS[i].m);
        out.push(WORDS[i].m);
      }
    }
    return out;
  }
  /** A1 近义判定：释义归一化后「包含/共享二字串」或源词「包含/同四字母词根」 → 判近义 */
  function tooSimilar(wa, ma, wb, mb) {
    const na = String(ma || '').toLowerCase().replace(/[\s，。；、,.;;:：（）()「」【】""']/g, '');
    const nb = String(mb || '').toLowerCase().replace(/[\s，。；、,.;;:：（）()「」【】""']/g, '');
    if (na && nb && (na.includes(nb) || nb.includes(na))) return true;
    for (let i = 0; i + 2 <= na.length; i++) { if (nb.includes(na.slice(i, i + 2))) return true; }
    const sa = String(wa || '').toLowerCase().replace(/[^a-z]/g, '');
    const sb = String(wb || '').toLowerCase().replace(/[^a-z]/g, '');
    if (sa && sb && (sa.includes(sb) || sb.includes(sa))) return true;
    if (sa.length >= 4 && sb.length >= 4 && sa.slice(0, 4) === sb.slice(0, 4)) return true;
    return false;
  }
  function makeQuestion(idx, type, tier) {
    const wd = WORDS[idx];
    const meta = [wd.ph, wd.pos].filter(Boolean).join(' ');          // 词表版条目无音标/词性时自适应
    if (type === 'meaning' || type === 'quick') {
      const opts = shuffle([wd.m, ...distractorMeanings(idx, tier)]);
      return { type, idx, prompt: wd.w, sub: meta, options: opts, answer: opts.indexOf(wd.m) };
    }
    if (type === 'fill') {
      const w = wd.w;
      const pos = w.length <= 4 ? 1 : 1 + rnd(w.length - 2);
      const ch = w[pos];
      const masked = w.slice(0, pos) + '＿' + w.slice(pos + 1);
      const letters = shuffle([ch, ...shuffle('abcdefghijklmnopqrstuvwxyz'.replace(ch, '').split('')).slice(0, 3)]);
      return { type, idx, prompt: masked, sub: [meta, wd.m].filter(Boolean).join(' · '), options: letters, answer: letters.indexOf(ch), letter: ch };
    }
    if (type === 'spell') {
      const letters = wd.w.toUpperCase().split('');
      const extra = shuffle('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((c) => !letters.includes(c))).slice(0, 2);
      return {
        type, idx, prompt: wd.m, sub: meta, tiles: shuffle([...letters, ...extra]),
        answer: letters.join(''), len: letters.length,
      };
    }
    return makeQuestion(idx, 'meaning', tier);
  }

  /* ── 装备 ── */
  function genEquip(slot) {
    const base = CONFIG.equipPool[slot][rnd(CONFIG.equipPool[slot].length)];
    const it = Object.assign({ slot }, base);
    if (!S.owned.includes(it.name)) S.owned.push(it.name);   // B4 图鉴登记
    return it;
  }
  function equipStats() {
    const st = { atk: 0, crit: 0, counter: 0, dodge: 0, hp: 0 };
    for (const it of Object.values(S.equip)) {
      if (!it) continue;
      for (const k of Object.keys(st)) st[k] += it[k] || 0;
    }
    return st;
  }
  function equipPower() {
    let p = 1000;
    for (const it of Object.values(S.equip)) {
      if (!it) continue;
      p += (it.power || 0) * 10 + (it.atk || 0) * 20 + (it.crit || 0) * 15 + (it.counter || 0) * 18 + (it.dodge || 0) * 25 + (it.hp || 0) * 3;
    }
    return p;
  }
  function equipItem(item) {
    const old = S.equip[item.slot];
    S.equip[item.slot] = item;
    S.bag = S.bag.filter((b) => b !== item);
    if (old) S.bag.unshift(old);
    if (S.bag.length > 12) S.bag.length = 12;
    save();
  }

  /* ── 战斗/遭遇状态 ──
     每层 = 预习(0 题) + 4 遭遇（题量 5/5/1/9，合计 20）；每答一题记账一次 */
  let F = null;
  /* B3 BOSS 多样化：10F/20F/30F 各不同 BOSS + 专属掉宝槽位 */
  const BOSS_DEFS = {
    10: { name: '雪线长隧道', dropSlot: 'amulet' },
    20: { name: '冰河高架桥', dropSlot: 'weapon' },
    30: { name: '极光终点站', dropSlot: 'boots' },
  };
  function curWave() { return F && F.waves[F.waveIdx]; }
  function duringRun(fn, delay) {
    const run = F;
    setTimeout(() => { if (F === run && !$('#view-wordgame').classList.contains('hidden')) fn(); }, delay);
  }

  function startFloor(tier, floor) {
    syncDaily();
    const isBoss = floor % 10 === 0;
    const [q1, q2, q3, q4] = CONFIG.waveQuotas;
    const waves = [
      { room: 'prey', quota: 0 },
      { room: 'battle', quota: q1 },
      { room: 'battle', quota: q2 },
      { room: 'chest', quota: q3 },
      { room: isBoss ? 'boss' : 'battle', quota: q4 },
    ];
    const pool = pickWords(tier, CONFIG.floorWords);
    const es = equipStats();
    const hearts = CONFIG.failWrongs + Math.floor(es.hp / 20);   // 生命词条每 20 点 +1 命
    F = {
      tier, floor, isBoss, waves, waveIdx: 0, waveQ: 0, totalQ: 0, mode: 'rooms',
      pool, recent: [],
      maxHearts: hearts, hearts,
      mob: null, q: null, preyWords: pool.slice(0, CONFIG.preyWords),
      reviveUsed: false, correctCount: 0,
    };
    openRoom();
  }

  function spawnMob() {
    const wave = curWave();
    const bdef = wave.room === 'boss' ? BOSS_DEFS[F.floor] : null;
    const mob = { name: bdef?.name || ['发车月台', '雪线隧道', '冰河桥段', '补给站', '极光站前'][F.waveIdx], boss: !!bdef };
    mob.max = wave.quota * CONFIG.waveMobHpPerQ;
    mob.hp = mob.max;
    F.mob = mob;
  }

  function openRoom() {
    const wave = curWave();
    if (!wave) return renderMeditation();
    if (wave.room === 'prey') {
      F.mode = 'prey';
      renderStage();
      $('#wdg-room-tag').textContent = '发车月台';
      return renderPrey();
    }
    if (wave.room === 'chest') {
      F.mode = 'chest';
      F.mob = null;
      const cand = F.pool.filter((i) => WORDS[i].single);
      const idx = (cand.length ? cand : tierPool(F.tier).filter((i) => WORDS[i].single))[rnd(cand.length || 1)];
      F.q = makeQuestion(idx, 'spell', F.tier);
      renderStage();
      return;
    }
    F.mode = 'rooms';
    spawnMob();
    F.q = nextQuestion();
    renderStage();
  }

  function nextQuestion() {
    const pickFrom = F.pool.filter((i) => !F.recent.slice(-CONFIG.recentAvoid).includes(i));
    const idx = (pickFrom.length ? pickFrom : F.pool)[rnd(pickFrom.length || F.pool.length)];
    F.recent.push(idx);
    const r = Math.random() * 100;
    let type;
    if (F.mode === 'review') type = 'quick';
    else if (curWave() && curWave().room === 'boss') {
      type = r < CONFIG.bossSpellPct ? 'spell' : 'meaning';          // BOSS：拼写为刃
    } else {
      const m = CONFIG.typeMix;
      type = r < m.meaning ? 'meaning' : (r < m.meaning + m.fill ? 'fill' : 'spell');
    }
    // 组词条（I / me / my 等，single=false）只进词义题，不进拼写/补全（否则拼出斜杠乱码）
    if ((type === 'spell' || type === 'fill') && !WORDS[idx].single) type = 'meaning';
    return makeQuestion(idx, type, F.tier);
  }

  /* ── 答题主流程 ──
     返回 next: 'question' 续题 | 'wave' 波次结算已排 | 'fail' 战败已排 */
  function answerCurrent(val) {
    if (!F || !F.q) return { ok: false, next: 'none' };
    const q = F.q;
    let ok;
    if (q.type === 'spell') ok = String(val).toUpperCase() === q.answer;
    else ok = val === q.answer;
    syncDaily();
    const st = S.stats;
    st.answered++;
    const es = equipStats();
    const wd = WORDS[q.idx];

    if (F.mode === 'review') {
      st.reviews++;
      if (ok) { st.correct++; masteryUp(q.idx); S.wrong = S.wrong.filter((i) => i !== q.idx); }
      else masteryDown(q.idx);
      save();
      return { ok, review: true, next: 'question' };
    }

    // 题量记账（每答一题都算，20 题打满即波/层推进）
    F.totalQ++;
    F.waveQ++;
    const waveDone = F.waveQ >= curWave().quota;

    if (ok) {
      st.correct++;
      if (q.type === 'spell') st.spells++;
      masteryUp(q.idx);
      S.wrong = S.wrong.filter((i) => i !== q.idx);
      F.correctCount++;
      st.streak++;                                     // B1 连击
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;
      if (F.mode === 'chest') {
        renderStage({ heroHits: true, dmg: 0 });
        save();
        duringRun(chestOpen, CONFIG.trainMoveMs);
        return { ok, next: 'wave' };
      }
      let dmg = CONFIG.heroDmgBase + wd.w.length * CONFIG.heroDmgPerLen + es.atk;
      if (F.mob && F.mob.boss && q.type === 'spell') dmg = Math.round(dmg * CONFIG.bossSpellBonus);
      const crit = Math.random() * 100 < es.crit;
      if (crit) dmg *= 2;
      if (F.mob) F.mob.hp = Math.max(0, F.mob.hp - dmg);
        const killed = F.mob && F.mob.hp <= 0;
      renderStage({ heroHits: true, dmg, crit });
      if (waveDone) {
        save();
        duringRun(roomWon, CONFIG.trainMoveMs);
        return { ok, dmg, killed, next: 'wave' };
      }
      save();
      return { ok, dmg, killed: false, next: 'question' };
    }

    // 答错：扣 1 命（闪避词条可免）；错词进本
    st.streak = 0;                                     // B1 连击断档
    masteryDown(q.idx);
    const dodged = Math.random() * 100 < es.dodge;
    if (!dodged) F.hearts = Math.max(0, F.hearts - 1);
    if (F.mob && es.counter) F.mob.hp = Math.max(0, F.mob.hp - es.counter);
    renderStage({ mobHits: true, dmg: dodged ? 0 : 1, dodged });
    if (F.hearts <= 0) {
      save();
      duringRun(renderFail, CONFIG.trainStopMs);
      return { ok, hearts: 0, next: 'fail' };
    }
    if (waveDone) {
      // 宝箱一题定成败：答错没奖励，直接过波
      save();
      if (F.mode === 'chest') {
        showToast('补给未领取，继续下一路段');
        duringRun(nextRoom, CONFIG.trainStopMs);
        return { ok, next: 'wave' };
      }
      duringRun(roomWon, CONFIG.trainStopMs);
      return { ok, next: 'wave' };
    }
    save();
    return { ok, hearts: F.hearts, next: 'question' };
  }

  /* ── 波次/房间结算 ── */
  function coins_earn(n, reason) {
    if (window.Coins && window.Coins.earn) window.Coins.earn(n, reason);
    return n;
  }
  function coins_spend(n, reason) {
    if (window.Coins && window.Coins.spend) return window.Coins.spend(n, reason);
    return { ok: true };
  }

  function roomWon() {
    if (window.TBAudio) window.TBAudio.play('win');
    const wave = curWave();
    let drop = null;
    let bonus = 0;
    if (wave.room === 'boss') {
      S.stats.bosses++;
      bonus = coins_earn(5, 'word-boss');
      drop = genEquip((BOSS_DEFS[F.floor] && BOSS_DEFS[F.floor].dropSlot) || ['weapon', 'amulet', 'boots'][rnd(3)]);
      S.bag.unshift(drop); if (S.bag.length > 12) S.bag.length = 12;
    } else if (Math.random() < CONFIG.chestEquipRate) {
      drop = genEquip(['weapon', 'amulet', 'boots'][rnd(3)]);
      S.bag.unshift(drop); if (S.bag.length > 12) S.bag.length = 12;
    }
    save();
    F.drop = { equip: drop, bonus };
    renderRoomClear();
  }

  function nextRoom() {
    F.waveIdx++;
    F.waveQ = 0;
    F.feedback = false;
    F.hintUsed = false;
    if (F.waveIdx >= F.waves.length) return renderMeditation();
    openRoom();
  }

  /* ── 冥想复习（层尾，每日发币封顶防刷） ── */
  function renderMeditation() {
    F.mode = 'review';
    F.mob = null;
    F.reviewTotal = 3;
    F.reviewDone = 0;
    F.reviewCorrect = 0;
    const src = [...S.wrong, ...F.pool].filter((v, i, a) => a.indexOf(v) === i).slice(0, 20);
    F.pool = src.length ? src : F.pool;
    F.q = nextQuestion();
    renderStage();
    renderQuiz('到站复习 · 快问快答');
  }

  function meditateAnswer(val) {
    const r = answerCurrent(val);
    F.reviewDone++;
    if (r.ok) F.reviewCorrect++;
    if (F.reviewDone >= F.reviewTotal) {
      if (F.floor === 0) {                    // 错词本复习：结束回地图
        save();
        F.onReviewEnd && F.onReviewEnd();
        return r;
      }
      let bonus = 0;
      if (S.meditate.n < CONFIG.meditateDailyCoins) {
        bonus = CONFIG.meditateCoins * F.reviewCorrect;
        S.meditate.n++;
        if (bonus) coins_earn(bonus, 'word-review');
      }
      save();
      renderFloorClear(bonus);
    } else {
      F.q = nextQuestion();
      renderQuiz('到站复习 · 快问快答');
    }
    return r;
  }

  /* ── 层结算 ── */
  function renderFloorClear(meditateBonus) {
    S.stats.clears++;
    const first = 1 + Math.floor(F.floor / 10);
    const bossBonus = F.isBoss ? 5 : 0;
    let dailyBonus = 0;
    if (!S.daily.first) { dailyBonus = 5; S.daily.first = true; }
    const total = first + bossBonus + dailyBonus;
    coins_earn(first, 'word-first');
    if (bossBonus) coins_earn(bossBonus, 'word-boss');
    if (dailyBonus) coins_earn(dailyBonus, 'word-daily-entry');
    S.progress[F.tier] = Math.max(S.progress[F.tier], F.floor);
    save();
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">🏆 第 ${F.floor} 层通关</div>
      <div class="sub">首通 +${first}${bossBonus ? ` · 重点路段 +${bossBonus}` : ''}${dailyBonus ? ` · 今日首通 +${dailyBonus}` : ''}${meditateBonus ? ` · 冥想 +${meditateBonus}` : ''}<br>20 题答对 ${F.correctCount} 题 · 累计掌握 ${masteredCount()} 词</div>
      <div class="row">
        ${F.floor < CONFIG.floors ? '<button class="primary" id="wdg-next-floor">下一层</button>' : '<button class="primary" id="wdg-next-floor">🎉 全部通关</button>'}
        <button id="wdg-to-map">回地图</button>
      </div></div>`;
    $('#wdg-next-floor').addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      if (F.floor < CONFIG.floors) startFloor(F.tier, F.floor + 1);
      else exitToMap();
    });
    $('#wdg-to-map').addEventListener('click', exitToMap);
    if (window.TBAudio) window.TBAudio.play('win');
  }

  function renderFail() {
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    const canRevive = !F.reviveUsed;
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">列车暂时停驶</div>
      <div class="sub">容错次数已用完，装备和金币保留。<br>错词已进错词本，下次它们会再来找你。</div>
      <div class="row">
        ${canRevive ? `<button class="primary" id="wdg-revive">检修后继续 · ${CONFIG.revivePrice} 金币</button>` : ''}
        <button id="wdg-retry">本站重开</button>
        <button id="wdg-to-map">回地图</button>
      </div></div>`;
    const rv = $('#wdg-revive');
    if (rv) rv.addEventListener('click', () => {
      const r = coins_spend(CONFIG.revivePrice, 'word-revive');
      if (!r.ok) { showToast('金币不足'); return; }
      F.reviveUsed = true;
      F.hearts = Math.min(CONFIG.reviveHearts, F.maxHearts);
      ov.classList.add('hidden');
      F.feedback = false;
      if (F.waveQ >= curWave().quota) {
        if (F.mode === 'chest') nextRoom();
        else roomWon();
        return;
      }
      F.q = nextQuestion();
      F.hintUsed = false;
      renderStage();
    });
    $('#wdg-retry').addEventListener('click', () => startFloor(F.tier, F.floor));
    $('#wdg-to-map').addEventListener('click', exitToMap);
    if (window.TBAudio) window.TBAudio.play('error');
  }

  /* ── 渲染：地图页 ── */
  let curTier = 'primary';
  function render() {
    syncDaily();
    const map = $('#wd-map');
    if (!map) return;
    $('#wd-coin').textContent = window.Coins ? window.Coins.state.wallet.toLocaleString('en-US') : '0';
    $('#wd-wrong-n').textContent = S.wrong.length;
    // 档位芯片
    const tiers = $('#wd-tiers');
    if (!tiers.childElementCount) {
      for (const t of ['primary', 'junior', 'senior', 'mixed']) {
        const b = document.createElement('button');
        b.className = 'chip wd-chip' + (t === curTier ? ' on' : '');
        b.dataset.tier = t;
        b.textContent = TIER_NAME[t];
        tiers.appendChild(b);
      }
      tiers.addEventListener('click', (e) => {
        const c = e.target.closest('.wd-chip');
        if (!c) return;
        curTier = c.dataset.tier;
        for (const x of tiers.querySelectorAll('.wd-chip')) x.classList.toggle('on', x === c);
        render();
      });
    }
    // 30 层节点（塔楼蜿蜒路径，对齐 UI v2 效果图）
    const cleared = S.progress[curTier] || 0;
    map.classList.remove('train-departing');
    map.innerHTML = '';
    const ZIG = [27, 51, 72, 51];            // 蜿蜒 x 位置（%）
    const GAP = 72;                          // 层间距 px
    const H = (CONFIG.floors - 1) * GAP + 120;
    map.style.height = H + 'px';
    const pts = [];
    for (let f = 1; f <= CONFIG.floors; f++) {
      pts.push([ZIG[(f - 1) % 4], (CONFIG.floors - f) * GAP + 60]);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'wd-path');
    svg.setAttribute('viewBox', `0 0 100 ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const route = pts.map(([x, y]) => `${x},${y}`).join(' ');
    svg.innerHTML = ['bed', 'ties', 'line'].map((part) => `<polyline class="wd-rail-${part}" points="${route}" fill="none" vector-effect="non-scaling-stroke"/>`).join('');
    const depart = $('#wd-depart');
    depart.textContent = cleared >= CONFIG.floors ? '重走终点站 ›' : `驶入第 ${cleared + 1} 站 ›`;
    map.appendChild(svg);
    for (let f = CONFIG.floors; f >= 1; f--) {
      const [x, y] = pts[f - 1];
      const isBoss = f % 10 === 0;
      const isChest = !isBoss && f % 5 === 0;
      const unlocked = f <= cleared + 1;
      const done = f <= cleared;
      const n = document.createElement('button');
      n.type = 'button';
      n.disabled = !unlocked;
      n.className = 'wd-node' + (isBoss ? ' boss' : '') + (isChest ? ' chest' : '') + (done ? ' done' : '') + (unlocked && !done ? ' cur' : '') + (!unlocked ? ' lock' : '');
      n.dataset.floor = f;
      n.style.left = `calc(${x}% - 30px)`;
      n.style.top = (y - 26) + 'px';
      n.innerHTML = `<span class="wd-f">第 ${f} 站</span><span class="wd-ico">${done ? '✓ 已通行' : isBoss ? '重点路段' : isChest ? '补给站' : unlocked ? '待发车' : '未解锁'}</span>`;
      map.appendChild(n);
      // 当前层：冒险者小立绘站在节点旁
      if (unlocked && !done) {
        const mark = document.createElement('img');
        mark.className = 'wd-train-map-mark';
        mark.src = 'img/word/train-engine.svg';
        mark.alt = '';
        mark.style.left = `calc(${x}% ${x > 60 ? '- 98px' : '+ 34px'})`;
        mark.style.top = (y - 45) + 'px';
        map.appendChild(mark);
      }
    }
    // 打开地图自动定位到当前层
    const curNode = map.querySelector('.wd-node.cur') || map.querySelector('.wd-node.done');
    if (curNode) requestAnimationFrame(() => curNode.scrollIntoView({ block: 'center' }));
  }

  /* ── 渲染：战斗页 ── */
  function renderStage(fx) {
    const stage = $('#wdg-stage');
    if (!stage) return;
    $('#wdg-title').textContent = F.mode === 'review' && F.floor === 0
      ? '错词复习'
      : `${TIER_NAME[F.tier]} · 第 ${F.floor} 站`;
    $('#wdg-coin').textContent = window.Coins ? window.Coins.state.wallet.toLocaleString('en-US') : '0';
    const section = F.mode === 'review' || F.mode === 'chest' || F.mode === 'prey' || F.waveIdx === 4 && F.floor === 30
      ? 'train-station' : F.waveIdx === 2 || F.waveIdx === 4 && F.floor === 20 ? 'train-bridge' : 'train-tunnel';
    for (const kind of ['train-tunnel', 'train-bridge', 'train-station']) stage.classList.toggle(kind, kind === section);
    const passed = F.mode === 'review' ? F.reviewCorrect : (F.correctCount || 0);
    const step = F.mode === 'review' ? Math.min(3, passed) : Math.min(3, passed * 3 / CONFIG.floorQuestions);
    stage.style.setProperty('--wd-train-step', step);
    const milestones = F.mode === 'review' ? [1, 2, 3] : [1, 8, 15];
    stage.querySelectorAll('.wd-signal').forEach((lamp, i) => lamp.classList.toggle('on', passed >= milestones[i]));
    const done = F.mode === 'review' ? F.reviewDone : F.totalQ;
    const total = F.mode === 'review' ? F.reviewTotal : CONFIG.floorQuestions;
    $('#wdg-route-name').textContent = `${F.mob?.name || (F.mode === 'chest' ? '补给站' : '站台休整')}  ·  ${done} / ${total}`;
    $('#wdg-route-progress').style.width = (100 * done / total) + '%';
    // 命 + 题量 HUD（5 次答错判负 / 每层 20 题）
    const hh = $('#wdg-hearts');
    if (hh) hh.textContent = '❤'.repeat(F.hearts) + '🖤'.repeat(Math.max(0, F.maxHearts - F.hearts));
    const hq = $('#wdg-hero-hp-text');
    if (hq) hq.textContent = F.floor === 0 ? '错词复习' : `第 ${Math.min(F.totalQ + 1, CONFIG.floorQuestions)}/${CONFIG.floorQuestions} 题`;
    if (fx) playFx(fx);
    renderQuiz();
  }

  function playFx(fx) {
    const stage = $('#wdg-stage');
    stage.classList.remove('train-moving');
    clearTimeout(playFx.timer);
    if (fx.heroHits) {
      void stage.offsetWidth;
      stage.classList.add('train-moving');
      playFx.timer = setTimeout(() => stage.classList.remove('train-moving'), CONFIG.trainMoveMs);
      window.TBAudio?.play('line');
      showToast(fx.crit ? '答对 · 快速通过信号区' : '答对 · 列车向前');
    } else if (fx.mobHits) {
      window.TBAudio?.play(fx.dodged ? 'tap' : 'error');
      showToast(fx.dodged ? '答错 · 已保护容错次数' : `答错 · 剩 ${F.hearts} 次容错`);
    }
  }

  function showToast(msg) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => t.classList.add('hidden'), 1500);
  }

  function renderQuiz(title) {
    const box = $('#wdg-quiz');
    if (!box || !F || !F.q) return;
    spellBuf = [];
    const q = F.q;
    const roomTag = title || (F.mode === 'chest' ? '补给站 · 拼写领取'
      : (F.mob && F.mob.boss ? '重点路段 · 留意拼写' : '北境支线 · 答对即发车'));
    $('#wdg-room-tag').textContent = roomTag;
    let inner = '';
    if (q.type === 'spell') {
      inner = `
        <div class="wd-q-type">${F.mode === 'chest' ? '拼写领取' : '拼写通行'}</div>
        <div class="wd-q-prompt">${q.prompt}</div>
        <div class="wd-q-sub">${q.sub}</div>
        <div class="wd-slots" id="wdg-slots">${Array.from({ length: q.len }, () => '<span class="wd-slot">_</span>').join('')}</div>
        <div class="wd-tiles" id="wdg-tiles">${q.tiles.map((c, i) => `<button class="wd-tile" data-i="${i}">${c}</button>`).join('')}</div>
        <div class="row wd-spell-row"><button id="wdg-spell-del">⌫</button><button id="wdg-spell-clear">清空</button></div>`;
    } else {
      const typeTag = q.type === 'fill' ? '补全拼写' : q.type === 'quick' ? '快问快答' : '词义选择';
      inner = `
        <div class="wd-q-type">${typeTag}</div>
        <div class="wd-q-prompt">${q.prompt}</div>
        <div class="wd-q-sub">${q.sub}</div>
        <div class="wd-options">${q.options.map((o, i) => `<button class="wd-opt" data-i="${i}">${o}</button>`).join('')}</div>`;
    }
    box.innerHTML = inner;
    const hintBtn = $('#wdg-hint');
    hintBtn.textContent = S.hints.free > 0 ? `💡 提示 · 免费 ${S.hints.free}` : `💡 提示 · ${CONFIG.hintPrice} 币`;
    hintBtn.disabled = !!F.hintUsed || !!F.feedback;
    if (F.feedback) box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  }

  /* ── 答题交互 ── */
  let spellBuf = [];
  function bindGameEvents() {
    const quiz = $('#wdg-quiz');
    quiz.addEventListener('click', (e) => {
      const opt = e.target.closest('.wd-opt');
      if (opt) { window.TBAudio && window.TBAudio.play('tap'); doAnswer(Number(opt.dataset.i)); return; }
      const tile = e.target.closest('.wd-tile');
      if (tile && !tile.disabled) {
        window.TBAudio && window.TBAudio.play('tap');
        tile.disabled = true;
        spellBuf.push({ i: Number(tile.dataset.i), c: tile.textContent });
        drawSlots();
        if (spellBuf.length === F.q.len) {
          const typed = spellBuf.map((s) => s.c).join('');
          const q = F.q;
          duringRun(() => { if (F.q === q && spellBuf.map((s) => s.c).join('') === typed) doAnswer(typed); }, 150);
        }
        return;
      }
      if (e.target.id === 'wdg-spell-del') {
        const last = spellBuf.pop();
        if (last) { const t = quiz.querySelector(`.wd-tile[data-i="${last.i}"]`); if (t) t.disabled = false; drawSlots(); }
      }
      if (e.target.id === 'wdg-spell-clear') {
        spellBuf = [];
        quiz.querySelectorAll('.wd-tile').forEach((t) => { t.disabled = false; });
        drawSlots();
      }
    });
    $('#wdg-hint').addEventListener('click', useHint);
    $('#wdg-back').addEventListener('click', exitToMap);
    $('#wd-depart').addEventListener('click', () => departFloor(Math.min(CONFIG.floors, (S.progress[curTier] || 0) + 1)));
    $('#wd-map').addEventListener('click', (e) => {
      const n = e.target.closest('.wd-node');
      if (!n || n.classList.contains('lock')) return;
      window.TBAudio && window.TBAudio.play('tap');
      departFloor(Number(n.dataset.floor));
    });
    $('#wd-back').addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      window.__gamebox && window.__gamebox.showView('hub');
    });
    $('#wd-btn-wrong').addEventListener('click', renderWrongBook);
    $('#wd-btn-equip').addEventListener('click', renderEquip);
    $('#wd-btn-learn').addEventListener('click', renderLearning);
  }

  function drawSlots() {
    const box = $('#wdg-slots');
    if (!box) return;
    box.innerHTML = Array.from({ length: F.q.len }, (_, i) =>
      `<span class="wd-slot${spellBuf[i] ? ' filled' : ''}">${spellBuf[i] ? spellBuf[i].c : '_'}</span>`).join('');
  }

  function doAnswer(val) {
    if (!F || !F.q || F.feedback || !$('#wdg-ov').classList.contains('hidden')) return;
    if (F.mode === 'review') { meditateAnswer(val); return; }
    F.feedback = true;
    const r = answerCurrent(val);
    if (r.next === 'question') duringRun(() => {
      F.q = nextQuestion();
      F.feedback = false;
      F.hintUsed = false;
      renderQuiz();
    }, r.ok ? CONFIG.trainMoveMs : CONFIG.trainStopMs);
  }

  function useHint() {
    if (!F || !F.q || F.hintUsed) return;
    if (S.hints.free > 0) S.hints.free--;
    else {
      const r = coins_spend(CONFIG.hintPrice, 'word-hint');
      if (!r.ok) { showToast('金币不足'); return; }
    }
    F.hintUsed = true;
    const q = F.q;
    if (q.type === 'meaning' || q.type === 'quick') {
      const wrongs = q.options.map((_, i) => i).filter((i) => i !== q.answer);
      shuffle(wrongs).slice(0, 2).forEach((i) => {
        const el = $(`#wdg-quiz .wd-opt[data-i="${i}"]`);
        if (el) { el.classList.add('dim'); el.disabled = true; }
      });
    } else if (q.type === 'fill') {
      showToast(`缺少的字母是「${q.letter}」`);
    } else if (q.type === 'spell') {
      const need = q.answer[spellBuf.length];
      const tile = [...document.querySelectorAll('#wdg-quiz .wd-tile')].find((t) => !t.disabled && t.textContent === need);
      if (tile) tile.click();
    }
    $('#wdg-hint').disabled = true;
    save();
  }

  /* ── 宝箱房 ── */
  function chestOpen() {
    S.stats.chests++;
    const c = CONFIG.chestCoins[0] + rnd(CONFIG.chestCoins[1] - CONFIG.chestCoins[0] + 1);
    coins_earn(c, 'word-chest');
    let drop = null;
    const rate = F.floor % 5 === 0 ? 1 : CONFIG.chestEquipRate;   // 宝箱层（5/15/25F）必掉装备
    if (Math.random() < rate) {
      drop = genEquip(['weapon', 'amulet', 'boots'][rnd(3)]);
      S.bag.unshift(drop); if (S.bag.length > 12) S.bag.length = 12;
    }
    save();
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">补给领取成功</div>
      <div class="sub">金币 +${c}${drop ? `<br>获得装备：${drop.name}` : ''}</div>
      <div class="row">
        <button class="primary" id="wdg-ov-ok">继续</button>
        <button id="wdg-ov-map">回地图</button>
      </div></div>`;
    $('#wdg-ov-ok').addEventListener('click', () => {
      ov.classList.add('hidden');
      nextRoom();
    });
    $('#wdg-ov-map').addEventListener('click', exitToMap);
    if (window.TBAudio) window.TBAudio.play('coin');
  }

  /* ── 预习密室（先学后测） ── */
  function renderPrey() {
    F.mode = 'prey';
    const cards = F.preyWords.map((i) => {
      const w = WORDS[i];
      const ph = w.ph ? ` <small>${w.ph}</small>` : '';
      const ex = w.ex ? `<div class="wd-card-ex">${w.ex}${w.exCn ? `<br><span>${w.exCn}</span>` : ''}</div>` : '';
      return `<div class="wd-card"><div class="wd-card-w">${w.w}${ph}</div><div class="wd-card-m">${w.pos ? w.pos + ' ' : ''}${w.m}</div>${ex}</div>`;
    }).join('');
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">📖 发车前预习</div>
      <div class="sub">先认认这 ${F.preyWords.length} 个词，接下来的 20 题里会遇到它们</div>
      <div class="wd-cards">${cards}</div>
      <div class="row">
        <button class="primary" id="wdg-prey-ok">记住啦</button>
        <button id="wdg-ov-map">回地图</button>
      </div></div>`;
    $('#wdg-prey-ok').addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      ov.classList.add('hidden');
      nextRoom();
    });
    $('#wdg-ov-map').addEventListener('click', exitToMap);
  }

  /* ── 波次结算卡 ── */
  function renderRoomClear() {
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    const d = F.drop || {};
    const wave = curWave();
    const isLast = F.waveIdx >= F.waves.length - 1;
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">${wave.room === 'boss' ? '重点路段通过' : isLast ? '列车顺利到站' : '顺利通过路段'}</div>
      <div class="sub">${d.bonus ? `重点路段奖励 +${d.bonus} 金币<br>` : ''}${d.equip ? `获得装备：${d.equip.name}<br>` : ''}${isLast ? '已经到站，先复习再出发' : `第 ${F.totalQ}/${CONFIG.floorQuestions} 题`}</div>
      <div class="row">
        <button class="primary" id="wdg-ov-ok">${isLast ? '到站复习' : '驶向下一路段'}</button>
        <button id="wdg-ov-map">回地图</button>
      </div></div>`;
    $('#wdg-ov-ok').addEventListener('click', () => {
      ov.classList.add('hidden');
      F.drop = null;
      nextRoom();
    });
    $('#wdg-ov-map').addEventListener('click', () => { F.drop = null; exitToMap(); });
    save();
  }

  /* ── 错词本 / 装备 面板 ── */
  function renderWrongBook() {
    const ov = $('#wd-ov');
    ov.classList.remove('hidden');
    const items = S.wrong.slice(0, 20).map((i) => {
      const w = WORDS[i];
      const lv = mget(i).lv;
      return `<div class="wd-wrow"><b>${w.w}</b> <small>${w.ph}</small><span class="wd-wm">${w.m}</span><span class="wd-bar"><i style="width:${lv / CONFIG.masteryMax * 100}%"></i></span></div>`;
    }).join('');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">📖 错词本 · ${S.wrong.length} 词</div>
      <div class="sub">答错的词都在这里，复习通过才移出</div>
      <div class="wd-cards">${items || '<div class="sub">暂无错词 🎉</div>'}</div>
      <div class="row">
        ${S.wrong.length ? '<button class="primary" id="wd-review">开始复习 · 5 题</button>' : ''}
        <button id="wd-ov-close">关闭</button>
      </div></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
    const rb = $('#wd-review');
    if (rb) rb.addEventListener('click', () => {
      ov.classList.add('hidden');
      startReview();
    });
  }

  function startReview() {
    syncDaily();
    F = {
      tier: curTier, floor: 0, mode: 'review', waves: [], waveIdx: 0, waveQ: 0, totalQ: 0,
      pool: S.wrong.slice(0, 20), recent: [],
      maxHearts: 0, hearts: 0,
      mob: null, q: null, reviewTotal: 5, reviewDone: 0, reviewCorrect: 0,
    };
    F.q = nextQuestion();
    window.__gamebox && window.__gamebox.showView('wordgame');
    $('#wdg-stage').classList.add('review');
    $('#wdg-stage').classList.remove('train-moving');
    renderStage();
    renderQuiz('错词复习 · 快问快答');
    F.onReviewEnd = () => { $('#wdg-stage').classList.remove('review'); exitToMap(); };
  }

  /* ── 装备面板（二期：立绘 + 列车整备 + 图标槽位 + 词条，对齐 UI v2-04） ── */
  function renderEquip() {
    const ov = $('#wd-ov');
    ov.classList.remove('hidden');
    const slotCard = (slot, label) => {
      const it = S.equip[slot];
      const icon = slot === 'weapon' ? 'sword' : slot;
      return `<div class="wd-eq-slot">
        <img class="wd-eq-ico" src="img/word/word-equip-${icon}.png" alt="">
        <div class="wd-eq-meta">
          <b>${it ? it.name : label + ' · 空'}</b>
          <small>${it ? affixText(it) : '路段奖励 / 补给站获得'}</small>
        </div>
        <span class="wd-eq-tag">${label}</span>
      </div>`;
    };
    const bag = S.bag.map((it, i) =>
      `<button class="wd-bag" data-i="${i}"><b>${it.name}</b><small>${affixText(it)}</small></button>`).join('');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">🛡 装备</div>
      <div class="wd-eq-hero-row">
        <img class="wd-eq-hero" src="img/word/train-engine.svg" alt="">
        <div class="wd-eq-power"><small>列车整备</small><b>${equipPower().toLocaleString('en-US')}</b><span>装备词条影响通行与容错 · 不影响学习收益<br>耐久每 20 点 +1 次容错</span></div>
      </div>
      <div class="wd-cards">
        ${slotCard('weapon', '⚔ 武器')}${slotCard('amulet', '📿 护符')}${slotCard('boots', '👢 靴子')}
        <div class="wd-eq-k">背包（点选装备）</div>
        <div class="wd-bag-list">${bag || '<div class="sub">背包空空 · 通过路段领取补给</div>'}</div>
        <button class="wd-lr-wrong" id="wd-eq-to-gallery">📖 装备图鉴 <b>${S.owned.length} / 9</b> ›</button>
      </div>
      <div class="row"><button class="primary" id="wd-ov-close">关闭</button></div></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
    $('#wd-eq-to-gallery').addEventListener('click', () => renderEquipGallery());
    ov.querySelectorAll('.wd-bag').forEach((b) => b.addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      equipItem(S.bag[Number(b.dataset.i)]);
      renderEquip();
    }));
  }
  function affixText(it) {
    const map = { atk: '攻击', crit: '暴击', counter: '反伤', dodge: '闪避', hp: '生命' };
    return Object.keys(map).filter((k) => it[k]).map((k) => `${map[k]} +${it[k]}`).join(' · ');
  }

  /* ── 装备图鉴（B4）：9 件收集，已拥有/未获得 ── */
  function renderEquipGallery() {
    const ov = $('#wd-ov');
    ov.classList.remove('hidden');
    const all = [];
    for (const [slot, list] of Object.entries(CONFIG.equipPool)) {
      for (const base of list) all.push(Object.assign({ slot }, base));
    }
    const cards = all.map((it) => {
      const got = S.owned.includes(it.name);
      const icon = it.slot === 'weapon' ? 'sword' : it.slot;
      return `<div class="wd-cg-card wd-eq-g${got ? '' : ' lock'}">
        <img class="wd-eq-ico" src="img/word/word-equip-${icon}.png" alt="">
        <div class="wd-cg-m"><b>${got ? it.name : '？？？'}</b><small>${got ? affixText(it) : '未获得'}</small></div>
      </div>`;
    }).join('');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">📖 装备图鉴</div>
      <div class="sub">收集进度 ${S.owned.length} / 9 · 路段奖励 / 补给站获得</div>
      <div class="wd-cg-grid wd-eq-grid">${cards}</div>
      <div class="sub">🏆 装备收藏家 · 集齐 9 件</div>
      <div class="row"><button class="primary" id="wd-ov-close">关闭</button></div></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
  }

  /* ── 学习记录面板（B1）+ 称号阶梯（B2），对齐效果图 b12 ── */
  function renderLearning() {
    const ov = $('#wd-ov');
    ov.classList.remove('hidden');
    const ti = titleInfo();
    const st = S.stats;
    const accPct = st.answered ? Math.round(ti.acc * 100) : 0;
    const dist = { primary: 0, junior: 0, senior: 0 };
    for (const [k, m] of Object.entries(S.mastery)) {
      if (m.lv >= CONFIG.masteryMax && WORDS[k] && dist[WORDS[k].t] != null) dist[WORDS[k].t]++;
    }
    const bar = (tier, label) => {
      const total = byTier[tier].length;
      return `<div class="wd-lr-bar"><span class="wd-lr-k">${label}</span><span class="wd-lr-track"><i style="width:${Math.min(100, Math.round(dist[tier] / total * 100))}%"></i></span><b>${dist[tier]} / ${total}</b></div>`;
    };
    const tile = (k, v) => `<div class="wd-lr-tile"><small>${k}</small><b>${v}</b></div>`;
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">📊 学习记录</div>
      <div class="wd-lr-title">
        <div class="wd-lr-cur"><small>当前称号</small><b>${ti.cur.name}</b></div>
        ${ti.next ? `<div class="wd-lr-next"><small>${ti.next.name}${ti.next.acc ? ` · 正确率 ≥${Math.round(ti.next.acc * 100)}%` : ''}</small><b>${ti.mastered} / ${ti.next.need}</b><span class="wd-lr-track"><i style="width:${Math.min(100, Math.round(ti.mastered / ti.next.need * 100))}%"></i></span></div>` : '<div class="wd-lr-next"><small>称号已满级</small><b>🏆</b></div>'}
      </div>
      <div class="wd-lr-grid">
        ${tile('掌握词数', ti.mastered)}${tile('答题总数', st.answered.toLocaleString('en-US'))}
        ${tile('正确率', accPct + '%')}${tile('最高连击', st.bestStreak)}
      </div>
      <div class="wd-lr-sec">词汇等级分布</div>
      ${bar('primary', '小学')}${bar('junior', '初中')}${bar('senior', '高中')}
      <div class="wd-cards">
        <button class="wd-lr-wrong" id="wd-lr-to-cards">📇 单词卡册 <b>${masteredCount()} 张</b> ›</button>
        <button class="wd-lr-wrong" id="wd-lr-to-wrong">📖 错词本 <b>${S.wrong.length} 词</b> ›</button>
        <div class="wd-lr-days">⏳ 累计学习 <b>${st.daysPlayed}</b> 天</div>
      </div>
      <div class="row"><button class="primary" id="wd-ov-close">关闭</button></div></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
    $('#wd-lr-to-wrong').addEventListener('click', () => renderWrongBook());
    $('#wd-lr-to-cards').addEventListener('click', () => renderCards());
  }

  /* ── 单词卡册（B5）：掌握即得卡，卡面=主题插画+词/音标/释义/掌握度 ── */
  function themeArt(thIdx) {
    const t = PACK.themes.find((x) => x.idx === thIdx);
    return t ? `img/word/theme-${t.id}.png` : '';
  }
  function renderCards() {
    const ov = $('#wd-ov');
    ov.classList.remove('hidden');
    const tab = renderCards.tab || 'primary';
    const ids = byTier[tab];
    const owned = ids.filter((i) => mget(i).lv >= CONFIG.masteryMax);
    const shown = owned.slice(0, 120);
    const cards = shown.map((i) => {
      const w = WORDS[i];
      const art = themeArt(w.th);
      return `<div class="wd-cg-card"${art ? ` style="background-image:linear-gradient(180deg, rgba(13,17,34,.15), rgba(13,17,34,.88)), url('${art}')"` : ''}>
        <div class="wd-cg-w">${w.w}</div>${w.ph ? `<div class="wd-cg-ph">${w.ph}</div>` : ''}
        <div class="wd-cg-m">${w.pos ? w.pos + ' ' : ''}${w.m}</div>
        <div class="wd-bar"><i style="width:100%"></i></div>
      </div>`;
    }).join('');
    const tabs = ['primary', 'junior', 'senior'].map((t) => {
      const list = byTier[t];
      const got = list.filter((i) => mget(i).lv >= CONFIG.masteryMax).length;
      return `<button class="chip wd-cg-tab${t === tab ? ' on' : ''}" data-t="${t}">${TIER_NAME[t]} ${got}/${list.length}</button>`;
    }).join('');
    ov.innerHTML = `<div class="wd-modal">
      <div class="big">📇 单词卡册</div>
      <div class="sub">掌握 1 词得 1 卡 · 掌握度满 3 级即入册</div>
      <div class="wd-cg-tabs">${tabs}</div>
      <div class="wd-cg-grid">${cards || '<div class="sub">还没有单词卡 · 先去闯关掌握单词</div>'}</div>
      ${owned.length > 120 ? `<div class="sub">仅显示前 120 张（共 ${owned.length} 张）</div>` : ''}
      <div class="sub">🏆 集卡成就：30 / 100 / 300 张</div>
      <div class="row"><button class="primary" id="wd-ov-close">关闭</button></div></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
    ov.querySelectorAll('.wd-cg-tab').forEach((b) => b.addEventListener('click', () => {
      renderCards.tab = b.dataset.t;
      renderCards();
    }));
  }

  /* ── 进出战斗页 ── */
  function departFloor(floor) {
    const map = $('#wd-map');
    if (map.classList.contains('train-departing')) return;
    const tier = curTier;
    map.classList.add('train-departing');
    const mark = map.querySelector('.wd-train-map-mark');
    const node = map.querySelector(`.wd-node[data-floor="${floor}"]`);
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280;
    if (mark && node && duration) {
      const dx = node.offsetLeft + node.offsetWidth / 2 - mark.offsetLeft - mark.offsetWidth / 2;
      const dy = node.offsetTop + node.offsetHeight / 2 - mark.offsetTop - mark.offsetHeight / 2;
      mark.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${dx}px,${dy}px)` }], { duration, easing: 'ease-in', fill: 'forwards' });
    }
    setTimeout(() => {
      if (!map.classList.contains('train-departing')) return;
      map.classList.remove('train-departing');
      if (curTier === tier && !$('#view-word').classList.contains('hidden')) enterFloor(tier, floor);
    }, duration);
  }
  function enterFloor(tier, floor) {
    // 先清旧覆盖层再开房间（否则预习密室弹层会被秒藏，答题区空白——实测 bug）
    $('#wdg-ov').classList.add('hidden');
    $('#wdg-stage').classList.remove('review', 'train-moving');
    $('#wdg-quiz').replaceChildren();
    startFloor(tier, floor);
    window.__gamebox && window.__gamebox.showView('wordgame');
  }
  function exitToMap() {
    F = null;
    $('#wdg-ov').classList.add('hidden');
    $('#wdg-stage').classList.remove('review');
    window.__gamebox && window.__gamebox.showView('word');
  }

  /* ── 初始化 ── */
  function init() {
    load();
    bindGameEvents();
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* ── 对外接口（verify / 其它模块） ── */
  window.GameWord = {
    render,
    startFloor: enterFloor,
    get state() { return S; },
    get config() { return CONFIG; },
  };
  // 同步版答题（verify 用；不走 setTimeout 排队）
  function doAnswerSync(val) {
    if (!F || !F.q) return null;
    if (F.mode === 'review') return meditateAnswer(val);
    const r = answerCurrent(val);
    if (r.next === 'question') {
      F.q = nextQuestion();
      F.hintUsed = false;
      renderQuiz();
    }
    return r;
  }
  window.__word = {
    start(tier, floor) { enterFloor(tier || curTier, floor || 1); },
    /** verify 用：直接进入一场战斗遭遇（跳过房间随机） */
    battle(tier, floor) {
      enterFloor(tier || 'primary', floor || 1);
      if (F) {
        F.waves = [{ room: 'battle', quota: CONFIG.waveQuotas[0] }];
        F.waveIdx = 0; F.waveQ = 0; F.mode = 'rooms';
        const ov = $('#wdg-ov'); if (ov) ov.classList.add('hidden');
        openRoom(); renderStage();
      }
    },
    /** verify 用：直接进入 BOSS 战（B3 多样化核对） */
    boss(tier, floor) {
      enterFloor(tier || 'primary', floor || 10);
      if (F) {
        F.waves = [{ room: 'boss', quota: CONFIG.waveQuotas[3] }];
        F.waveIdx = 0; F.waveQ = 0; F.mode = 'rooms';
        const ov = $('#wdg-ov'); if (ov) ov.classList.add('hidden');
        openRoom(); renderStage();
      }
    },
    bosses() {
      return Object.entries(BOSS_DEFS).map(([f, b]) => ({ floor: Number(f), name: b.name, img: b.img }));
    },
    /** verify 用：四题型各出一题并做结构自检 */
    types(tier) {
      const t = tier || 'primary';
      const pool = tierPool(t);
      const singles = pool.filter((i) => WORDS[i].single);
      return ['meaning', 'fill', 'spell', 'quick'].map((type) => {
        const src = (type === 'spell' || type === 'fill') ? singles : pool;
        const q = makeQuestion(src[Math.floor(Math.random() * src.length)], type, t);
        const ok = type === 'spell'
          ? q.answer.length === q.len && q.tiles.length >= q.len && !/\W/.test(q.answer)
          : (q.options || []).length === 4 && q.options[q.answer] != null && q.answer >= 0;
        return { type, ok };
      });
    },
    /** verify 用：干扰项近义审计（A1）——抽样词义题，返回违规对（应为 0） */
    distractorAudit(tier, n) {
      const t = tier || 'primary';
      const pool = tierPool(t);
      const bad = [];
      for (let k = 0; k < (n || 50); k++) {
        const idx = pool[Math.floor(Math.random() * pool.length)];
        const q = makeQuestion(idx, 'meaning', t);
        const wd = WORDS[idx];
        for (const opt of q.options) {
          if (opt === wd.m) continue;
          const srcIdx = WORDS.findIndex((w) => w.m === opt);
          if (srcIdx >= 0 && tooSimilar(wd.w, wd.m, WORDS[srcIdx].w, opt)) bad.push({ w: wd.w, m: wd.m, opt });
        }
      }
      return { samples: n || 50, bad: bad.length, badList: bad.slice(0, 5) };
    },
    /** verify 用：学习记录/称号（B1/B2） */
    learning() {
      const ti = titleInfo();
      return {
        title: ti.cur.name,
        titleIdx: ti.idx,
        nextNeed: ti.next ? ti.next.need : null,
        mastered: ti.mastered,
        answered: S.stats.answered,
        correct: S.stats.correct,
        bestStreak: S.stats.bestStreak,
        daysPlayed: S.stats.daysPlayed,
        wrongCount: S.wrong.length,
        cards: masteredCount(),
        equips: S.owned.length,
        ladder: CONFIG.titles.map((t) => t.name),
      };
    },
    q() {
      if (!F || !F.q) return null;
      const q = F.q;
      return { type: q.type, idx: q.idx, options: q.options || null, answer: q.answer, tiles: q.tiles || null };
    },
    answer(val) { return doAnswerSync(val); },
    answerCorrect() {
      const q = F && F.q;
      if (!q) return null;
      return doAnswerSync(q.answer);
    },
    answerWrong() {
      const q = F && F.q;
      if (!q) return null;
      const wrongVal = q.type === 'spell' ? q.answer.split('').reverse().join('') : (q.answer === 0 ? 1 : 0);
      return doAnswerSync(wrongVal);
    },
    snapshot() {
      return {
        tier: curTier,
        progress: JSON.parse(JSON.stringify(S.progress)),
        wrongCount: S.wrong.length,
        mastered: masteredCount(),
        stats: JSON.parse(JSON.stringify(S.stats)),
        floor: F ? F.floor : null,
        mode: F ? F.mode : null,
        hearts: F ? F.hearts : null,
        maxHearts: F ? F.maxHearts : null,
        totalQ: F ? F.totalQ : null,
        floorQuestions: CONFIG.floorQuestions,
        failWrongs: CONFIG.failWrongs,
        mobHp: F && F.mob ? F.mob.hp : null,
        waveIdx: F ? F.waveIdx : null,
        equip: JSON.parse(JSON.stringify(S.equip)),
      };
    },
  };
})();
