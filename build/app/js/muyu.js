/**
 * ═══════════════════════════════════════════════════════════════
 *  电子木鱼（2026-12-09）：首页敲木鱼组件 + 自动敲击弹窗
 * ═══════════════════════════════════════════════════════════════
 *  设计定稿（docs/效果图-电子木鱼.html 拍板）：
 *  · 首页「今日挑战」横幅压短，右侧放敲木鱼组件，功德+1 字样不停上冒
 *  · 点击组件 → 弹窗：自动敲击的木鱼（敲棒起落 + 特效线 + 功德+1 飘字）
 *  · 底部统计：今日功德 / 总功德；点木鱼手动 +1（限速防刷）
 *  · 功德为纯娱乐统计，与金币完全独立（不进经济系统）
 *  · 自动敲击每 3 秒 +1，仅应用打开期间累积（离线不补计）
 *  测试接口：window.__muyu（verify 用；正常游玩不得调用）
 */
(() => {
  'use strict';
  const KEY = 'tinybreak.muyu';
  const AUTO_MS = 3000;
  const TAP_MIN_MS = 200;      // 手动敲击限速：每秒最多 5 下

  const st = { total: 0, date: '', today: 0 };
  let lastTap = 0;
  let booted = false;      // 存储就绪标记：boot() 前不入账（TBStorage 缓存未加载，load 会读空）

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function rollDay() {
    const t = todayStr();
    if (st.date !== t) { st.date = t; st.today = 0; }
  }
  function load() {
    try {
      const raw = window.TBStorage.get(KEY);
      if (raw) Object.assign(st, JSON.parse(raw));
    } catch (e) { /* 忽略 */ }
    rollDay();
  }
  function save() {
    try { window.TBStorage.set(KEY, JSON.stringify(st)); } catch (e) { /* 忽略 */ }
  }
  function add(n, silent) {
    if (!booted) return;
    rollDay();
    st.total += n;
    st.today += n;
    save();
    renderStats();
    if (!silent) spawnFloats(n);
  }

  /* ── 视觉：功德+1 飘字 ── */
  function spawnFloat(container, text, cls) {
    if (!container) return;
    const f = document.createElement('span');
    f.className = cls;
    f.textContent = text;
    f.style.left = (12 + Math.random() * 60) + '%';
    container.appendChild(f);
    setTimeout(() => f.remove(), 2300);
  }
  function spawnFloats(n) {
    const big = document.getElementById('muyu-floats2');
    const small = document.getElementById('muyu-floats');
    if (big && !document.getElementById('muyu-overlay').classList.contains('hidden')) {
      spawnFloat(big, `功德 +${n}`, 'muyu-float2');
      knockHammer();
    } else {
      spawnFloat(small, `功德 +${n}`, 'muyu-float');
    }
  }
  function knockHammer() {
    const h = document.getElementById('muyu-hammer');
    if (!h) return;
    h.classList.remove('knock');
    void h.offsetWidth;           // 重启动画
    h.classList.add('knock');
    const fx = document.getElementById('muyu-impact');
    if (fx) { fx.classList.remove('show'); void fx.offsetWidth; fx.classList.add('show'); }
  }

  /* ── 统计渲染 ── */
  function renderStats() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('muyu-today', '+' + st.today.toLocaleString('en-US'));
    set('muyu-total', st.total.toLocaleString('en-US'));
    set('muyu-sub', `今日 +${st.today.toLocaleString('en-US')} · 总 ${st.total.toLocaleString('en-US')}`);
  }

  /* ── 弹窗 ── */
  function openOverlay() {
    const ov = document.getElementById('muyu-overlay');
    if (!ov) return;
    renderStats();
    ov.classList.remove('hidden');
    knockHammer();
  }
  function closeOverlay() {
    const ov = document.getElementById('muyu-overlay');
    if (ov) ov.classList.add('hidden');
  }

  /* ── 初始化 ──
     两段式：init() 绑 UI+定时器（DOM 就绪即可）；boot() 载入存档（须在 TBStorage.init 之后，
     否则读到空缓存会把功德冲零——与 guardian.js 同一坑，见 app.js 引导段） */
  function init() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('muyu-widget', openOverlay);
    on('muyu-close', closeOverlay);
    on('muyu-fishbtn', () => tapKnock());
    on('muyu-knock', () => tapKnock());
    function tapKnock() {
      const now = Date.now();
      if (now - lastTap < TAP_MIN_MS) return;    // 限速防刷
      lastTap = now;
      add(1);
    }
    // 自动敲击：应用打开期间每 3 秒 +1（后台标签页暂停，回来继续）
    setInterval(() => {
      if (document.hidden) return;
      add(1);
    }, AUTO_MS);
    // 首页组件常态飘字（视觉节奏更慢，不额外加分）
    setInterval(() => {
      if (document.hidden) return;
      const ov = document.getElementById('muyu-overlay');
      if (ov && !ov.classList.contains('hidden')) return;   // 弹窗开着时由敲击负责飘字
      spawnFloat(document.getElementById('muyu-floats'), '功德 +1', 'muyu-float');
    }, 1800);
  }
  function boot() {
    load();
    booted = true;
    renderStats();
  }

  window.Muyu = { boot };

  window.__muyu = {
    state: () => ({ ...st }),
    booted: () => booted,   // 存档已载入（verify 等此标记再断言持久化）
    add: (n) => add(n | 0 || 1),
    tick: (n) => { for (let i = 0; i < (n | 0 || 1); i++) add(1, true); return { ...st }; },
    open: openOverlay,
    close: closeOverlay,
    boot,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
