/**
 * 学好数学 · 题型原语库 v1（十类题型：生成器 + 判定器 + 交互渲染）
 * ═══════════════════════════════════════════════════════════════
 * 规格：docs/学好数学-立项与设计.md §二（题型训练）
 *  · 全部 GROUNDED：先构造答案再出题（q.solution 生成期写入）
 *  · validator 返回 {ok, reason, explain}，reason 指出具体差异
 *  · 纯点击交互、30 秒内可判定、可重做本题
 *  · 难度旋钮只有三个：题量 / 干扰项数 / 数值范围（随题号 idx 0~9 递进）
 */
(() => {
  'use strict';

  /* ── 工具 ── */
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const ri = (rng, a, b) => a + Math.floor(rng.next() * (b - a + 1));   // [a,b] 闭区间
  const pick = (rng, arr) => arr[Math.floor(rng.next() * arr.length)];
  const shuffle = (rng, arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const OPSYM = { '+': '+', '-': '−', '*': '×', '/': '÷' };

  /* ═══════════════════════════════════════════════════════════
   * T1 配对消除（复用核心引擎；render 由 math.js 注入）
   * ═══════════════════════════════════════════════════════════ */
  function genPair(idx, rng) {
    const E = window.__mathEngine;
    const pairs = 2 + Math.floor(idx / 4);          // 0~3:2 对  4~7:3 对  8~9:4 对
    const lv = E.genLevel({ pairs, pool: E.poolFor(idx >= 4 ? 2 : 1), maxTarget: 200 }, rng);
    return { type: 'pair', level: lv, solution: lv.solution.map((s) => ({ aId: s.aId, bId: s.bId, op: s.op })),
             explain: '把黑数两两配对，用四则运算消掉全部蓝色目标。' };
  }
  function checkPair(q, answer) {
    const E = window.__mathEngine;
    const lv = JSON.parse(JSON.stringify(q.level));
    const used = new Set(), cleared = new Set();
    for (const mv of (answer || [])) {
      const a = lv.blacks.find((b) => b.id === mv.aId), b = lv.blacks.find((x) => x.id === mv.bId);
      if (!a || !b || used.has(mv.aId) || used.has(mv.bId) || mv.aId === mv.bId) return { ok: false, reason: '走了非法的一步（方块不存在或已用过）', explain: q.explain };
      const r = E.resultOf(a.value, b.value, mv.op);
      if (r == null) return { ok: false, reason: `「${a.value}${OPSYM[mv.op] || mv.op}${b.value}」算不出来（除不尽或除零）`, explain: q.explain };
      const t = lv.blues.find((x) => !cleared.has(x.id) && x.value === r);
      if (!t) return { ok: false, reason: `「${a.value}${OPSYM[mv.op] || mv.op}${b.value}」结果 ${r} 不在剩余目标里`, explain: q.explain };
      used.add(mv.aId); used.add(mv.bId); cleared.add(t.id);
    }
    if (cleared.size !== lv.blues.length) return { ok: false, reason: `还差 ${lv.blues.length - cleared.size} 个蓝数没消`, explain: q.explain };
    return { ok: true, reason: '全部消除！', explain: q.explain };
  }

  /* ═══════════════════════════════════════════════════════════
   * T2 等值归组：6 张式子卡 → 按值分成两组
   * ═══════════════════════════════════════════════════════════ */
  function exprTo(value, rng) {
    // 构造一个值恰为 value 的二元表达式（GROUNDED：值先定、式子反推）
    const kinds = ['+', '-', '*', '/'];
    const order = shuffle(rng, kinds);
    for (const k of order) {
      if (k === '+') { const a = ri(rng, 1, value - 1); return { text: `${a}+${value - a}`, value }; }
      if (k === '-') { const b = ri(rng, 1, 9); return { text: `${value + b}−${b}`, value }; }
      if (k === '*') {
        const fac = []; for (let d = 2; d <= Math.sqrt(value); d++) if (value % d === 0) fac.push(d);
        if (fac.length) { const d = pick(rng, fac); return { text: `${d}×${value / d}`, value }; }
      }
      if (k === '/') { const b = ri(rng, 2, 4); return { text: `${value * b}÷${b}`, value }; }
    }
    return { text: `${value}+0`, value };
  }
  function genGroup(idx, rng) {
    const v1 = ri(rng, 6, 18), v2 = ri(rng, 6, 18);
    const val2 = v2 === v1 ? v2 + 3 : v2;
    const cards = shuffle(rng, [
      exprTo(v1, rng), exprTo(v1, rng), exprTo(v1, rng),
      exprTo(val2, rng), exprTo(val2, rng), exprTo(val2, rng),
    ]);
    return { type: 'group', cards, solution: cards.map((c) => (c.value === v1 ? 0 : 1)),
             explain: `值等于 ${v1} 的归一组，等于 ${val2} 的归另一组。` };
  }
  function checkGroup(q, answer) {
    const groups = [[], []];
    (answer || []).forEach((g, i) => { if (g === 0 || g === 1) groups[g].push(i); });
    const total = groups[0].length + groups[1].length;
    if (total !== q.cards.length) return { ok: false, reason: `还有 ${q.cards.length - total} 张卡没归组`, explain: q.explain };
    for (const g of groups) {
      const vs = g.map((i) => q.cards[i].value);
      if (!vs.length || vs.some((v) => v !== vs[0])) return { ok: false, reason: '有一组里混进了值不相等的式子', explain: q.explain };
    }
    if (groups[0][0] != null && q.cards[groups[0][0]].value === q.cards[groups[1][0]]?.value) {
      return { ok: false, reason: '两组的值应该不同', explain: q.explain };
    }
    return { ok: true, reason: '归组正确！', explain: q.explain };
  }
  function renderGroup(root, q, ctx) {
    const state = q.cards.map(() => -1);   // -1 = 未归组，0/1 = 组号
    let sel = 0;
    const tabs = el('div', 'mth-tabs');
    const bank = el('div', 'mth-bank');
    const mkTabs = () => {
      tabs.innerHTML = '';
      for (const g of [0, 1]) {
        const t = el('button', 'mth-tab' + (sel === g ? ' on' : ''), `第 ${g === 0 ? '一' : '二'} 组`);
        t.addEventListener('click', () => { sel = g; mkTabs(); });
        tabs.appendChild(t);
      }
      tabs.appendChild(el('span', 'mth-hint', '选组 → 点卡归组；点组内卡可取回'));
    };
    const mkCards = () => {
      bank.innerHTML = '';
      q.cards.forEach((c, i) => {
        const card = el('button', 'mth-card' + (state[i] === sel && state[i] >= 0 ? ' in' : ''), c.text);
        if (state[i] >= 0) card.classList.add('placed');
        card.addEventListener('click', () => {
          state[i] = state[i] >= 0 ? -1 : sel;
          mkCards(); mkTabs();
        });
        const wrap = el('div', 'mth-cardwrap g' + Math.max(0, state[i]));
        wrap.appendChild(card);
        if (state[i] >= 0) wrap.appendChild(el('div', 'mth-gbadge', state[i] === 0 ? '一' : '二'));
        bank.appendChild(wrap);
      });
    };
    mkTabs(); mkCards();
    root.append(tabs, bank);
  }

  /* ═══════════════════════════════════════════════════════════
   * T3 序列排序：解方程步骤排顺序
   * ═══════════════════════════════════════════════════════════ */
  function genSeq(idx, rng) {
    const a = ri(rng, 2, 7 + Math.floor(idx / 3)), b = ri(rng, 1, 9), x = ri(rng, 1, 9);
    const c = a * x + b;
    const steps = [
      `原方程：${a}x + ${b} = ${c}`,
      `移项：${a}x = ${c} − ${b}`,
      `计算：${a}x = ${c - b}`,
      `两边除以 ${a}：x = ${x}`,
    ];
    const order = shuffle(rng, [0, 1, 2, 3]);
    return { type: 'seq', steps, order, solution: [0, 1, 2, 3],
             explain: `先移项把 ${b} 挪到右边，再把 x 的系数除掉。` };
  }
  function checkSeq(q, answer) {
    const a = answer || [];
    if (a.length !== q.steps.length) return { ok: false, reason: `还有 ${q.steps.length - a.length} 步没排`, explain: q.explain };
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== i) return { ok: false, reason: `第 ${i + 1} 步应该是「${q.steps[i]}」`, explain: q.explain };
    }
    return { ok: true, reason: '顺序正确！', explain: q.explain };
  }
  function renderSeq(root, q, ctx) {
    const chosen = [];
    const pool = el('div', 'mth-bank');
    const row = el('div', 'mth-seqrow');
    const mk = () => {
      pool.innerHTML = ''; row.innerHTML = '';
      q.order.forEach((si) => {
        const btn = el('button', 'mth-card' + (chosen.includes(si) ? ' placed' : ''), q.steps[si]);
        btn.addEventListener('click', () => {
          const at = chosen.indexOf(si);
          if (at >= 0) chosen.splice(at, 1); else chosen.push(si);
          mk();
        });
        pool.appendChild(btn);
      });
      chosen.forEach((si, pos) => {
        const slot = el('div', 'mth-slot', `${pos + 1}. ${q.steps[si]}`);
        slot.addEventListener('click', () => { chosen.splice(pos, 1); mk(); });
        row.appendChild(slot);
      });
      if (!chosen.length) row.appendChild(el('div', 'mth-hint', '按正确顺序点上面的步骤'));
    };
    mk();
    root.append(el('div', 'mth-qtext', '把解方程的步骤按正确顺序排好'), row, pool);
  }

  /* ═══════════════════════════════════════════════════════════
   * T4 图形割补：两块拼满长方形（平移可拼，不允许旋转）
   * ═══════════════════════════════════════════════════════════ */
  const normCells = (cells) => {
    const minX = Math.min(...cells.map((c) => c[0])), minY = Math.min(...cells.map((c) => c[1]));
    return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  };
  function connected(cells) {
    const key = new Set(cells.map((c) => c.join(',')));
    const seen = new Set([cells[0].join(',')]);
    const stack = [cells[0]];
    while (stack.length) {
      const [x, y] = stack.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = (x + dx) + ',' + (y + dy);
        if (key.has(k) && !seen.has(k)) { seen.add(k); stack.push([x + dx, y + dy]); }
      }
    }
    return seen.size === cells.length;
  }
  /** 两块是否能平移拼满 W×H 长方形（GROUNDED 校验用） */
  function fit2(W, H, p1, p2) {
    const place = (p, ox, oy) => p.map(([x, y]) => [x + ox, y + oy]);
    const inRect = (c) => c[0] >= 0 && c[0] < W && c[1] >= 0 && c[1] < H;
    for (let ax = -2; ax < W + 2; ax++) for (let ay = -2; ay < H + 2; ay++) {
      const A = place(p1, ax, ay);
      if (!A.every(inRect)) continue;
      for (let bx = -2; bx < W + 2; bx++) for (let by = -2; by < H + 2; by++) {
        const B = place(p2, bx, by);
        if (!B.every(inRect)) continue;
        const set = new Set([...A, ...B].map((c) => c.join(',')));
        if (set.size !== W * H) continue;
        let ok = true;
        for (let x = 0; x < W && ok; x++) for (let y = 0; y < H; y++) if (!set.has(x + ',' + y)) { ok = false; break; }
        if (ok) return true;
      }
    }
    return false;
  }
  function splitRect(W, H, rng) {
    // 随机从一角生长出连通块 A，剩下的连通块 B（不连通则重来）
    for (let attempt = 0; attempt < 60; attempt++) {
      const all = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) all.push([x, y]);
      const a = [[ri(rng, 0, W - 1), ri(rng, 0, H - 1)]];
      const aKey = new Set(a.map((c) => c.join(',')));
      const target = ri(rng, 2, W * H - 2);
      while (a.length < target) {
        const cand = [];
        for (const [x, y] of a) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const k = (x + dx) + ',' + (y + dy);
          if (!aKey.has(k) && x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) cand.push([x + dx, y + dy]);
        }
        if (!cand.length) break;
        const c = pick(rng, cand);
        if (!aKey.has(c.join(','))) { a.push(c); aKey.add(c.join(',')); }
      }
      const b = all.filter((c) => !aKey.has(c.join(',')));
      if (b.length && connected(a) && connected(b)) return [normCells(a), normCells(b)];
    }
    return [normCells([[0, 0], [1, 0]]), normCells([[0, 0], [1, 0]])];
  }
  /** 随机连通格块（size 格，供干扰项） */
  function randomPoly(size, rng) {
    const cells = [[0, 0]];
    const key = new Set(['0,0']);
    while (cells.length < size) {
      const [x, y] = cells[Math.floor(rng.next() * cells.length)];
      const [dx, dy] = pick(rng, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
      const k = (x + dx) + ',' + (y + dy);
      if (!key.has(k)) { key.add(k); cells.push([x + dx, y + dy]); }
    }
    return normCells(cells);
  }
  function genCut(idx, rng) {
    const shapes = idx < 4 ? [[2, 2], [3, 2], [2, 3]] : [[3, 2], [2, 3], [4, 2], [2, 4]];
    const [W, H] = pick(rng, shapes);
    const [pA, pB] = splitRect(W, H, rng);
    const distractors = [];
    for (let t = 0; t < 40 && distractors.length < 2; t++) {
      const size = pick(rng, [pA.length, pB.length]);
      const cells = randomPoly(size, rng);
      if (fit2(W, H, cells, pA) || fit2(W, H, cells, pB)) continue;   // 能拼成 = 不是干扰项
      if (distractors.some((d) => JSON.stringify(d) === JSON.stringify(cells))) continue;
      distractors.push(cells);
    }
    while (distractors.length < 2) distractors.push(randomPoly(Math.min(4, pA.length + 1), rng));
    const pieces = shuffle(rng, [pA, pB, ...distractors]);
    return { type: 'cut', W, H, pieces, solution: [pieces.indexOf(pA), pieces.indexOf(pB)],
             explain: `两块合起来刚好铺满 ${W}×${H}。` };
  }
  function checkCut(q, answer) {
    const a = (answer || []).filter((i) => q.pieces[i]).slice(0, 2);
    if (a.length < 2) return { ok: false, reason: '选出两块图形再提交', explain: q.explain };
    const [i, j] = a;
    if (i === j) return { ok: false, reason: '两块要选不同的图形', explain: q.explain };
    if (fit2(q.W, q.H, q.pieces[i], q.pieces[j])) return { ok: true, reason: '拼合成功！', explain: q.explain };
    return { ok: false, reason: `这两块拼不满 ${q.W}×${q.H} 的长方形`, explain: q.explain };
  }
  function renderCut(root, q, ctx) {
    const sel = [];
    const target = el('div', 'mth-rect');
    target.style.gridTemplateColumns = `repeat(${q.W}, 26px)`;
    for (let y = 0; y < q.H; y++) for (let x = 0; x < q.W; x++) target.appendChild(el('div', 'mth-rcell'));
    const bank = el('div', 'mth-bank');
    const mk = () => {
      bank.innerHTML = '';
      q.pieces.forEach((p, i) => {
        const card = el('button', 'mth-card piece' + (sel.includes(i) ? ' sel' : ''));
        const grid = el('div', 'mth-pgrid');
        const w = Math.max(...p.map((c) => c[0])) + 1, h = Math.max(...p.map((c) => c[1])) + 1;
        grid.style.gridTemplateColumns = `repeat(${w}, 16px)`;
        const set = new Set(p.map((c) => c.join(',')));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) grid.appendChild(el('div', set.has(x + ',' + y) ? 'mth-pcell on' : 'mth-pcell'));
        card.appendChild(grid);
        card.addEventListener('click', () => {
          const at = sel.indexOf(i);
          if (at >= 0) sel.splice(at, 1);
          else { if (sel.length >= 2) sel.shift(); sel.push(i); }
          mk();
        });
        bank.appendChild(card);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', `选出两块图形，拼成右边的 ${q.W}×${q.H} 长方形`), target, bank);
  }

  /* ═══════════════════════════════════════════════════════════
   * T5 约束填空：填一个数让等式成立
   * ═══════════════════════════════════════════════════════════ */
  function genBlank(idx, rng) {
    const forms = idx < 3 ? ['A', 'B'] : idx < 7 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
    const f = pick(rng, forms);
    let text, ans, verify;
    if (f === 'A') { const a = ri(rng, 3, 20), b = ri(rng, 5, 25); ans = b - a; text = `□ + ${a} = ${b}`; verify = (v) => v + a === b; }
    else if (f === 'B') { const a = ri(rng, 2, 9), x = ri(rng, 2, 9); ans = x; text = `${a} × □ = ${a * x}`; verify = (v) => a * v === a * x; }
    else if (f === 'C') { const a = ri(rng, 2, 6), x = ri(rng, 2, 8), b = ri(rng, 1, 9); ans = x; text = `□ × ${a} − ${b} = ${a * x - b}`; verify = (v) => v * a - b === a * x - b; }
    else { const a = ri(rng, 2, 5), x = ri(rng, 2, 8), b = ri(rng, 1, 9); ans = x; text = `□ ÷ ${a} + ${b} = ${x + b}`; verify = (v) => v % a === 0 && v / a + b === x + b; }
    const cands = new Set([ans]);
    for (let t = 0; t < 40 && cands.size < (idx < 5 ? 4 : 6); t++) {
      const d = ans + ri(rng, -6, 6);
      if (d >= 0 && !cands.has(d) && !verify(d)) cands.add(d);
    }
    return { type: 'blank', text, candidates: shuffle(rng, [...cands]), solution: ans,
             explain: `把 ${ans} 代入等式两边就相等了。` };
  }
  function checkBlank(q, answer) {
    if (answer == null || !Number.isInteger(answer)) return { ok: false, reason: '选一个候选数再提交', explain: q.explain };
    if (answer === q.solution) return { ok: true, reason: '等式成立！', explain: q.explain };
    return { ok: false, reason: `${answer} 代入后等式不成立`, explain: q.explain };
  }
  function renderBlank(root, q, ctx) {
    let sel = null;
    const bank = el('div', 'mth-bank');
    const mk = () => {
      bank.innerHTML = '';
      q.candidates.forEach((c) => {
        const b = el('button', 'mth-card num' + (sel === c ? ' sel' : ''), String(c));
        b.addEventListener('click', () => { sel = c; mk(); });
        bank.appendChild(b);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', `填一个数让等式成立：${q.text}`), bank);
    return { getAnswer: () => sel };
  }

  /* ═══════════════════════════════════════════════════════════
   * T6 天平平衡：全部牌分放两盘、两边合计相等
   * ═══════════════════════════════════════════════════════════ */
  function genBalance(idx, rng) {
    const k = idx < 4 ? 2 : idx < 8 ? 3 : 4;      // 每盘 k 张
    // GROUNDED：先造两组等和的牌（按「牌的来源」记答案，允许两组出现同值牌）
    for (let attempt = 0; attempt < 80; attempt++) {
      const L = []; for (let i = 0; i < k; i++) L.push(ri(rng, 1, 12));
      const sum = L.reduce((a, b) => a + b, 0);
      const R = [];
      for (let i = 0; i < k - 1; i++) R.push(ri(rng, 1, 12));
      const last = sum - R.reduce((a, b) => a + b, 0);
      if (last < 1 || last > 15) continue;
      R.push(last);
      const items = shuffle(rng, [...L.map((v) => ({ v, g: 0 })), ...R.map((v) => ({ v, g: 1 }))]);
      return { type: 'balance', cards: items.map((it) => it.v), solution: items.map((it) => it.g), sum,
               explain: `每盘合计 ${sum} 就平衡了。` };
    }
    return { type: 'balance', cards: [3, 7, 5, 5], solution: [0, 0, 1, 1], sum: 10,
             explain: '每盘合计 10 就平衡了。' };
  }
  function checkBalance(q, answer) {
    const a = answer || [];
    const L = [], R = [];
    a.forEach((p, i) => { if (p === 0) L.push(i); else if (p === 1) R.push(i); });
    if (L.length + R.length !== q.cards.length) return { ok: false, reason: `还有 ${q.cards.length - L.length - R.length} 张牌没放`, explain: q.explain };
    const sL = L.reduce((t, i) => t + q.cards[i], 0), sR = R.reduce((t, i) => t + q.cards[i], 0);
    if (sL !== sR) return { ok: false, reason: `左盘合计 ${sL}，右盘合计 ${sR}，不相等`, explain: q.explain };
    return { ok: true, reason: `两边都是 ${sL}，天平平衡！`, explain: q.explain };
  }
  function renderBalance(root, q, ctx) {
    const pan = q.cards.map(() => -1);
    let sel = 0;
    const pansEl = el('div', 'mth-pans');
    const bank = el('div', 'mth-bank');
    const mk = () => {
      pansEl.innerHTML = '';
      for (const g of [0, 1]) {
        const p = el('button', 'mth-pan' + (sel === g ? ' on' : ''));
        p.appendChild(el('div', 'mth-panlb', `${g === 0 ? '左' : '右'}盘 · 合计 ${q.cards.reduce((t, v, i) => t + (pan[i] === g ? v : 0), 0)}`));
        const items = el('div', 'mth-panitems');
        q.cards.forEach((v, i) => {
          if (pan[i] === g) {
            const c = el('button', 'mth-card num placed', String(v));
            c.addEventListener('click', (e) => { e.stopPropagation(); pan[i] = -1; mk(); });
            items.appendChild(c);
          }
        });
        if (!items.children.length) items.appendChild(el('div', 'mth-hint', '空'));
        p.appendChild(items);
        p.addEventListener('click', () => { sel = g; mk(); });
        pansEl.appendChild(p);
      }
      bank.innerHTML = '';
      q.cards.forEach((v, i) => {
        if (pan[i] >= 0) return;
        const c = el('button', 'mth-card num', String(v));
        c.addEventListener('click', () => { pan[i] = sel; mk(); });
        bank.appendChild(c);
      });
      if (!bank.children.length) bank.appendChild(el('div', 'mth-hint', '牌已全部放置'));
    };
    mk();
    root.append(el('div', 'mth-qtext', '把牌放进左右两个托盘，让天平平衡（每张牌都要用上）'), pansEl, bank);
  }

  /* ═══════════════════════════════════════════════════════════
   * T7 消去排除：划掉不符合的，留下答案集合
   * ═══════════════════════════════════════════════════════════ */
  const PROPS = [
    { id: 'div3', text: '能被 3 整除', test: (v) => v % 3 === 0 },
    { id: 'even', text: '是偶数', test: (v) => v % 2 === 0 },
    { id: 'prime', text: '是质数', test: (v) => { if (v < 2) return false; for (let d = 2; d * d <= v; d++) if (v % d === 0) return false; return true; } },
    { id: 'square', text: '是完全平方数', test: (v) => Math.sqrt(v) % 1 === 0 },
    { id: 'gt20', text: '大于 20', test: (v) => v > 20 },
    { id: 'div4', text: '能被 4 整除', test: (v) => v % 4 === 0 },
  ];
  function genElim(idx, rng) {
    const p = idx < 4 ? PROPS.slice(0, 3) : PROPS;
    const prop = pick(rng, p);
    const n = 6 + Math.floor(idx / 3);
    const yes = [], no = [];
    for (let t = 0; t < 80 && (yes.length < Math.ceil(n / 2) || no.length < Math.floor(n / 2)); t++) {
      const v = ri(rng, 2, 48);
      if (prop.test(v)) { if (!yes.includes(v) && yes.length < Math.ceil(n / 2)) yes.push(v); }
      else if (!no.includes(v) && no.length < Math.floor(n / 2)) no.push(v);
    }
    const vals = shuffle(rng, [...yes, ...no]);
    return { type: 'elim', prop, vals, solution: vals.map((v) => (prop.test(v) ? 0 : 1)),   // 1 = 应划掉
             explain: `「${prop.text}」的数留下，其余划掉。` };
  }
  function checkElim(q, answer) {
    const a = answer || [];
    if (a.length !== q.vals.length) return { ok: false, reason: '每个数都要处理', explain: q.explain };
    for (let i = 0; i < q.vals.length; i++) {
      const shouldBeOut = !q.prop.test(q.vals[i]);
      if (!!a[i] !== shouldBeOut) {
        return shouldBeOut
          ? { ok: false, reason: `${q.vals[i]} 不符合「${q.prop.text}」，应该划掉`, explain: q.explain }
          : { ok: false, reason: `${q.vals[i]} 符合「${q.prop.text}」，不该划掉`, explain: q.explain };
      }
    }
    return { ok: true, reason: '筛选正确！', explain: q.explain };
  }
  function renderElim(root, q, ctx) {
    const out = q.vals.map(() => false);
    const bank = el('div', 'mth-bank');
    const mk = () => {
      bank.innerHTML = '';
      q.vals.forEach((v, i) => {
        const c = el('button', 'mth-card num' + (out[i] ? ' out' : ''), String(v));
        c.addEventListener('click', () => { out[i] = !out[i]; mk(); });
        bank.appendChild(c);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', `只留下「${q.prop.text}」的数——点一下把不符合的划掉`), bank);
    return { getAnswer: () => out.slice() };
  }

  /* ═══════════════════════════════════════════════════════════
   * T8 异构连线：算式 ↔ 结果 一对一连线
   * ═══════════════════════════════════════════════════════════ */
  function genMatch(idx, rng) {
    const n = idx < 5 ? 4 : 5;
    const pairs = [];
    const seen = new Set();
    for (let t = 0; t < 80 && pairs.length < n; t++) {
      const op = pick(rng, ['+', '-', '*', '/']);
      let a, b, v, text;
      if (op === '+') { a = ri(rng, 3, 30); b = ri(rng, 3, 30); v = a + b; text = `${a}+${b}`; }
      else if (op === '-') { a = ri(rng, 15, 60); b = ri(rng, 2, 12); v = a - b; text = `${a}−${b}`; }
      else if (op === '*') { a = ri(rng, 2, 9); b = ri(rng, 3, 9); v = a * b; text = `${a}×${b}`; }
      else { b = ri(rng, 2, 9); v = ri(rng, 2, 9); a = b * v; text = `${a}÷${b}`; }
      if (seen.has(v) || seen.has(text)) continue;
      seen.add(v); seen.add(text);
      pairs.push({ text, value: v });
    }
    const rights = shuffle(rng, pairs.map((p) => p.value));
    return { type: 'match', left: pairs.map((p) => p.text), right: rights,
             solution: pairs.map((p) => rights.indexOf(p.value)),
             explain: '先算出每个式子的结果，再一对一连到右列。' };
  }
  function checkMatch(q, answer) {
    const a = answer || [];
    if (a.length !== q.left.length || a.some((x) => x == null) || new Set(a).size !== a.length) {
      return { ok: false, reason: '左右要一对一全部连上', explain: q.explain };
    }
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== q.solution[i]) {
        return { ok: false, reason: `「${q.left[i]}」连到了 ${q.right[a[i]]}，应该连 ${q.right[q.solution[i]]}`, explain: q.explain };
      }
    }
    return { ok: true, reason: '连线全部正确！', explain: q.explain };
  }
  function renderMatch(root, q, ctx) {
    const linkL = q.left.map(() => null);   // left i -> right j
    const linkR = q.right.map(() => null);
    let selL = null;
    const wrap = el('div', 'mth-match');
    const NUMS = ['①', '②', '③', '④', '⑤'];
    const mk = () => {
      wrap.innerHTML = '';
      const colL = el('div', 'mth-mcol'), colR = el('div', 'mth-mcol');
      q.left.forEach((t, i) => {
        const b = el('button', 'mth-card' + (selL === i ? ' sel' : '') + (linkL[i] != null ? ' placed' : ''), `${linkL[i] != null ? NUMS[linkL[i]] : ''} ${t}`);
        b.addEventListener('click', () => {
          if (linkL[i] != null) { linkR[linkL[i]] = null; linkL[i] = null; }
          selL = selL === i ? null : i;
          mk();
        });
        colL.appendChild(b);
      });
      q.right.forEach((v, j) => {
        const b = el('button', 'mth-card num' + (linkR[j] != null ? ' placed' : ''), `${linkR[j] != null ? NUMS[linkR[j]] : ''} ${v}`);
        b.addEventListener('click', () => {
          if (linkR[j] != null) { linkL[linkR[j]] = null; linkR[j] = null; mk(); return; }
          if (selL == null) return;
          if (linkL[selL] != null) linkR[linkL[selL]] = null;
          linkL[selL] = j; linkR[j] = selL; selL = null;
          mk();
        });
        colR.appendChild(b);
      });
      wrap.append(colL, colR);
    };
    mk();
    root.append(el('div', 'mth-qtext', '把左列算式和右列结果一对一连起来（点算式 → 点结果）'), wrap);
    return { getAnswer: () => linkL.slice() };
  }

  /* ═══════════════════════════════════════════════════════════
   * T9 图形变换：旋转/翻转/平移让形状归位
   * ═══════════════════════════════════════════════════════════ */
  const stDist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + (a.rot !== b.rot ? 1 : 0) + (a.flip !== b.flip ? 1 : 0);
  function genTransform(idx, rng) {
    const goal = { x: ri(rng, 0, 2), y: ri(rng, 0, 2), rot: ri(rng, 0, 3), flip: ri(rng, 0, 1) };
    const minD = idx < 4 ? 1 : idx < 7 ? 2 : 3;
    let start = null;
    for (let t = 0; t < 60 && !start; t++) {
      const s = { x: ri(rng, 0, 2), y: ri(rng, 0, 2), rot: ri(rng, 0, 3), flip: ri(rng, 0, 1) };
      if (stDist(s, goal) >= minD) start = s;
    }
    if (!start) start = { x: (goal.x + 1) % 3, y: goal.y, rot: (goal.rot + 1) % 4, flip: goal.flip };
    return { type: 'transform', start, goal, solution: goal,
             explain: '位置、朝向、翻面全部与目标一致就归位了。' };
  }
  function checkTransform(q, answer) {
    const a = answer || {};
    if (a.x === q.goal.x && a.y === q.goal.y && a.rot === q.goal.rot && a.flip === q.goal.flip) {
      return { ok: true, reason: '归位成功！', explain: q.explain };
    }
    const bad = [];
    if (a.x !== q.goal.x || a.y !== q.goal.y) bad.push('位置');
    if (a.rot !== q.goal.rot) bad.push('朝向');
    if (a.flip !== q.goal.flip) bad.push('翻面');
    return { ok: false, reason: `${bad.join('、')}还不对`, explain: q.explain };
  }
  function renderTransform(root, q, ctx) {
    const st = { ...q.start };
    const stage = el('div', 'mth-tr-stage');
    const board = el('div', 'mth-tr-grid');
    const arrow = el('div', 'mth-tr-arrow', '➤');
    const goalBox = el('div', 'mth-tr-goal');
    const mk = () => {
      board.innerHTML = '';
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const cell = el('div', 'mth-tr-cell' + (x === st.x && y === st.y ? ' on' : ''));
        if (x === st.x && y === st.y) {
          const a = el('div', 'mth-tr-arrow', '➤');
          a.style.transform = `rotate(${st.rot * 90}deg) scaleX(${st.flip ? -1 : 1})`;
          cell.appendChild(a);
        }
        board.appendChild(cell);
      }
      goalBox.innerHTML = '';
      const gc = el('div', 'mth-tr-cell goal');
      const ga = el('div', 'mth-tr-arrow', '➤');
      ga.style.transform = `rotate(${q.goal.rot * 90}deg) scaleX(${q.goal.flip ? -1 : 1})`;
      gc.appendChild(ga);
      goalBox.append(el('div', 'mth-hint', '目标：这个样子放到红格位置'), gc,
        el('div', 'mth-hint', `红格位置：第 ${q.goal.y + 1} 行 第 ${q.goal.x + 1} 列`));
      const mark = el('div', 'mth-tr-mark');
      mark.style.left = `${q.goal.x * 33.3 + 4}%`;
      mark.style.top = `${q.goal.y * 33.3 + 4}%`;
      board.appendChild(mark);
    };
    const btns = el('div', 'mth-tr-btns');
    const act = (name, fn) => {
      const b = el('button', 'mth-btn small', name);
      b.addEventListener('click', () => { fn(); mk(); });
      btns.appendChild(b);
    };
    act('← 左移', () => { st.x = (st.x + 2) % 3; });
    act('→ 右移', () => { st.x = (st.x + 1) % 3; });
    act('↑ 上移', () => { st.y = (st.y + 2) % 3; });
    act('↓ 下移', () => { st.y = (st.y + 1) % 3; });
    act('↺ 左转', () => { st.rot = (st.rot + 3) % 4; });
    act('↻ 右转', () => { st.rot = (st.rot + 1) % 4; });
    act('⇄ 翻面', () => { st.flip = st.flip ? 0 : 1; });
    mk();
    stage.append(board);
    root.append(el('div', 'mth-qtext', '移动 / 旋转 / 翻面，让小旗变成目标的样子'), stage, goalBox, btns);
    return { getAnswer: () => ({ ...st }) };
  }

  /* ═══════════════════════════════════════════════════════════
   * T10 规则归纳：找数列规律 + 预测下一项
   * ═══════════════════════════════════════════════════════════ */
  const ruleText = (a, b) => `${a}n${b >= 0 ? '+' + b : '−' + Math.abs(b)}`;
  function genRule(idx, rng) {
    const a = ri(rng, 2, 4 + Math.floor(idx / 3)), b = ri(rng, -3, 8);
    const terms = [1, 2, 3, 4].map((n) => a * n + b);
    const f6 = a * 6 + b;
    const ruleOpts = shuffle(rng, [
      { a, b }, { a, b: b + 1 }, { a: a + 1, b }, { a, b: b - 2 },
    ]);
    const predSet = new Set([f6]);
    for (let t = 0; t < 30 && predSet.size < 4; t++) predSet.add(f6 + ri(rng, -4, 4));
    const predOpts = shuffle(rng, [...predSet]);
    return { type: 'rule', terms, ruleOpts: ruleOpts.map((r) => ruleText(r.a, r.b)), predOpts,
             solution: { rule: ruleOpts.findIndex((r) => r.a === a && r.b === b), pred: predOpts.indexOf(f6) },
             explain: `规律是「${ruleText(a, b)}」，第 6 项 = ${a}×6${b >= 0 ? '+' + b : '−' + Math.abs(b)} = ${f6}。` };
  }
  function checkRule(q, answer) {
    const a = answer || {};
    if (a.rule == null || a.pred == null) return { ok: false, reason: '规律和预测两项都要选', explain: q.explain };
    if (a.rule !== q.solution.rule) return { ok: false, reason: '规律选错了', explain: q.explain };
    if (a.pred !== q.solution.pred) return { ok: false, reason: '规律对了，但第 6 项预测不对', explain: q.explain };
    return { ok: true, reason: '规律与预测都对！', explain: q.explain };
  }
  function renderRule(root, q, ctx) {
    const ans = { rule: null, pred: null };
    const ruleWrap = el('div', 'mth-bank'), predWrap = el('div', 'mth-bank');
    const mk = () => {
      ruleWrap.innerHTML = ''; predWrap.innerHTML = '';
      q.ruleOpts.forEach((t, i) => {
        const b = el('button', 'mth-card' + (ans.rule === i ? ' sel' : ''), t);
        b.addEventListener('click', () => { ans.rule = i; mk(); });
        ruleWrap.appendChild(b);
      });
      q.predOpts.forEach((v, i) => {
        const b = el('button', 'mth-card num' + (ans.pred === i ? ' sel' : ''), String(v));
        b.addEventListener('click', () => { ans.pred = i; mk(); });
        predWrap.appendChild(b);
      });
    };
    mk();
    root.append(
      el('div', 'mth-qtext', `数列：${q.terms.join('、')}、… 找出规律，并预测第 6 项`),
      el('div', 'mth-sublb', '① 规律是：'), ruleWrap,
      el('div', 'mth-sublb', '② 第 6 项是：'), predWrap,
    );
    return { getAnswer: () => ({ ...ans }) };
  }

  /* ═══════════════════════════════════════════════════════════
   * 注册表
   * ═══════════════════════════════════════════════════════════ */
  const TYPES = [
    { id: 'pair', name: '配对消除', icon: '🧮', desc: '四则运算凑出蓝色目标', gen: genPair, check: checkPair },
    { id: 'group', name: '等值归组', icon: '🟰', desc: '把值相等的式子归成一组', gen: genGroup, check: checkGroup, render: renderGroup },
    { id: 'seq', name: '序列排序', icon: '🔢', desc: '把解方程的步骤排好顺序', gen: genSeq, check: checkSeq, render: renderSeq },
    { id: 'cut', name: '图形割补', icon: '🧩', desc: '选出能拼成长方形的图形', gen: genCut, check: checkCut, render: renderCut },
    { id: 'blank', name: '约束填空', icon: '✏️', desc: '填一个数让等式成立', gen: genBlank, check: checkBlank, render: renderBlank },
    { id: 'balance', name: '天平平衡', icon: '⚖️', desc: '两边放牌让天平平衡', gen: genBalance, check: checkBalance, render: renderBalance },
    { id: 'elim', name: '消去排除', icon: '🔍', desc: '划掉不符合的留下答案', gen: genElim, check: checkElim, render: renderElim },
    { id: 'match', name: '异构连线', icon: '🔗', desc: '算式和结果一对一连线', gen: genMatch, check: checkMatch, render: renderMatch },
    { id: 'transform', name: '图形变换', icon: '🔄', desc: '移动旋转让图形归位', gen: genTransform, check: checkTransform, render: renderTransform },
    { id: 'rule', name: '规则归纳', icon: '🧠', desc: '看例子找出数列规律', gen: genRule, check: checkRule, render: renderRule },
  ];

  const renderers = {};
  for (const t of TYPES) if (t.render) renderers[t.id] = t.render;

  window.MathTypes = {
    get list() { return TYPES.map(({ id, name, icon, desc }) => ({ id, name, icon, desc })); },
    get: (id) => TYPES.find((t) => t.id === id),
    /** v2 题型注册（math-types2.js 用） */
    register: (t) => { TYPES.push(t); if (t.render) renderers[t.id] = t.render; return t; },
    gen: (id, idx, rng) => TYPES.find((t) => t.id === id).gen(idx, rng),
    check: (id, q, answer) => TYPES.find((t) => t.id === id).check(q, answer),
    setRenderer: (id, fn) => { renderers[id] = fn; },
    render: (id, root, q, ctx) => {
      root.innerHTML = '';
      const extra = renderers[id] ? renderers[id](root, q, ctx) : null;
      return extra || {};
    },
    /** 生成期自检（verify 用）：全部题型各出一题，正解必过、反例必拒 */
    selfTest(seed) {
      const badAnswer = {
        pair: () => [],                                   // 一步不走必不完整
        group: (q) => q.cards.map(() => 0),               // 全塞一组
        seq: (q) => [3, 2, 1, 0],                         // 反序
        cut: (q) => [0, 0],                               // 同一块选两次
        blank: (q) => q.solution + 999,
        balance: (q) => q.cards.map(() => -1),            // 一张不放
        elim: (q) => q.vals.map((v) => (q.prop.test(v) ? 1 : 0)),   // 全反
        match: (q) => q.left.map((_, i) => (i + 1) % q.left.length), // 整体错位
        transform: (q) => ({ x: q.goal.x, y: q.goal.y, rot: q.goal.rot, flip: q.goal.flip ? 0 : 1 }),
        rule: () => ({ rule: 99, pred: 99 }),
      };
      const out = [];
      for (let i = 0; i < TYPES.length; i++) {
        const t = TYPES[i];
        const rng = window.__mathEngine.makeRng((seed || 42) + i * 7919);
        const q = t.gen(0, rng);
        const ok1 = t.check(q, q.solution);
        const bad = t.check(q, t.bad ? t.bad(q) : badAnswer[t.id](q));
        out.push({ id: t.id, genOk: !!q, passOk: !!ok1.ok, rejectBad: !bad.ok });
      }
      return out;
    },
  };
})();
