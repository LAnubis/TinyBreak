/**
 * ═══════════════════════════════════════════════════════════════
 *  单词秘境（word）—— 竖版战斗闯关背单词（首页「英语」分类）
 * ═══════════════════════════════════════════════════════════════
 *  核心循环：选档（小学/初中/高中/混合）→ 30 层 → 房间（预习密室/战斗/宝箱/BOSS）
 *            → 答词驱动战斗（答对出伤、答错挨打）→ 层尾冥想复习 → 下一层
 *  学习闭环（修「背单词是噱头」坑）：错词进错词本强制重现、掌握度 0~3、间隔回炉
 *  装备（方案 A 极简）：武器/护符/靴子 3 槽 + 固定词条池，只改战斗手感不影响学习收益
 *  失败轻惩罚（修卡关坑）：战败只回本层，装备金币全保留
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
    heroMaxHp: 100,               // 基础生命（+装备 hp）
    mobHpBattle: (f) => 50 + f * 6,   // 战斗怪血量
    mobHpBoss: (f) => 160 + f * 10,   // BOSS 血量
    heroDmgBase: 18,              // 答对伤害 = base + 词长×2 + 攻击词条
    heroDmgPerLen: 2,
    bossSpellBonus: 1.5,          // BOSS 战拼写题伤害倍率（词长=伤害爽点）
    mobDmgBase: 10,               // 答错受伤 = base + 层×0.4（BOSS +4）
    mobDmgPerFloor: 0.4,
    floorWords: 10,               // 每层词池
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
    // 装备词条池（方案 A 固定池；power 用于比较，数值只影响战斗）
    equipPool: {
      weapon: [
        { name: '秘银长剑', atk: 4, crit: 4, power: 12 },
        { name: '焰纹大剑', atk: 6, power: 12 },
        { name: '风语细剑', atk: 2, crit: 8, power: 12 },
      ],
      amulet: [
        { name: '荆棘护符', counter: 5, hp: 15, power: 12 },
        { name: '静心护符', hp: 30, power: 12 },
        { name: '雾隐护符', dodge: 4, hp: 15, power: 12 },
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
      hints: { date: '', free: 0 },
      meditate: { date: '', n: 0 },
      daily: { date: '', first: false },
      stats: { clears: 0, bosses: 0, correct: 0, answered: 0, chests: 0, spells: 0, reviews: 0 },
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
  }

  /* ── 词池 ── */
  const byTier = { primary: [], junior: [], senior: [] };
  WORDS.forEach((w, i) => byTier[w.t].push(i));
  function poolFor(tier) {
    return tier === 'mixed' ? null : byTier[tier];   // null = 全池
  }
  const allIdx = WORDS.map((_, i) => i);
  function tierPool(tier) { return poolFor(tier) || allIdx; }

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

  /* ── 出题引擎 ── */
  const rnd = (n) => Math.floor(Math.random() * n);
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function pickWords(tier, n, opts = {}) {
    // 优先：错词权重×3 / 间隔到期 / 未掌握；近 N 题避让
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
    let guard = 0;
    while (out.length < 3 && guard++ < 200) {
      const i = pool[rnd(pool.length)];
      if (used.has(WORDS[i].m)) continue;
      used.add(WORDS[i].m);
      out.push(WORDS[i].m);
    }
    return out;
  }

  function makeQuestion(idx, type, tier) {
    const wd = WORDS[idx];
    if (type === 'meaning' || type === 'quick') {
      const opts = shuffle([wd.m, ...distractorMeanings(idx, tier)]);
      return { type, idx, prompt: wd.w, sub: `${wd.ph} ${wd.pos}`, options: opts, answer: opts.indexOf(wd.m) };
    }
    if (type === 'fill') {
      const w = wd.w;
      const pos = w.length <= 4 ? 1 : 1 + rnd(w.length - 2);
      const ch = w[pos];
      const masked = w.slice(0, pos) + '＿' + w.slice(pos + 1);
      const letters = shuffle([ch, ...shuffle('abcdefghijklmnopqrstuvwxyz'.replace(ch, '').split('')).slice(0, 3)]);
      return { type, idx, prompt: masked, sub: `${wd.ph} · ${wd.m}`, options: letters, answer: letters.indexOf(ch), letter: ch };
    }
    if (type === 'spell') {
      const letters = wd.w.toUpperCase().split('');
      const extra = shuffle('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((c) => !letters.includes(c))).slice(0, 2);
      return {
        type, idx, prompt: wd.m, sub: `${wd.ph} · ${wd.pos}`, tiles: shuffle([...letters, ...extra]),
        answer: letters.join(''), len: letters.length,
      };
    }
    return makeQuestion(idx, 'meaning', tier);
  }

  /* ── 装备 ── */
  function genEquip(slot) {
    const base = CONFIG.equipPool[slot][rnd(CONFIG.equipPool[slot].length)];
    return Object.assign({ slot }, base);
  }
  function equipStats() {
    const st = { atk: 0, crit: 0, counter: 0, dodge: 0, hp: 0 };
    for (const it of Object.values(S.equip)) {
      if (!it) continue;
      for (const k of Object.keys(st)) st[k] += it[k] || 0;
    }
    return st;
  }
  function equipItem(item) {
    const old = S.equip[item.slot];
    S.equip[item.slot] = item;
    S.bag = S.bag.filter((b) => b !== item);
    if (old) S.bag.unshift(old);
    if (S.bag.length > 12) S.bag.length = 12;
    save();
  }

  /* ── 战斗/房间状态 ── */
  let F = null;   // 当前层会话
  function startFloor(tier, floor) {
    syncDaily();
    const isBoss = floor % 10 === 0;
    const rooms = isBoss ? ['prey', 'battle', 'boss'] : shuffle(['prey', 'battle', 'battle', 'chest']);
    if (!isBoss && floor % 5 === 0) {          // 宝箱层（地图 🧰 标记与实际一致）
      const i = rooms.indexOf('chest');
      if (i > 0) { const t = rooms[0]; rooms[0] = rooms[i]; rooms[i] = t; }
    }
    const pool = pickWords(tier, CONFIG.floorWords);
    const es = equipStats();
    F = {
      tier, floor, isBoss, rooms, roomIdx: 0, mode: 'rooms',
      pool, recent: [], qIdx: 0,
      heroMax: CONFIG.heroMaxHp + es.hp, heroHp: CONFIG.heroMaxHp + es.hp,
      mob: null, q: null, chestDone: false, preyWords: pool.slice(0, CONFIG.preyWords),
      reviveUsed: false, correctCount: 0,
    };
    openRoom();
  }

  function openRoom() {
    const room = F.rooms[F.roomIdx];
    if (room === 'prey') return renderPrey();
    if (room === 'chest') return renderChest();
    const isBoss = room === 'boss';
    const es = equipStats();
    const mobs = [
      { name: '暗影幽魂', img: 'img/word/word-mob-wraith.png' },
      { name: '裂石像鬼', img: 'img/word/word-mob-gargoyle.png' },
      { name: '暗影雾兽', img: 'img/word/word-mob-shade.png' },
    ];
    const mob = isBoss
      ? { name: '龙骷领主', img: 'img/word/word-boss-skull.png', hp: CONFIG.mobHpBoss(F.floor), boss: true }
      : Object.assign({}, mobs[rnd(mobs.length)], { hp: CONFIG.mobHpBattle(F.floor) });
    mob.max = mob.hp;
    F.mob = mob;
    F.q = nextQuestion();
    renderStage();
  }

  function nextQuestion() {
    // 房间题型：战斗=meaning/fill 交替；BOSS=spell 为主（词长=伤害）；复习=quick
    const pickFrom = F.pool.filter((i) => !F.recent.slice(-CONFIG.recentAvoid).includes(i));
    const idx = (pickFrom.length ? pickFrom : F.pool)[rnd(pickFrom.length || F.pool.length)];
    F.recent.push(idx);
    const r = Math.random();
    let type;
    if (F.mode === 'review') type = 'quick';
    else if (F.mob && F.mob.boss) type = r < 0.7 ? 'spell' : 'meaning';
    else type = r < 0.45 ? 'meaning' : (r < 0.8 ? 'fill' : 'spell');
    return makeQuestion(idx, type, F.tier);
  }

  /* ── 答题主流程 ── */
  function answerCurrent(val) {
    if (!F || !F.q) return { ok: false, reason: 'no-question' };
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
      return { ok, review: true };
    }

    if (ok) {
      st.correct++;
      if (q.type === 'spell') st.spells++;
      masteryUp(q.idx);
      S.wrong = S.wrong.filter((i) => i !== q.idx);
      let dmg = CONFIG.heroDmgBase + wd.w.length * CONFIG.heroDmgPerLen + es.atk;
      if (F.mob && F.mob.boss && q.type === 'spell') dmg = Math.round(dmg * CONFIG.bossSpellBonus);
      const crit = Math.random() * 100 < es.crit;
      if (crit) dmg *= 2;
      if (F.mob) F.mob.hp = Math.max(0, F.mob.hp - dmg);
      F.correctCount++;
      const killed = F.mob && F.mob.hp <= 0;
      renderStage({ heroHits: true, dmg, crit });
      if (F.mode === 'chest') { setTimeout(() => chestOpen(), 500); }
      else if (killed) setTimeout(() => roomWon(), 650);
    } else {
      masteryDown(q.idx);
      let dmg = F.mode === 'chest' ? 0 : Math.round(CONFIG.mobDmgBase + F.floor * CONFIG.mobDmgPerFloor) + (F.mob && F.mob.boss ? 4 : 0);
      const dodged = Math.random() * 100 < es.dodge;
      if (dodged) dmg = 0;
      F.heroHp = Math.max(0, F.heroHp - dmg);
      if (F.mob && es.counter) F.mob.hp = Math.max(0, F.mob.hp - es.counter);
      renderStage({ mobHits: true, dmg, dodged });
      if (F.heroHp <= 0 && F.mode !== 'chest') setTimeout(() => renderFail(), 650);
    }
    save();
    const killed = F.mob && F.mob.hp <= 0;
    return { ok, dmg: 0, killed, heroHp: F.heroHp, mobHp: F.mob ? F.mob.hp : null };
  }

  /* ── 房间结算 ── */
  function roomWon() {
    if (window.TBAudio) window.TBAudio.play('win');
    const coins = [];
    if (F.mob.boss) {
      S.stats.bosses++;
      coins.push(coins_earn(5, 'word-boss'));
      const it = genEquip(['weapon', 'amulet', 'boots'][rnd(3)]);
      S.bag.unshift(it); if (S.bag.length > 12) S.bag.length = 12;
      F.drop = { coins: coins[0], equip: it };
    } else {
      if (Math.random() < CONFIG.chestEquipRate) {
        const it = genEquip(['weapon', 'amulet', 'boots'][rnd(3)]);
        S.bag.unshift(it); if (S.bag.length > 12) S.bag.length = 12;
        F.drop = { equip: it };
      }
    }
    save();
    renderRoomClear();
  }

  function coins_earn(n, reason) {
    if (window.Coins && window.Coins.earn) window.Coins.earn(n, reason);
    return n;
  }
  function coins_spend(n, reason) {
    if (window.Coins && window.Coins.spend) return window.Coins.spend(n, reason);
    return { ok: true };
  }

  function nextRoom() {
    F.roomIdx++;
    if (F.roomIdx >= F.rooms.length) return renderMeditation();
    openRoom();
  }

  /* ── 冥想复习（层尾，每日发币封顶防刷） ── */
  function renderMeditation() {
    F.mode = 'review';
    F.reviewTotal = 3;
    F.reviewDone = 0;
    F.reviewCorrect = 0;
    const src = [...S.wrong, ...F.pool].filter((v, i, a) => a.indexOf(v) === i).slice(0, 20);
    F.pool = src.length ? src : F.pool;
    F.q = nextQuestion();
    renderQuiz('冥想复习 · 快问快答');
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
      renderQuiz('冥想复习 · 快问快答');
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
    ov.innerHTML = `
      <div class="big">🏆 第 ${F.floor} 层通关</div>
      <div class="sub">首通 +${first}${bossBonus ? ` · BOSS +${bossBonus}` : ''}${dailyBonus ? ` · 今日首通 +${dailyBonus}` : ''}${meditateBonus ? ` · 冥想 +${meditateBonus}` : ''}<br>本层答对 ${F.correctCount} 题 · 累计掌握 ${masteredCount()} 词</div>
      <div class="row">
        ${F.floor < CONFIG.floors ? '<button class="primary" id="wdg-next-floor">下一层</button>' : '<button class="primary" id="wdg-next-floor">🎉 全部通关</button>'}
        <button id="wdg-to-map">回地图</button>
      </div>`;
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
    ov.innerHTML = `
      <div class="big">💫 战败了</div>
      <div class="sub">装备和金币都还在，重来不亏。<br>掌握度记入错词本，下次它们会再来找你。</div>
      <div class="row">
        ${canRevive ? `<button class="primary" id="wdg-revive">复活继续 · ${CONFIG.revivePrice} 金币</button>` : ''}
        <button id="wdg-retry">本层重来</button>
        <button id="wdg-to-map">回地图</button>
      </div>`;
    const rv = $('#wdg-revive');
    if (rv) rv.addEventListener('click', () => {
      const r = coins_spend(CONFIG.revivePrice, 'word-revive');
      if (!r.ok) { showToast('金币不足'); return; }
      F.reviveUsed = true;
      F.heroHp = Math.ceil(F.heroMax * 0.6);
      ov.classList.add('hidden');
      renderQuiz();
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
    // 30 层节点（第 134 轮：塔楼蜿蜒路径，对齐 UI v2 效果图）
    const cleared = S.progress[curTier] || 0;
    map.innerHTML = '';
    const ZIG = [26, 50, 74, 50];            // 蜿蜒 x 位置（%）
    const GAP = 72;                          // 层间距 px
    const H = (CONFIG.floors - 1) * GAP + 120;
    map.style.height = H + 'px';
    const pts = [];
    for (let f = 1; f <= CONFIG.floors; f++) {
      pts.push([ZIG[(f - 1) % 4], (CONFIG.floors - f) * GAP + 60]);
    }
    // 蜿蜒路径（SVG 折线，non-scaling-stroke 防拉伸变形）
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'wd-path');
    svg.setAttribute('viewBox', `0 0 100 ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = `<polyline points="${pts.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" stroke="rgba(240,217,160,.4)" stroke-width="2" stroke-dasharray="5 9" vector-effect="non-scaling-stroke"/>`;
    map.appendChild(svg);
    for (let f = CONFIG.floors; f >= 1; f--) {
      const [x, y] = pts[f - 1];
      const isBoss = f % 10 === 0;
      const isChest = !isBoss && f % 5 === 0;
      const unlocked = f <= cleared + 1;
      const done = f <= cleared;
      const n = document.createElement('div');
      n.className = 'wd-node' + (isBoss ? ' boss' : '') + (isChest ? ' chest' : '') + (done ? ' done' : '') + (unlocked && !done ? ' cur' : '') + (!unlocked ? ' lock' : '');
      n.dataset.floor = f;
      n.style.left = `calc(${x}% - 30px)`;
      n.style.top = (y - 26) + 'px';
      n.innerHTML = `<span class="wd-f">${f}F</span><span class="wd-ico">${isBoss ? '💀' : isChest ? '🧰' : done ? '✓' : unlocked ? '⚔' : '🔒'}</span>`;
      map.appendChild(n);
      // 当前层：冒险者小立绘站在节点旁
      if (unlocked && !done) {
        const mark = document.createElement('img');
        mark.className = 'wd-hero-mark';
        mark.src = 'img/word/word-hero-idle.png';
        mark.style.left = `calc(${x}% + 34px)`;
        mark.style.top = (y - 40) + 'px';
        map.appendChild(mark);
      }
    }
    // 打开地图自动定位到当前层（否则默认停在 30F 顶端看不到进度）
    const curNode = map.querySelector('.wd-node.cur') || map.querySelector('.wd-node.done');
    if (curNode) requestAnimationFrame(() => curNode.scrollIntoView({ block: 'center' }));
  }

  /* ── 渲染：战斗页 ── */
  function renderStage(fx) {
    const stage = $('#wdg-stage');
    if (!stage) return;
    $('#wdg-title').textContent = F.mode === 'review' && F.floor === 0
      ? '错词复习'
      : `${TIER_NAME[F.tier]} · 第 ${F.floor} 层${F.mob && F.mob.boss ? ' · BOSS' : ''}`;
    $('#wdg-coin').textContent = window.Coins ? window.Coins.state.wallet.toLocaleString('en-US') : '0';
    const mobEl = $('#wdg-mob');
    if (F.mob) {
      mobEl.style.display = '';
      mobEl.src = F.mob.img;
      mobEl.classList.toggle('boss', !!F.mob.boss);
      $('#wdg-mob-name').textContent = F.mob.name + (F.mob.boss ? ' · BOSS' : '');
      $('#wdg-mob-hp').style.width = (100 * F.mob.hp / F.mob.max) + '%';
    } else {
      // 宝箱/复习等无怪房间：不留上一场的残影
      mobEl.removeAttribute('src');
      mobEl.style.display = 'none';
      $('#wdg-mob-name').textContent = '';
    }
    stage.classList.toggle('chest', F.mode === 'chest');
    $('#wdg-hero-hp').style.width = (100 * F.heroHp / F.heroMax) + '%';
    $('#wdg-hero-hp-text').textContent = `${F.heroHp}/${F.heroMax}`;
    if (fx) playFx(fx);
    renderQuiz();
  }

  function playFx(fx) {
    const box = $('#wdg-fx');
    if (!box) return;
    const img = document.createElement('img');
    if (fx.heroHits) {
      img.src = 'img/word/word-fx-slash-' + (1 + rnd(4)) + '.png';
      img.className = 'wd-fx-img up';
      $('#wdg-hero').src = 'img/word/word-hero-attack.png';
      setTimeout(() => { const h = $('#wdg-hero'); if (h) h.src = 'img/word/word-hero-idle.png'; }, 500);
      if (window.TBAudio) window.TBAudio.play('line');
    } else if (fx.mobHits) {
      img.src = 'img/word/word-fx-hit-' + (1 + rnd(4)) + '.png';
      img.className = 'wd-fx-img down';
      if (window.TBAudio) window.TBAudio.play(fx.dodged ? 'tap' : 'error');
    }
    box.appendChild(img);
    setTimeout(() => img.remove(), 600);
    if (fx.dodged) showToast('🌫 闪避！');
    else if (fx.dmg) showToast(fx.heroHits ? (fx.crit ? `⚡ 暴击 ${fx.dmg}` : `-${fx.dmg}`) : `受到 ${fx.dmg} 伤害`);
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
    const wd = WORDS[q.idx];
    const roomTag = title || (F.mob && F.mob.boss ? '⚔ BOSS 战 · 拼写为刃' : '⚔ 战斗 · 答对即攻击');
    $('#wdg-room-tag').textContent = roomTag;
    let inner = '';
    if (q.type === 'spell') {
      inner = `
        <div class="wd-q-type">拼写开门</div>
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
    hintBtn.disabled = !!F.hintUsed;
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
          setTimeout(() => doAnswer(spellBuf.map((s) => s.c).join('')), 150);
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
    $('#wd-map').addEventListener('click', (e) => {
      const n = e.target.closest('.wd-node');
      if (!n || n.classList.contains('lock')) return;
      window.TBAudio && window.TBAudio.play('tap');
      enterFloor(curTier, Number(n.dataset.floor));
    });
    $('#wd-back').addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      window.__gamebox && window.__gamebox.showView('hub');
    });
    $('#wd-btn-wrong').addEventListener('click', renderWrongBook);
    $('#wd-btn-equip').addEventListener('click', renderEquip);
  }

  function drawSlots() {
    const box = $('#wdg-slots');
    if (!box) return;
    box.innerHTML = Array.from({ length: F.q.len }, (_, i) =>
      `<span class="wd-slot${spellBuf[i] ? ' filled' : ''}">${spellBuf[i] ? spellBuf[i].c : '_'}</span>`).join('');
  }

  function doAnswer(val) {
    if (!F || !F.q) return;
    if (F.mode === 'review') { meditateAnswer(val); return; }
    const r = answerCurrent(val);
    setTimeout(() => {
      if (r.killed) return;               // roomWon 走房间结算
      if (F.heroHp <= 0) return;          // renderFail 已排
      F.q = nextQuestion();
      F.hintUsed = false;
      renderQuiz();
    }, 550);
  }

  function useHint() {
    if (!F || !F.q || F.hintUsed) return;
    let used = false;
    if (S.hints.free > 0) { S.hints.free--; used = true; }
    else {
      const r = coins_spend(CONFIG.hintPrice, 'word-hint');
      if (!r.ok) { showToast('金币不足'); return; }
      used = true;
    }
    if (!used) return;
    F.hintUsed = true;
    const q = F.q;
    if (q.type === 'meaning' || q.type === 'quick') {
      // 去掉两个错误项
      const wrongs = q.options.map((_, i) => i).filter((i) => i !== q.answer);
      shuffle(wrongs).slice(0, 2).forEach((i) => {
        const el = $(`#wdg-quiz .wd-opt[data-i="${i}"]`);
        if (el) { el.classList.add('dim'); el.disabled = true; }
      });
    } else if (q.type === 'fill') {
      showToast(`缺少的字母是「${q.letter}」`);
    } else if (q.type === 'spell') {
      // 放入第一个正确字母
      const need = q.answer[spellBuf.length];
      const tile = [...document.querySelectorAll('#wdg-quiz .wd-tile')].find((t) => !t.disabled && t.textContent === need);
      if (tile) tile.click();
    }
    $('#wdg-hint').disabled = true;
    save();
  }

  /* ── 宝箱房 ── */
  function renderChest() {
    F.mode = 'chest';
    const idx = pickWords(F.tier, 1, { exclude: new Set() })[0];
    F.q = makeQuestion(idx, 'spell', F.tier);
    renderStage();
    $('#wdg-room-tag').textContent = '🧰 宝箱房 · 拼写开门';
  }

  function chestOpen() {
    S.stats.chests++;
    const c = CONFIG.chestCoins[0] + rnd(CONFIG.chestCoins[1] - CONFIG.chestCoins[0] + 1);
    coins_earn(c, 'word-chest');
    let drop = null;
    if (Math.random() < CONFIG.chestEquipRate) {
      drop = genEquip(['weapon', 'amulet', 'boots'][rnd(3)]);
      S.bag.unshift(drop); if (S.bag.length > 12) S.bag.length = 12;
    }
    save();
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    ov.innerHTML = `
      <div class="big">🧰 宝箱开启</div>
      <div class="sub">金币 +${c}${drop ? `<br>获得装备：${drop.name}` : ''}</div>
      <div class="row">
        <button class="primary" id="wdg-ov-ok">继续</button>
        <button id="wdg-ov-map">回地图</button>
      </div>`;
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
      return `<div class="wd-card"><div class="wd-card-w">${w.w} <small>${w.ph}</small></div><div class="wd-card-m">${w.pos} ${w.m}</div><div class="wd-card-ex">${w.ex}<br><span>${w.exCn}</span></div></div>`;
    }).join('');
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    ov.innerHTML = `
      <div class="big">📖 预习密室</div>
      <div class="sub">先认认这 ${F.preyWords.length} 个词，它们马上会考</div>
      <div class="wd-cards">${cards}</div>
      <div class="row">
        <button class="primary" id="wdg-prey-ok">记住啦</button>
        <button id="wdg-ov-map">回地图</button>
      </div>`;
    $('#wdg-prey-ok').addEventListener('click', () => {
      window.TBAudio && window.TBAudio.play('tap');
      ov.classList.add('hidden');
      nextRoom();
    });
    $('#wdg-ov-map').addEventListener('click', exitToMap);
  }

  /* ── 房间结算卡 ── */
  function renderRoomClear() {
    const ov = $('#wdg-ov');
    ov.classList.remove('hidden');
    const d = F.drop;
    ov.innerHTML = `
      <div class="big">⚔ 战斗胜利</div>
      <div class="sub">${d && d.equip ? `掉落装备：${d.equip.name}<br>` : ''}继续前进</div>
      <div class="row">
        <button class="primary" id="wdg-ov-ok">下一个房间</button>
        <button id="wdg-ov-map">回地图</button>
      </div>`;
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
    ov.innerHTML = `
      <div class="big">📖 错词本 · ${S.wrong.length} 词</div>
      <div class="sub">答错的词都在这里，复习通过才移出</div>
      <div class="wd-cards">${items || '<div class="sub">暂无错词 🎉</div>'}</div>
      <div class="row">
        ${S.wrong.length ? '<button class="primary" id="wd-review">开始复习 · 5 题</button>' : ''}
        <button id="wd-ov-close">关闭</button>
      </div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
    const rb = $('#wd-review');
    if (rb) rb.addEventListener('click', () => {
      ov.classList.add('hidden');
      startReview();
    });
  }

  function startReview() {
    syncDaily();
    const es = equipStats();
    F = {
      tier: curTier, floor: 0, mode: 'review', rooms: [], roomIdx: 0,
      pool: S.wrong.slice(0, 20), recent: [],
      heroMax: CONFIG.heroMaxHp + es.hp, heroHp: CONFIG.heroMaxHp + es.hp,
      mob: null, q: null, reviewTotal: 5, reviewDone: 0, reviewCorrect: 0,
    };
    F.q = nextQuestion();
    window.__gamebox && window.__gamebox.showView('wordgame');
    $('#wdg-stage').classList.add('review');
    $('#wdg-mob').src = 'img/word/word-bg-chest.png';
    $('#wdg-mob-name').textContent = '错词复习';
    renderStage();
    renderQuiz('错词复习 · 快问快答');
    // 复习完回地图
    F.onReviewEnd = () => { $('#wdg-stage').classList.remove('review'); exitToMap(); };
  }

  /* ── 装备面板（二期：立绘 + 总战力 + 图标槽位 + 词条，对齐 UI v2-04） ── */
  function equipPower() {
    let p = 1000;
    for (const it of Object.values(S.equip)) {
      if (!it) continue;
      p += (it.power || 0) * 10 + (it.atk || 0) * 20 + (it.crit || 0) * 15 + (it.counter || 0) * 18 + (it.dodge || 0) * 25 + (it.hp || 0) * 3;
    }
    return p;
  }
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
          <small>${it ? affixText(it) : '战斗掉落 / 宝箱获得'}</small>
        </div>
        <span class="wd-eq-tag">${label}</span>
      </div>`;
    };
    const bag = S.bag.map((it, i) =>
      `<button class="wd-bag" data-i="${i}"><b>${it.name}</b><small>${affixText(it)}</small></button>`).join('');
    ov.innerHTML = `
      <div class="big">🛡 装备</div>
      <div class="wd-eq-hero-row">
        <img class="wd-eq-hero" src="img/word/word-hero-idle.png" alt="">
        <div class="wd-eq-power"><small>总战力</small><b>${equipPower().toLocaleString('en-US')}</b><span>词条只改战斗手感 · 不影响学习收益</span></div>
      </div>
      <div class="wd-cards">
        ${slotCard('weapon', '⚔ 武器')}${slotCard('amulet', '📿 护符')}${slotCard('boots', '👢 靴子')}
        <div class="wd-eq-k">背包（点选装备）</div>
        <div class="wd-bag-list">${bag || '<div class="sub">背包空空 · 多打怪多开箱</div>'}</div>
      </div>
      <div class="row"><button class="primary" id="wd-ov-close">关闭</button></div>`;
    $('#wd-ov-close').addEventListener('click', () => ov.classList.add('hidden'));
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

  /* ── 进出战斗页 ── */
  function enterFloor(tier, floor) {
    // 先清旧覆盖层再开房间（否则预习密室弹层会被秒藏，答题区空白——实测 bug）
    $('#wdg-ov').classList.add('hidden');
    $('#wdg-stage').classList.remove('review');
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
  };
  window.__word = {
    start(tier, floor) { enterFloor(tier || curTier, floor || 1); },
    /** verify 用：直接进入一场战斗房（跳过房间随机） */
    battle(tier, floor) {
      enterFloor(tier || 'primary', floor || 1);
      if (F) {
        F.rooms = ['battle']; F.roomIdx = 0; F.mode = 'rooms';
        const ov = $('#wdg-ov'); if (ov) ov.classList.add('hidden');
        openRoom(); renderStage();
      }
    },
    /** verify 用：四题型各出一题并做结构自检 */
    types(tier) {
      const t = tier || 'primary';
      const pool = tierPool(t);
      return ['meaning', 'fill', 'spell', 'quick'].map((type) => {
        const q = makeQuestion(pool[Math.floor(Math.random() * pool.length)], type, t);
        const ok = type === 'spell'
          ? q.answer.length === q.len && q.tiles.length >= q.len
          : (q.options || []).length === 4 && q.options[q.answer] != null && q.answer >= 0;
        return { type, ok };
      });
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
      return doAnswerSync(q.type === 'spell' ? q.answer : q.answer);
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
        heroHp: F ? F.heroHp : null,
        mobHp: F && F.mob ? F.mob.hp : null,
        roomIdx: F ? F.roomIdx : null,
        equip: JSON.parse(JSON.stringify(S.equip)),
      };
    },
  };
  // 同步版答题（verify 用；不走 setTimeout 排队）
  function doAnswerSync(val) {
    if (!F || !F.q) return null;
    if (F.mode === 'review') return meditateAnswer(val);
    const r = answerCurrent(val);
    if (!r.killed && F.heroHp > 0) {
      F.q = nextQuestion();
      F.hintUsed = false;
      renderQuiz();
    }
    return r;
  }
})();
