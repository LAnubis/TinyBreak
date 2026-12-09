/**
 * 学好数学 · 题型原语库 v2（进阶十类：生成器 + 判定器 + 交互渲染）
 * ═══════════════════════════════════════════════════════════════
 * 规格：调研包《题型原语库-规格.md》§2（时限调度/路径追踪/约束格/区间估计/
 * 反例构造/分类归属/结构补全/方案择优/不变量识别/证明链）
 *  · 全部 GROUNDED 先造答案再出题；validator 指出具体差异；允许多解
 *  · 纯点击交互、可重做本题、难度三旋钮（题量/干扰项/数值范围）
 *  · 数值比较一律整数/分数精确比较，不依赖浮点 ==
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
  const ri = (rng, a, b) => a + Math.floor(rng.next() * (b - a + 1));
  const pick = (rng, arr) => arr[Math.floor(rng.next() * arr.length)];
  const shuffle = (rng, arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const M = window.MathTypes;

  /* ═══════════════════════════════════════════════════════════
   * 11 时限调度：排任务，每个都在截止前完成（多解）
   * ═══════════════════════════════════════════════════════════ */
  const TNAME = ['甲', '乙', '丙', '丁', '戊'];
  function genSchedule(idx, rng) {
    const k = idx < 4 ? 3 : idx < 7 ? 4 : 5;
    const order = [];       // 生成序 = 一个可行排法
    let cum = 0;
    for (let i = 0; i < k; i++) {
      const d = ri(rng, 1, 4);
      cum += d;
      order.push({ d, dl: cum + ri(rng, 0, 2) });
    }
    const display = shuffle(rng, order);          // 展示序（打乱）
    const solution = order.map((t) => display.indexOf(t));
    return { type: 'schedule', tasks: display, solution, k,
             explain: '把截止紧的排前面（最迟截止优先），就能全部赶上。' };
  }
  function checkSchedule(q, answer) {
    const a = (answer || []);
    if (a.length !== q.tasks.length || new Set(a).size !== a.length || a.some((i) => !q.tasks[i])) {
      return { ok: false, reason: '每个任务都要排进时间表', explain: q.explain };
    }
    let cum = 0;
    for (const i of a) {
      cum += q.tasks[i].d;
      if (cum > q.tasks[i].dl) {
        return { ok: false, reason: `「任务${TNAME[i]}」在第 ${cum} 时刻完成，超过截止 ${q.tasks[i].dl}`, explain: q.explain };
      }
    }
    return { ok: true, reason: '全部任务都赶在截止前完成！', explain: q.explain };
  }
  function renderSchedule(root, q, ctx) {
    const chosen = [];
    const pool = el('div', 'mth-bank');
    const row = el('div', 'mth-seqrow');
    const mk = () => {
      pool.innerHTML = ''; row.innerHTML = '';
      q.tasks.forEach((t, i) => {
        const b = el('button', 'mth-card' + (chosen.includes(i) ? ' placed' : ''), `任务${TNAME[i]} · 耗时 ${t.d} · 截止 ${t.dl}`);
        b.addEventListener('click', () => {
          const at = chosen.indexOf(i);
          if (at >= 0) chosen.splice(at, 1); else chosen.push(i);
          mk();
        });
        pool.appendChild(b);
      });
      chosen.forEach((i, pos) => {
        const s = el('div', 'mth-slot', `${pos + 1}. 任务${TNAME[i]}`);
        s.addEventListener('click', () => { chosen.splice(pos, 1); mk(); });
        row.appendChild(s);
      });
      if (!chosen.length) row.appendChild(el('div', 'mth-hint', '按执行顺序点上面的任务'));
    };
    mk();
    root.append(el('div', 'mth-qtext', '把任务排进时间表，让每个都在自己的截止前完成'), row, pool);
    return { getAnswer: () => chosen.slice() };
  }

  /* ═══════════════════════════════════════════════════════════
   * 12 路径追踪：从左上走到右下（只许右/下），累加和 == 目标
   * ═══════════════════════════════════════════════════════════ */
  function genPath(idx, rng) {
    const grid = [];
    for (let y = 0; y < 3; y++) grid.push([ri(rng, 1, idx < 5 ? 7 : 9), ri(rng, 1, 9), ri(rng, 1, 9)]);
    const moves = shuffle(rng, ['R', 'R', 'D', 'D']);
    const sol = [[0, 0]];
    let x = 0, y = 0;
    for (const m of moves) { if (m === 'R') x++; else y++; sol.push([x, y]); }
    const target = sol.reduce((t, [cx, cy]) => t + grid[cy][cx], 0);
    return { type: 'path', grid, target, solution: sol,
             explain: '每步只能向右或向下；走法可以不同，累加和对上就行。' };
  }
  function checkPath(q, answer) {
    const a = (answer || []);
    if (!a.length || a[0][0] !== 0 || a[0][1] !== 0) return { ok: false, reason: '要从左上角出发', explain: q.explain };
    for (let i = 1; i < a.length; i++) {
      const dx = a[i][0] - a[i - 1][0], dy = a[i][1] - a[i - 1][1];
      if (!((dx === 1 && dy === 0) || (dx === 0 && dy === 1))) {
        return { ok: false, reason: '每步只能向右或向下走一格', explain: q.explain };
      }
    }
    const last = a[a.length - 1];
    if (last[0] !== 2 || last[1] !== 2) return { ok: false, reason: '还没有走到右下角终点', explain: q.explain };
    const sum = a.reduce((t, [cx, cy]) => t + q.grid[cy][cx], 0);
    if (sum !== q.target) return { ok: false, reason: `走到终点但累加和是 ${sum}，目标是 ${q.target}`, explain: q.explain };
    return { ok: true, reason: `累加和 ${sum}，走通了！`, explain: q.explain };
  }
  function renderPath(root, q, ctx) {
    const path = [[0, 0]];
    const gridEl = el('div', 'mth-lgrid');
    const sumEl = el('div', 'mth-hint');
    const key = (c) => c[0] + ',' + c[1];
    const mk = () => {
      gridEl.innerHTML = '';
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const inPath = path.some((c) => c[0] === x && c[1] === y);
        const cell = el('button', 'mth-lcell' + (inPath ? ' sel' : ''), String(q.grid[y][x]));
        cell.addEventListener('click', () => {
          const k = key([x, y]);
          const last = path[path.length - 1];
          if (key(last) === k) { if (path.length > 1) path.pop(); }
          else if (!path.some((c) => key(c) === k)) {
            const dx = x - last[0], dy = y - last[1];
            if ((dx === 1 && dy === 0) || (dx === 0 && dy === 1)) path.push([x, y]);
          }
          mk();
        });
        gridEl.appendChild(cell);
      }
      const sum = path.reduce((t, [cx, cy]) => t + q.grid[cy][cx], 0);
      sumEl.textContent = `已走 ${path.length} 格 · 累计 ${sum} / 目标 ${q.target}（点最后一格可回退）`;
    };
    mk();
    root.append(el('div', 'mth-qtext', `从左上角走到右下角（每步只许向右或向下），让累加和 = ${q.target}`), gridEl, sumEl);
    return { getAnswer: () => path.map((c) => c.slice()) };
  }

  /* ═══════════════════════════════════════════════════════════
   * 13 约束格：填 3×3 拉丁方（每行每列都是 1/2/3 的排列，多解）
   * ═══════════════════════════════════════════════════════════ */
  function genLatin(idx, rng) {
    const base = shuffle(rng, [1, 2, 3]);
    const shifts = shuffle(rng, [0, 1, 2]);
    const sol = [];
    for (let y = 0; y < 3; y++) sol.push([0, 1, 2].map((x) => base[(x + shifts[y]) % 3]));
    const fixed = [[0, 0], [1, 1], [2, 2]];   // 预填对角线
    return { type: 'latin', fixed: fixed.map(([x, y]) => [x, y, sol[y][x]]), solution: sol,
             explain: '每行、每列都要恰好是 1、2、3 各一次——满足约束就对，不比对唯一答案。' };
  }
  function checkLatin(q, answer) {
    const g = answer || [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
      if (!g[y] || !g[y][x]) return { ok: false, reason: `第 ${y + 1} 行第 ${x + 1} 列还空着`, explain: q.explain };
    }
    const perm = (arr) => [...arr].sort().join(',') === '1,2,3';
    for (let y = 0; y < 3; y++) if (!perm(g[y])) return { ok: false, reason: `第 ${y + 1} 行不是 1、2、3 的排列`, explain: q.explain };
    for (let x = 0; x < 3; x++) if (!perm([g[0][x], g[1][x], g[2][x]])) return { ok: false, reason: `第 ${x + 1} 列不是 1、2、3 的排列`, explain: q.explain };
    return { ok: true, reason: '行列都满足约束！', explain: q.explain };
  }
  function renderLatin(root, q, ctx) {
    const g = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const [x, y, v] of q.fixed) g[y][x] = v;
    const gridEl = el('div', 'mth-lgrid');
    const mk = () => {
      gridEl.innerHTML = '';
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
        const fixed = q.fixed.some(([fx, fy]) => fx === x && fy === y);
        const cell = el('button', 'mth-lcell' + (fixed ? ' fixed' : ''), g[y][x] ? String(g[y][x]) : '·');
        if (!fixed) cell.addEventListener('click', () => { g[y][x] = (g[y][x] + 1) % 4; mk(); });
        gridEl.appendChild(cell);
      }
    };
    mk();
    root.append(el('div', 'mth-qtext', '填满空格：每行、每列都恰好是 1、2、3 各一次（点格子循环 1→2→3→清空）'), gridEl);
    return { getAnswer: () => g.map((r) => r.slice()) };
  }

  /* ═══════════════════════════════════════════════════════════
   * 14 区间估计：放缩估算，把式子放进正确区间（不精算）
   * ═══════════════════════════════════════════════════════════ */
  const INTERVALS = [[0, 10], [10, 20], [20, 30], [30, 40]];
  const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  function genInterval(idx, rng) {
    const exprs = [];
    for (let b = 0; b < 4; b++) {
      const [lo, hi] = INTERVALS[b];
      for (let t = 0; t < 200; t++) {
        const a = ri(rng, 11, 99) / 10, c = ri(rng, 11, 99) / 10;
        const v = Math.round(a * c * 100) / 100;
        if (v >= lo + 0.8 && v <= hi - 0.8) { exprs.push({ text: `${fmt1(a)}×${fmt1(c)}`, value: v, bucket: b }); break; }
      }
    }
    const display = shuffle(rng, exprs);
    return { type: 'interval', exprs: display, solution: display.map((e) => e.bucket),
             explain: '用上下界放缩就能估出来，不需要精算。' };
  }
  function checkInterval(q, answer) {
    const a = (answer || []);
    if (a.length !== 4 || a.some((x) => x == null)) return { ok: false, reason: '四个式子都要放进区间', explain: q.explain };
    if (new Set(a).size !== 4) return { ok: false, reason: '每个区间只能放一个式子', explain: q.explain };
    for (let i = 0; i < 4; i++) {
      const [lo, hi] = INTERVALS[a[i]];
      const v = q.exprs[i].value;
      if (!(v >= lo && v < hi)) {
        return { ok: false, reason: `「${q.exprs[i].text}」真值约 ${fmt1(v)}，不在 [${lo},${hi}) 里`, explain: q.explain };
      }
    }
    return { ok: true, reason: '四个区间全部落对！', explain: q.explain };
  }
  function renderInterval(root, q, ctx) {
    const slot = [null, null, null, null];   // interval -> exprIndex
    const bank = el('div', 'mth-bank');
    const bins = el('div', 'mth-bins');
    let sel = null;
    const mk = () => {
      bank.innerHTML = ''; bins.innerHTML = '';
      q.exprs.forEach((e, i) => {
        const placed = slot.includes(i);
        const b = el('button', 'mth-card' + (sel === i ? ' sel' : '') + (placed ? ' placed' : ''), e.text);
        if (!placed) b.addEventListener('click', () => { sel = sel === i ? null : i; mk(); });
        bank.appendChild(b);
      });
      INTERVALS.forEach(([lo, hi], bi) => {
        const bin = el('button', 'mth-bin' + (slot[bi] != null ? ' on' : ''));
        bin.appendChild(el('div', 'mth-binlb', `[${lo},${hi})`));
        if (slot[bi] != null) {
          const chip = el('div', 'mth-card placed', q.exprs[slot[bi]].text);
          bin.appendChild(chip);
          bin.addEventListener('click', () => { slot[bi] = null; mk(); });
        } else if (sel != null) {
          bin.addEventListener('click', () => { slot[bi] = sel; sel = null; mk(); });
        }
        bins.appendChild(bin);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', '不精算，把每个式子放进它真正落进的区间（点式子 → 点区间）'), bank, bins);
    return { getAnswer: () => q.exprs.map((_, i) => slot.indexOf(i)) };
  }

  /* ═══════════════════════════════════════════════════════════
   * 15 反例构造：找出推翻命题的例子（区分「反例/支持/不适用」）
   * ═══════════════════════════════════════════════════════════ */
  const isPrime = (v) => { if (v < 2) return false; for (let d = 2; d * d <= v; d++) if (v % d === 0) return false; return true; };
  const isComposite = (v) => v >= 4 && !isPrime(v);
  const isSquare = (v) => v > 0 && Math.sqrt(v) % 1 === 0;
  const CPROPS = [
    { text: '所有质数都是奇数', domain: isPrime, truth: (v) => v % 2 === 1, counter: 2, support: [3, 5, 11], outside: [9, 1, 4] },
    { text: '所有偶数都是合数', domain: (v) => v % 2 === 0, truth: isComposite, counter: 2, support: [4, 6, 8], outside: [9, 1, 15] },
    { text: '所有奇数都是质数', domain: (v) => v % 2 === 1, truth: isPrime, counter: 9, support: [3, 5, 7], outside: [4, 2, 8] },
    { text: '所有 3 的倍数都是奇数', domain: (v) => v % 3 === 0, truth: (v) => v % 2 === 1, counter: 6, support: [3, 9, 15], outside: [5, 7, 2] },
    { text: '所有完全平方数都是偶数', domain: isSquare, truth: (v) => v % 2 === 0, counter: 9, support: [4, 16], outside: [2, 3, 5] },
    { text: '所有两位数都大于 20', domain: (v) => v >= 10 && v <= 99, truth: (v) => v > 20, counter: 15, support: [25, 80], outside: [7, 120] },
  ];
  function genCounter(idx, rng) {
    const p = CPROPS[idx % CPROPS.length];
    const candidates = shuffle(rng, [p.counter, pick(rng, p.support), pick(rng, p.support), pick(rng, p.outside)]);
    return { type: 'counter', prop: p, candidates, solution: candidates.indexOf(p.counter),
             explain: `反例要在论域内、却使命题为假——只有 ${p.counter} 是。` };
  }
  function checkCounter(q, answer) {
    const v = (q.candidates || [])[answer];
    if (v == null) return { ok: false, reason: '选一个例子再提交', explain: q.explain };
    if (!q.prop.domain(v)) return { ok: false, reason: `${v} 不在命题论域内，不能作反例`, explain: q.explain };
    if (q.prop.truth(v)) return { ok: false, reason: `${v} 符合命题，是支持命题不是反例`, explain: q.explain };
    return { ok: true, reason: `${v} 就是反例，命题被推翻！`, explain: q.explain };
  }
  function renderCounter(root, q, ctx) {
    let sel = null;
    const bank = el('div', 'mth-bank');
    const mk = () => {
      bank.innerHTML = '';
      q.candidates.forEach((v, i) => {
        const b = el('button', 'mth-card num' + (sel === i ? ' sel' : ''), String(v));
        b.addEventListener('click', () => { sel = i; mk(); });
        bank.appendChild(b);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', `命题：「${q.prop.text}」——选出能推翻它的一个反例`), bank);
    return { getAnswer: () => sel };
  }

  /* ═══════════════════════════════════════════════════════════
   * 16 分类归属：把对象归进预定义标签
   * ═══════════════════════════════════════════════════════════ */
  const SCHEMES = [
    { labels: ['有理数', '无理数'], items: [
      { text: '√4', cat: 0 }, { text: 'π', cat: 1 }, { text: '0.333…', cat: 0 }, { text: '√2', cat: 1 },
      { text: '−3/7', cat: 0 }, { text: '√9', cat: 0 }, { text: '√3', cat: 1 }, { text: '0.5', cat: 0 } ] },
    { labels: ['质数', '合数'], items: [
      { text: '2', cat: 0 }, { text: '9', cat: 1 }, { text: '13', cat: 0 }, { text: '15', cat: 1 },
      { text: '7', cat: 0 }, { text: '21', cat: 1 }, { text: '11', cat: 0 }, { text: '4', cat: 1 } ] },
    { labels: ['正数', '负数', '零'], items: [
      { text: '+7', cat: 0 }, { text: '−5', cat: 1 }, { text: '0', cat: 2 }, { text: '−12', cat: 1 },
      { text: '8', cat: 0 }, { text: '−1', cat: 1 }, { text: '3', cat: 0 } ] },
  ];
  function genClassify(idx, rng) {
    const s = SCHEMES[idx % SCHEMES.length];
    const n = idx < 5 ? s.labels.length + 1 : s.items.length - 1;
    const chosen = [];
    for (let c = 0; c < s.labels.length; c++) chosen.push(pick(rng, s.items.filter((it) => it.cat === c)));   // 每类至少 1 个
    const rest = s.items.filter((it) => !chosen.includes(it));
    while (chosen.length < n && rest.length) chosen.push(rest.splice(Math.floor(rng.next() * rest.length), 1)[0]);
    const items = shuffle(rng, chosen);
    return { type: 'classify', labels: s.labels, items, solution: items.map((it) => it.cat),
             explain: '注意陷阱：√4、√9 带根号但其实是整数。' };
  }
  function checkClassify(q, answer) {
    const a = (answer || []);
    if (a.length !== q.items.length || a.some((x) => x == null)) return { ok: false, reason: '每个对象都要归类', explain: q.explain };
    for (let i = 0; i < q.items.length; i++) {
      if (a[i] !== q.items[i].cat) {
        return { ok: false, reason: `「${q.items[i].text}」应该是「${q.labels[q.items[i].cat]}」`, explain: q.explain };
      }
    }
    return { ok: true, reason: '全部归类正确！', explain: q.explain };
  }
  function renderClassify(root, q, ctx) {
    const placed = q.items.map(() => -1);
    let sel = null;
    const bank = el('div', 'mth-bank');
    const bins = el('div', 'mth-bins');
    const mk = () => {
      bank.innerHTML = ''; bins.innerHTML = '';
      q.items.forEach((it, i) => {
        if (placed[i] >= 0) return;
        const b = el('button', 'mth-card' + (sel === i ? ' sel' : ''), it.text);
        b.addEventListener('click', () => { sel = sel === i ? null : i; mk(); });
        bank.appendChild(b);
      });
      if (!bank.children.length) bank.appendChild(el('div', 'mth-hint', '对象已全部归类'));
      q.labels.forEach((lb, c) => {
        const bin = el('div', 'mth-bin on');
        bin.appendChild(el('div', 'mth-binlb', lb));
        q.items.forEach((it, i) => {
          if (placed[i] !== c) return;
          const chip = el('button', 'mth-card placed', it.text);
          chip.addEventListener('click', () => { placed[i] = -1; mk(); });
          bin.appendChild(chip);
        });
        bin.addEventListener('click', () => { if (sel != null) { placed[sel] = c; sel = null; mk(); } });
        bins.appendChild(bin);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', '把每个对象归进正确的类别（点对象 → 点类别）'), bank, bins);
    return { getAnswer: () => placed.slice() };
  }

  /* ═══════════════════════════════════════════════════════════
   * 17 结构补全：两空耦合，同时填对才成立
   * ═══════════════════════════════════════════════════════════ */
  function genStructure(idx, rng) {
    const a = ri(rng, 2, idx < 5 ? 5 : 8);
    const b1 = a * a, b2 = a;
    const cands = new Set([b1, b2]);
    for (let t = 0; t < 30 && cands.size < 4; t++) cands.add(pick(rng, [a * 2, a + 3, b1 - a, b1 + 2, a * a - 1]));
    return { type: 'structure', text: `x² + ${2 * a}x + □ = (x + □)²`, b1, b2, solution: { b1, b2 }, candidates: shuffle(rng, [...cands]),
             explain: `展开 (x+${a})² = x²+${2 * a}x+${b1}，两空是 ${b1} 和 ${a}。` };
  }
  function checkStructure(q, answer) {
    const a = answer || {};
    if (a.b1 == null || a.b2 == null) return { ok: false, reason: '两个空都要填', explain: q.explain };
    if (a.b1 !== q.b1) return { ok: false, reason: `左边常数空不对（展开后应为 ${q.b1}）`, explain: q.explain };
    if (a.b2 !== q.b2) return { ok: false, reason: `括号里的空不对（应为 ${q.b2}）`, explain: q.explain };
    return { ok: true, reason: '两个空都对，恒等式成立！', explain: q.explain };
  }
  function renderStructure(root, q, ctx) {
    const ans = { b1: null, b2: null };
    let sel = null;   // 'b1' | 'b2'
    const eq = el('div', 'mth-eq');
    const bank = el('div', 'mth-bank');
    const mk = () => {
      eq.innerHTML = '';
      const parts = q.text.split('□');
      const slot1 = el('button', 'mth-empt' + (sel === 'b1' ? ' sel' : ''), ans.b1 != null ? String(ans.b1) : '□');
      const slot2 = el('button', 'mth-empt' + (sel === 'b2' ? ' sel' : ''), ans.b2 != null ? String(ans.b2) : '□');
      slot1.addEventListener('click', () => { sel = sel === 'b1' ? null : 'b1'; mk(); });
      slot2.addEventListener('click', () => { sel = sel === 'b2' ? null : 'b2'; mk(); });
      eq.append(document.createTextNode(parts[0]), slot1, document.createTextNode(parts[1]), slot2, document.createTextNode(parts[2] || ''));
      bank.innerHTML = '';
      q.candidates.forEach((c) => {
        const b = el('button', 'mth-card num', String(c));
        b.addEventListener('click', () => {
          if (sel === 'b1') ans.b1 = c;
          else if (sel === 'b2') ans.b2 = c;
          mk();
        });
        bank.appendChild(b);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', '填两个空让恒等式成立（点空位 → 点数字，两空必须同时正确）'), eq, bank);
    return { getAnswer: () => ({ ...ans }) };
  }

  /* ═══════════════════════════════════════════════════════════
   * 18 方案择优：比较期望值选最优（分数精确比较）
   * ═══════════════════════════════════════════════════════════ */
  function genBestev(idx, rng) {
    const schemes = [];
    const seen = new Set();
    for (let i = 0; i < 3; i++) {
      for (let t = 0; t < 60; t++) {
        const num = ri(rng, 2, 10), v = ri(rng, idx < 5 ? 6 : 4, 40);
        if (!seen.has(num * v)) { seen.add(num * v); schemes.push({ label: 'ABC'[i], num, den: 12, v, evNum: num * v }); break; }
      }
    }
    let solution = 0;
    for (let i = 1; i < 3; i++) if (schemes[i].evNum > schemes[solution].evNum) solution = i;
    return { type: 'bestev', schemes, solution,
             explain: `期望 = 概率 × 得分，用分子 ${schemes.map((s) => s.evNum).join('/')} 精确比大小。` };
  }
  const evText = (s) => `${(s.evNum / s.den).toFixed(2).replace(/\.?0+$/, '') || '0'}`;
  function checkBestev(q, answer) {
    if (answer == null || !q.schemes[answer]) return { ok: false, reason: '选一个方案再提交', explain: q.explain };
    const detail = q.schemes.map((s) => `${s.label} 期望 ${evText(s)}`).join('，');
    if (answer !== q.solution) return { ok: false, reason: `${detail}——最优是 ${q.schemes[q.solution].label}`, explain: q.explain };
    return { ok: true, reason: `${q.schemes[q.solution].label} 期望最大，选对了！`, explain: q.explain };
  }
  function renderBestev(root, q, ctx) {
    let sel = null;
    const bank = el('div', 'mth-bank');
    const mk = () => {
      bank.innerHTML = '';
      q.schemes.forEach((s, i) => {
        const b = el('button', 'mth-card evcard' + (sel === i ? ' sel' : ''), `方案 ${s.label}：${s.num}/${s.den} 概率得 ${s.v} 分`);
        b.addEventListener('click', () => { sel = i; mk(); });
        bank.appendChild(b);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', '三个方案各有概率得若干分——选期望收益最大的（期望 = 概率 × 得分）'), bank);
    return { getAnswer: () => sel };
  }

  /* ═══════════════════════════════════════════════════════════
   * 19 不变量识别：一步 +1/−1，哪个量跨状态恒定
   * ═══════════════════════════════════════════════════════════ */
  function genInvariant(idx, rng) {
    const init = [ri(rng, 2, 6), ri(rng, 7, 11), ri(rng, 12, 18)];
    const options = shuffle(rng, ['三个数的总和', '最大的数', '最小的数', '最大与最小的差']);
    return { type: 'invariant', init, options, solution: options.indexOf('三个数的总和'),
             explain: '每步一个 +1 一个 −1，只有总和不变。' };
  }
  function checkInvariant(q, answer) {
    if (answer == null || !q.options[answer]) return { ok: false, reason: '选一个选项再提交', explain: q.explain };
    if (answer !== q.solution) return { ok: false, reason: `「${q.options[answer]}」会随步骤变化，不是不变量`, explain: q.explain };
    return { ok: true, reason: '总和确实恒定不变！', explain: q.explain };
  }
  function renderInvariant(root, q, ctx) {
    let st = q.init.slice();
    const history = [];
    let sel = null;
    const stateBox = el('div', 'mth-statebox');
    const histEl = el('div', 'mth-hint');
    const bank = el('div', 'mth-bank');
    const adv = el('button', 'mth-btn small', '推进一步');
    const mk = () => {
      stateBox.textContent = `当前三个数：${st.join('、')}`;
      histEl.textContent = history.length ? `过程：${history.join(' → ')}` : '多推进几步观察一下，再选哪个量始终不变';
      bank.innerHTML = '';
      q.options.forEach((o, i) => {
        const b = el('button', 'mth-card' + (sel === i ? ' sel' : ''), o);
        b.addEventListener('click', () => { sel = i; mk(); });
        bank.appendChild(b);
      });
    };
    adv.addEventListener('click', () => {
      const i = ri(rng2(history.length + st[0]), 0, 2), j = ri(rng2(history.length + st[1]), 0, 2);
      const from = [0, 1, 2].filter((x) => x !== i && st[x] > 1);
      if (i === j || !from.length) return;
      const j2 = from[Math.floor(Math.random() * from.length)];
      st = st.slice(); st[i] += 1; st[j2] -= 1;
      history.push(st.join('、'));
      mk();
    });
    function rng2(seed) { let s = (seed * 2654435761) >>> 0; return { next: () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; } }; }
    mk();
    root.append(el('div', 'mth-qtext', '每步「一个数 +1、另一个数 −1」——先点「推进一步」观察，再选哪个量始终不变'), stateBox, adv, histEl, bank);
    return { getAnswer: () => sel };
  }

  /* ═══════════════════════════════════════════════════════════
   * 20 证明链：给每个推理步骤选依据
   * ═══════════════════════════════════════════════════════════ */
  const CHAINS = [
    { steps: [
      { concl: '因为 a ∥ b，所以 ∠1 = ∠2', reason: '两直线平行，同位角相等', wrong: ['三角形内角和 180°', '对顶角相等', '勾股定理'] },
      { concl: '又因为 ∠2 = ∠3', reason: '对顶角相等', wrong: ['两直线平行，同位角相等', '角平分线定义', '同旁内角互补'] },
      { concl: '所以 ∠1 = ∠3', reason: '等量代换', wrong: ['平行公理', '三角形内角和 180°', '移项变号'] },
    ] },
    { steps: [
      { concl: '因为 2x + 3 = 11，所以 2x = 8', reason: '等式性质：两边同减 3', wrong: ['乘法分配律', '合并同类项', '勾股定理'] },
      { concl: '所以 x = 4', reason: '等式性质：两边同除以 2', wrong: ['等式性质：两边同加 2', '移项变号', '因式分解'] },
      { concl: '检验：x = 4 使原方程成立', reason: '代入验算', wrong: ['等量代换', '反证法', '数学归纳法'] },
    ] },
    { steps: [
      { concl: '已知 AB = DE、BC = EF、∠B = ∠E', reason: '题目给定条件', wrong: ['勾股定理', '平行线判定', '三角形内角和 180°'] },
      { concl: '所以 △ABC ≌ △DEF', reason: 'SAS（边角边）全等判定', wrong: ['SSS（边边边）', 'HL（斜边直角边）', '相似三角形判定'] },
      { concl: '所以 ∠A = ∠D', reason: '全等三角形对应角相等', wrong: ['等腰三角形底角相等', '同位角相等', '补角定义'] },
    ] },
  ];
  function genProof(idx, rng) {
    const chain = CHAINS[idx % CHAINS.length];
    const steps = chain.steps.map((s) => {
      const opts = shuffle(rng, [s.reason, ...s.wrong]);
      return { concl: s.concl, opts, solution: opts.indexOf(s.reason) };
    });
    return { type: 'proof', steps, solution: steps.map((s) => s.solution),
             explain: '每步都要有依据：条件、定理、代换各归各位。' };
  }
  function checkProof(q, answer) {
    const a = (answer || []);
    if (a.length !== q.steps.length || a.some((x) => x == null)) return { ok: false, reason: '每个步骤都要选依据', explain: q.explain };
    for (let i = 0; i < q.steps.length; i++) {
      if (a[i] !== q.steps[i].solution) {
        return { ok: false, reason: `第 ${i + 1} 步的依据不对（应为「${q.steps[i].opts[q.steps[i].solution]}」）`, explain: q.explain };
      }
    }
    return { ok: true, reason: '每步依据都对，证明成立！', explain: q.explain };
  }
  function renderProof(root, q, ctx) {
    const ans = q.steps.map(() => null);
    const wrap = el('div', 'mth-steps');
    const mk = () => {
      wrap.innerHTML = '';
      q.steps.forEach((s, i) => {
        const step = el('div', 'mth-step');
        step.appendChild(el('div', 'mth-steptx', `${i + 1}. ${s.concl}`));
        const opts = el('div', 'mth-bank');
        s.opts.forEach((o, j) => {
          const b = el('button', 'mth-card' + (ans[i] === j ? ' sel' : ''), o);
          b.addEventListener('click', () => { ans[i] = j; mk(); });
          opts.appendChild(b);
        });
        step.appendChild(opts);
        wrap.appendChild(step);
      });
    };
    mk();
    root.append(el('div', 'mth-qtext', '给每个推理步骤选出正确的依据'), wrap);
    return { getAnswer: () => ans.slice() };
  }

  /* ═══════════════════════════════════════════════════════════
   * 注册 v2 十类
   * ═══════════════════════════════════════════════════════════ */
  M.register({ id: 'schedule', name: '时限调度', icon: '⏳', desc: '排任务赶在截止前完成', gen: genSchedule, check: checkSchedule, render: renderSchedule, bad: () => [] });
  M.register({ id: 'path', name: '路径追踪', icon: '🗺', desc: '走格子累计凑出目标和', gen: genPath, check: checkPath, render: renderPath, bad: () => [[0, 0]] });
  M.register({ id: 'latin', name: '约束格', icon: '🔣', desc: '填拉丁方不撞行列', gen: genLatin, check: checkLatin, render: renderLatin, bad: () => [[0, 0, 0], [0, 0, 0], [0, 0, 0]] });
  M.register({ id: 'interval', name: '区间估计', icon: '📏', desc: '放缩估算落进哪个区间', gen: genInterval, check: checkInterval, render: renderInterval, bad: () => [-1, -1, -1, -1] });
  M.register({ id: 'counter', name: '反例构造', icon: '❌', desc: '找出推翻命题的例子', gen: genCounter, check: checkCounter, render: renderCounter, bad: (q) => (q.solution + 1) % q.candidates.length });
  M.register({ id: 'classify', name: '分类归属', icon: '🗂', desc: '把对象归进正确类别', gen: genClassify, check: checkClassify, render: renderClassify, bad: (q) => q.items.map(() => -1) });
  M.register({ id: 'structure', name: '结构补全', icon: '🧱', desc: '两空同时填对恒等式', gen: genStructure, check: checkStructure, render: renderStructure, bad: () => ({ b1: -1, b2: -1 }) });
  M.register({ id: 'bestev', name: '方案择优', icon: '🎯', desc: '比期望值选最优方案', gen: genBestev, check: checkBestev, render: renderBestev, bad: (q) => (q.solution + 1) % 3 });
  M.register({ id: 'invariant', name: '不变量识别', icon: '🧿', desc: '找出跨状态不变的量', gen: genInvariant, check: checkInvariant, render: renderInvariant, bad: (q) => (q.solution + 1) % 4 });
  M.register({ id: 'proof', name: '证明链', icon: '📜', desc: '给推理步骤选依据', gen: genProof, check: checkProof, render: renderProof, bad: (q) => q.solution.map((x, i) => (i === 0 ? (x + 1) % 4 : x)) });
})();
