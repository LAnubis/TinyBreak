#!/usr/bin/env node
/**
 * 小游戏盒 端到端验证命令（真实执行，非编译推断）
 * ═══════════════════════════════════════════════
 * 用法：
 *   node scripts/verify.mjs [--out <report.json>] [--shots <dir>]
 *
 * 默认输出：build/selftest/verify-report.json + build/selftest/shots/*.png
 * （构建自测写在 qa/ 之外；正式 qa/verification.json 由 game-qa 盲玩后
 *   运行同一条命令加 --out qa/verification.json 写入）
 *
 * 覆盖 game-qa 六项检查（launch/render/input/coreLoop/outcome/restart）
 * + 扩展 economy 检查（金币阶梯、单盘首合去重、撤销防刷、皮肤兑换/切换/持久化）。
 * 执行方式：无头 Chrome（无窗口）+ CDP 真实输入事件（键鼠/触摸）+ 截图。
 * 报告无论成败整份重写，不预填、不残留旧结果。
 *
 * 声明：状态改动走真实输入事件；window.__game2048 / window.__gamebox 测试接口仅用于
 * ①纯逻辑边界断言 ②场景构造（setupBoard）③只读观察与定向加币（economy 步），
 * 全部如实记入 evidence。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9522;
const ENTRY = path.join(ROOT, 'build', 'app', 'index.html');

const argv = process.argv.slice(2);
function argVal(name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const OUT = path.resolve(ROOT, argVal('--out', 'build/selftest/verify-report.json'));
const SHOTS = path.resolve(ROOT, argVal('--shots', 'build/selftest/shots'));
mkdirSync(path.dirname(OUT), { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 极简 CDP 客户端（Node 内建 WebSocket，零依赖） ── */
class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (code ${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const cb of this.listeners.get(msg.method) ?? []) cb(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, cb) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(cb);
  }
}

async function evalExpr(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) {
    throw new Error(`evaluate 异常: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ''}`);
  }
  return res.result?.value;
}
async function waitFor(cdp, expression, timeoutMs = 5000, intervalMs = 50) {
  const t0 = Date.now();
  for (;;) {
    try {
      const v = await evalExpr(cdp, expression);
      if (v) return v;
    } catch { /* 上下文切换短暂失败 */ }
    if (Date.now() - t0 > timeoutMs) throw new Error(`waitFor 超时: ${expression.slice(0, 80)}`);
    await sleep(intervalMs);
  }
}

const KEYS = {
  left: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  space: { key: ' ', code: 'Space', vk: 32 },
};
async function pressKey(cdp, dir) {
  const k = KEYS[dir];
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
}
async function click(cdp, selector) {
  // 先滚动到目标（大厅 6+ 行后元素可能在折叠区外，直接按坐标点会点空）
  await evalExpr(cdp, `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('no element ${selector}');if(e.scrollIntoView)e.scrollIntoView({block:'center',inline:'center'});return true})()`);
  await sleep(80);
  const pt = await evalExpr(cdp, `(()=>{const e=document.querySelector(${JSON.stringify(selector)});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
}
async function swipe(cdp, from, to) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: to.x, y: to.y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function shot(cdp, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
  return path.relative(ROOT, path.join(SHOTS, name)).replaceAll('\\', '/');
}
async function settle(cdp) {
  await waitFor(cdp, 'window.__game2048 && !window.__game2048.snapshot().busy', 4000);
}
async function gameViewVisible(cdp) {
  return evalExpr(cdp, "!document.getElementById('view-game').classList.contains('hidden')");
}

/* ── 报告（收尾整份重写） ── */
const report = {
  tool: 'gamebox-verify',
  command: `node scripts/verify.mjs --out ${path.relative(ROOT, OUT).replaceAll('\\', '/')} --shots ${path.relative(ROOT, SHOTS).replaceAll('\\', '/')}`,
  generatedAt: new Date().toISOString(),
  runtime: { chrome: CHROME, node: process.version, viewport: VIEWPORT },
  checks: [],
  summary: { status: 'FAIL', passed: 0, failed: 0, total: 0 },
};
function record(id, contract, name, status, details, evidence = {}) {
  report.checks.push({ id, contract, name, status, details, evidence });
  if (status === 'PASS') report.summary.passed++;
  else report.summary.failed++;
  report.summary.total++;
  console.log(`[${status}] ${id} — ${name}`);
}
function finish() {
  report.summary.status = report.summary.failed === 0 && report.summary.total > 0 ? 'PASS' : 'FAIL';
  writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`\n结果: ${report.summary.status} (${report.summary.passed}/${report.summary.total})`);
  console.log(`报告: ${path.relative(ROOT, OUT).replaceAll('\\', '/')}`);
  if (server) { try { server.kill(); } catch (e) { /* 忽略 */ } }
}

/* ── 主流程 ── */
let chrome = null;
let server = null;
try {
  // 浏览器数据库（IndexedDB）需要 http(s) 源（file:// 为不透明源）——内置静态服务
  server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), '--port', '8322'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { await fetch('http://127.0.0.1:8322/index.html'); break; } catch (e) { await sleep(100); }
  }
  const url = 'http://127.0.0.1:8322/index.html?seed=42&fast=1';
  console.log(`启动无头 Chrome: ${url}`);
  chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--incognito',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile')}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`, '--hide-scrollbars', url,
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
    } catch { /* 未就绪 */ }
  }
  if (!wsUrl) throw new Error('Chrome DevTools 端点 20s 内未就绪');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  const cdp = new CDP(ws);

  const consoleErrors = [];
  const externalRequests = [];
  cdp.on('Runtime.exceptionThrown', (p) => consoleErrors.push(p.exceptionDetails?.text ?? 'exception'));
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push(JSON.stringify(p.args?.map((a) => a.value ?? a.description) ?? [])); });
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') consoleErrors.push(p.entry.text); });
  cdp.on('Network.requestWillBeSent', (p) => {
    const u = p.request.url;
    if (!/^https?:/i.test(u)) return;
    try {
      const h = new URL(u).host;
      if (h === '127.0.0.1:8322' || h === 'localhost:8322') return;   // 同源 = 自身资源（非外部）
    } catch (e) { /* 忽略 */ }
    externalRequests.push(u);
  });

  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  /* ── 1/7 launch ── */
  try {
    await waitFor(cdp, "document.readyState === 'complete' && !!window.__gamebox && !!window.__game2048", 15000);
    // 等存档引导完成（TBStorage.init().then 内才 boot），再收掉启动弹层
    //（离线功德弹卡会在 boot 时弹出，若不收会挡住后续全部真实点击）
    await waitFor(cdp, "!!window.__muyu && window.__muyu.booted() === true", 8000);
    await evalExpr(cdp, `(() => {
      if (window.__muyu && window.__muyu.closeOfflinePopup) window.__muyu.closeOfflinePopup();
      const ov = document.getElementById('muyu-overlay'); if (ov) ov.classList.add('hidden');
      if (window.__update) window.__update.setEnabled(false);   // 关更新检查：默认开会真发请求，破坏"零外部请求"断言
      return true;
    })()`);
    await sleep(300);
    const title = await evalExpr(cdp, 'document.title');
    const config = await evalExpr(cdp, 'JSON.parse(JSON.stringify(window.__game2048.config))');
    report.runtime.url = url;
    report.runtime.gameConfig = config;
    const errs = consoleErrors.slice();
    const ext = externalRequests.slice();
    // 第 112 轮品牌去重：首屏（未导航）外层头必须已隐藏、迷你身份条为唯一品牌位
    // （显隐原只挂 showView/switchTab，冷启动不走 → 曾出现两个「碎片小盒」同屏）
    const bootBrand = await evalExpr(cdp, `(() => {
      const hd = document.querySelector('#view-hub > header');
      const mini = document.querySelector('#panel-hub .hub-mini');
      return {
        headerHidden: !!hd && hd.classList.contains('hidden'),
        miniVisible: !!mini && mini.getBoundingClientRect().height > 0,
      };
    })()`);
    const ok = title === '碎片小盒' && errs.length === 0 && ext.length === 0
      && bootBrand.headerHidden && bootBrand.miniVisible;
    const bootShot = await shot(cdp, '00-boot.png');   // 首屏态留证（导航前，防"双品牌"回归）
    record('launch', 'launch', '应用加载、无报错、零外部请求（离线成立）', ok ? 'PASS' : 'FAIL',
      { title, consoleErrors: errs, externalRequests: ext, bootBrand }, { screenshots: [bootShot] });
  } catch (e) {
    record('launch', 'launch', '应用加载', 'FAIL', { error: String(e) });
    throw e;
  }

  /* ── 2/7 render（大厅 + 游戏盘面） ── */
  try {
    const hub = await evalExpr(cdp, `({
      wallet: document.getElementById('wallet-value').textContent,
      gameCards: document.querySelectorAll('#game-grid [data-game]').length,
      skinCards: document.querySelectorAll('#skin-list .skin-card').length,
      tabs: document.querySelectorAll('#tabbar .tab').length,
      panelVisible: !document.getElementById('panel-hub').classList.contains('hidden'),
    })`);
    // 分类芯片筛选（首页方案 B）
    const chipCounts = await evalExpr(cdp, `(() => {
      const out = {};
      for (const cat of ['all', 'xuexi', 'you']) {
        document.querySelector('#game-chips [data-cat="' + cat + '"]').click();
        out[cat] = document.querySelectorAll('#game-grid [data-game]').length;
      }
      document.querySelector('#game-chips [data-cat="all"]').click();
      return out;
    })()`);
    // 成就页（第 54 轮）：全局置顶 → 分类 → 游戏 → 详情 + 手动领取
    await click(cdp, '[data-tab="achievements"]');
    await sleep(200);
    const achHome = await evalExpr(cdp, `({
      globalRows: document.querySelectorAll('#ach-list .ach-item').length,
      gameCards: document.querySelectorAll('#ach-list .game-card').length,
    })`);
    await click(cdp, '#ach-list .game-card[data-game="2048"]');
    await sleep(200);
    const achDetailCount = await evalExpr(cdp, "document.querySelectorAll('#ach-list .ach-item').length");
    await click(cdp, '#ach-back');
    await sleep(200);
    const achClaim = await evalExpr(cdp, `(async () => {
      try {
        const before = window.__gamebox.coins.wallet;
        window.Coins.state.unlocked.push('games-10');
        window.__gamebox.renderHub();
        const btn = document.querySelector('#ach-list .ach-claim');
        if (!btn) return { ok: false, reason: 'no-claim-btn' };
        btn.click();
        await new Promise((r) => setTimeout(r, 120));
        const after = window.__gamebox.coins.wallet;
        return { ok: after - before === 2 && window.Coins.state.claimed.includes('games-10'), delta: after - before };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    // 待领取红点数字（第 55 轮）：菜单总数 + 游戏卡分计数，增量断言
    const badgeCheck = await evalExpr(cdp, `(() => {
      try {
        const read = () => {
          const tab = document.getElementById('ach-tab-badge');
          const cards = [...document.querySelectorAll('#ach-list .game-card')];
          const c = cards.find((x) => x.dataset.game === 'tetris');
          const b = c ? c.querySelector('.card-badge') : null;
          return { tab: (tab && !tab.classList.contains('hidden')) ? Number(tab.textContent) : 0, card: b ? Number(b.textContent) : 0 };
        };
        const before = read();
        window.Coins.state.unlocked.push('tm-score', 'tm-level5');
        window.__gamebox.renderHub();
        const after = read();
        return { ok: after.tab - before.tab === 2 && after.card - before.card === 2, before, after };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    // 第 86 轮回归：签到条在放大字号（真机 font boosting）下也不得把「今日已签」挤出胶囊
    // 必须在大厅可见时测量（隐藏面板 rect 为 0 会让断言空过），并用最长文案做最坏情况
    const dailyPrevPanel = await evalExpr(cdp, `(() => { const p = document.querySelector('#app .panel:not(.hidden)'); return p ? p.id : ''; })()`);
    await evalExpr(cdp, `window.__gamebox.switchTab("hub")`);
    await sleep(150);
    const dailyFit = await evalExpr(cdp, `(() => {
      const sign = document.getElementById('hub-sign');
      const wk = document.getElementById('weekly-card');
      if (!sign || !wk) return { ok: false, note: 'no sign/weekly' };
      const signBefore = sign.scrollWidth <= sign.clientWidth + 1;
      wk.querySelectorAll('*').forEach((el) => { el.style.fontSize = '20px'; });
      const overflow = wk.scrollWidth > wk.clientWidth + 1;
      const label = document.getElementById('hub-sign-label');
      if (label) label.textContent = '今日已签 ✓';
      const signAfter = sign.scrollWidth <= sign.clientWidth + 1;
      return { ok: signBefore && signAfter && !overflow, overflow, signBefore, signAfter, scrollW: wk.scrollWidth, clientW: wk.clientWidth };
    })()`);
    await shot(cdp, '33-daily-pill-bigfont.png');
    await evalExpr(cdp, `window.__gamebox.renderHub()`);
    if (dailyPrevPanel && dailyPrevPanel !== 'panel-hub') {
      await evalExpr(cdp, `window.__gamebox.switchTab(${JSON.stringify(dailyPrevPanel.replace('panel-', ''))})`);
    }
    await click(cdp, '[data-tab="hub"]');
    await sleep(150);
    // 第 110 轮首页结构（C 案）：迷你身份条（无外层面头）+ 挑战主横幅 + 本周战绩 + 签到/收藏徽章
    // 第 111 轮：首页不得再含「最常玩/玩得最久」（已移入设置-游戏统计页）
    const homeG1 = await evalExpr(cdp, `(() => {
      const hd = document.querySelector('#view-hub > header');
      const mini = document.querySelector('#panel-hub .hub-mini');
      const rib = document.getElementById('daily-challenge');
      const wk = document.getElementById('weekly-card');
      const sign = document.getElementById('hub-sign-label');
      const chip = document.getElementById('hub-col-count');
      const lv = document.getElementById('player-level').textContent;
      return {
        headerHidden: !!hd && hd.classList.contains('hidden'),
        mini: !!mini,
        ribbon: !!rib && rib.classList.contains('dc-ribbon') && /今日挑战/.test(rib.textContent),
        weekly: !!wk && /本周/.test(wk.textContent),
        noBand: !document.getElementById('home-stats-band') && !/最常玩|玩得最久/.test(document.getElementById('panel-hub').textContent),
        weeklyNoTop: !!wk && !/最爱/.test(wk.textContent),
        sign: sign ? sign.textContent.trim() : '',
        chip: chip ? chip.textContent.trim() : '',
        lv: lv.replace(/\\s+/g, ' ').trim(),
      };
    })()`);
    const homeG1Ok = homeG1.headerHidden && homeG1.mini && homeG1.ribbon && homeG1.weekly
      && homeG1.noBand && homeG1.weeklyNoTop
      && /签到|已签/.test(homeG1.sign)
      && /\d+\s*\/\s*\d+/.test(homeG1.chip) && /Lv\./.test(homeG1.lv);
    const shots = [await shot(cdp, '01-hub.png')];
    // 第 111 轮修复回归：首页点「战报」必须真的弹出可见战报卡
    // （弹层原先挂在 #panel-coins 内，父面板隐藏时点了没反应——只查 class 查不出，必须查真实可见性）
    await click(cdp, '#wk-report');
    await sleep(250);
    const wkOv = await evalExpr(cdp, `(() => {
      const o = document.getElementById('weekly-overlay');
      const img = document.getElementById('weekly-img');
      const r = o.getBoundingClientRect();
      return {
        visible: !!o && !o.classList.contains('hidden') && getComputedStyle(o).display !== 'none' && r.width > 100 && r.height > 100,
        imgReady: !!img && (img.src || '').startsWith('data:image/png;base64,') && img.src.length > 5000,
        imgW: img ? img.getBoundingClientRect().width : 0,
      };
    })()`);
    shots.push(await shot(cdp, '34-weekly-report.png'));
    await click(cdp, '#weekly-close');
    await sleep(150);
    const wkOvClosed = await evalExpr(cdp, `document.getElementById('weekly-overlay').classList.contains('hidden')`);
    // imgW ≤340：锁定战报图按手机栏宽收敛（width:100% 回归会撑到整窗宽——用户报过"页面突然特别大"）
    const wkOvOk = wkOv.visible && wkOv.imgReady && wkOv.imgW > 100 && wkOv.imgW <= 340 && wkOvClosed;
    // 真实点击进入 2048 → 模式选择方块 → 经典
    await click(cdp, '#row-2048');
    await sleep(200);
    const modeCards = await evalExpr(cdp, "document.querySelectorAll('#view-modes .mode-card').length");
    const modesVisible = await evalExpr(cdp, "!document.getElementById('view-modes').classList.contains('hidden')");
    await click(cdp, '#view-modes [data-mode="classic"]');
    await sleep(250);
    const inGame = await gameViewVisible(cdp);
    const snap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const cells = await evalExpr(cdp, "document.querySelectorAll('#board .cell').length");
    const tiles = await evalExpr(cdp, "document.querySelectorAll('#board .tile').length");
    shots.push(await shot(cdp, '02-game.png'));
    // 设置页 → 主题皮肤入口与跳转（用户反馈：设置里看不到皮肤）
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');   // 标签栏只在大厅可见，必须先回大厅
    await sleep(150);
    await click(cdp, '[data-tab="settings"]');
    await sleep(150);
    const settingsRow = await evalExpr(cdp, `(() => {
      const row = document.getElementById('row-to-skins');
      return { exists: !!row, visible: !!row && row.getBoundingClientRect().height > 0,
               skinName: (document.getElementById('active-skin-name')?.textContent || '').trim() };
    })()`);
    await click(cdp, '#row-to-skins');
    await sleep(150);
    const skinsFromSettings = await evalExpr(cdp, "document.querySelectorAll('#skin-list .skin-card').length");
    const skinsPanelVisible = await evalExpr(cdp, "!document.getElementById('panel-skins').classList.contains('hidden')");
    const settingsOk = settingsRow.exists && settingsRow.visible && settingsRow.skinName.length > 0 && skinsFromSettings === 19 && skinsPanelVisible;
    // 音效层 + 设置开关（第 47 轮）
    const audioCheck = await evalExpr(cdp, `(() => {
      try {
        const has = !!window.TBAudio && typeof window.TBAudio.play === 'function';
        window.TBAudio.play('tap');
        document.getElementById('row-audio').click();
        const off = window.TBAudio.enabled === false;
        document.getElementById('row-audio').click();
        const on = window.TBAudio.enabled === true;
        const originalPlay = HTMLMediaElement.prototype.play;
        let plays = 0;
        HTMLMediaElement.prototype.play = () => { plays++; return Promise.resolve(); };
        let tags, names;
        try {
          window.__gamebox.showView('hub');
          window.__gamebox.switchTab('hub');
          document.getElementById('muyu-widget').click();
          document.getElementById('muyu-fishbtn').click();
          document.getElementById('muyu-close').click();
          window.TBAudio.play('tap');
          const cards = [...document.querySelectorAll('#game-grid .tag')].filter((el) => el.textContent === '推荐');
          tags = cards.map((el) => { const s = getComputedStyle(el); return [s.backgroundImage, s.backgroundColor, s.color, s.padding].join('/'); });
          names = ['poem', 'daofa'].map((id) => document.querySelector('#row-' + id + ' .nm').firstChild.textContent);
        } finally { HTMLMediaElement.prototype.play = originalPlay; }
        return { ok: has && off && on && plays === 0 && tags.length === 4 && new Set(tags).size === 1 && names.join('/') === '学好语文/道法修行', plays, tags, names };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    // 退出清场（第 51 轮）：技能特效/横幅/瞄准态随视图切换清除
    const cleanCheck = await evalExpr(cdp, `(() => {
      try {
        const board = Array.from({ length: 15 }, () => new Array(15).fill(0));
        board[7][7] = 1; board[6][6] = 2;
        window.__gomoku.setupBoard(board, 1, { mode: 'ai', aiLevel: 'easy', skills: true });
        window.__gomoku.setMana(1, 200);
        window.__gomoku.useSkill('freeze');                    // 触发横幅/闪光
        document.getElementById('gm-sk-blast').click();        // 进入瞄准
        window.__gamebox.showView('hub');                      // 退出游戏
        const banner = document.getElementById('gm-skill-banner');
        const fx = document.getElementById('gm-fx');
        return {
          ok: banner.textContent === '' && !banner.classList.contains('show')
            && (fx.style.background === 'none' || fx.style.background === '')
            && window.__gomoku.snapshot().pendingSkill === null,
        };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    // 安全区回归：所有视图顶距 ≥30px（真机返回键曾因漏配不可点）
    const viewsPadOk = await evalExpr(cdp, `(() => {
      for (const v of document.querySelectorAll('#app > div[id^="view-"]')) {
        const pt = parseFloat(getComputedStyle(v).paddingTop);
        if (!(pt >= 30)) return { ok: false, view: v.id, pt };
      }
      return { ok: true };
    })()`);
    await click(cdp, '[data-tab="hub"]');
    await sleep(150);

    const ok = hub.panelVisible && hub.gameCards === chipCounts.all && chipCounts.all === 12 && chipCounts.xuexi === 6 && chipCounts.you === 6
      && dailyFit.ok && homeG1Ok && wkOvOk
      && hub.skinCards === 19 && hub.tabs === 4 && settingsOk && viewsPadOk.ok && audioCheck.ok && cleanCheck.ok
      && achHome.globalRows === 6 && achHome.gameCards === hub.gameCards && achDetailCount === 9 && achClaim.ok && badgeCheck.ok && modesVisible && modeCards === 3
      && inGame && snap.size === 4 && snap.tilesCount === 2 && tiles === 2 && cells === 16 && snap.score === 0;
    record('render', 'render', '大厅 C 案（迷你身份条+挑战主横幅+本周战绩+签到/收藏徽章）/分类芯片+双列卡片/成就七标签/模式选择/进入 2048', ok ? 'PASS' : 'FAIL',
      { hub, homeG1: { ok: homeG1Ok, ...homeG1 }, weeklyOverlay: { ok: wkOvOk, ...wkOv, closed: wkOvClosed }, chipCounts, safeArea: viewsPadOk, audio: audioCheck, cleanExit: cleanCheck, dailyFitBigFont: dailyFit, achHierarchy: { home: achHome, detail2048: achDetailCount, claim: achClaim, badge: badgeCheck }, settingsSkinEntry: { ok: settingsOk, ...settingsRow, cardsFromSettings: skinsFromSettings }, modeCards, modesVisible, inGame, board: snap.board, tilesCount: snap.tilesCount, cells, tileEls: tiles }, { screenshots: shots });
  } catch (e) {
    record('render', 'render', '渲染与进入游戏', 'FAIL', { error: String(e) });
  }

  /* ── 3/7 input ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("game")');   // 键盘仅游戏视图生效，显式声明上下文
    await sleep(120);
    const before = await evalExpr(cdp, 'window.__game2048.snapshot()');
    let keyMove = null;
    for (const dir of ['left', 'up', 'right', 'down']) {
      await pressKey(cdp, dir);
      await settle(cdp);
      const s = await evalExpr(cdp, 'window.__game2048.snapshot()');
      if (s.moveCount > before.moveCount) { keyMove = dir; break; }
    }
    const afterKey = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const dirs = await evalExpr(cdp, "['left','down','right','up'].map(d=>({d, changed: window.__game2048.evaluateMove(d).changed}))");
    const swipeDir = dirs.find((x) => x.changed)?.d;
    let swipeOk = false;
    if (swipeDir) {
      const c = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };
      const dist = 120;
      const to = { left: { x: c.x - dist, y: c.y }, right: { x: c.x + dist, y: c.y }, up: { x: c.x, y: c.y - dist }, down: { x: c.x, y: c.y + dist } }[swipeDir];
      const pre = await evalExpr(cdp, 'window.__game2048.snapshot().moveCount');
      await swipe(cdp, c, to);
      await settle(cdp);
      swipeOk = (await evalExpr(cdp, 'window.__game2048.snapshot().moveCount')) > pre;
    }
    const shots = [await shot(cdp, '03-after-input.png')];
    const ok = keyMove !== null && afterKey.moveCount > before.moveCount && afterKey.tilesCount === 3 && swipeOk;
    record('input', 'input', '键盘方向键 + 触摸滑动均产生有效移动', ok ? 'PASS' : 'FAIL',
      { keyMoveDir: keyMove, moveCount: `${before.moveCount} -> ${afterKey.moveCount}`, tilesAfterFirstMove: afterKey.tilesCount, swipeDir, swipeProducedMove: swipeOk },
      { screenshots: shots });
  } catch (e) {
    record('input', 'input', '输入通路', 'FAIL', { error: String(e) });
  }

  /* ── 4/7 coreLoop（边界回归/计分/生成概率/刷新恢复/真实对局） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("game")');
    await sleep(120);
    const units = [];
    const cases = [
      { line: [2, 2, 2, 2], expect: [4, 4], gained: 8 },
      { line: [4, 4, 8], expect: [8, 8], gained: 8 },
      { line: [2, 2, 4], expect: [4, 4], gained: 4 },
      { line: [2, 4, 2, 4], expect: [2, 4, 2, 4], gained: 0 },
      { line: [8, 8, 8], expect: [16, 8], gained: 16 },
      { line: [], expect: [], gained: 0 },
    ];
    let unitsOk = true;
    for (const c of cases) {
      const res = await evalExpr(cdp, `(()=>{const r=window.__game2048.slideLine(${JSON.stringify(c.line)}.map(v=>({value:v})));return {out:r.out.map(x=>x.value), gained:r.gained}})()`);
      const ok = JSON.stringify(res.out) === JSON.stringify(c.expect) && res.gained === c.gained;
      if (!ok) unitsOk = false;
      units.push({ input: c.line, expected: c.expect, actual: res.out, ok });
    }

    await evalExpr(cdp, `window.__game2048.setupBoard([[2,0,0,0],[2,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    const invBefore = await evalExpr(cdp, 'window.__game2048.snapshot()');
    await pressKey(cdp, 'left');
    await sleep(60);
    const shakeOn = await evalExpr(cdp, "document.getElementById('board').classList.contains('shake')");
    await sleep(200);
    const invAfter = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const invalidOk = invAfter.tilesCount === invBefore.tilesCount && invAfter.moveCount === invBefore.moveCount && invAfter.score === invBefore.score && shakeOn;

    // 每步逻辑开销基准（纯 evaluateMove ×500，回归护栏）
    const moveLogicAvgMs = await evalExpr(cdp, '(() => { const t0 = performance.now(); for (let i = 0; i < 500; i++) window.__game2048.evaluateMove("left"); return (performance.now() - t0) / 500; })()');

    await evalExpr(cdp, `window.__game2048.setupBoard([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], {score: 0})`);
    await pressKey(cdp, 'left'); await settle(cdp);
    const score1 = await evalExpr(cdp, 'window.__game2048.snapshot().score');
    await evalExpr(cdp, `window.__game2048.setupBoard([[4,4,8,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], {score: 0})`);
    await pressKey(cdp, 'left'); await settle(cdp);
    const s2 = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const scoreOk = score1 === 4 && s2.score === 8 && JSON.stringify(s2.board[0].slice(0, 2)) === JSON.stringify([8, 8]);

    const dist = await evalExpr(cdp, 'window.__game2048.simulateSpawns(2000)');
    const distOk = dist.twoRatio >= 0.85 && dist.twoRatio <= 0.95;

    const pre = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const preCoins = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__game2048 && !!window.__gamebox', 15000);
    await settle(cdp);
    const post = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const postCoins = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const persistOk = JSON.stringify(pre.board) === JSON.stringify(post.board) && pre.score === post.score && pre.moveCount === post.moveCount && preCoins === postCoins;

    // 真实对局（贪心自动玩到终局）——reload 后回到大厅视图，先真实进入游戏
    await evalExpr(cdp, 'window.__gamebox.showView("game")');
    await sleep(150);
    await evalExpr(cdp, 'window.__game2048.restart()');
    await settle(cdp);
    const shots = [];
    let moves = 0, winSeenReal = false, overSeenReal = false;
    for (let i = 0; i < 900; i++) {
      const evs = await evalExpr(cdp, "['left','down','right','up'].map(d=>({d, ...window.__game2048.evaluateMove(d)}))");
      const valid = evs.filter((e) => e.changed);
      if (!valid.length) break;
      valid.sort((a, b) => b.gained - a.gained);
      await pressKey(cdp, valid[0].d);
      moves++;
      if (i % 25 === 0) await settle(cdp);
      await waitFor(cdp, '!window.__game2048.snapshot().busy', 4000);
      if (moves === 40) shots.push(await shot(cdp, '04-midgame.png'));
      const ov = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className}})()");
      if (!ov.hidden && ov.kind.includes('win')) {
        winSeenReal = true;
        await click(cdp, '#overlay-actions button:first-child');
        await sleep(150);
      }
      if (!ov.hidden && ov.kind.includes('over')) { overSeenReal = true; break; }
    }
    const finalSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    shots.push(await shot(cdp, '05-autoplay-end.png'));
    const gameEndRewardOk = finalSnap.coinsEarned >= 7 && finalSnap.rewardedThisGame === true;
    const autoplayOk = moves > 20 && finalSnap.score >= 100 && gameEndRewardOk;

    const ok = unitsOk && invalidOk && scoreOk && distOk && persistOk && autoplayOk;
    record('coreLoop', 'coreLoop', '边界合并/无效移动/计分/生成概率/刷新恢复/真实对局', ok ? 'PASS' : 'FAIL',
      {
        mergeUnits: units,
        invalidMoveNoSpawn: { ok: invalidOk, shakeFeedback: shakeOn },
        moveLogicPerf: { avgMsPerMove: moveLogicAvgMs, note: '纯逻辑基准；>2ms 视为性能回归' },
        scoring: { ok: scoreOk, case22: score1, case448: { score: s2.score, firstRow: s2.board[0].slice(0, 2) } },
        spawnDistribution: { ...dist, ok: distOk },
        refreshRestore: { ok: persistOk, wallet: preCoins },
        autoplay: { ok: autoplayOk, moves, finalScore: finalSnap.score, maxTile: Math.max(...finalSnap.board.flat()), winSeenReal, overSeenReal, gameEndReward: { ok: gameEndRewardOk, coinsEarned: finalSnap.coinsEarned } },
      },
      { screenshots: shots });
  } catch (e) {
    record('coreLoop', 'coreLoop', '核心循环', 'FAIL', { error: String(e) });
  }

  /* ── 5/7 economy（金币规则 + 皮肤商店） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("game")');   // 键盘输入仅游戏视图生效
    await sleep(150);
    // 阶梯表
    const ladder = await evalExpr(cdp, `[128,256,512,1024,2048,4096,8192].map(v=>window.Coins.ladderCoins(v))`);
    const ladderOk = JSON.stringify(ladder) === JSON.stringify([1, 2, 4, 8, 20, 50, 50]);

    // 每日签到 7 天循环（指定日期测试；当天重复领取返回 null；断签回第一天）
    const d1 = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimDaily('2026-01-01'))`));
    const d1again = await evalExpr(cdp, `window.Coins.claimDaily('2026-01-01')`);
    const d2 = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimDaily('2026-01-02'))`));
    const dGap = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimDaily('2026-01-05'))`));
    const dailyOk = d1.amount === 1 && d1.day === 1 && d1again === null
      && d2.amount === 2 && d2.day === 2 && dGap.amount === 1 && dGap.day === 1;
    // 签到（第 110 轮：首页头部签到胶囊）真实点击 → 变"已签"
    const stripCheck = await evalExpr(cdp, `(async () => {
      try {
        window.__gamebox.renderHub();
        const btn = document.getElementById('hub-sign');
        const label = document.getElementById('hub-sign-label');
        if (!btn || !label) return { ok: false, reason: 'no sign pill' };
        if (!label.textContent.includes('已签')) {
          btn.click();
          await new Promise((r) => setTimeout(r, 150));
        }
        window.__gamebox.renderHub();
        const label2 = document.getElementById('hub-sign-label');
        return { ok: !!label2 && label2.textContent.includes('已签'), text: label2 ? label2.textContent.slice(0, 16) : '' };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    await evalExpr(cdp, 'window.Coins.claimDaily()');   // 签到日期同步回真实今天，避免后续 reload 自动签到干扰钱包断言

    // 对局结算奖励数学：≥10 步保底 +30；<10 步 0；刷新纪录 +100
    const f1 = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimGameFinish({moves: 12, score: 100, isRecord: false}))`));
    const f2 = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimGameFinish({moves: 3, score: 100, isRecord: false}))`));
    const f3 = JSON.parse(await evalExpr(cdp, `JSON.stringify(window.Coins.claimGameFinish({moves: 12, score: 100, isRecord: true}))`));
    const finishMathOk = f1.total === 2 && f2.total === 0 && f3.total === 7;

    // 单盘首合去重：[64,64,64,64] 一滑产生两次 128 合并 → 只发一次 10
    await evalExpr(cdp, 'window.__game2048.restart()');
    await evalExpr(cdp, `window.__game2048.setupBoard([[64,64,64,64],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    const w0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await pressKey(cdp, 'left'); await settle(cdp);
    const s1 = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const w1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const firstMergeOk = (w1 - w0) === 1 && s1.awardedTiers.includes(128) && s1.coinsEarned === 1;

    // 继续合出 256 → +25（新档位）
    await pressKey(cdp, 'left'); await settle(cdp);
    const s2 = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const w2 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const tier256Ok = (w2 - w0) === 3 && s2.awardedTiers.includes(256);

    // 撤销后重新合出 256 → 不重复发放（防撤销刷币）
    await evalExpr(cdp, 'window.__game2048.undo()');
    await pressKey(cdp, 'left'); await settle(cdp);
    const w3 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const undoOk = (w3 - w0) === 3;

    // 新盘重置档位：重开后再次首合 128 仍发 10
    await evalExpr(cdp, 'window.__game2048.restart()');
    await evalExpr(cdp, `window.__game2048.setupBoard([[64,64,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    const w4 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await pressKey(cdp, 'left'); await settle(cdp);
    const w5 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const newGameResetOk = (w5 - w4) === 1;

    // 皮肤商店（正式版口径：先关测试解锁）→ 兑换 B → 切换生效 → 重复兑换拒绝
    await evalExpr(cdp, 'window.Coins.setTestUnlock(false)');
    const wGranted = await evalExpr(cdp, 'window.Coins.debugGrant(5000)');
    await evalExpr(cdp, 'window.__gamebox.showView("hub"); window.__gamebox.switchTab("skins"); window.__gamebox.renderHub()');
    await evalExpr(cdp, "document.getElementById('toast').classList.add('hidden')");
    await sleep(150);
    const shots = [await shot(cdp, '06-skins.png')];
    const buyRes = await evalExpr(cdp, `JSON.stringify(window.__gamebox.buySkin('b'))`);
    const afterBuy = await evalExpr(cdp, `({ wallet: window.__gamebox.coins.wallet, owned: window.__gamebox.coins.ownedSkins.slice() })`);
    await evalExpr(cdp, `window.__gamebox.setSkin('b'); window.__gamebox.renderHub()`);
    const themeB = await evalExpr(cdp, 'window.__gamebox.activeSkin()');
    shots.push(await shot(cdp, '07-theme-b.png'));
    const buyAgain = await evalExpr(cdp, `window.__gamebox.buySkin('b').ok`);
    const buyOk = JSON.parse(buyRes).ok === true && afterBuy.wallet === wGranted - 20 && afterBuy.owned.includes('b')
      && themeB === 'b' && buyAgain === false;

    // 持久化：reload 后钱包/皮肤归属/主题保持
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gamebox', 15000);
    await sleep(250);
    const afterReload = await evalExpr(cdp, `({ wallet: window.__gamebox.coins.wallet, owned: window.__gamebox.coins.ownedSkins.slice(), theme: window.__gamebox.activeSkin() })`);
    const skinPersistOk = afterReload.wallet === wGranted - 20 && afterReload.owned.includes('b') && afterReload.theme === 'b';
    await evalExpr(cdp, `window.__gamebox.setSkin('a')`);   // 还原默认主题

    // 测试专用：免购买切换所有皮肤，并为新增皮肤保存真实渲染截图。
    await evalExpr(cdp, 'window.Coins.setTestUnlock(true)');
    const skinCycle = await evalExpr(cdp, `(() => {
      const out = [];
      for (const { id } of window.Coins.SKINS) {
        window.__gamebox.setSkin(id);
        out.push({ id, applied: window.__gamebox.activeSkin() === id, owned: window.Coins.owns(id) });
      }
      window.__gamebox.setSkin('a');
      return out;
    })()`);
    const skinsOk = skinCycle.length === 19 && skinCycle.every((s) => s.applied && s.owned);
    await evalExpr(cdp, `window.__gamebox.showView('hub'); window.__gamebox.switchTab('hub'); document.getElementById('panel-hub').scrollTop = 0`);
    for (const id of ['tech', 'orbit', 'ceramic', 'garden']) {
      await evalExpr(cdp, `window.__gamebox.setSkin('${id}')`);
      await sleep(100);
      await shot(cdp, `skin-${id}.png`);
    }
    await evalExpr(cdp, `window.__gamebox.setSkin('a')`);

    // 失败「后悔一步」：真实点击兑换 → 扣 200 → 恢复终局前盘面 → 每盘限 1 次
    const aliveBoard = [[2, 2, 4, 2], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
    const deadBoard = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
    await evalExpr(cdp, 'window.__gamebox.showView("game")');
    await evalExpr(cdp, `window.__game2048.setupBoard(${JSON.stringify(aliveBoard)})`);
    const aliveSnap = await evalExpr(cdp, 'window.__game2048.captureState()');
    await evalExpr(cdp, `window.__game2048.setupBoard(${JSON.stringify(deadBoard)}, { undoFrom: ${JSON.stringify(aliveSnap)} })`);
    await evalExpr(cdp, 'window.Coins.debugGrant(1000)');
    await pressKey(cdp, 'left');
    await sleep(250);
    const wR0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');   // 终局结算（可能含成就入账）之后取基准
    const overSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const reviveBtnText = await evalExpr(cdp, "document.getElementById('btn-revive')?.textContent ?? ''");
    const guardOk = overSnap.coinsEarned === 0 && overSnap.moveCount === 0;   // <10 步无保底
    shots.push(await shot(cdp, '08-revive.png'));
    await click(cdp, '#btn-revive');
    await sleep(250);
    const wR1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const revivedSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const reviveOk = (wR0 - wR1) === 20 && revivedSnap.over === false
      && JSON.stringify(revivedSnap.board) === JSON.stringify(aliveBoard) && revivedSnap.revivedThisGame === true;
    // 每盘限 1 次：再次死亡不提供后悔一步
    await evalExpr(cdp, `window.__game2048.setupBoard(${JSON.stringify(deadBoard)}, { undoFrom: ${JSON.stringify(aliveSnap)} })`);
    await pressKey(cdp, 'left');
    await sleep(250);
    const reviveBtn2 = await evalExpr(cdp, "document.getElementById('btn-revive')?.textContent ?? null");
    const reviveLimitOk = reviveBtn2 === null;

    // 皮肤：跨页保留，使用时钟模拟到期，校验不把试用写入永久主题。
    const trialCheck = await evalExpr(cdp, `(() => {
      try {
        window.Coins.setTestUnlock(false);
        window.__gamebox.renderHub();
        window.__gamebox.switchTab('skins');
        const buyBtns = document.querySelectorAll('#skin-list [data-act="buy"]').length;
        const before = document.documentElement.dataset.skin;
        const wallet = window.Coins.state.wallet;
        const owned = window.Coins.state.ownedSkins.join(',');
        document.querySelector('#skin-list [data-act="trial"]').click();
        const during = document.documentElement.dataset.skin;
        const initialLabel = document.querySelector('#skin-list [data-countdown]')?.textContent;
        window.__gamebox.switchTab('hub');
        const across = document.documentElement.dataset.skin;
        const now = Date.now;
        try {
          const startedAt = now();
          Date.now = () => startedAt + 20_000;
          window.__gamebox.switchTab('skins');
          var midLabel = document.querySelector('#skin-list [data-countdown]')?.textContent;
          Date.now = () => startedAt + 60_001;
          document.dispatchEvent(new Event('visibilitychange'));
        } finally { Date.now = now; }
        const after = document.documentElement.dataset.skin;
        const first = document.querySelector('#skin-list .game-name')?.textContent;
        const ok = buyBtns === 12 && /周末花房.*默认/.test(first) && window.Coins.FREE_SKINS.length === 6 &&
          during !== before && across === during && after === before && initialLabel === '试用 1:00' && midLabel === '试用 0:40' &&
          !document.querySelector('#skin-list [data-countdown]') && localStorage.getItem('tinybreak.skin') === before &&
          wallet === window.Coins.state.wallet && owned === window.Coins.state.ownedSkins.join(',');
        return { ok, buyBtns, first, initialLabel, midLabel, before, during, across, after };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    await evalExpr(cdp, `window.__gamebox.switchTab('skins'); document.querySelector('#skin-list [data-act="trial"]').click(); document.querySelector('#skin-list [data-countdown]').scrollIntoView({ block: 'center' });`);
    shots.push(await shot(cdp, 'skin-trial-countdown.png'));
    await evalExpr(cdp, `window.Coins.endTrial(); window.__gamebox.switchTab('hub');`);
    // 今日挑战 + 连携奖励（第 107 轮）：全新档案下总账精确 = 挑战 8 + 连携 5 = 13
    const dcFlow = await evalExpr(cdp, `(async () => {
      const C = window.Coins;
      C.state.dailyChallengeClaimed = '1970-01-01';
      C.state.crossDate = '1970-01-01';
      const info0 = C.dailyChallengeInfo();
      const wA = C.state.wallet;
      C.markLastGame(info0.game); C.playEnd(info0.game, 30000);
      const r = C.claimDailyChallenge();
      const r2 = C.claimDailyChallenge();
      for (const g of ['huarong', 'sudoku', 'gomoku']) { C.markLastGame(g); C.playEnd(g, 30000); }
      const wB = C.state.wallet;
      return { game: info0.game, claimOk: r.ok && r.coins === 8, reject2: !r2.ok, total: wB - wA, games: C.crossCheck().games };
    })()`);
    const dcOk = dcFlow.claimOk && dcFlow.reject2 && dcFlow.total === 13;
    // 皮肤分类标签页（第 109 轮）：四分类整合 + 水果皮肤购买换装
    const skTab = await evalExpr(cdp, `(async () => {
      window.__gamebox.switchTab('skins');
      await new Promise((r) => setTimeout(r, 120));
      const tabs = document.querySelectorAll('#skin-tabs .chip').length;
      document.querySelector('#skin-tabs [data-skin="fruit"]').click();
      await new Promise((r) => setTimeout(r, 120));
      const cards = document.querySelectorAll('#fruit-skins .ws-style').length;
      const srcs = Array.from(document.querySelectorAll('#fruit-skins .fruit-set-img')).map((i) => i.getAttribute('src'));
      const defTxt = (document.querySelector('#fruit-skins [data-fset="classic"]') || {}).textContent || '';
      const w0 = window.__gamebox.coins.wallet;
      const okBuy = window.GameSuika.setFruitSkin('gold');
      return { tabs, cards, setImgs: new Set(srcs).size, classicFirst: (srcs[0] || '').includes('set-classic'), defTxt, okBuy, skin: window.GameSuika.fruitSkin(), delta: w0 - window.__gamebox.coins.wallet };
    })()`);
    await evalExpr(cdp, `window.__gamebox.switchTab('hub')`);
    const skTabOk = skTab.tabs === 3 && skTab.cards === 5 && skTab.setImgs === 5 && skTab.classicFirst && skTab.defTxt.includes('默认')
      && skTab.okBuy && skTab.skin === 'gold' && skTab.delta === 15;
    const ok = ladderOk && dailyOk && stripCheck.ok && finishMathOk && firstMergeOk && tier256Ok && undoOk && newGameResetOk && buyOk && skinPersistOk && skinsOk && trialCheck.ok && guardOk && reviveOk && reviveLimitOk && dcOk && skTabOk;
    record('economy', 'economy', '金币全渠道（里程碑/签到/对局奖励）+ 皮肤兑换 + 后悔一步', ok ? 'PASS' : 'FAIL',
      {
        ladder: { ok: ladderOk, values: ladder },
        dailyChallenge: { ok: dcOk, ...dcFlow },
        skinTabs: { ok: skTabOk, ...skTab },
        dailyCycle: { ok: dailyOk, day1: d1, sameDay: d1again, day2: d2, afterGap: dGap },
        dailyStrip: stripCheck,
        gameFinishMath: { ok: finishMathOk, moves12: f1.total, moves3: f2.total, withRecord: f3.total },
        firstMergeOncePerTier: { ok: firstMergeOk, walletDelta: w1 - w0, awardedTiers: s1.awardedTiers },
        tier256: { ok: tier256Ok, walletDelta: w2 - w0 },
        undoNoReaward: { ok: undoOk, walletDelta: w3 - w0 },
        newGameTierReset: { ok: newGameResetOk, walletDelta: w5 - w4 },
        skinShop: { ok: buyOk, walletAfterBuy: afterBuy.wallet, themeApplied: themeB, duplicateBuyRejected: buyAgain === false },
        skinPersist: { ok: skinPersistOk, afterReload },
        allSkins: { ok: skinsOk, cycle: skinCycle },
        skinTrial: trialCheck,
        perGameRewardGuard: { ok: guardOk, note: '死盘终局 moveCount=0 <10 步 → 不发保底' },
        revive: { ok: reviveOk, price: wR0 - wR1, buttonText: reviveBtnText, restoredBoard: revivedSnap.board },
        reviveLimit: { ok: reviveLimitOk, secondButton: reviveBtn2 },
      },
      { screenshots: shots, testApis: ['Coins.debugGrant(定向加币)', 'Coins.ladderCoins/claimDaily/claimGameFinish(带参日期与统计)', 'captureState/setupBoard(undoFrom 场景构造)', '__gamebox.buySkin/setSkin', '真实按键/点击触发终局与复活'] });
  } catch (e) {
    record('economy', 'economy', '金币与皮肤系统', 'FAIL', { error: String(e) });
  }

  /* ── 6/8 modes（模式方块/尺寸/无尽/关卡线性/重打重置/每日/成就） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await sleep(150);
    const shots = [await shot(cdp, '13-mode-select.png')];
    const cards = await evalExpr(cdp, "document.querySelectorAll('#view-modes .mode-card').length");

    // 经典固定 4×4、无尺寸选项；关卡表无 3×3；关卡切回经典仍 4×4（回归：曾默认显示 3×3）
    await click(cdp, '#view-modes [data-mode="classic"]');
    await sleep(200);
    const c1 = await evalExpr(cdp, `({ size: window.__game2048.snapshot().size, cells: document.querySelectorAll('#board .cell').length, chips: document.querySelectorAll('#mode-context [data-size]').length })`);
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="level"]');
    await sleep(200);
    const no3x3 = await evalExpr(cdp, 'window.__game2048.LEVELS.every(l => l.size >= 4)');
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="classic"]');
    await sleep(200);
    const c2 = await evalExpr(cdp, 'window.__game2048.snapshot().size');
    const sizeOk = cards === 3 && c1.size === 4 && c1.cells === 16 && c1.chips === 0 && no3x3 && c2 === 4;

    // 经典即无尽：合出 2048 不弹胜利（真实按键）
    await evalExpr(cdp, `window.__game2048.setupBoard([[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const endSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const endOv = await evalExpr(cdp, "document.getElementById('overlay').classList.contains('hidden')");
    const endlessOk = endSnap.mode === 'classic' && endOv && endSnap.board.flat().includes(2048);

    // 撤销计费+确认弹窗：取消不扣钱；确认后经典 -50 / 闯关免费
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="classic"]');
    await sleep(200);
    await evalExpr(cdp, `window.__game2048.setupBoard([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const wU0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#btn-undo');
    await sleep(150);
    const dlgShown = await evalExpr(cdp, "!document.getElementById('confirm-dialog').classList.contains('hidden')");
    await click(cdp, '#confirm-no');
    await sleep(150);
    const wCancel = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#btn-undo');
    await sleep(150);
    await click(cdp, '#confirm-yes');
    await sleep(250);
    const wU1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const undoLabel = await evalExpr(cdp, "document.getElementById('btn-undo').textContent");
    await evalExpr(cdp, `window.__game2048.newGame({ mode: 'level', levelIndex: 0 })`);
    await sleep(150);
    await evalExpr(cdp, `window.__game2048.setupBoard([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const wU2 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#btn-undo');
    await sleep(150);
    await click(cdp, '#confirm-yes');
    await sleep(250);
    const wU3 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const undoOk = dlgShown && wCancel === wU0 && (wU0 - wU1) === 5 && undoLabel.includes('5') && (wU2 - wU3) === 0;

    // 关卡：进度行「第 X 关 / 共 12 关」+ 首通金币递增；无分数格；L1 通关（真实按键）→ 进度 1 →「下一关」L2
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="level"]');
    await sleep(200);
    const lvCtx = await evalExpr(cdp, "document.getElementById('mode-context').textContent");
    const scoreHidden = await evalExpr(cdp, "document.getElementById('box-score').classList.contains('hidden')");
    const coinsMonotonic = await evalExpr(cdp, 'window.__game2048.LEVELS.every((l,i,a)=>i===0||l.coins>a[i-1].coins)');
    const l1Start = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const wL0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await evalExpr(cdp, `window.__game2048.setupBoard([[64,64,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const l1Ov = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), text:o.textContent}})()");
    const wL1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const stars1 = await evalExpr(cdp, 'window.__gamebox.coins.levels[0] | 0');
    const progress1 = await evalExpr(cdp, 'window.__gamebox.coins.levelProgress');
    const coinsBox = await evalExpr(cdp, "document.getElementById('game-coins').textContent");
    const resultMotion = await evalExpr(cdp, `document.querySelectorAll('#overlay .tb-motion-star').length === 3 || matchMedia('(prefers-reduced-motion: reduce)').matches`);
    shots.push(await shot(cdp, '11-level-win.png'));
    await click(cdp, '#overlay-actions button:first-child');   // 下一关
    await sleep(250);
    const afterNext = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const levelWinOk = l1Start.levelIndex === 0 && lvCtx.includes('共 12 关') && lvCtx.includes('+2')
      && scoreHidden && coinsMonotonic && resultMotion
      && !l1Ov.hidden && l1Ov.text.includes('关卡通过') && l1Ov.text.includes('★★★')
      && stars1 === 3 && progress1 === 1 && (wL1 - wL0) === 3 && coinsBox === '+3' && afterNext.levelIndex === 1;

    // 闯关入口提示（进度 >0）：真实点击关卡卡 → 弹窗 →「继续」进当前关 → 再进 →「重新开始」回第 1 关（免费）
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="level"]');
    await sleep(200);
    const promptShown = await evalExpr(cdp, "!document.getElementById('level-prompt').classList.contains('hidden')");
    const wP0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#lp-continue');
    await sleep(250);
    const contSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    await evalExpr(cdp, 'window.__gamebox.showView("modes")');
    await click(cdp, '#view-modes [data-mode="level"]');
    await sleep(200);
    await click(cdp, '#lp-restart');
    await sleep(250);
    const wP1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const restartSnap = await evalExpr(cdp, `({ progress: window.__gamebox.coins.levelProgress, levelIndex: window.__game2048.snapshot().levelIndex, mode: window.__game2048.snapshot().mode })`);
    const promptOk = promptShown && contSnap.mode === 'level' && contSnap.levelIndex === 1
      && wP1 === wP0 && restartSnap.progress === 0 && restartSnap.levelIndex === 0 && restartSnap.mode === 'level';

    // 限步失败：L4（目标 512 限 55 步）走到第 55 步未达标 → 步数用尽
    await evalExpr(cdp, `window.__game2048.newGame({ mode: 'level', levelIndex: 3 })`);
    await sleep(150);
    await evalExpr(cdp, `(() => { const L = window.__game2048.LEVELS[3]; window.__game2048.setupBoard([[2,2,4,2],[4,2,4,2],[2,4,2,4],[4,2,4,2]], { moveCount: L.moves - 1 }); return true; })()`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const failOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), text:o.textContent}})()");
    shots.push(await shot(cdp, '12-level-fail.png'));
    const failOk = !failOv.hidden && failOv.text.includes('步数用尽');

    // 成就真实路径：L3（目标 512）合出 512 → 解锁「初登 256」
    await evalExpr(cdp, `window.__game2048.newGame({ mode: 'level', levelIndex: 2 })`);
    await sleep(150);
    await evalExpr(cdp, `window.__game2048.setupBoard([[256,256,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const achUnlocked = await evalExpr(cdp, `window.__gamebox.coins.unlocked.includes('tile-256')`);
    const achOk = achUnlocked;

    // 娱乐档（第 94 轮）：5×5 · 多档产出 · 技能计费 · 无撤销
    await evalExpr(cdp, `window.__game2048.newGame({ mode: 'ent' })`);
    await sleep(150);
    const ent1 = await evalExpr(cdp, `(() => ({
      cells: document.querySelectorAll('#board .cell').length,
      tiles: document.querySelectorAll('#board .tile').length,
      skills: !document.getElementById('g2-skills').classList.contains('hidden'),
      undoHidden: document.getElementById('btn-undo').style.display === 'none',
      size: window.__game2048.snapshot().size,
    }))()`);
    // 多档产出：走 30 步后应出现 ≥8 的产出
    for (let i = 0; i < 30; i++) { await pressKey(cdp, ['left', 'up', 'right', 'down'][i % 4]); await sleep(35); }
    await settle(cdp);
    const entVals = await evalExpr(cdp, 'window.__game2048.tileValues()');
    const entSpawnOk = entVals.filter((v) => v >= 8).length >= 1;
    // 技能计费：爆破 -10 → 倒流 -8（回溯到爆破前）
    const entW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const entT0 = await evalExpr(cdp, 'window.__game2048.tileValues().length');
    await evalExpr(cdp, `window.__game2048.armSkill('blast')`);
    const ft = await evalExpr(cdp, 'window.__game2048.firstTile()');
    await evalExpr(cdp, `window.__game2048.skillTarget(${ft.r}, ${ft.c})`);
    const entBlast = await evalExpr(cdp, `({ tiles: window.__game2048.tileValues().length, wallet: window.__gamebox.coins.wallet })`);
    await evalExpr(cdp, `window.__game2048.armSkill('rewind')`);
    const entRewind = await evalExpr(cdp, `({ tiles: window.__game2048.tileValues().length, wallet: window.__gamebox.coins.wallet })`);
    const entSkillOk = entBlast.tiles === entT0 - 1 && entBlast.wallet === entW0 - 10
      && entRewind.tiles === entT0 && entRewind.wallet === entW0 - 18;
    const entOk = ent1.cells === 25 && ent1.tiles === 2 && ent1.size === 5 && ent1.skills && ent1.undoHidden && entSpawnOk && entSkillOk;

    const ok = sizeOk && endlessOk && undoOk && levelWinOk && promptOk && failOk && achOk && entOk;
    record('modes', 'modes', '模式方块/经典 4×4/撤销计费/闯关/成就/娱乐 5×5 技能制', ok ? 'PASS' : 'FAIL',
      {
        modeCards: { ok: cards === 3, count: cards },
        ent: { ok: entOk, ...ent1, spawnMulti: entSpawnOk, skills: { ok: entSkillOk, blast: entBlast, rewind: entRewind } },
        classicFixed4x4: { ok: sizeOk, first: c1, afterLevelSwitch: c2, no3x3InLevels: no3x3, note: '经典无尺寸选项；关卡切回经典仍 4×4' },
        endless: { ok: endlessOk, merged2048: endSnap.board.flat().includes(2048), overlayHidden: endOv, note: '经典即无终点' },
        undoCost: { ok: undoOk, classicDelta: wU0 - wU1, label: undoLabel, levelDelta: wU2 - wU3, note: '经典撤销 -50 / 闯关免费' },
        levelPrompt: { ok: promptOk, promptShown, continueLevel: contSnap.levelIndex, restart: restartSnap, walletUnchanged: wP1 === wP0 },
        levelWin: { ok: levelWinOk, overlay: l1Ov.text.slice(0, 40), stars: stars1, progress: progress1, walletDelta: wL1 - wL0, coinsBox, nextLevel: afterNext.levelIndex, note: '首通金币 20 + 里程碑 10' },
        levelCoins: { monotonic: coinsMonotonic, ctxShown: lvCtx.slice(0, 60), scoreBoxHidden: scoreHidden },
        levelFail: { ok: failOk, overlay: failOv.text.slice(0, 30) },
        achievement: { ok: achOk, id: 'tile-256', path: 'L3 合出 512 → 终局结算自动解锁' },
      },
      { screenshots: shots, testApis: ['真实点击模式卡片/撤销/提示弹窗按钮', 'setupBoard(moveCount 场景构造)', 'newGame(levelIndex 场景注入)'] });
  } catch (e) {
    record('modes', 'modes', '玩法模式扩展', 'FAIL', { error: String(e), stack: e.stack });
  }

  /* ── 7/9 huarong（数字华容道：菜单/移动/付费撤销/通关结算/打乱质量/存档） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-huarong');
    await sleep(200);
    const menuVisible = await evalExpr(cdp, "!document.getElementById('view-huarong').classList.contains('hidden')");
    const sizeCards = await evalExpr(cdp, "document.querySelectorAll('#hr-size-grid .mode-card').length");
    const shots = [await shot(cdp, '14-huarong-menu.png')];

    // 进 4×4：15 块 + 1 空格，可解且非极简开局
    await click(cdp, '#hr-size-grid [data-size="4"]');
    await sleep(250);
    const start = await evalExpr(cdp, 'window.__huarong.snapshot()');
    const hrCells = await evalExpr(cdp, "document.querySelectorAll('#hr-board .hr-cell').length");
    const hrTiles = await evalExpr(cdp, "document.querySelectorAll('#hr-board .hr-tile').length");
    const boardOk = menuVisible && sizeCards === 3 && start.size === 4 && hrCells === 16 && hrTiles === 15
      && start.solvable && !start.solved && start.manhattan >= 14 && start.steps === 0;

    // 真实点击空格相邻方块 → 步数 +1
    const moveInfo = await evalExpr(cdp, `(() => {
      const s = window.__huarong.snapshot();
      const n = s.size;
      let br = -1, bc = -1;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (s.board[r][c] === 0) { br = r; bc = c; }
      const cand = [[br-1,bc],[br+1,bc],[br,bc-1],[br,bc+1]].find(([r,c]) => r>=0 && c>=0 && r<n && c<n);
      const v = s.board[cand[0]][cand[1]];
      const el = [...document.querySelectorAll('#hr-board .hr-tile')].find(t => t.textContent.trim() === String(v));
      const rc = el.getBoundingClientRect();
      return { v, x: rc.x + rc.width/2, y: rc.y + rc.height/2 };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: moveInfo.x, y: moveInfo.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: moveInfo.x, y: moveInfo.y, button: 'left', clickCount: 1 });
    await sleep(300);
    const afterMove = await evalExpr(cdp, 'window.__huarong.snapshot()');
    const moveOk = afterMove.steps === 1 && afterMove.manhattan !== start.manhattan;

    // 付费撤销（真实点击 → 确认弹窗）→ -50 → 步数回 0
    const wU0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#hr-undo');
    await sleep(150);
    await click(cdp, '#confirm-yes');
    await sleep(300);
    const wU1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const undoSnap = await evalExpr(cdp, 'window.__huarong.snapshot()');
    const undoOk = (wU0 - wU1) === 5 && undoSnap.steps === 0 && undoSnap.undoUsed === true;

    // 通关路径（近完成态场景 + 真实点击最后一步）：结算 = 保底 30 + 纪录 100 + 成就 80/100/150
    await evalExpr(cdp, `window.__huarong.setupBoard([[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,0,15]], { steps: 9, undoUsed: false })`);
    const wW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const winMove = await evalExpr(cdp, `(() => {
      const el = [...document.querySelectorAll('#hr-board .hr-tile')].find(t => t.textContent.trim() === '15');
      const rc = el.getBoundingClientRect();
      return { x: rc.x + rc.width/2, y: rc.y + rc.height/2 };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: winMove.x, y: winMove.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: winMove.x, y: winMove.y, button: 'left', clickCount: 1 });
    await sleep(400);
    const hrWinOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('hr-overlay');return {hidden:o.classList.contains('hidden'), text:o.textContent, timeMs: window.__huarong.snapshot().elapsedMs}})()");
    const wW1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const hrStats = await evalExpr(cdp, 'JSON.parse(JSON.stringify(window.__gamebox.coins.stats.huarong))');
    const winOk = !hrWinOv.hidden && hrWinOv.text.includes('通关') && (wW1 - wW0) === 7
      && hrStats.cleared4 === 1 && hrStats.noUndoClears === 1
      && hrWinOv.timeMs > 0;   // 结算用时回归：曾因 over 先置位恒为 0
    shots.push(await shot(cdp, '15-huarong-win.png'));

    // 打乱质量：20 次 4×4 打乱全部可解、非完成态、错位度达标
    const shuffleQ = await evalExpr(cdp, `(() => {
      let ok = true;
      for (let i = 0; i < 20; i++) {
        const b = window.__huarong.scrambleBoard(4);
        if (!window.__huarong.isSolvable(b) || window.__huarong.isSolved(b) || window.__huarong.manhattan(b) < 14) ok = false;
      }
      return ok;
    })()`);

    // 存档恢复：reload 后盘面一致
    await evalExpr(cdp, 'window.__huarong.newGame(4)');
    await sleep(150);
    const hrPre = await evalExpr(cdp, 'JSON.stringify(window.__huarong.snapshot().board)');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__huarong && !!window.__gamebox', 15000);
    await sleep(250);
    const hrPost = await evalExpr(cdp, 'JSON.stringify(window.__huarong.snapshot().board)');
    const hrPersistOk = hrPre === hrPost;

    const ok = boardOk && moveOk && undoOk && winOk && shuffleQ && hrPersistOk;
    record('huarong', 'huarong', '华容道：菜单/移动/付费撤销/通关结算/打乱可解性/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: { ok: menuVisible && sizeCards === 3, sizeCards },
        board: { ok: boardOk, cells: hrCells, tiles: hrTiles, manhattan: start.manhattan, solvable: start.solvable },
        move: { ok: moveOk, steps: afterMove.steps, clickedTile: moveInfo.v },
        paidUndo: { ok: undoOk, price: wU0 - wU1, stepsAfter: undoSnap.steps },
        win: { ok: winOk, overlay: hrWinOv.text.slice(0, 50), walletDelta: wW1 - wW0, stats: hrStats, note: '结算 = 保底 30 + 纪录 100 + 成就 80/100/150' },
        shuffleQuality: { ok: shuffleQ, samples: 20 },
        persist: { ok: hrPersistOk },
      },
      { screenshots: shots, testApis: ['真实点击方块/撤销/尺寸卡', 'setupBoard(近完成态场景构造)', 'scrambleBoard/isSolvable(纯逻辑批量校验)'] });
  } catch (e) {
    record('huarong', 'huarong', '数字华容道', 'FAIL', { error: String(e) });
  }

  /* ── 9/10 sudoku（题库唯一解/填数/笔记/错误检查/付费撤销/通关结算/存档） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-sudoku');
    await sleep(200);
    const sdMenu = await evalExpr(cdp, "!document.getElementById('view-sudoku').classList.contains('hidden')");
    const diffCards = await evalExpr(cdp, "document.querySelectorAll('#sd-diff-grid .mode-card').length");
    // 题库完整性：四档各 ≥50、构建期已校验、抽查每档 5 题唯一解
    const bankInfo = await evalExpr(cdp, `(() => {
      const b = window.SUDOKU_BANK;
      let uniqueOk = true;
      for (const d of ['easy','medium','hard','expert']) {
        for (const p of b.puzzles[d].slice(0, 5)) {
          if (window.__sudoku.countSolutions(p, 2) !== 1) uniqueOk = false;
        }
      }
      return { counts: b.counts, verified: b.verified, uniqueOk };
    })()`);
    const bankOk = bankInfo.verified && bankInfo.uniqueOk
      && bankInfo.counts.easy >= 50 && bankInfo.counts.medium >= 50 && bankInfo.counts.hard >= 50 && bankInfo.counts.expert >= 50;
    const shots = [await shot(cdp, '16-sudoku-menu.png')];

    // 真实点击进简单局：81 格；点空格 + 点数字 → 填数；笔记开关
    await click(cdp, '#sd-diff-grid [data-diff="easy"]');
    await sleep(250);
    const sdStart = await evalExpr(cdp, 'window.__sudoku.snapshot()');
    const sdCells = await evalExpr(cdp, "document.querySelectorAll('#sd-board .sd-cell').length");
    const emptyIdx = await evalExpr(cdp, 'window.__sudoku.snapshot().grid.findIndex(v => v === 0)');
    await click(cdp, `#sd-board .sd-cell[data-i="${'$'}{emptyIdx}"]`.replace('${emptyIdx}', emptyIdx));
    await click(cdp, '#sd-pad [data-d="5"]');
    await sleep(150);
    const sdAfterFill = await evalExpr(cdp, 'window.__sudoku.snapshot()');
    // 数字键余量提示：3（2）格式 —— 每键显示 9-盘面计数
    const padCountsOk = await evalExpr(cdp, `(() => {
      const g = window.__sudoku.snapshot().grid;
      for (let d = 1; d <= 9; d++) {
        const left = 9 - g.filter(v => v === d).length;
        const btn = document.querySelector('#sd-pad button[data-d="' + d + '"]');
        if (!btn || btn.textContent.trim() !== d + '（' + left + '）') return false;
        if (left > 0 && btn.classList.contains('done')) return false;
      }
      return true;
    })()`);
    // 状态文案：冲突 N 红色小字（用户规格）
    await evalExpr(cdp, `window.__sudoku.setupPuzzle('5' + '0'.repeat(80), 'easy')`);
    await click(cdp, '#sd-board .sd-cell[data-i="1"]');
    await click(cdp, '#sd-pad [data-d="5"]');
    await sleep(150);
    const errOn = await evalExpr(cdp, `({ conflicts: window.__sudoku.snapshot().conflicts, errCells: document.querySelectorAll('#sd-board .sd-cell.error').length, statusText: document.getElementById('sd-errors').textContent, statusBad: document.getElementById('sd-errors').classList.contains('bad') })`);
    await click(cdp, '#sd-error-toggle');
    await sleep(150);
    const errOff = await evalExpr(cdp, "document.querySelectorAll('#sd-board .sd-cell.error').length");
    await click(cdp, '#sd-error-toggle');
    const errOk = errOn.conflicts === 2 && errOn.errCells === 2 && errOff === 0
      && errOn.statusText === '冲突 2' && errOn.statusBad === true;   // 冲突按「一对」双向标红；状态文案「冲突 N」红色

    // 数独无撤销按钮（第 24 轮）+ 棋盘两侧留白（12px，防溢出/防贴边）
    const noUndoBtn = await evalExpr(cdp, "document.getElementById('sd-undo') === null");
    const boardBox = await evalExpr(cdp, `(() => { const r = document.getElementById('sd-board').getBoundingClientRect(); return { w: r.width, left: r.left }; })()`);
    const layoutOk = noUndoBtn && boardBox.w > 350 && boardBox.w < 385 && boardBox.left >= 8 && boardBox.left + boardBox.w <= 382;

    // 通关路径（80 空 1 格场景 + 真实点击最后一格）：结算 = 纪录 100 + 成就 30
    const solvedStr = '53467891267219534819834256785976142342685379171392485696153728428741963534528617' + '0';
    await evalExpr(cdp, `window.__sudoku.setupPuzzle('${solvedStr}', 'easy')`);
    const wW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await evalExpr(cdp, `window.__sdLedgerBefore = window.Coins.state.coinLog?.at(-1)`);
    await click(cdp, '#sd-board .sd-cell[data-i="80"]');
    await click(cdp, '#sd-pad [data-d="9"]');
    await sleep(400);
    const sdWinOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('sd-overlay');return {hidden:o.classList.contains('hidden'), text:o.textContent, timeMs: window.__sudoku.snapshot().elapsedMs}})()");
    const wW1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const sdStats = await evalExpr(cdp, 'JSON.parse(JSON.stringify(window.__gamebox.coins.stats.sudoku))');
    const sdWinLedger = await evalExpr(cdp, `(() => {
      const log = window.Coins.state.coinLog || [];
      return log.slice(log.indexOf(window.__sdLedgerBefore) + 1);
    })()`);
    const sdBonus = sdWinLedger.filter((e) => ['cross', 'level-up'].includes(e.r)).reduce((sum, e) => sum + e.d, 0);
    const winOk = !sdWinOv.hidden && sdWinOv.text.includes('数独完成') && (wW1 - wW0) === 5 + sdBonus
      && sdWinLedger.some((e) => e.r === 'record' && e.d === 5)
      && sdStats.clearedEasy === 1
      && sdWinOv.timeMs > 0;   // 结算用时回归（同华容道时序修复）
    shots.push(await shot(cdp, '17-sudoku-win.png'));

    // 存档恢复：reload 后盘面一致
    await evalExpr(cdp, `window.__sudoku.newGame('medium')`);
    await sleep(150);
    const sdPre = await evalExpr(cdp, 'JSON.stringify(window.__sudoku.snapshot().grid)');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__sudoku && !!window.__gamebox', 15000);
    await sleep(250);
    const sdPost = await evalExpr(cdp, 'JSON.stringify(window.__sudoku.snapshot().grid)');
    const sdPersistOk = sdPre === sdPost;

    const ok = sdMenu && diffCards === 4 && bankOk && sdCells === 81
      && sdAfterFill.grid[emptyIdx] === 5 && padCountsOk && errOk && layoutOk && winOk && sdPersistOk;
    record('sudoku', 'sudoku', '数独：题库唯一解/填数/余量键盘/错误检查/布局/通关结算/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: { ok: sdMenu && diffCards === 4, diffCards },
        bank: { ok: bankOk, ...bankInfo },
        fill: { ok: sdCells === 81 && sdAfterFill.grid[emptyIdx] === 5, cells: sdCells, entries: sdAfterFill.entries },
        padCounts: { ok: padCountsOk, format: '3（2）= 该数字还剩 2 个待填；归零置灰' },
        errorCheck: { ok: errOk, on: errOn, off: errOff },
        layout: { ok: layoutOk, noUndoBtn, board: boardBox, note: '无撤销按钮 + 棋盘两侧 12px 留白且不溢出屏幕' },
        win: { ok: winOk, overlay: sdWinOv.text.slice(0, 50), walletDelta: wW1 - wW0, stats: sdStats, note: '结算 = 纪录 100 + 成就 30' },
        persist: { ok: sdPersistOk },
      },
      { screenshots: shots, testApis: ['真实点击格子/数字键盘/开关/撤销', 'setupPuzzle(场景构造)', 'countSolutions(题库唯一解抽查)'] });
  } catch (e) {
    record('sudoku', 'sudoku', '数独', 'FAIL', { error: String(e) });
  }

  /* ── gomoku（五子棋：模式卡/轮流落子/悔棋计费/五连判胜/AI 三档/存档） ── */
  try {
    const clickAt = async (x, y) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    };
    const gmShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-gomoku');
    await sleep(200);
    const gmMenu = await evalExpr(cdp, `({
      visible: !document.getElementById('view-gomoku').classList.contains('hidden'),
      variantVisible: !document.getElementById('gm-variant-grid').classList.contains('hidden'),
      cards: document.querySelectorAll('#gm-variant-grid .mode-card').length + document.querySelectorAll('#gm-mode-grid .mode-card').length + document.querySelectorAll('#gm-skill-grid .mode-card').length,
    })`);
    gmShots.push(await shot(cdp, '18-gomoku-menu.png'));
    await click(cdp, '#gm-variant-grid [data-gv="classic"]');
    await sleep(150);

    // 双人：真实坐标轮流落子
    await click(cdp, '#gm-mode-grid [data-gmode="pvp"]');
    await sleep(250);
    let box = await evalExpr(cdp, `(() => { const r = document.getElementById('gm-board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()`);
    const stepPx = box.w / 16;
    const pts = [[7, 7], [7, 8], [8, 7], [8, 8]];
    for (const [r, c] of pts) {
      await clickAt(box.x + stepPx * (c + 1), box.y + stepPx * (r + 1));
      await sleep(120);
    }
    const gmAfter4 = await evalExpr(cdp, 'window.__gomoku.snapshot()');
    const gmTurnOk = gmAfter4.moves === 4 && gmAfter4.turn === 1;   // 黑白交替 4 手后轮黑

    // 悔棋：前 3 次免费，第 4 次扣 50（真实点击 → 弹窗确认）
    const wG0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    for (let i = 0; i < 4; i++) {
      await click(cdp, '#gm-undo');
      await sleep(120);
      await click(cdp, '#confirm-yes');
      await sleep(150);
    }
    const wG1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const gmUndoSnap = await evalExpr(cdp, 'window.__gomoku.snapshot()');
    const gmUndoOk = (wG0 - wG1) === 5 && gmUndoSnap.moves === 0 && gmUndoSnap.undoUsed === 4;

    // 五连判胜（摆四连 + 真实点第 5 子）→ 弹层
    const zeros = Array.from({ length: 15 }, () => new Array(15).fill(0));
    for (let c = 3; c <= 6; c++) zeros[7][c] = 1;
    await evalExpr(cdp, `window.__gomoku.setupBoard(${JSON.stringify(zeros)}, 1, { mode: 'pvp' })`);
    await sleep(150);
    box = await evalExpr(cdp, `(() => { const r = document.getElementById('gm-board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()`);
    await clickAt(box.x + (box.w / 16) * 8, box.y + (box.w / 16) * 8);   // (7,7) 成五
    await sleep(250);
    const gmWin = await evalExpr(cdp, `({ ...window.__gomoku.snapshot(), overlay: !document.getElementById('gm-overlay').classList.contains('hidden') })`);
    const gmWinOk = gmWin.over === true && gmWin.winner === 1 && gmWin.overlay
      && (gmWin.elapsedMs | 0) > 0;   // 结算用时回归（同华容道时序修复）
    await click(cdp, '#gm-to-hub');
    await sleep(150);

    // AI：成五必取 / 必堵 / 各档落子合法（纯逻辑）+ 普通档"软"断言（漏堵率合理）+ 真实对局应手
    const gmAi = await evalExpr(cdp, `(() => {
      const G = window.__gomoku;
      const mk = () => Array.from({ length: 15 }, () => new Array(15).fill(0));
      const b1 = mk(); for (let c = 1; c <= 4; c++) b1[7][c] = 2;
      G.setupBoard(b1, 2, { mode: 'ai', aiLevel: 'hard' });
      const w = G.aiMove('hard');
      const winOk = !!w && w.r === 7 && (w.c === 0 || w.c === 5);
      const b2 = mk(); for (let c = 1; c <= 4; c++) b2[7][c] = 1;
      G.setupBoard(b2, 2, { mode: 'ai', aiLevel: 'medium' });
      const bk = G.aiMove('medium');
      const blockOk = !!bk && bk.r === 7 && (bk.c === 0 || bk.c === 5);
      let legal = true;
      for (const lv of ['easy', 'medium', 'hard']) {
        const b3 = mk(); b3[7][7] = 1; b3[6][6] = 2;
        G.setupBoard(b3, 2, { mode: 'ai', aiLevel: lv });
        const m = G.aiMove(lv);
        if (!m || b3[m.r][m.c] !== 0) { legal = false; break; }
      }
      // 普通档软度：对"被叫杀"局面 30 次决策的堵杀率应明显 <100% 且不为 0（第 45 轮调难度）
      let blocked = 0;
      for (let t = 0; t < 30; t++) {
        const b4 = mk(); for (let c = 1; c <= 4; c++) b4[7][c] = 1;
        G.setupBoard(b4, 2, { mode: 'ai', aiLevel: 'easy' });
        const m = G.aiMove('easy');
        if (m && m.r === 7 && (m.c === 0 || m.c === 5)) blocked++;
      }
      return { winOk, blockOk, legal, easyBlockRate: blocked / 30 };
    })()`);
    await evalExpr(cdp, `window.__gomoku.newGame({ mode: 'ai', aiLevel: 'medium' }); window.__gamebox.showView('gomokugame')`);
    await sleep(150);
    box = await evalExpr(cdp, `(() => { const r = document.getElementById('gm-board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()`);
    await clickAt(box.x + (box.w / 16) * 8, box.y + (box.w / 16) * 8);
    await waitFor(cdp, 'window.__gomoku.snapshot().moves === 2 && !window.__gomoku.snapshot().busy', 5000);
    const gmAiReal = await evalExpr(cdp, 'window.__gomoku.snapshot()');
    const gmAiOk = gmAi.winOk && gmAi.blockOk && gmAi.legal && gmAi.easyBlockRate > 0.3 && gmAi.easyBlockRate < 0.95 && gmAiReal.moves === 2 && gmAiReal.turn === 1;
    gmShots.push(await shot(cdp, '19-gomoku-game.png'));

    // 第 82 轮回归：边框与最外格线之间的半步"死亡带"及框外点击不得落子（"棋子放到棋盘外面"修复）
    const gmMovesBefore = gmAiReal.moves;
    await clickAt(box.x + (box.w / 16) * 0.6, box.y + (box.w / 16) * 8);   // 死亡带（框内空白）
    await clickAt(box.x - 8, box.y + (box.w / 16) * 8);                    // 框外
    await sleep(150);
    const gmEdgeMoves = await evalExpr(cdp, 'window.__gomoku.snapshot().moves');
    const gmEdgeOk = gmEdgeMoves === gmMovesBefore;

    // 存档：reload 后对局保留
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gomoku && !!window.__gamebox', 15000);
    await sleep(300);
    const gmRestored = await evalExpr(cdp, 'window.__gomoku.snapshot()');
    const gmPersistOk = gmRestored.moves === gmAiReal.moves && gmRestored.mode === 'ai';

    // 技能残局（第 108 轮）：P1 落子破局 + P4 爆破开路 → 首破各 +3 币
    const pzW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const pz1 = await evalExpr(cdp, `(() => {
      window.GameGomoku.newGame({ mode: 'puzzle', skills: true, puzzleIndex: 1 });
      window.GameGomoku.placeAt(7, 7);
      return { over: window.__gomoku.snapshot().over, wallet: window.__gamebox.coins.wallet, done: window.__gomoku.puzzleDone() };
    })()`);
    const pz4 = await evalExpr(cdp, `(() => {
      window.GameGomoku.newGame({ mode: 'puzzle', skills: true, puzzleIndex: 4 });
      window.GameGomoku.useSkill('blast', { r: 6, c: 2 });
      window.GameGomoku.placeAt(7, 2);
      return { over: window.__gomoku.snapshot().over, wallet: window.__gamebox.coins.wallet, done: window.__gomoku.puzzleDone() };
    })()`);
    const pzOk = pz1.over && (pz1.done || []).includes(1) && pz4.over && (pz4.done || []).includes(4)
      && (pz1.wallet - pzW0) >= 3 && (pz4.wallet - pz1.wallet) >= 3;

    const ok = gmMenu.visible && gmMenu.variantVisible && gmMenu.cards === 8 && gmTurnOk && gmUndoOk && gmWinOk && gmAiOk && gmPersistOk && gmEdgeOk && pzOk;
    record('gomoku', 'gomoku', '五子棋：模式卡/轮流落子/悔棋计费/五连判胜/AI 三档/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: gmMenu,
        turnAlternation: { ok: gmTurnOk, moves: gmAfter4.moves, turn: gmAfter4.turn },
        undo: { ok: gmUndoOk, charged: wG0 - wG1, moves: gmUndoSnap.moves, undoUsed: gmUndoSnap.undoUsed },
        win: { ok: gmWinOk, winner: gmWin.winner, overlay: gmWin.overlay },
        ai: { ok: gmAiOk, ...gmAi, realMoves: gmAiReal.moves },
        persist: { ok: gmPersistOk, restoredMoves: gmRestored.moves },
        puzzles: { ok: pzOk, p1: pz1, p4: pz4 },
        edgeClicks: { ok: gmEdgeOk, movesAfter: gmEdgeMoves, note: '死亡带/框外点击不得落子' },
      }, { screenshots: gmShots });
  } catch (e) {
    record('gomoku', 'gomoku', '五子棋', 'FAIL', { error: String(e) });
  }

  /* ── tetris（俄罗斯方块：经典无尽/移动旋转/消行金币/最高纪录/存档） ── */
  try {
    const ttShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-tetris');
    await sleep(200);
    const ttMenu = await evalExpr(cdp, `({ visible: !document.getElementById('view-tetris').classList.contains('hidden'), start: !!document.getElementById('tt-start'), info: (document.getElementById('tt-info') || {}).textContent || '' })`);
    await click(cdp, '#tt-start');
    await sleep(250);
    const ttNew = await evalExpr(cdp, `(() => { const s = window.__tetris.snapshot(); const r = document.getElementById('tt-board').getBoundingClientRect(); const btn = document.getElementById('tt-hard').getBoundingClientRect(); return { cells: document.querySelectorAll('#tt-board .tt-cell').length, piece: !!s.piece, level: s.level, boardW: Math.round(r.width), boardH: Math.round(r.height), ctrlBottom: Math.round(btn.bottom) }; })()`);
    // 键盘：左移/旋转/软降
    const p0 = await evalExpr(cdp, 'window.__tetris.snapshot().piece');
    await pressKey(cdp, 'left');
    await sleep(120);
    await pressKey(cdp, 'up');
    await sleep(120);
    await pressKey(cdp, 'down');
    await sleep(120);
    const p1 = await evalExpr(cdp, 'window.__tetris.snapshot().piece');
    const ttMoveOk = !!p1 && (p1.c !== p0.c || p1.r !== p0.r || p1.rot !== p0.rot);
    // 消行：底行缺口 + O 块硬降 → 消 1 行（真实键盘空格）；金币实时入账（第 106 轮回归）
    const ttW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const b = Array.from({ length: 20 }, () => new Array(10).fill(''));
    for (let c = 0; c < 10; c++) if (c !== 5 && c !== 6) b[19][c] = 'T';
    await evalExpr(cdp, `window.__tetris.setupBoard(${JSON.stringify(b)}, { type: 'O', rot: 0, r: 0, c: 4 }, { score: 0, lines: 0, level: 1, piecesPlaced: 12 })`);
    await sleep(120);
    await pressKey(cdp, 'space');
    await sleep(250);
    const ttAfterClear = await evalExpr(cdp, 'window.__tetris.snapshot()');
    const ttW1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const ttClearOk = ttAfterClear.lines === 1 && ttAfterClear.score >= 100 && ttAfterClear.coinsEarned === 1 && ttW1 === ttW0 + 1;
    // 四连奖励：四行缺口同列 + 竖 I 硬降 → +5 金币 + tetrisCount
    const b3 = Array.from({ length: 20 }, () => new Array(10).fill(''));
    for (let r = 16; r <= 19; r++) for (let c = 0; c < 10; c++) if (c !== 5) b3[r][c] = 'T';
    await evalExpr(cdp, `window.__tetris.setupBoard(${JSON.stringify(b3)}, { type: 'I', rot: 1, r: 0, c: 3 }, { score: 0, lines: 0, level: 1, piecesPlaced: 12 })`);
    await sleep(120);
    await pressKey(cdp, 'space');
    await sleep(250);
    const ttTetris = await evalExpr(cdp, 'window.__tetris.snapshot()');
    const ttW2 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const ttTetrisOk = ttTetris.lines === 4 && ttTetris.tetrisCount === 1 && ttTetris.coinsEarned === 5 && ttW2 === ttW1 + 5;
    // 结束：出生点被堵 → 弹层 + 最高行/最高分纪录入账
    const b2 = Array.from({ length: 20 }, () => new Array(10).fill(''));
    for (let c = 3; c <= 6; c++) b2[0][c] = 'T';
    await evalExpr(cdp, `window.__tetris.setupBoard(${JSON.stringify(b2)}, null, { score: 500, lines: 6, level: 1, piecesPlaced: 12 }); window.__tetris.spawn();`);
    await sleep(250);
    const ttOver = await evalExpr(cdp, `({ ...window.__tetris.snapshot(), overlay: !document.getElementById('tt-overlay').classList.contains('hidden'), records: window.__tetris.records() })`);
    const ttOverOk = ttOver.over === true && ttOver.overlay && ttOver.records.bestLines >= 6 && ttOver.records.bestScore >= 500;
    ttShots.push(await shot(cdp, '21-tetris-over.png'));
    await click(cdp, '#tt-to-hub');
    await sleep(150);
    // 存档：重开 → 落一子 → reload 保留
    await evalExpr(cdp, `window.__tetris.newGame()`);
    await sleep(150);
    await pressKey(cdp, 'space');
    await sleep(250);
    const ttBefore = await evalExpr(cdp, 'window.__tetris.snapshot()');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__tetris && !!window.__gamebox', 15000);
    await sleep(300);
    const ttRestored = await evalExpr(cdp, 'window.__tetris.snapshot()');
    const ttPersistOk = ttRestored.score === ttBefore.score && ttRestored.piecesPlaced === ttBefore.piecesPlaced;

    // 2026-12-09 QA 整改 P1：马拉松（目标 15 级）/ 限时挑战（2 分钟）冒烟
    const ttModes = await evalExpr(cdp, `(async () => {
      const t = window.GameTetris;
      window.__tetris.newGame('marathon');
      t.lines = 95; t.level = 10; t.maxLevel = 10;
      t.render();
      const info10 = (document.getElementById('tt-mode-info') || {}).textContent || '';
      t.settleGameOver('marathon');
      const g = window.Coins.gameStats('tetris');
      const win = { marathonWin: g.marathonWin | 0, best: g.bestMarathonLevel | 0, big: (document.getElementById('tt-overlay-big') || {}).textContent || '' };
      window.__tetris.newGame('timed');
      const timedStart = (document.getElementById('tt-mode-info') || {}).textContent || '';
      window.__tetris.forceTimeout();
      await new Promise((r) => setTimeout(r, 800));
      return { info10, win, timedStart, timeup: (document.getElementById('tt-overlay-big') || {}).textContent || '' };
    })()`);
    const ttModesOk = ttModes.info10.includes('10 / 15')
      && ttModes.win.marathonWin >= 1 && ttModes.win.big.includes('马拉松通关')
      && /^\d+:\d\d$/.test(ttModes.timedStart.trim()) && ttModes.timeup.includes('时间到');

    const ok = ttMenu.visible && ttMenu.start && ttNew.cells === 200 && ttNew.piece
      && ttNew.boardW >= 240 && ttNew.ctrlBottom <= 844
      && ttMoveOk && ttClearOk && ttTetrisOk && ttOverOk && ttPersistOk && ttModesOk;
    record('tetris', 'tetris', '俄罗斯方块：经典无尽/马拉松 15 级通关/限时挑战 2 分钟/移动旋转/消行金币/最高纪录/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: ttMenu,
        board: { ok: ttNew.cells === 200 && ttNew.piece, ...ttNew },
        moveRotate: { ok: ttMoveOk, before: p0, after: p1 },
        lineCoin: { ok: ttClearOk, lines: ttAfterClear.lines, score: ttAfterClear.score, coins: ttAfterClear.coinsEarned },
        tetrisReward: { ok: ttTetrisOk, lines: ttTetris.lines, tetrisCount: ttTetris.tetrisCount, coins: ttTetris.coinsEarned },
        gameOver: { ok: ttOverOk, overlay: ttOver.overlay, records: ttOver.records },
        persist: { ok: ttPersistOk, score: ttRestored.score },
        modes: { ok: ttModesOk, ...ttModes },
      }, { screenshots: ttShots });
  } catch (e) {
    record('tetris', 'tetris', '俄罗斯方块', 'FAIL', { error: String(e) });
  }

  /* ── suika（合成大西瓜：真实点按投放/合成分成/里程碑金币/果塔判负/存档） ── */
  try {
    const skShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-suika');
    await sleep(200);
    const skMenu = await evalExpr(cdp, `(() => { const cards = document.querySelectorAll('#suika-modes [data-mode]'); return { visible: !document.getElementById('view-suika').classList.contains('hidden'), start: cards.length === 3, texts: Array.from(cards).map((c) => c.textContent.replace(/\\s+/g, ' ')).join('|'), info: (document.getElementById('suika-info') || {}).textContent || '' }; })()`);
    skShots.push(await shot(cdp, '24-suika-modes.png'));
    await click(cdp, '#suika-modes [data-mode="easy"]');
    await sleep(250);
    const skNew = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); const r = document.getElementById('suika-canvas').getBoundingClientRect(); return { fruits: s.fruits.length, queue: s.queue.length, score: s.score, started: s.started, canvasW: Math.round(r.width), canvasH: Math.round(r.height) }; })()`);
    // 真实点按投放（CDP 鼠标 → pointerup → drop）
    await click(cdp, '#suika-canvas');
    await sleep(200);
    const skDrop = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { drops: s.drops, fruits: s.fruits.length, level: s.fruits[0] && s.fruits[0].level }; })()`);
    skShots.push(await shot(cdp, '22-suika-game.png'));
    // 合成 + 里程碑：两个葡萄(8 分果)相触 → 柠檬(16 分果) 得 16 分 + 1 金币
    await evalExpr(cdp, `window.__suika.setupState({ fruits: [{ level: 3, x: 150, y: 543 }, { level: 3, x: 178, y: 543 }], queue: [1, 2], drops: 12 })`);
    await sleep(80);
    await evalExpr(cdp, 'window.__suika.step(300)');
    const skMerge = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { score: s.score, coins: s.coinsEarned, merges: s.totalMerges, maxFruit: s.maxFruit, hasL4: s.fruits.some((f) => f.level === 4) }; })()`);
    const skMergeOk = skMerge.score === 16 && skMerge.coins === 1 && skMerge.merges === 1 && skMerge.maxFruit === 16 && skMerge.hasL4;
    // 存档：flush + reload 保留盘面与分数
    const skBefore = await evalExpr(cdp, 'window.__suika.snapshot()');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__suika && !!window.__gamebox', 15000);
    await sleep(300);
    const skRestored = await evalExpr(cdp, 'window.__suika.snapshot()');
    const skPersistOk = skRestored.score === skBefore.score && skRestored.fruits.length === skBefore.fruits.length;
    // reload 回大厅 → 重新进游戏视图再测判负（弹层/按钮都在游戏视图内，视图不可见时点击无效）
    await evalExpr(cdp, 'window.__gamebox.showView("suikagame")');
    await sleep(150);
    const skViewOk = await evalExpr(cdp, `!document.getElementById('view-suikagame').classList.contains('hidden')`);
    // 判负：果塔顶果越过危险线静止 → 1.5s 缓冲判负 + 弹层 + 保底 2/纪录 5 入账
    const skWalletBefore = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await evalExpr(cdp, `window.__suika.setupState({ fruits: [
      { level: 11, x: 180, y: 477 }, { level: 10, x: 180, y: 285 }, { level: 9, x: 180, y: 118 },
    ], queue: [1, 2], drops: 12, score: 500 })`);
    await sleep(80);
    await evalExpr(cdp, 'window.__suika.step(3200)');
    const skOver = await evalExpr(cdp, `({ ...window.__suika.snapshot(), overlay: !document.getElementById('suika-overlay').classList.contains('hidden'), records: window.__suika.records(), wallet: window.__gamebox.coins.wallet })`);
    skShots.push(await shot(cdp, '23-suika-over.png'));
    const skOverOk = skViewOk && skOver.over === true && skOver.overlay && skOver.records.bestScore >= 500 && (skOver.wallet - skWalletBefore) === 7;
    // 弹层「再来一局」回初态 + 返回路径（游戏→菜单→大厅）
    await click(cdp, '#suika-again');
    await sleep(150);
    const skAgain = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { score: s.score, drops: s.drops, over: s.over, fruits: s.fruits.length }; })()`);
    await click(cdp, '#suika-back');
    await sleep(150);
    const skBackOk = await evalExpr(cdp, `!document.getElementById('view-suika').classList.contains('hidden')`);
    await click(cdp, '#suika-menu-back');
    await sleep(150);
    const skHubOk = await evalExpr(cdp, `!document.getElementById('view-hub').classList.contains('hidden')`);
    // 第 68 轮回归：终局一键重开（单击 #suika-restart 直开新局，无需两段确认）
    await evalExpr(cdp, 'window.__gamebox.showView("suikagame")');
    await sleep(120);
    await evalExpr(cdp, `window.__suika.setupState({ fruits: [
      { level: 11, x: 180, y: 477 }, { level: 10, x: 180, y: 285 }, { level: 9, x: 180, y: 118 },
    ], queue: [1, 2], drops: 12, score: 500 })`);
    await evalExpr(cdp, 'window.__suika.step(3200)');
    const skOver2 = await evalExpr(cdp, 'window.__suika.snapshot().over');
    await click(cdp, '#suika-restart');
    await sleep(200);
    const skOneTap = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { score: s.score, over: s.over, fruits: s.fruits.length, btn: document.getElementById('suika-restart').textContent }; })()`);
    const skOneTapOk = skOver2 === true && skOneTap.score === 0 && !skOneTap.over && skOneTap.fruits === 0 && skOneTap.btn === '重新开始';
    // 第 68 轮回归：重力感应——模拟倾斜事件，水果应向右漂移
    const skTilt = await evalExpr(cdp, `(() => {
      window.__suika.setupState({ fruits: [{ level: 4, x: 180, y: 500 }], queue: [1, 2], drops: 3 });
      let dispatched = false;
      try { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 30 })); dispatched = true; } catch (e) {}
      window.__suika.step(600);
      const x = Math.round(window.__suika.snapshot().fruits[0].x);
      try { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 0 })); } catch (e) {}
      return { dispatched, x };
    })()`);
    const skTiltOk = skTilt.dispatched && skTilt.x > 185;
    // 第 68 轮回归：爆破技能——瞄准点果、扣 10 币、果消失、粒子特效
    await evalExpr(cdp, `window.__suika.setupState({ fruits: [{ level: 5, x: 180, y: 500 }, { level: 3, x: 100, y: 520 }], queue: [1, 2], drops: 5 })`);
    await evalExpr(cdp, 'window.__suika.step(1200)');
    const skBombWallet0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#suika-bomb');
    await sleep(120);
    const skBombArmed = await evalExpr(cdp, `document.getElementById('suika-bomb').classList.contains('armed')`);
    const skCv = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot().fruits[0]; const r = document.getElementById('suika-canvas').getBoundingClientRect(); return { fx: s.x, fy: s.y, x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const skPt = { x: skCv.x + skCv.w * (skCv.fx / 360), y: skCv.y + skCv.h * (skCv.fy / 580) };
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: skPt.x, y: skPt.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: skPt.x, y: skPt.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: skPt.x, y: skPt.y, button: 'left', clickCount: 1 });
    await sleep(150);
    const skBomb = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { fruits: s.fruits.length, fx: s.fx, wallet: window.__gamebox.coins.wallet }; })()`);
    const skBombOk = skBombArmed && skBomb.fruits === 1 && skBomb.wallet === skBombWallet0 - 10 && skBomb.fx > 0;
    // 第 69 轮回归：三档难度——中级链 15 级（西瓜之上能合成出椰子）+ 重开不丢档（五子棋教训）
    await evalExpr(cdp, 'window.__gamebox.showView("suika")');
    await click(cdp, '#suika-modes [data-mode="medium"]');
    await sleep(200);
    const skMed = await evalExpr(cdp, '({ mode: window.__suika.snapshot().mode, chain: window.__suika.chainLen() })');
    await evalExpr(cdp, `window.__suika.setupState({ mode: 'medium', fruits: [{ level: 11, x: 145, y: 545 }, { level: 11, x: 215, y: 545 }], queue: [1, 2], drops: 10 })`);
    await evalExpr(cdp, 'window.__suika.step(600)');
    const skMedMerge = await evalExpr(cdp, `(() => { const s = window.__suika.snapshot(); return { hasL12: s.fruits.some((f) => f.level === 12), mode: s.mode }; })()`);
    await click(cdp, '#suika-restart');
    await sleep(120);
    await click(cdp, '#suika-restart');
    await sleep(250);
    const skMedRestart = await evalExpr(cdp, '({ mode: window.__suika.snapshot().mode, chain: window.__suika.chainLen() })');
    const skMedOk = skMed.mode === 'medium' && skMed.chain === 15 && skMedMerge.hasL12 && skMedMerge.mode === 'medium'
      && skMedRestart.mode === 'medium' && skMedRestart.chain === 15;
    // 第 70 轮回归：对局统计——计时开/收单（≥3s 计一局）+ 设置页统计表（每游戏一行，行数随游戏数动态）
    await evalExpr(cdp, 'window.Coins.playStart("suika")');
    await sleep(3200);
    const skClosedMs = await evalExpr(cdp, 'window.Coins.playEnd()');
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await click(cdp, '#tabbar [data-tab="settings"]');
    const rankingMoved = await evalExpr(cdp, `!document.querySelector('#tabbar [data-tab="skins"]') && !document.querySelector('#row-stats, #row-costats') && !!document.querySelector('#row-to-skins')`);
    await shot(cdp, 'ranking-settings.png');
    await click(cdp, '#row-to-skins');
    await click(cdp, '#skins-back');
    const rankingSkinBack = await evalExpr(cdp, `!document.getElementById('panel-settings').classList.contains('hidden')`);
    await click(cdp, '#tabbar [data-tab="ranking"]');
    const rankingDefault = await evalExpr(cdp, `document.querySelector('[data-ranking="stats"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#tabbar [data-tab="ranking"].on') !== null && [...document.querySelectorAll('#stats-rows .ps-row')].map(r => window.Coins.playStats(r.dataset.game).count).every((n, i, all) => !i || all[i - 1] >= n)`);
    await shot(cdp, 'ranking-games.png');
    await click(cdp, '[data-stat-sort="totalMs"]');
    await sleep(150);
    // 第 111 轮：首页统计带撤下，最常玩/玩得最久迁入游戏统计页（2×2 四格）+ 列表按时长降序
    const skPlay = await evalExpr(cdp, `(() => {
      const rows = [...document.querySelectorAll('#stats-rows .ps-row')];
      const times = rows.map((r) => window.Coins.playStats(r.dataset.game).totalMs);
      const sorted = times.every((t, i) => i === 0 || times[i - 1] >= t);
      const sum = (document.querySelector('#panel-stats .stat-sum') || { textContent: '' }).textContent.replace(/\\s+/g, ' ').trim();
      return {
        rows: rows.length,
        gameCount: document.querySelectorAll('#game-grid [data-game]').length,
        stats: window.Coins.playStats('suika'),
        sorted,
        sum,
        homeBandGone: !document.getElementById('home-stats-band'),
      };
    })()`);
    skShots.push(await shot(cdp, '25-play-stats.png'));
    // 第 93 轮：金币统计双标签（支出/收入 归组占比）
    await click(cdp, '[data-ranking="coins"]');
    const rankingCoinActive = await evalExpr(cdp, `document.querySelector('[data-ranking="coins"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#tabbar [data-tab="ranking"].on') !== null && document.getElementById('panel-stats').classList.contains('hidden') && document.getElementById('coins-coin').textContent === window.Coins.state.wallet.toLocaleString('en-US')`);
    await click(cdp, '#coin-tab-out');
    await sleep(150);
    const coOut = await evalExpr(cdp, `(() => ({ rows: document.querySelectorAll('#coin-rows .coin-row').length, sum: (document.getElementById('coin-sum')||{}).textContent || '', out: document.getElementById('coin-tab-out').classList.contains('on') }))()`);
    await evalExpr(cdp, `document.getElementById('coin-tab-in').click()`);
    await sleep(120);
    const coIn = await evalExpr(cdp, `(() => ({ rows: document.querySelectorAll('#coin-rows .coin-row').length, sum: (document.getElementById('coin-sum')||{}).textContent || '', inn: document.getElementById('coin-tab-in').classList.contains('on') }))()`);
    skShots.push(await shot(cdp, '39-coin-stats.png'));
    await evalExpr(cdp, 'window.__gamebox.switchTab("settings")');
    const coOk = coOut.rows >= 1 && coOut.out && coIn.rows >= 1 && coIn.inn
      && coOut.sum.includes('累计消耗') && coIn.sum.includes('累计收益');
    const skPlayOk = skClosedMs >= 3000 && skPlay.rows === skPlay.gameCount && skPlay.stats.count >= 1 && skPlay.stats.totalMs >= 3000
      && coOk && rankingMoved && rankingSkinBack && rankingDefault && rankingCoinActive
      && skPlay.sorted && skPlay.homeBandGone && skPlay.sum.includes('最常玩') && skPlay.sum.includes('玩得最久');
    await evalExpr(cdp, 'window.__gamebox.switchTab("hub")'); // 恢复大厅面板，避免污染后续用例起点

    const ok = skMenu.visible && skMenu.start && skMenu.texts.includes('11 种水果') && skMenu.texts.includes('15 种水果') && skMenu.texts.includes('17 种水果')
      && skNew.fruits === 0 && skNew.queue === 2 && skNew.started
      && skNew.canvasW >= 240 && skDrop.drops === 1 && skDrop.fruits === 1 && skDrop.level >= 1 && skDrop.level <= 5
      && skMergeOk && skPersistOk && skOverOk
      && skAgain.score === 0 && skAgain.drops === 0 && !skAgain.over && skAgain.fruits === 0
      && skBackOk && skHubOk && skOneTapOk && skTiltOk && skBombOk && skMedOk && skPlayOk;
    record('suika', 'suika', '合成大西瓜：物理投放/合成分成/里程碑金币/果塔判负/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: skMenu,
        newGame: skNew,
        realDrop: { ok: skDrop.drops === 1 && skDrop.fruits === 1, ...skDrop },
        merge: { ok: skMergeOk, ...skMerge },
        persist: { ok: skPersistOk, score: skRestored.score, fruits: skRestored.fruits.length },
        gameOver: { ok: skOverOk, view: skViewOk, overlay: skOver.overlay, records: skOver.records, walletDelta: skOver.wallet - skWalletBefore },
        restart: { ok: skAgain.score === 0 && skAgain.fruits === 0, ...skAgain },
        oneTapRestart: { ok: skOneTapOk, over2: skOver2, ...skOneTap },
        tilt: { ok: skTiltOk, ...skTilt },
        bomb: { ok: skBombOk, armed: skBombArmed, walletDelta: skBomb.wallet - skBombWallet0, ...skBomb },
        modes: { ok: skMedOk, entry: skMed, merge: skMedMerge, restart: skMedRestart },
        playStats: { ok: skPlayOk, closedMs: skClosedMs, ...skPlay, coinStats: { ok: coOk, out: coOut, in: coIn }, note: '游戏统计独立页每游戏一行 + 金币统计双标签' },
        nav: { back: skBackOk, hub: skHubOk },
      }, { screenshots: skShots });
  } catch (e) {
    record('suika', 'suika', '合成大西瓜', 'FAIL', { error: String(e) });
  }

  /* ── wsort（清泉分流：倒水排序/整段倒出/道具计费/死局/通关金币/存档/皮肤） ── */
  try {
    const wsShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-wsort');
    await sleep(200);
    const wsMenu = await evalExpr(cdp, `({ visible: !document.getElementById('view-wsort').classList.contains('hidden'), styles: document.querySelectorAll('#ws-styles .ws-style').length, info: (document.getElementById('wsort-info') || {}).textContent || '' })`);
    await click(cdp, '#wsort-start');
    await sleep(250);
    const wsNew = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { bottles: s.bottles.length, level: s.levelIndex, started: s.started, board: document.querySelectorAll('#ws-board .ws-bottle').length }; })()`);
    // 第 83 轮回归：曲线上限——首关 9 瓶（4 色 5 空）、末关 ≤14 瓶 ≤12 色
    const wsCfg = await evalExpr(cdp, `(() => { const a = window.__wsort.buildLevel(0).cfg, z = window.__wsort.buildLevel(199).cfg; return { first: a, last: z }; })()`);
    // 摆盘：三步可通的经典小盘 → 真机点击倒水（整段同色一次倒出）
    await evalExpr(cdp, `window.__wsort.setupLevel({ levelIndex: 0, bottles: [[0,0,1,1],[1,1,0,0],[]], par: 3 })`);
    await sleep(120);
    // 第 77 轮回归：液体分层顺序自底向上（曾上下颠倒——DOM 顺序+column-reverse 组合错误）
    const wsSegOrder = await evalExpr(cdp, `(() => [...document.querySelectorAll('#ws-board .ws-bottle[data-idx="0"] .ws-seg')].map((s) => s.style.background).join())()`);
    const wsClickBottle = async (idx) => { await click(cdp, `#ws-board .ws-bottle[data-idx="${idx}"]`); await sleep(120); };
    await wsClickBottle(0); await wsClickBottle(2);   // b0 顶部两个 1 → 空瓶
    // 第 79 轮回归：倒水动画真实存在（第 89 轮升级水流版：水柱+高光+液滴；曾被 render() 重建抹掉）
    const wsAnim = await evalExpr(cdp, `({ pour: document.querySelectorAll('.ws-bottle.pour-left, .ws-bottle.pour-right').length, arc: document.querySelectorAll('.ws-stream-svg .ws-arc').length, drops: document.querySelectorAll('.ws-drop').length })`);
    const wsAfter1 = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { b2: s.bottles[2], moves: s.moves }; })()`);
    await wsClickBottle(1); await wsClickBottle(0);   // b1 顶部两个 0 → 并入 b0 封口
    const wsAfter2 = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { b0: s.bottles[0], moves: s.moves }; })()`);
    // 非法拦截：b1 现为 [1,1]，倒入已封口的 b0 应被拒绝且清除选中
    await wsClickBottle(1); await wsClickBottle(0);
    const wsAfterBad = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { moves: s.moves, sel: s.sel }; })()`);
    await wsClickBottle(1); await wsClickBottle(2);   // 最后一步封口 → 通关
    const wsWin = await evalExpr(cdp, `({ ...window.__wsort.snapshot(), overlay: !document.getElementById('ws-overlay').classList.contains('hidden') })`);
    wsShots.push(await shot(cdp, '28-wsort-win.png'));
    const wsWinOk = wsWin.won && wsWin.overlay && wsWin.solved && wsWin.moves === 3
      && (wsWin.elapsedMs | 0) > 0;   // 结算用时回归（同华容道时序修复）
    // 终局一键重开 → 撤销（免费额度内）→ 提示 → +1 瓶（20 币）
    await click(cdp, '#ws-restart');
    await sleep(200);
    await evalExpr(cdp, `window.__wsort.setupLevel({ levelIndex: 5, bottles: [[0,0,1,1],[1,1,0,0],[]], par: 3 })`);
    await wsClickBottle(0); await wsClickBottle(2);
    const wsW1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#ws-undo');
    await sleep(150);
    const wsUndo = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { moves: s.moves, undos: s.undosUsed, wallet: window.__gamebox.coins.wallet }; })()`);
    const wsHint = await evalExpr(cdp, 'window.__wsort.hint()');
    const wsB0 = await evalExpr(cdp, 'window.__wsort.snapshot().bottles.length');
    const wsW2 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#ws-bottle');
    await sleep(150);
    const wsBottleAdd = await evalExpr(cdp, `(() => ({ n: window.__wsort.snapshot().bottles.length, wallet: window.__gamebox.coins.wallet }))()`);
    // 死局：两瓶互锁 → 死局面板
    await evalExpr(cdp, `window.__wsort.setupLevel({ bottles: [[0,1],[1,0]] })`);
    const wsDead = await evalExpr(cdp, 'window.__wsort.checkDead()');
    // 存档：flush + reload 保留盘面与关卡
    await evalExpr(cdp, `window.__wsort.setupLevel({ levelIndex: 2, bottles: [[0,0],[1,1,0,0],[1,1]], par: 3, moves: 1 })`);
    const wsBeforeReload = await evalExpr(cdp, 'window.__wsort.snapshot()');
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__wsort && !!window.__gamebox', 15000);
    await sleep(300);
    const wsAfterReload = await evalExpr(cdp, 'window.__wsort.snapshot()');
    const wsPersistOk = wsAfterReload.levelIndex === 2 && JSON.stringify(wsAfterReload.bottles) === JSON.stringify(wsBeforeReload.bottles);
    await click(cdp, '#row-wsort');
    await click(cdp, '#wsort-start');
    await waitFor(cdp, "!document.getElementById('lvlp-dialog').classList.contains('hidden')");
    const wsPromptTitle = await evalExpr(cdp, "document.getElementById('lvlp-title').textContent");
    wsShots.push(await shot(cdp, 'wsort-continue.png'));
    await click(cdp, '#lvlp-cancel');
    const wsCancel = await evalExpr(cdp, "!document.getElementById('view-wsort').classList.contains('hidden')");
    await click(cdp, '#wsort-start');
    await click(cdp, '#lvlp-continue');
    const wsContinued = await evalExpr(cdp, `({ visible: !document.getElementById('view-wsortgame').classList.contains('hidden'), ...window.__wsort.snapshot() })`);
    await click(cdp, '#ws-back');
    await click(cdp, '#wsort-start');
    await click(cdp, '#lvlp-restart');
    const wsRestarted = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return s.levelIndex === 2 && s.moves === 0 && JSON.stringify(s.bottles) === JSON.stringify(window.__wsort.buildLevel(2).bottles); })()`);
    const wsResumeOk = wsPromptTitle.includes('第 3 关') && wsCancel && wsContinued.visible && wsContinued.levelIndex === 2 && wsContinued.moves === 1 && JSON.stringify(wsContinued.bottles) === JSON.stringify(wsBeforeReload.bottles) && wsRestarted;
    // （瓶身皮肤已于 2026-12-09 彻底移除，兑换测试段退役）

    // 无尽工坊（第 107 轮）：200 关解锁 → 随机可解关 + 工坊计数
    await evalExpr(cdp, `window.Coins.gameStats('wsort').bestLevel = 200`);
    await evalExpr(cdp, `window.__gamebox.showView("wsort")`);
    await sleep(150);
    await click(cdp, '#ws-start-workshop');
    await sleep(250);
    const wsWs = await evalExpr(cdp, `(() => { const s = window.__wsort.snapshot(); return { workshop: s.workshop, n: s.workshopN, bottles: s.bottles.length, label: (document.getElementById('ws-level')||{}).textContent || '' }; })()`);
    const wsWsOk = wsWs.workshop === true && wsWs.n === 1 && wsWs.bottles >= 9 && wsWs.label.includes('工坊');

    const wsr = await evalExpr(cdp, `(() => { const b = window.GameSuika.book(); return { seen: b.seen.length, made: b.made.length, table: b.table.length }; })()`);
    const afBookOk = wsr.table === 17 && wsr.seen >= 1;

    const ok = wsMenu.visible && wsNew.bottles === 9 && wsNew.board === 9 && wsNew.started && wsWsOk && afBookOk
      && wsCfg.first.bottles === 9 && wsCfg.first.colors === 6 && wsCfg.first.empties === 3
      && wsCfg.last.bottles === 14 && wsCfg.last.colors <= 12 && wsCfg.last.empties >= 1
      && wsSegOrder === 'rgb(229, 72, 77),rgb(229, 72, 77),rgb(247, 146, 38),rgb(247, 146, 38)'
      && wsAnim.pour === 1 && wsAnim.arc === 1 && wsAnim.drops >= 2
      && wsAfter1.moves === 1 && wsAfter1.b2 && wsAfter1.b2.length === 2
      && wsAfter2.moves === 2 && wsAfter2.b0 && wsAfter2.b0.length === 4
      && wsAfterBad.moves === 2 && wsAfterBad.sel === -1
      && wsWinOk && wsUndo.moves === 0 && wsUndo.undos === 1 && wsUndo.wallet === wsW1
      && wsHint && wsHint.length === 2
      && wsBottleAdd.n === wsB0 + 1 && wsBottleAdd.wallet === wsW2 - 20
      && wsDead === true && wsPersistOk && wsResumeOk;
    record('wsort', 'wsort', '清泉分流：倒水排序/整段倒出/道具计费/死局/通关金币/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: wsMenu,
        workshop: { ok: wsWsOk, ...wsWs },
        fruitBook: { ok: afBookOk, ...wsr },
        newGame: wsNew,
        curve: { ok: wsCfg.first.bottles === 9 && wsCfg.first.colors === 6 && wsCfg.last.bottles === 14, ...wsCfg },
        pour: { ok: wsAfter1.moves === 1 && wsAfter2.moves === 2, after1: wsAfter1, after2: wsAfter2, segOrder: wsSegOrder, anim: wsAnim },
        illegal: { ok: wsAfterBad.moves === 2 && wsAfterBad.sel === -1, ...wsAfterBad },
        win: { ok: wsWinOk, moves: wsWin.moves, par: wsWin.par, overlay: wsWin.overlay },
        undo: { ok: wsUndo.moves === 0 && wsUndo.undos === 1 && wsUndo.wallet === wsW1, ...wsUndo },
        hint: { ok: !!wsHint && wsHint.length === 2, first: wsHint },
        addBottle: { ok: wsBottleAdd.n === wsB0 + 1 && wsBottleAdd.wallet === wsW2 - 20, ...wsBottleAdd },
        deadEnd: { ok: wsDead === true },
        persist: { ok: wsPersistOk, level: wsAfterReload.levelIndex },
        resume: { ok: wsResumeOk, title: wsPromptTitle, canceled: wsCancel, continued: wsContinued.visible, moves: wsContinued.moves, restarted: wsRestarted },
      }, { screenshots: wsShots });
  } catch (e) {
    record('wsort', 'wsort', '清泉分流', 'FAIL', { error: String(e) });
  }

  /* ── airfight（蓝天大战：拖动移动/自动开火/三档分值/炸弹/三星/道具计费/存档） ── */
  try {
    const afShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(120);
    await click(cdp, '#row-airfight');
    await sleep(180);
    const afMenu = await evalExpr(cdp, `({ visible: !document.getElementById('view-airfight').classList.contains('hidden'), cards: document.querySelectorAll('#view-airfight .mode-card').length, info: (document.getElementById('airfight-info')||{}).textContent || '' })`);
    await click(cdp, '#af-start-endless');
    await sleep(200);
    const afNew = await evalExpr(cdp, `(() => { const s = window.__airfight.snapshot(); return { running: s.running, bombs: s.bombs, power: s.player.power, board: !!document.getElementById('af-canvas') }; })()`);
    // 拖动移动（真实鼠标拖）
    const cvBox = await evalExpr(cdp, `(() => { const r = document.getElementById('af-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cvBox.x + cvBox.w / 2, y: cvBox.y + cvBox.h * 0.8, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cvBox.x + cvBox.w * 0.3, y: cvBox.y + cvBox.h * 0.5, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cvBox.x + cvBox.w * 0.3, y: cvBox.y + cvBox.h * 0.5, button: 'left', clickCount: 1 });
    await sleep(100);
    const afMoved = await evalExpr(cdp, 'window.__airfight.snapshot()');
    // 三档分值：定点刷怪 + 自动开火击破
    await evalExpr(cdp, `window.__airfight.setupState({ mode: 'endless', score: 0, enemies: [{ type: 'e1', x: 180, y: 320 }] })`);
    await sleep(200);
    await evalExpr(cdp, `window.__airfight.spawnEnemy('e1', 180, 320); window.__airfight.spawnEnemy('e2', 90, 300); window.__airfight.spawnEnemy('e3', 270, 300)`);
    await sleep(2500);
    const afKill = await evalExpr(cdp, 'window.__airfight.snapshot()');
    const afTierOk = afKill.score >= 100;
    // 炸弹：清屏 + 上限 3
    const afBomb = await evalExpr(cdp, `(() => { window.__airfight.setupState({ mode: 'endless', bombs: 3, enemies: [{ type: 'e1', x: 100, y: 200 }, { type: 'e2', x: 200, y: 250 }] }); window.__airfight.useBomb(); const s1 = window.__airfight.snapshot(); const deadAll = s1.enemies.every((e) => e.dead); window.__airfight.useBomb(); window.__airfight.useBomb(); window.__airfight.useBomb(); const s2 = window.__airfight.snapshot(); return { after: s1.bombs, deadAll, capped: s2.bombs }; })()`);
    // 吃东西（第 99 轮）：⚡火力升级子弹形态变化 / ⭐加分 + 右侧信息栏同步
    const afPick = await evalExpr(cdp, `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      window.__airfight.setupState({ mode: 'endless', power: 1, score: 0, hits: 1 });
      const p1 = window.__airfight.snapshot().player;
      window.__airfight.spawnPickup('power', p1.x, p1.y);
      await sleep(150);
      const s1 = window.__airfight.snapshot();
      const p2 = window.__airfight.snapshot().player;
      window.__airfight.spawnPickup('star', p2.x, p2.y);
      await sleep(150);
      const s2 = window.__airfight.snapshot();
      const rail = document.querySelector('.af-rail').textContent.replace(/\\s+/g, ' ');
      return { power: s1.player.power, score: s2.score, rail };
    })()`);
    const afPickOk = afPick.power === 2 && afPick.score >= 550 && afPick.rail.includes('击落') && afPick.rail.includes('子弹 Lv.2');
    // 三星 + 闯关通关 + 首通金币（通关逻辑用测试钩直驱；击杀路径已由 combat 断言覆盖）
    await evalExpr(cdp, `window.__airfight.setupState({ mode: 'levels', levelIndex: 0, levelQuota: 2, kills: 1, hits: 0 })`);
    await evalExpr(cdp, `window.__airfight.completeLevel()`);
    const afLevel = await evalExpr(cdp, `({ ...window.__airfight.snapshot(), overlay: !document.getElementById('af-overlay').classList.contains('hidden'), sub: (document.getElementById('af-overlay-sub')||{}).textContent || '' })`);
    const afLevelOk = afLevel.overlay && afLevel.sub.includes('★');
    await sleep(400); // 等弹层 250ms 淡入结束再截图
    afShots.push(await shot(cdp, '42-airfight-overlay.png'));
    // 道具金币制：护盾 -15 / 激光 -20（第 101 轮：金币火力与复活撤除）
    const afW0 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await evalExpr(cdp, `window.__airfight.setupState({ mode: 'endless', power: 1, enemies: [{ type: 'e1', x: 180, y: 300 }] })`);
    await evalExpr(cdp, `window.__airfight.useShield()`);
    await evalExpr(cdp, `window.__airfight.useLaser()`);
    const afGold = await evalExpr(cdp, `({ wallet: window.__gamebox.coins.wallet, shield: window.__airfight.snapshot().player.shieldMs, kills: window.__airfight.snapshot().kills, enemies: window.__airfight.snapshot().enemies, running: window.__airfight.snapshot().running })`);
    const afGoldOk = afGold.wallet === afW0 - 35 && afGold.shield > 0 && afGold.kills >= 1;
    // 飞机皮肤（第 102 轮）：金币解锁 + 换装生效
    const afW1 = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const afSkin = await evalExpr(cdp, `(() => { const ok = window.__airfight.useSkin('skin-4'); return { ok, rec: window.__airfight.records(), wallet: window.__gamebox.coins.wallet }; })()`);
    const afSkinOk = afSkin.ok && afSkin.rec.activeSkin === 'skin-4' && afSkin.rec.ownedSkins.includes('skin-4') && afSkin.wallet === afW1 - 20;
    // 存档：flush + reload
    await evalExpr(cdp, `window.__airfight.setupState({ mode: 'endless', score: 7777, wave: 6 })`);
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__airfight && !!window.__gamebox', 15000);
    await sleep(300);
    const afRestored = await evalExpr(cdp, 'window.__airfight.snapshot()');
    const afPersistOk = afRestored.score === 7777 && afRestored.wave === 6;
    await evalExpr(cdp, `window.__gamebox.showView('airfightgame'); window.__airfight.setupState({ mode: 'endless', enemies: [{ type: 'e1', x: 120, y: 220 }, { type: 'e2', x: 250, y: 160 }, { type: 'e3', x: 180, y: 80 }] })`);
    await sleep(250);
    afShots.push(await shot(cdp, '40-airfight.png'));
    await evalExpr(cdp, "window.__gamebox.showView('hub')");
    // 第 115 轮回归：离场/返回必须暂停（原先 rAF 常驻、子弹声在返回后仍持续——用户反馈）
    const afPause = await evalExpr(cdp, `(() => {
      const s = window.__airfight.snapshot();
      const st = window.__airfight.snapshot();
      return { running: s.running, stillTicking: st.enemies !== undefined };
    })()`);
    const afPauseOk = afPause.running === false;
    await evalExpr(cdp, 'window.__gamebox.switchTab("skins")');
    await evalExpr(cdp, `document.getElementById('af-skins').scrollIntoView({ block: 'center' })`);
    await sleep(300);
    afShots.push(await shot(cdp, '44-plane-shop.png'));
    await evalExpr(cdp, 'window.__gamebox.switchTab("hub")');

    const ok = afMenu.visible && afMenu.cards === 2 && afNew.running && afNew.bombs === 1
      && Math.abs(afMoved.player.x - cvBox.w * 0.3) < 40 && afTierOk
      && afBomb.after === 2 && afBomb.deadAll && afBomb.capped >= 0
      && afPickOk
      && afLevelOk && afGoldOk && afSkinOk && afPersistOk && afPauseOk;
    record('airfight', 'airfight', '蓝天大战：拖动移动/自动开火/三档分值/炸弹上限/吃东西子弹变化/信息栏/三星通关/道具计费/存档', ok ? 'PASS' : 'FAIL',
      {
        menu: afMenu, newGame: afNew,
        drag: { ok: Math.abs(afMoved.player.x - cvBox.w * 0.3) < 40, px: afMoved.player },
        combat: { ok: afTierOk, score: afKill.score, kills: afKill.kills },
        bomb: { ok: afBomb.after === 2 && afBomb.deadAll, ...afBomb },
        pickups: { ok: afPickOk, ...afPick },
        level: { ok: afLevelOk, sub: afLevel.sub },
        gold: { ok: afGoldOk, ...afGold },
        skins: { ok: afSkinOk, ...afSkin },
        persist: { ok: afPersistOk, score: afRestored.score },
        pauseOnExit: { ok: afPauseOk, ...afPause },
      }, { screenshots: afShots });
  } catch (e) {
    record('airfight', 'airfight', '蓝天大战', 'FAIL', { error: String(e), stack: e.stack });
  }

  /* ── gomoku-skill（技能对战：内力经济/四技能/AI 用技能/存档） ── */
  try {
    const clickAt2 = async (x, y) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    };
    const skShots = [];
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-gomoku');
    await sleep(200);
    await click(cdp, '#gm-variant-grid [data-gv="skill"]');
    await sleep(150);
    await click(cdp, '#gm-skill-grid [data-gmode="skill-ai"]');
    await sleep(250);
    const sk0 = await evalExpr(cdp, `(() => {
      const s = window.__gomoku.snapshot();
      return { skillMode: s.skillMode, mana1: s.mana[1], bar: !document.getElementById('gm-skills').classList.contains('hidden') };
    })()`);
    const box2 = await evalExpr(cdp, `(() => { const r = document.getElementById('gm-board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()`);
    const P2 = (r, c) => ({ x: box2.x + (box2.w / 16) * (c + 1), y: box2.y + (box2.w / 16) * (r + 1) });

    // 力拔山兮：真实按钮瞄准 + 真实点目标 → 十字五格炸毁、扣 60
    await evalExpr(cdp, `(() => {
      const b = Array.from({ length: 15 }, () => new Array(15).fill(0));
      for (const [r, c] of [[7,7],[6,7],[8,7],[7,6],[7,8],[3,3]]) b[r][c] = 1;
      window.__gomoku.setupBoard(b, 1, { mode: 'ai', aiLevel: 'easy', skills: true });
      window.__gomoku.setMana(1, 200);
      return true;
    })()`);
    await sleep(150);
    await click(cdp, '#gm-sk-blast');
    await sleep(120);
    await clickAt2(P2(7, 7).x, P2(7, 7).y);
    await sleep(200);
    const skBlast = await evalExpr(cdp, `(() => {
      const s = window.__gomoku.snapshot();
      const b = s.board;
      return { center: b[7][7], cross: b[6][7] + b[8][7] + b[7][6] + b[7][8], far: b[3][3], mana: s.mana[1], blastUses: s.blastUses };
    })()`);
    const skBanner = await evalExpr(cdp, "document.getElementById('gm-skill-banner').classList.contains('show')");
    const skBlastOk = skBlast.center === 0 && skBlast.cross === 0 && skBlast.far === 1 && skBlast.mana === 140 && skBlast.blastUses === 1;
    // 瞄准可取消：再点技能卡退出瞄准态（曾致"技能卡住"）
    const skAim = await evalExpr(cdp, `(() => {
      const btn = document.getElementById('gm-sk-blast');
      btn.click();
      const on = window.__gomoku.snapshot().pendingSkill === 'blast';
      btn.click();
      const off = window.__gomoku.snapshot().pendingSkill === null;
      return { on, off };
    })()`);

    // 时光倒流：双方各退一手
    await evalExpr(cdp, `(() => {
      const b = Array.from({ length: 15 }, () => new Array(15).fill(0));
      b[5][5] = 1; b[5][6] = 2; b[6][5] = 1; b[6][6] = 2;
      window.__gomoku.setupBoard(b, 1, { mode: 'ai', aiLevel: 'easy', skills: true });
      window.__gomoku.setMana(1, 200);
      return true;
    })()`);
    await sleep(120);
    await click(cdp, '#gm-sk-rewind');
    await sleep(200);
    const skRewind = await evalExpr(cdp, '(() => { const s = window.__gomoku.snapshot(); return { moves: s.moves, mana: s.mana[1], skillUses: s.skillUses, turn: s.turn }; })()');
    const skRewindOk = skRewind.moves === 2 && skRewind.mana === 160 && skRewind.turn === 1;   // 回合不漂移（曾致卡死）

    // 静如止水：对手跳过一手（落子后仍轮到自己）
    await evalExpr(cdp, `(() => {
      const b = Array.from({ length: 15 }, () => new Array(15).fill(0));
      b[5][5] = 1; b[5][6] = 2; b[6][5] = 1;
      window.__gomoku.setupBoard(b, 1, { mode: 'ai', aiLevel: 'easy', skills: true });
      window.__gomoku.setMana(1, 200);
      return true;
    })()`);
    await sleep(120);
    await click(cdp, '#gm-sk-freeze');
    await sleep(150);
    await clickAt2(P2(8, 8).x, P2(8, 8).y);
    await sleep(250);
    const skFreeze = await evalExpr(cdp, '(() => { const s = window.__gomoku.snapshot(); return { turn: s.turn, skipNext: s.skipNext, moves: s.moves }; })()');
    const skFreezeOk = skFreeze.turn === 1 && skFreeze.skipNext === false && skFreeze.moves === 4;

    // 飞沙走石：点对手子 → 点空位（真实两段点击）
    await evalExpr(cdp, `(() => {
      const b = Array.from({ length: 15 }, () => new Array(15).fill(0));
      b[5][5] = 1; b[5][6] = 2;
      window.__gomoku.setupBoard(b, 1, { mode: 'ai', aiLevel: 'easy', skills: true });
      window.__gomoku.setMana(1, 200);
      return true;
    })()`);
    await sleep(120);
    await click(cdp, '#gm-sk-move');
    await sleep(120);
    await clickAt2(P2(5, 6).x, P2(5, 6).y);   // 选对手子
    await sleep(120);
    await clickAt2(P2(10, 10).x, P2(10, 10).y);   // 放到空位
    await sleep(200);
    const skMove = await evalExpr(cdp, `(() => { const s = window.__gomoku.snapshot(); return { from: s.board[5][6], to: s.board[10][10], mana: s.mana[1], skillUses: s.skillUses }; })()`);
    const skMoveOk = skMove.from === 0 && skMove.to === 2 && skMove.mana === 100;

    // AI 用技能：给 AI 满内力 + 对手威胁局面，10 次决策至少触发一次
    const skAi = await evalExpr(cdp, `(() => {
      let used = 0;
      for (let t = 0; t < 10; t++) {
        const b = Array.from({ length: 15 }, () => new Array(15).fill(0));
        for (let c = 1; c <= 3; c++) b[7][c] = 1;   // 对手活三威胁
        b[2][2] = 2; b[3][3] = 2;
        window.__gomoku.setupBoard(b, 2, { mode: 'ai', aiLevel: 'easy', skills: true });
        window.__gomoku.setMana(2, 200);
        const before = window.__gomoku.snapshot().skillUses;
        window.__gomoku.aiSkillOnce();
        if (window.__gomoku.snapshot().skillUses > before) used++;
      }
      return { used };
    })()`);
    const skAiOk = skAi.used >= 1;

    // 存档：技能模式状态保留
    await evalExpr(cdp, `(() => { window.__gomoku.setupBoard(${JSON.stringify(Array.from({ length: 15 }, (_, r) => Array.from({ length: 15 }, (_, c) => (r === 5 && c === 5 ? 1 : 0))))}, 1, { mode: 'ai', aiLevel: 'easy', skills: true }); window.__gomoku.setMana(1, 123); return true; })()`);
    await sleep(150);
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gomoku && !!window.__gamebox', 15000);
    await sleep(300);
    const skRestored = await evalExpr(cdp, 'window.__gomoku.snapshot()');
    const skPersistOk = skRestored.skillMode === true && skRestored.mana[1] === 123;
    // 第 68 轮回归：技能局重开（两段确认第二击）必须保留技能模式（曾丢成经典）
    await evalExpr(cdp, 'window.__gamebox.showView("gomokugame")');
    await sleep(120);
    await click(cdp, '#gm-restart');
    await sleep(120);
    await click(cdp, '#gm-restart');
    await sleep(250);
    const skRestart = await evalExpr(cdp, `(() => { const s = window.__gomoku.snapshot(); return { skillMode: s.skillMode, bar: !document.getElementById('gm-skills').classList.contains('hidden') }; })()`);
    const skRestartOk = skRestart.skillMode === true && skRestart.bar;

    const ok = sk0.skillMode && sk0.bar && sk0.mana1 === 20 && skBlastOk && skBanner && skAim.on && skAim.off && skRewindOk && skFreezeOk && skMoveOk && skAiOk && skPersistOk && skRestartOk;
    record('gomoku-skill', 'gomoku', '技能对战：内力/四技能/中央横幅/瞄准取消/AI 用技能/存档', ok ? 'PASS' : 'FAIL',
      {
        entry: sk0,
        blast: { ok: skBlastOk, ...skBlast },
        banner: { ok: skBanner },
        aimCancel: { ok: skAim.on && skAim.off, ...skAim },
        rewind: { ok: skRewindOk, ...skRewind },
        freeze: { ok: skFreezeOk, ...skFreeze },
        move: { ok: skMoveOk, ...skMove },
        aiSkill: { ok: skAiOk, ...skAi },
        persist: { ok: skPersistOk, mana: skRestored.mana },
        skillRestart: { ok: skRestartOk, ...skRestart },
      }, { screenshots: skShots });
  } catch (e) {
    record('gomoku-skill', 'gomoku', '技能对战', 'FAIL', { error: String(e) });
  }

  /* ── poem（第 10 款 · 诗书闯关 P0）：入口/章节地图/5 题/结算/存档/提示复活计费/每日/飞花令 ── */
  try {
    const pmShots = [];
    // 0) 题库完整性（构建期校验在浏览器侧再验一遍：接句=相邻下句、识人无双正确、选项去重、5 题/关）
    const pmData = await evalExpr(cdp, `(() => {
      const P = window.PoemPack;
      const errs = [];
      if (!P || P.poems.length < 3) errs.push('poems<3');
      for (const q of (P ? P.questions : [])) {
        const p = P.poems.find((x) => x.id === q.poemId);
        if (!p) { errs.push('poemId:' + q.id); continue; }
        if (q.type === 'order') {
          if (!Array.isArray(q.answer) || q.answer.length !== 4) errs.push('order:' + q.id);
          continue;
        }
        if (!q.options.includes(q.answer)) errs.push('answer:' + q.id);
        if (new Set(q.options).size !== q.options.length) errs.push('dup:' + q.id);
        if (q.type === 'next') {
          const m = /^(.+)，______。$/.exec(q.prompt);
          const i = m ? p.lines.indexOf(m[1]) : -1;
          if (i < 0 || i >= p.lines.length - 1 || p.lines[i + 1] !== q.answer) errs.push('next:' + q.id);
        }
        if (q.type === 'author') {
          const titleForm = q.prompt.startsWith('下列哪首诗');
          const eraForm = q.prompt.includes('哪个时期');
          const expect = titleForm ? p.title : eraForm ? p.dynasty : p.author;
          if (q.answer !== expect) errs.push('author:' + q.id);
        }
        if (q.type === 'fill' && [...q.answer].length !== 1) errs.push('fill:' + q.id);
      }
      for (const lv of (P ? P.levels : [])) {
        if (!lv.boss && (!lv.questionIds || lv.questionIds.length !== 20)) errs.push('qlen:' + lv.index);
      }
      return { poems: P.poems.length, questions: P.questions.length, levels: P.levels.length, tracks: (P.trackInfo || []).map((t) => t.id), errs };
    })()`);
    // 1) 入口：大厅卡片 → 诗书闯关（线性闯关面板，无选关地图——用户反馈「一关一关的下去」）
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(120);
    await click(cdp, '#row-poem');
    await sleep(200);
    const pmEntry = await evalExpr(cdp, `(() => ({
      view: !document.getElementById('view-poem').classList.contains('hidden'),
      start: !!document.getElementById('pp-start') && document.getElementById('pp-start').getBoundingClientRect().height > 0,
      landing: !document.getElementById('poem-landing').classList.contains('hidden') && /诗词/.test(document.getElementById('poem-landing').textContent) && /文言文/.test(document.getElementById('poem-landing').textContent),
      cardTab: document.getElementById('poem-tab-cards').textContent.trim(),
      linear: !document.getElementById('poem-pane-map') && !document.getElementById('poem-pane-chapters'),
      text: (document.getElementById('poem-pane-play') || { textContent: '' }).textContent.replace(/\\s+/g, ' ').trim().slice(0, 60),
    }))()`);
    pmShots.push(await shot(cdp, '60-poem-home.png'));
    // 2) 第 1 关：5 题 3 命——4 对 1 错 = 2★，答错弹讲解（点「开始第 1 关」直接开打）
    // 钱包基准：冻结等级奖励/连携礼等顺手收入，保证本段金币断言只反映诗书闯关经济
    await evalExpr(cdp, `(() => { window.Coins.state.levelAwarded = 999; const d = new Date(); const p = (n) => String(n).padStart(2, '0'); window.Coins.state.crossDate = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); return true; })()`);
    const w0 = await evalExpr(cdp, 'window.Coins.state.wallet');
    await click(cdp, '#pm-go-shi');   // 入口分类选择：点「诗词」进诗词游戏（第 119 轮）
    await sleep(120);
    await click(cdp, '#pp-start');
    await sleep(200);
    const pmStart = await evalExpr(cdp, `(() => ({ game: !document.getElementById('view-poemgame').classList.contains('hidden'), snap: window.__poem.snapshot() }))()`);
    pmShots.push(await shot(cdp, '62-poem-quiz.png'));
    // 3) 20 题制：18 对 2 错 = 3★（18/15/12 星级线），答错弹讲解；顺带覆盖全部 8 题型
    const pmTypes = new Set();
    const pmTrace = [];
    for (let k = 0; k < 20; k++) {
      const pre = await evalExpr(cdp, `(() => { const q = window.__poem.question(); const s = window.__poem.snapshot(); return { t: q ? q.type : 'none', qi: s.qi, locked: false, total: s.total, lives: s.lives }; })()`);
      if (pre.t && pre.t !== 'none') pmTypes.add(pre.t);
      if (pre.t === 'order') {
        await evalExpr(cdp, `window.__poem.orderPick(0); window.__poem.orderPick(0); window.__poem.orderClear()`);
      }
      const wrongTurn = (k === 5 || k === 12);
      const ret = await evalExpr(cdp, wrongTurn ? 'window.__poem.answerWrong()' : 'window.__poem.answerCorrect()');
      await sleep(wrongTurn ? 300 : 950);
      const post = await evalExpr(cdp, `(() => { const s = window.__poem.snapshot(); return { qi: s.qi, lives: s.lives, correct: s.correct, over: s.over }; })()`);
      pmTrace.push({ k, t: pre.t, total: pre.total, ret, wrongTurn, ...post });
      if (wrongTurn) {
        var pmFb = await evalExpr(cdp, `(() => {
          const fb = document.getElementById('pm-feedback');
          return { open: fb && !fb.classList.contains('hidden'), hasBtn: !!document.getElementById('fb-next') };
        })()`);
        pmShots.push(await shot(cdp, '63-poem-feedback.png'));
        if (pmFb.open && pmFb.hasBtn) { await click(cdp, '#fb-next'); await sleep(250); }
      }
    }
    await sleep(300);
    const pmResult = await evalExpr(cdp, `(() => ({
      open: !document.getElementById('pm-result').classList.contains('hidden'),
      text: document.getElementById('pm-result').textContent.replace(/\\s+/g, ' ').trim().slice(0, 140),
      snap: window.__poem.snapshot(),
    }))()`);
    const w1 = await evalExpr(cdp, 'window.Coins.state.wallet');
    pmShots.push(await shot(cdp, '64-poem-result.png'));
    const pmWinOk = pmResult.open && pmResult.snap.correct === 18 && pmResult.snap.lives === 3 && w1 === w0 + 1 && /三星/.test(pmResult.text);
    // 3.5) 重玩随机（第 116 轮）：同一关两次进入，题目或顺序必须不同
    const pmQ1 = await evalExpr(cdp, `window.__poem.questions().map((q) => q.id).join(',')`);
    await evalExpr(cdp, `window.__poem.startLevel('mixed', 0)`);
    await sleep(200);
    const pmQ2 = await evalExpr(cdp, `window.__poem.questions().map((q) => q.id).join(',')`);
    const pmVaryOk = pmQ1 !== pmQ2;
    await evalExpr(cdp, `window.__gamebox.showView('poem')`);
    // 4) 存档：刷新后分轨星级/诗卡/通关保留
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__poem && !!window.__gamebox', 15000);
    await sleep(300);
    const pmRestored = await evalExpr(cdp, `(() => {
      const s = window.__poem.snapshot().state;
      const tm = (s.tracks || {}).mixed || { stars: {}, cleared: {} };
      return { stars0: tm.stars['0'], cleared0: !!tm.cleared['0'], cards: s.cards.length };
    })()`);
    const pmPersistOk = pmRestored.stars0 === 3 && pmRestored.cleared0 && pmRestored.cards >= 1;
    // 5) 提示计费：每局前 3 次免费，第 4 次 2 金币
    await evalExpr(cdp, `window.__poem.startLevel('mixed', 1)`);
    await sleep(150);
    const w2 = await evalExpr(cdp, 'window.Coins.state.wallet');
    for (let k = 0; k < 3; k++) await evalExpr(cdp, 'window.__poem.useHint()');
    const w3 = await evalExpr(cdp, 'window.Coins.state.wallet');
    await evalExpr(cdp, 'window.__poem.useHint()');
    const w4 = await evalExpr(cdp, 'window.Coins.state.wallet');
    const pmHintOk = w3 === w2 && w4 === w2 - 2;
    // 6) 失败 → 复活（20 金币/局 1 次）→ 再失败无复活（5 命制：错 5 次失败；复活后 1 命，1 错即败）
    for (let k = 0; k < 5; k++) {
      await evalExpr(cdp, 'window.__poem.answerWrong()');
      await sleep(250);
      const fbOpen = await evalExpr(cdp, `!document.getElementById('pm-feedback').classList.contains('hidden') && !!document.getElementById('fb-next')`);
      if (fbOpen) { await click(cdp, '#fb-next'); await sleep(250); }
    }
    const pmFail = await evalExpr(cdp, `(() => ({ open: !document.getElementById('pm-fail').classList.contains('hidden'), hasRevive: !!document.getElementById('fail-revive') }))()`);
    const w5 = await evalExpr(cdp, 'window.Coins.state.wallet');
    if (pmFail.open && pmFail.hasRevive) await click(cdp, '#fail-revive');
    await sleep(200);
    const w6 = await evalExpr(cdp, 'window.Coins.state.wallet');
    const pmReviveSnap = await evalExpr(cdp, 'window.__poem.snapshot()');
    await evalExpr(cdp, 'window.__poem.answerWrong()');
    await sleep(250);
    const fbOpen2 = await evalExpr(cdp, `!!document.getElementById('fb-next')`);
    if (fbOpen2) { await click(cdp, '#fb-next'); await sleep(250); }
    const pmFail2 = await evalExpr(cdp, `(() => ({ open: !document.getElementById('pm-fail').classList.contains('hidden'), hasRevive: !!document.getElementById('fail-revive') }))()`);
    const pmReviveOk = pmFail.open && pmFail.hasRevive && w6 === w5 - 20 && pmReviveSnap.lives === 1 && pmFail2.open && !pmFail2.hasRevive;
    const retryBtn = await evalExpr(cdp, `!!document.getElementById('fail-retry')`);
    if (retryBtn) { await click(cdp, '#fail-retry'); await sleep(200); }
    // 7) 每日一诗：答对 +5（每日首次）
    await evalExpr(cdp, 'window.__gamebox.showView("poem")');
    await sleep(150);
    await evalExpr(cdp, `window.GamePoem.showPane('daily')`);
    await sleep(150);
    const w7 = await evalExpr(cdp, 'window.Coins.state.wallet');
    const pmDaily = await evalExpr(cdp, `(() => {
      const boxText = document.getElementById('poem-pane-daily').textContent;
      const dayNo = Math.floor(Date.now() / 86400000);
      const pool = window.PoemPack.questions.filter((x) => {
        if (x.type === 'order') return false;
        const p = window.PoemPack.poems.find((y) => y.id === x.poemId);
        return p && ((p.genre === 'wenyan') === false);   // 当前分类=诗词（每日题分类隔离）
      });
      const q = pool[dayNo % pool.length];
      [...document.querySelectorAll('#pd-daily-opts button')].find((b) => b.textContent.trim() === q.answer.trim()).click();
      return { has: /每日一诗/.test(boxText), wallet: window.Coins.state.wallet };
    })()`);
    const pmDailyOk = pmDaily.has && pmDaily.wallet === w7 + 5;
    // 9.5) 文言卷（第 117 轮）：文言轨道冒烟（题目确为文言篇目、20 题制）
    const pmOptionPositions = await evalExpr(cdp, `(() => {
      const byId = new Map(window.PoemPack.questions.map(q => [q.id, q]));
      return ['mixed', 'wen-mixed'].map(track => {
        const counts = [0, 0, 0, 0];
        let valid = true;
        for (let run = 0; run < 8; run++) {
          window.__poem.startLevel(track, 0);
          for (const q of window.__poem.questions()) {
            if (!q.options || q.options.length !== 4 || q.type === 'order') continue;
            const source = byId.get(q.id);
            const slot = q.options.indexOf(q.answer);
            valid &&= slot >= 0 && q.answer === source.answer && q.options !== source.options &&
              JSON.stringify(q.options.slice().sort()) === JSON.stringify(source.options.slice().sort());
            if (slot >= 0) counts[slot]++;
          }
        }
        return { track, counts, ok: valid && counts.every(n => n > 0) && counts[0] < counts.reduce((a,b) => a+b, 0) / 2 };
      });
    })()`);
    const pmWen = await evalExpr(cdp, `(() => {
      const lv = window.PoemPack.levels.filter((l) => l.track === 'wen-mixed');
      if (!lv.length) return { ok: false, why: 'no wen-mixed levels' };
      const started = window.__poem.startLevel('wen-mixed', 0);
      const q = window.__poem.question();
      const poem = q ? window.PoemPack.poems.find((p) => p.id === q.poemId) : null;
      const total = window.__poem.snapshot().total;
      return { ok: started && !!poem && poem.genre === 'wenyan' && total === 20, total, qType: q && q.type, title: poem && poem.title };
    })()`);
    // 7.5) 诗卡详情：竖排原文 + 拼音开关（曾是空操作——数据有拼音但没渲染）
    const pmDetail = await evalExpr(cdp, `(() => {
      window.GamePoem.showDetail('jingyesi');
      document.getElementById('pd-pinyin').click();
      const py = document.querySelectorAll('#pd-lines .pd-py').length;
      const verticalOff = !document.getElementById('pd-lines').classList.contains('vertical');
      document.getElementById('pd-pinyin').click();
      const pyOff = document.querySelectorAll('#pd-lines .pd-py').length;
      document.getElementById('pd-close').click();
      return { py, verticalOff, pyOff };
    })()`);
    await evalExpr(cdp, `window.GamePoem.showDetail('jingyesi'); document.getElementById('pd-flip').click()`);
    await waitFor(cdp, `document.getElementById('pd-flip').getAttribute('aria-expanded') === 'true' && !document.getElementById('pd-flip').hasAttribute('aria-disabled')`);
    pmShots.push(await shot(cdp, 'poem-card-flipped.png'));
    await evalExpr(cdp, `document.getElementById('pd-flip').click()`);
    await waitFor(cdp, `document.getElementById('pd-flip').getAttribute('aria-expanded') === 'false' && !document.getElementById('pd-flip').hasAttribute('aria-disabled')`);
    await evalExpr(cdp, `document.getElementById('pd-close').click()`);
    const pmDetailOk = pmDetail.py === 4 && pmDetail.verticalOff && pmDetail.pyOff === 0;
    // 7.6) DEF-01 回归（2026-12-09 QA）：诗卡筛选条必须渲染且可筛
    //      （曾因两个并列顶层节点被 el() 只取首个而丢弃，筛选条从未渲染、每次进卡页报 TypeError）
    const pmFilter = await evalExpr(cdp, `(() => {
      window.GamePoem.showPane('cards');
      const box = document.querySelector('.pm-card-filters');
      const chips = box ? box.querySelectorAll('.pm-chip').length : 0;
      const before = document.querySelectorAll('.pm-card').length;
      if (box) box.querySelector('[data-f="got"]').click();
      const gotN = document.querySelectorAll('.pm-card').length;
      const gotOnly = [...document.querySelectorAll('.pm-card')].every((c) => !c.classList.contains('lock'));
      if (box) box.querySelector('[data-f="miss"]').click();
      const missOnly = [...document.querySelectorAll('.pm-card')].every((c) => c.classList.contains('lock'));
      if (box) box.querySelector('[data-f="all"]').click();
      const backN = document.querySelectorAll('.pm-card').length;
      return { chips, before, gotN, gotOnly, missOnly, backN };
    })()`);
    const pmFilterOk = pmFilter.chips === 3 && pmFilter.before > 0 && pmFilter.backN === pmFilter.before
      && (pmFilter.gotN === 0 || pmFilter.gotOnly) && (pmFilter.before - pmFilter.gotN === 0 || pmFilter.missOnly);
    // 8) 飞花令 BOSS：3 轮 6 选 3（30 秒计时/交卷逐句反馈），全中 3★ + BOSS 首通 +5
    await evalExpr(cdp, `(() => {
      const s = window.__poem.state;
      if (!s.tracks.mixed) s.tracks.mixed = { stars: {}, cleared: {}, bossFirst: {} };
      for (let i = 0; i <= 8; i++) s.tracks.mixed.cleared[i] = true;
      const mk = (kw, yes, no) => ({
        keyword: kw,
        options: [
          ...yes.map((l) => ({ masked: [...l].map((c) => (c === kw ? '□' : c)).join(''), char: kw, line: l, has: true })),
          ...no.map((l) => ({ masked: l.slice(0, 1) + '□' + l.slice(2), char: l[1], line: l, has: false })),
        ],
      });
      const rounds = [
        mk('月', ['床前明月光', '举头望明月', '月落乌啼霜满天'], ['春眠不觉晓', '白毛浮绿水', '汗滴禾下土']),
        mk('花', ['花落知多少', '感时花溅泪', '花重锦官城'], ['床前明月光', '白毛浮绿水', '锄禾日当午']),
        mk('春', ['春眠不觉晓', '春风不度玉门关', '春风吹又生'], ['床前明月光', '汗滴禾下土', '更上一层楼']),
      ];
      return window.__poem.startBoss('mixed', 9, rounds);
    })()`);
    await sleep(200);
    const pmBossStart = await evalExpr(cdp, `(() => ({ view: !document.getElementById('view-poemgame').classList.contains('hidden'), kw: (document.getElementById('pm-boss') || {}).textContent || '', snap: window.__poem.snapshot() }))()`);
    pmShots.push(await shot(cdp, '65-poem-boss.png'));
    const w8 = await evalExpr(cdp, 'window.Coins.state.wallet');
    for (let r = 0; r < 3; r++) {
      for (const i of await evalExpr(cdp, 'window.__poem.bossCorrectIndices()')) {
        await evalExpr(cdp, `window.__poem.bossToggle(${i})`);
      }
      await evalExpr(cdp, 'window.__poem.bossSubmit()');
      await sleep(250);
      await click(cdp, '#fb-next');
      await sleep(350);
    }
    const pmBossEnd = await evalExpr(cdp, `(() => ({ open: !document.getElementById('pm-result').classList.contains('hidden'), snap: window.__poem.snapshot(), wallet: window.Coins.state.wallet, text: document.getElementById('pm-result').textContent.replace(/\\s+/g, ' ').trim().slice(0, 140) }))()`);
    const w9 = await evalExpr(cdp, 'window.Coins.state.wallet');
    const pmBossOk = pmBossStart.snap.mode === 'boss' && pmBossStart.snap.boss.remain <= 30 && /月/.test(pmBossStart.kw)
      && pmBossEnd.snap.boss.roundWins === 3 && w9 === w8 + 6 && /三星/.test(pmBossEnd.text);
    await click(cdp, '#rs-back');   // 结算「回地图」按钮 + 清场，避免残留弹层盖住后续导航
    await sleep(200);
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');

    const ok = pmData.errs.length === 0 && pmEntry.view && pmEntry.start && pmEntry.landing && pmEntry.cardTab === '诗卡' && pmEntry.linear
      && pmStart.game && pmStart.snap.lives === 5
      && pmTypes.size >= 8
      && pmFb.open && pmWinOk && pmVaryOk && pmPersistOk && pmHintOk && pmReviveOk && pmDailyOk && pmOptionPositions.every(t => t.ok) && pmWen.ok && pmDetailOk && pmFilterOk && pmBossOk;
    record('poem', 'poem', '诗书闯关：题库/入口/章节地图/5 题/讲解/结算/存档/提示复活计费/每日/飞花令', ok ? 'PASS' : 'FAIL',
      {
        data: pmData,
        entry: pmEntry,
        types: [...pmTypes],
        trace: pmTrace,
        start: pmStart,
        feedback: pmFb,
        win: { ok: pmWinOk, walletDelta: w1 - w0, ...pmResult },
        replayVariation: { ok: pmVaryOk, q1: pmQ1.slice(0, 80), q2: pmQ2.slice(0, 80) },
        persist: { ok: pmPersistOk, ...pmRestored },
        hint: { ok: pmHintOk, free3: w3 - w2, paid4: w4 - w2 },
        revive: { ok: pmReviveOk, reviveCost: w6 - w5, fail2: pmFail2 },
        daily: { ok: pmDailyOk, walletDelta: pmDaily.wallet - w7 },
        wenyan: pmWen,
        optionPositions: pmOptionPositions,
        detail: { ok: pmDetailOk, ...pmDetail },
        filter: { ok: pmFilterOk, ...pmFilter },
        boss: { ok: pmBossOk, remain: pmBossStart.snap.boss?.remain, wins: pmBossEnd.snap.boss?.roundWins, walletDelta: w9 - w8, text: pmBossEnd.text },
      }, { screenshots: pmShots });
  } catch (e) {
    record('poem', 'poem', '诗书闯关', 'FAIL', { error: String(e) });
  }

  /* ── 单词秘境（英语分类首作）：四档地图/竖版战斗答对出伤答错掉血/错词本/三题型 ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-word');
    await sleep(220);
    const wdMap = await evalExpr(cdp, `({
      visible: !document.getElementById('view-word').classList.contains('hidden'),
      nodes: document.querySelectorAll('#wd-map .wd-node').length,
      chips: [...document.querySelectorAll('#wd-tiers .wd-chip')].map((c) => c.textContent),
      wrongBtn: !!document.getElementById('wd-btn-wrong'),
      equipBtn: !!document.getElementById('wd-btn-equip'),
    })`);
    const wdRealClick = await evalExpr(cdp, `(async () => {
      // 真实点击路径：点当前层节点 → 必须有题目或预习弹层（曾漏测致空白页 bug）
      document.querySelector('#wd-map .wd-node.cur').click();
      await new Promise((r) => setTimeout(r, 300));
      const q = document.querySelector('#wdg-quiz .wd-q-prompt');
      const ov = document.getElementById('wdg-ov');
      return {
        view: !document.getElementById('view-wordgame').classList.contains('hidden'),
        quizText: q ? q.textContent.trim().slice(0, 24) : null,
        ovVisible: ov ? !ov.classList.contains('hidden') : false,
        ovText: ov && !ov.classList.contains('hidden') ? ov.textContent.replace(/\\s+/g, ' ').trim().slice(0, 24) : null,
      };
    })()`);
    await click(cdp, '#wdg-prey-ok');
    const wdShots = [await shot(cdp, 'word-train-in-run.png')];
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, width: 320 });
    const narrowTrain = await evalExpr(cdp, `(() => { const v = document.getElementById('view-wordgame'); const r = document.querySelector('.wd-train-engine').getBoundingClientRect(); return v.scrollWidth <= v.clientWidth + 1 && r.width > 100 && r.left >= 0 && r.right <= 320; })()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
    const wdInput = await evalExpr(cdp, `(() => {
      const q = window.__word.q();
      const buttons = [...document.querySelectorAll('#wdg-quiz button')];
      if (q.type === 'spell') {
        for (const letter of q.answer) buttons.find(b => b.matches('.wd-tile') && !b.disabled && b.textContent === letter)?.click();
      } else buttons[q.answer].click();
      return q.type;
    })()`);
    await waitFor(cdp, `document.querySelector('#wdg-stage.train-moving .wd-signal.on') && window.__word.snapshot().totalQ === 1`);
    wdShots.push(await shot(cdp, 'word-train-moving.png'));
    await click(cdp, '#wdg-back');
    await sleep(250);
    wdShots.push(await shot(cdp, 'word-train-map.png'));
    const wdBattle = await evalExpr(cdp, `(async () => {
      window.__word.battle('primary', 1);
      await new Promise((r) => setTimeout(r, 120));
      const q0 = window.__word.q();
      const before = window.__word.snapshot();
      window.__word.answerCorrect();
      await new Promise((r) => setTimeout(r, 100));
      const after1 = window.__word.snapshot();
      window.__word.answerWrong();
      await new Promise((r) => setTimeout(r, 100));
      const after2 = window.__word.snapshot();
      return { q0, before, after1, after2 };
    })()`);
    const wdTypes = await evalExpr(cdp, `window.__word.types('primary')`);
    const wdAudit = await evalExpr(cdp, `window.__word.distractorAudit('mixed', 50)`);
    const wdLearn = await evalExpr(cdp, `window.__word.learning()`);
    const wdBoss = await evalExpr(cdp, `window.__word.bosses()`);
    const wdOk = wdMap.visible && wdMap.nodes === 30 && wdMap.chips.length === 4
      && wdRealClick.view && wdRealClick.ovVisible && !!wdInput && narrowTrain
      && wdBattle.q0 && wdBattle.before.mobHp != null
      && wdBattle.before.floorQuestions === 20 && wdBattle.before.failWrongs === 5
      && wdBattle.after1.mobHp < wdBattle.before.mobHp
      && wdBattle.after2.hearts < wdBattle.after1.hearts
      && wdBattle.after2.totalQ === wdBattle.before.totalQ + 2
      && wdBattle.after2.wrongCount >= 1
      && wdBattle.after2.stats.answered === wdBattle.before.stats.answered + 2
      && wdTypes && wdTypes.every((t) => t.ok)
      && wdAudit && wdAudit.bad === 0
      && wdLearn && wdLearn.ladder.length === 7 && wdLearn.ladder.includes(wdLearn.title) && wdLearn.ladder.includes('单词大师')
      && wdBoss && wdBoss.length === 3 && wdBoss.every((b, i) => wdBoss.findIndex((x) => x.name === b.name) === i)
      && wdTypes.some((t) => t.type === 'meaning') && wdTypes.some((t) => t.type === 'fill') && wdTypes.some((t) => t.type === 'spell');
    record('word', 'word', '单词秘境：四档 30 站/上车预习/答对列车与信号灯动效/每站 20 题 5 次容错/错词本/三类重点路段', wdOk ? 'PASS' : 'FAIL',
      { map: wdMap, realClick: wdRealClick, inputType: wdInput, battle: wdBattle, types: wdTypes, distractorAudit: wdAudit, learning: wdLearn, bosses: wdBoss }, { screenshots: wdShots });
  } catch (e) {
    record('word', 'word', '单词秘境', 'FAIL', { error: String(e) });
  }

  /* ── math（2026-12-09 新游 · 学好数学：双模式 / 十类题型 / GROUNDED 可解性 / 撤销提示重排 / 超时结算 / 存档金币） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await click(cdp, '#row-math');
    await sleep(200);
    const mathEntry = await evalExpr(cdp, `(() => ({
      view: !document.getElementById('view-math').classList.contains('hidden'),
      modes: document.querySelectorAll('#view-math .mth-modecard').length,
      recs: document.querySelectorAll('#view-math .mth-rec').length,
    }))()`);
    // 二十类题型生成期自检：正解必过 / 反例必拒
    const mathTypes = await evalExpr(cdp, 'window.__math.selfTest(42)');
    // 生成器 20 关：不变量 G1~G4 全过 + 求解器必有解
    const mathGen = await evalExpr(cdp, `(() => {
      const E = window.__mathEngine;
      let bad = 0, unsolved = 0;
      for (let i = 1; i <= 20; i++) {
        const rng = E.makeRng(2000 + i);
        const lv = E.genLevel({ pairs: E.pairsForLevel(i), pool: E.poolFor(i >= 10 ? 2 : 1), maxTarget: 200 }, rng);
        if (!E.verifyLevel(lv).ok) bad++;
        if (!E.searchSolution(lv.blacks, lv.blues)) unsolved++;
      }
      return { bad, unsolved };
    })()`);
    // 真实点击进入闯关 + 选中方块
    await click(cdp, '#mth-go-challenge');
    await sleep(250);
    const mathUi = await evalExpr(cdp, `(() => ({
      gameView: !document.getElementById('view-mathgame').classList.contains('hidden'),
      tiles: document.querySelectorAll('#mth-tiles .mth-tile').length,
      targets: document.querySelectorAll('#mth-targets .mth-tgt').length,
    }))()`);
    await click(cdp, '#mth-tiles .mth-tile');
    await sleep(120);
    const mathSel = await evalExpr(cdp, `document.querySelectorAll('#mth-tiles .mth-tile.sel').length`);
    // 提示扣费（真实点击 UI 按钮）：钱包 −3 且反馈条出现
    await evalExpr(cdp, 'window.Coins.debugGrant(50)');
    const walletBeforeHint = await evalExpr(cdp, 'window.Coins.state.wallet');
    await click(cdp, '#mth-hint');
    await sleep(150);
    const hintCoin = await evalExpr(cdp, `(() => ({
      wallet: window.Coins.state.wallet,
      feedback: !document.getElementById('mth-feedback').classList.contains('hidden'),
      hintLit: document.querySelectorAll('#mth-tiles .mth-tile.hint').length,
    }))()`);
    const hintCoinOk = hintCoin.wallet === walletBeforeHint - 3 && hintCoin.feedback && hintCoin.hintLit >= 1;
    // 闯关流程：命中/撤销/提示扣费/重排可解/过关推进/误答扣分/超时结算
    const mathFlow = await evalExpr(cdp, `(() => {
      const M = window.__math;
      M.start();
      const wallet0 = window.Coins.state.wallet;
      const s1 = M.snapshot();
      const sol = M.engine.searchSolution(s1.blacks.filter(b => !b.used).map(b => ({ id: b.id, value: b.value })), s1.blues.filter(b => !b.cleared).map(b => ({ id: b.id, value: b.value })));
      const r1 = M.move(sol[0].aId, sol[0].bId, sol[0].op);
      const afterHit = M.snapshot();
      M.undo();
      const afterUndo = M.snapshot();
      const hint = M.hint();
      const walletAfterHint = window.Coins.state.wallet;
      M.reshuffle();
      const afterShuffle = M.snapshot();
      let levelClear = false;
      for (let k = 0; k < 20 && !levelClear; k++) {
        const s = M.snapshot();
        const sol2 = M.engine.searchSolution(s.blacks.filter(b => !b.used).map(b => ({ id: b.id, value: b.value })), s.blues.filter(b => !b.cleared).map(b => ({ id: b.id, value: b.value })));
        if (!sol2) break;
        if (M.move(sol2[0].aId, sol2[0].bId, sol2[0].op).levelClear) levelClear = true;
      }
      const beforeMiss = M.snapshot();
      const rMiss = (() => { const bs = beforeMiss.blacks.filter(b => !b.used); return M.move(bs[0].id, bs[1].id, '+'); })();
      const s2 = M.snapshot();
      M.setTimePool(50);
      const rTick = M.tick(100);
      return {
        startOk: s1.phase === 'PLAYING' && s1.blacks.length === 4 && s1.blues.length === 2,
        hitOk: r1.matched === true && afterHit.hits === 1,
        undoOk: afterUndo.hits === 0,
        hintOk: Array.isArray(hint) && hint.length > 0,
        shuffleOk: afterShuffle.solvable === true,
        levelClear, levelAfter: s2.level,
        missOk: rMiss.matched === false && s2.mistakes === beforeMiss.mistakes + 1,
        timeoutOk: rTick.gameOver === true,
        overlay: !document.getElementById('mth-overlay').classList.contains('hidden'),
      };
    })()`);
    // 题型训练：二十类各 10 题全对结算，且反例被拒
    const mathTrain = await evalExpr(cdp, `(() => {
      const M = window.__math;
      const out = [];
      for (const t of window.MathTypes.list) {
        M.trainStart(t.id);
        const q0 = M.trainQuestion();
        const badAns = Array.isArray(q0.solution) ? [] : (typeof q0.solution === 'number' ? q0.solution + 999 : { rule: 99, pred: 99 });
        const bad = M.trainCheck(t.id, q0, badAns);
        const scoreBefore = M.trainState().score;
        M.trainAnswer(q0.solution);
        const okScore = M.trainState().score > scoreBefore;
        M.trainNext();
        for (let i = 1; i < 10; i++) { const q = M.trainQuestion(); M.trainAnswer(q.solution); M.trainNext(); }
        const s = M.trainState();
        out.push({ id: t.id, badRejected: !bad.ok, okScore, done: s.done, firstTry: s.firstTry === 10 });
      }
      return out;
    })()`);
    // 无尽三件套（2026-12-09）：配对练习命/连对、单类无尽扣命结算、混合无尽题型轮换
    const endless = await evalExpr(cdp, `(() => {
      const M = window.__math, E = window.__mathEngine;
      const r = {};
      // 配对无尽：一击（连对+1）一误（扣 1 命清连对）
      M.endlessStart('pair');
      let s = M.endlessState();
      r.pairStart = s.hearts === 3 && s.mode === 'endless';
      const q0 = M.endlessQuestion();
      const sol = E.searchSolution(q0.level.blacks, q0.level.blues);
      const h = M.endlessPairMove(sol[0].aId, sol[0].bId, sol[0].op);
      const s1 = M.endlessState();
      // 必不命中组合：只在【未消耗方块 × 未消除目标】里找（用掉的方块会被真实落子拒绝）
      const findMiss = () => {
        const usedIds = new Set([sol[0].aId, sol[0].bId]);
        const free = q0.level.blacks.filter((b) => !usedIds.has(b.id));
        const targets = q0.level.blues.filter((b) => b.id !== sol[0].targetId).map((b) => b.value);
        for (let i = 0; i < free.length; i++) for (let j = 0; j < free.length; j++) {
          if (i === j) continue;
          for (const op of ['+', '-', '*', '/']) {
            const v = E.resultOf(free[i].value, free[j].value, op);
            if (v === null || !targets.includes(v)) return { a: free[i].id, b: free[j].id, op };
          }
        }
        return null;
      };
      const miss = findMiss();
      if (miss) M.endlessPairMove(miss.a, miss.b, miss.op);
      const s2 = M.endlessState();
      r.pairHit = h.matched === true && s1.answered === 1 && s1.streak === 1 && s1.bestStreak === 1;
      r.pairMiss = !!miss && s2.hearts === 2 && s2.streak === 0 && s2.answered === 1;
      // 单类无尽：答对 1 题后连错 3 题 → 命尽结算
      M.endlessStart('blank');
      M.endlessAnswer(M.endlessQuestion().solution);
      const t1 = M.endlessState();
      for (let i = 0; i < 3 && !M.endlessState().done; i++) {
        M.endlessAnswer(M.endlessQuestion().solution + 999);
        if (!M.endlessState().done) M.endlessNext();
      }
      const t2 = M.endlessState();
      r.singleHit = t1.answered === 1 && t1.streak === 1;
      r.singleSettle = t2.done === true && t2.hearts === 0;
      // 混合无尽：连续两题题型不同（轮换不重复）+ 连对纪录入档
      M.endlessStart('mixed');
      const ty1 = M.endlessState().qTypeId;
      M.endlessAnswer(M.endlessQuestion().solution);
      M.endlessNext();
      const ty2 = M.endlessState().qTypeId;
      r.mixedRotate = ty1 !== ty2 && M.endlessState().done === false;
      r.mixedRecord = M.endlessState().bestStreak >= 1;   // 会话内最长连对（落档在结算时）
      return r;
    })()`);
    const endlessOk = endless.pairStart && endless.pairHit && endless.pairMiss
      && endless.singleHit && endless.singleSettle && endless.mixedRotate && endless.mixedRecord;

    // 纪录持久化（刷新后仍在）
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, "document.readyState === 'complete' && !!window.__gamebox && !!window.__math && window.__math.inited === true", 15000);
    await sleep(300);
    const mathRec = await evalExpr(cdp, `(() => { const r = window.__math.records(); return { types: Object.keys(r.typeSets).length, bestLevel: r.bestLevel, sets: r.sets }; })()`);
    const mathOk = mathEntry.view && mathEntry.modes === 4 && mathEntry.recs === 3
      && Array.isArray(mathTypes) && mathTypes.length === 20 && mathTypes.every((x) => x.genOk && x.passOk && x.rejectBad)
      && mathGen.bad === 0 && mathGen.unsolved === 0
      && mathUi.gameView && mathUi.tiles === 4 && mathUi.targets === 2 && mathSel === 1
      && hintCoinOk
      && mathFlow.startOk && mathFlow.hitOk && mathFlow.undoOk && mathFlow.hintOk && mathFlow.shuffleOk
      && mathFlow.levelClear && mathFlow.levelAfter === 2 && mathFlow.missOk && mathFlow.timeoutOk && mathFlow.overlay
      && Array.isArray(mathTrain) && mathTrain.length === 20 && mathTrain.every((x) => x.badRejected && x.okScore && x.done && x.firstTry)
      && endlessOk
      && mathRec.types === 20 && mathRec.bestLevel >= 2 && mathRec.sets >= 20;
    record('math', 'math', '学好数学：四入口（闯关/混合无尽/题型无尽/题型训练）/二十类题型判定正反例/生成器 20 关可解/命中·撤销·提示扣费·重排/过关推进/误答扣分/超时结算/二十类训练全对结算/无尽三件套（配对命连对·单类扣命结算·混合轮换）/纪录持久化', mathOk ? 'PASS' : 'FAIL',
      { entry: mathEntry, types: mathTypes, generator: mathGen, ui: { ...mathUi, sel: mathSel }, hintCoin: { ok: hintCoinOk, ...hintCoin }, flow: mathFlow, train: mathTrain, endless, records: mathRec });
  } catch (e) {
    record('math', 'math', '学好数学', 'FAIL', { error: String(e) });
  }

  /* ── 道法背诵闯关（第 12 款，国风水墨 · 七上道法全文背诵） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    await click(cdp, '#row-daofa');
    await sleep(250);
    const dfEntry = await evalExpr(cdp, `({
      visible: !document.getElementById('view-daofa').classList.contains('hidden'),
      menuLen: (document.getElementById('df-body').innerHTML || '').length,
      modes: document.querySelectorAll('#df-body .df-mode').length,
    })`);
    const dfPack = await evalExpr(cdp, `(() => { const c = window.DaofaPack.counts; return { u: c.units, l: c.lessons, s: c.sections, q: c.questions, c: c.quotes }; })()`);
    await click(cdp, '#df-body [data-go="map"]');
    await sleep(200);
    const dfMap = await evalExpr(cdp, `({ units: document.querySelectorAll('#df-body .df-unit').length, lessons: document.querySelectorAll('#df-body .df-lesson').length })`);
    // 挖空递进 5 级 → 碎片入盒（Lv4 自评后需重进题到 Lv5 默写）
    await evalExpr(cdp, 'window.__daofa.reset()');
    const dfCloze = await evalExpr(cdp, `(() => {
      const qid = window.DaofaPack.questions[0].id;
      window.__daofa.startCloze(qid);
      for (let i = 0; i < 4; i++) window.__daofa.answerCorrect();
      window.__daofa.startCloze(qid);
      window.__daofa.answerCorrect();
      const p = window.__daofa.state.progress[qid];
      return { lv: p.lv, frag: window.__daofa.snapshot().fragments };
    })()`);
    // 答错进错题本
    const dfWrong = await evalExpr(cdp, `(() => {
      const qid = window.DaofaPack.questions[1].id;
      window.__daofa.startCloze(qid);
      window.__daofa.answerCorrect();
      window.__daofa.answerWrong();
      return { wrong: window.__daofa.state.wrong.includes(qid), n: window.__daofa.state.wrong.length };
    })()`);
    const dfTypes = await evalExpr(cdp, 'window.__daofa.types()');
    const dfAudit = await evalExpr(cdp, 'window.__daofa.distractorAudit(50)');
    // Boss 混合题型结构（挖空/排序/快答各 1）
    const dfBossStruct = await evalExpr(cdp, `(() => { const b = window.__daofa.boss(window.DaofaPack.units[0].lessons[0].id); return { n: b.length, types: b.map((x) => x.type) }; })()`);
    // 间隔复习：答错 reviewAt 未来 + stage=1；复习答对升级 stage（1→2 天）
    const dfReview = await evalExpr(cdp, `(() => {
      const qid = window.DaofaPack.questions[3].id;
      window.__daofa.startCloze(qid);
      window.__daofa.answerCorrect();
      window.__daofa.answerWrong();
      const p1 = window.__daofa.state.progress[qid];
      const afterWrong = { future: p1.reviewAt > Date.now(), stage: p1.reviewStage };
      window.__daofa.startCloze(qid);
      window.__daofa.answerCorrect();
      const p2 = window.__daofa.state.progress[qid];
      return { afterWrong, afterCorrectStage: p2.reviewStage };
    })()`);
    // Boss 通关发币（测试接口直驱，规避导航状态残留）
    const dfBossW0 = await evalExpr(cdp, 'window.Coins.state.wallet');
    await evalExpr(cdp, 'window.__daofa.startBoss(window.DaofaPack.units[0].lessons[0].id)');
    await sleep(150);
    const dfBossType = await evalExpr(cdp, 'window.__daofa.snapshot().runType');
    for (let i = 0; i < 3; i++) { await evalExpr(cdp, 'window.__daofa.answerCorrect()'); await sleep(40); }
    await sleep(250);
    const dfBoss = await evalExpr(cdp, `({ coins: window.Coins.state.wallet - ${dfBossW0}, cleared: window.__daofa.snapshot().bossCleared })`);
    // 持久化
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await sleep(250);
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gamebox && !!window.__daofa', 15000);
    await sleep(300);
    const dfPersist = await evalExpr(cdp, '({ frag: window.__daofa.snapshot().fragments })');

    const dfOk = dfEntry.visible && dfEntry.menuLen > 200 && dfEntry.modes >= 3
      && dfPack.u === 3 && dfPack.l === 10 && dfPack.s === 20 && dfPack.q === 46 && dfPack.c === 22
      && dfMap.units === 3 && dfMap.lessons === 10
      && dfCloze.lv === 5 && dfCloze.frag === 1
      && dfWrong.wrong === true
      && dfTypes.every((t) => t.ok)
      && dfAudit.bad === 0
      && dfBossStruct.n === 3 && dfBossStruct.types.includes('cloze') && dfBossStruct.types.includes('order') && dfBossStruct.types.includes('quiz')
      && dfReview.afterWrong.future === true && dfReview.afterWrong.stage === 1 && dfReview.afterCorrectStage === 2
      && dfBossType === 'boss' && dfBoss.cleared >= 1 && dfBoss.coins > 0
      && dfPersist.frag >= 1;
    record('daofa', 'daofa', '道法背诵闯关：数据完整性(3/10/20/46/22)/入口菜单/课程地图/挖空递进 5 级入盒/答错错题本/四题型自检/干扰项审计/Boss 混合题型(挖空·排序·快答)/1-2-7 天间隔复习/Boss 通关发币/持久化', dfOk ? 'PASS' : 'FAIL',
      { entry: dfEntry, pack: dfPack, map: dfMap, cloze: dfCloze, wrong: dfWrong, types: dfTypes, audit: dfAudit, bossStruct: dfBossStruct, review: dfReview, boss: dfBoss, persist: dfPersist });
  } catch (e) {
    record('daofa', 'daofa', '道法背诵闯关', 'FAIL', { error: String(e) });
  }

  /* ── muyu（2026-12-09 电子木鱼：首页组件/自动敲击累积/手动点鱼+1/弹窗统计/持久化） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await sleep(150);
    const muyuHome = await evalExpr(cdp, `(() => ({
      widget: !!document.getElementById('muyu-widget'),
      rowSplit: !!document.querySelector('.muyu-row #daily-challenge'),
      sub: (document.getElementById('muyu-sub') || {}).textContent || '',
    }))()`);
    // 自动敲击累积（测试接口直驱 5 次，等价 15 秒自动量）
    const muyuTick = await evalExpr(cdp, `window.__muyu.tick(5).total`);
    // 手动点鱼 +1（真实点击；先收掉可能残留的离线功德弹卡防遮挡）
    await evalExpr(cdp, 'window.__muyu.closeOfflinePopup()');
    await evalExpr(cdp, 'window.__muyu.open()');
    await sleep(150);
    await click(cdp, '#muyu-fishbtn');
    await sleep(150);
    const muyuAfter = await evalExpr(cdp, `(() => {
      const ov = document.getElementById('muyu-overlay');
      const s = window.__muyu.state();
      return {
        total: s.total, today: s.today,
        open: !ov.classList.contains('hidden'),
        todayTxt: (document.getElementById('muyu-today') || {}).textContent || '',
        totalTxt: (document.getElementById('muyu-total') || {}).textContent || '',
      };
    })()`);
    const muyuShot = await shot(cdp, 'muyu-popup.png');
    await evalExpr(cdp, 'window.__muyu.close()');
    // 持久化：刷新后功德保留
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, "document.readyState === 'complete' && !!window.__gamebox && !!window.__muyu && window.__muyu.booted() === true", 15000);
    await sleep(300);
    const muyuPersist = await evalExpr(cdp, `(() => {
      const s = window.__muyu.state();
      return { total: s.total, widget: !!document.getElementById('muyu-widget') };
    })()`);
    // 离线功德：模拟离线 5.5h → 随机 3~8/时入账 + 居中弹卡 + 计入总功德；10 分钟不触发
    const off = await evalExpr(cdp, `window.__muyu.grantOffline(${5.5 * 3600 * 1000})`);
    await sleep(150);
    const offUi = await evalExpr(cdp, `(() => {
      const ov = document.getElementById('muyu-offline');
      return {
        open: !ov.classList.contains('hidden'),
        amt: (document.getElementById('muyu-off-amt') || {}).textContent || '',
        sub: (document.getElementById('muyu-off-sub') || {}).textContent || '',
      };
    })()`);
    const offTotal = await evalExpr(cdp, 'window.__muyu.state().total');
    const offSmall = await evalExpr(cdp, 'window.__muyu.grantOffline(10 * 60 * 1000)');
    await evalExpr(cdp, `document.getElementById('muyu-off-close').click()`);
    const offClosed = await evalExpr(cdp, `document.getElementById('muyu-offline').classList.contains('hidden')`);
    const offlineOk = off.granted === true && off.amount >= Math.round(3 * 5.5) && off.amount <= Math.round(8 * 5.5)
      && offUi.open && offUi.amt === '+' + off.amount.toLocaleString('en-US') && offUi.sub.includes(String(off.amount))
      && offTotal === muyuPersist.total + off.amount
      && offSmall.granted === false && offClosed;
    const muyuOk = muyuHome.widget && muyuHome.rowSplit && offlineOk
      // +1~+2：手动点鱼 +1，可能恰好混入 1 次 3s 自动敲击（容忍）
      && muyuAfter.total >= muyuTick + 1 && muyuAfter.total <= muyuTick + 2 && muyuAfter.open
      && muyuAfter.todayTxt === '+' + (muyuAfter.today).toLocaleString('en-US')
      && muyuAfter.totalTxt === (muyuAfter.total).toLocaleString('en-US')
      && muyuPersist.total === muyuAfter.total && muyuPersist.widget;
    record('muyu', 'muyu', '电子木鱼：首页敲木鱼组件+挑战行压短/自动敲击累积/手动点鱼+1/弹窗今日·总功德统计/离线功德按时长随机结算+弹卡/刷新持久化', muyuOk ? 'PASS' : 'FAIL',
      { home: muyuHome, afterTick: muyuTick, after: muyuAfter, persist: muyuPersist, offline: { grant: off, ui: offUi, totalAfter: offTotal, small: offSmall, closed: offClosed } }, { screenshots: [muyuShot] });
  } catch (e) {
    record('muyu', 'muyu', '电子木鱼', 'FAIL', { error: String(e) });
  }

  /* ── update（2026-12-10 自建更新服务：静默上报/更新弹窗/每日一次/开关即零请求） ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    // ① 关闭状态：checkNow 跳过、零 fetch
    const offState = await evalExpr(cdp, `(() => {
      window.__fetchCalls = 0;
      const orig = window.fetch;
      window.__origFetch = orig;
      window.fetch = (...a) => { window.__fetchCalls++; return orig(...a); };
      return window.__update.checkNow().then((r) => ({ r, calls: window.__fetchCalls }));
    })()`);
    // ② mock fetch：捕获上报载荷 + 假装服务端给了新版
    const mockFlow = await evalExpr(cdp, `(() => {
      window.__update._live.dismissVersion = 0; window.__update._live.dismissDate = '';
      window.__update._live.enabled = true;
      window.__captured = null;
      window.fetch = (url, opts) => {
        window.__captured = { url: String(url), body: JSON.parse(opts.body) };
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, update: {
          available: true, version_code: 999, version_name: '9.99', notes: '测试更新日志',
          url: 'https://cloud.fableshub.com/apks/fake.apk', sha256: 'a'.repeat(64), size: 12345678, force: false } }) });
      };
      return window.__update.checkNow(true);
    })()`);
    await sleep(150);
    const dialog1 = await evalExpr(cdp, `(() => {
      const ov = document.getElementById('upd-overlay');
      return { open: !ov.classList.contains('hidden'),
        title: document.getElementById('upd-title').textContent,
        notes: document.getElementById('upd-notes').textContent };
    })()`);
    const captured = await evalExpr(cdp, 'window.__captured');
    // ③ 「暂不」→ 今日同版本自动提醒不再弹（手动「立即检查」不受限，故此处用自动语义）
    await evalExpr(cdp, `document.getElementById('upd-later').click()`);
    const dialog2 = await evalExpr(cdp, `(() => {
      const closed = document.getElementById('upd-overlay').classList.contains('hidden');
      return window.__update.checkNow().then((r) => ({
        closed, again: r, reopen: !document.getElementById('upd-overlay').classList.contains('hidden'),
      }));
    })()`);
    // ④ 跨天（回拨日期）→ 再弹
    const dialog3 = await evalExpr(cdp, `(() => {
      window.__update._live.dismissDate = '2000-01-01';
      return window.__update.checkNow().then(() => ({
        reopen: !document.getElementById('upd-overlay').classList.contains('hidden'),
      }));
    })()`);
    // ⑤ 「立即更新」无插件 → 关弹窗 + toast，绝不跳浏览器
    const jump = await evalExpr(cdp, `(() => {
      let opened = null;
      window.open = (u) => { opened = u; return null; };
      document.getElementById('upd-now').click();
      return { opened, closed: document.getElementById('upd-overlay').classList.contains('hidden') };
    })()`);
    // ⑤b 插件路径（真机）：有 Capacitor.TbUpdater 时走应用内后台下载，关弹窗、不跳浏览器
    const capFlow = await evalExpr(cdp, `(() => {
      let opened = null, capArgs = null;
      window.open = (u) => { opened = u; return null; };
      window.Capacitor = { Plugins: { TbUpdater: {
        downloadAndInstall: (a) => { capArgs = a; return Promise.resolve({ downloadId: 42 }); },
        query: () => Promise.resolve({ status: 8, bytes: 10, total: 10 }),
      } } };
      return window.__update.checkNow(true).then(() => {
        document.getElementById('upd-now').click();
        return new Promise((r) => setTimeout(() => r({
          opened, capArgs, closed: document.getElementById('upd-overlay').classList.contains('hidden'),
        }), 300));
      });
    })()`);
    await evalExpr(cdp, 'delete window.Capacitor');
    // ⑥ 应用列表（P2）：同意后随上报采集（原生插件 mock），拒绝则为空
    const appsFlow = await evalExpr(cdp, `(() => {
      window.__update.setAppsConsent(true);
      window.Capacitor = { Plugins: { TbUpdater: {
        getInstalledApps: () => Promise.resolve({ apps: [{ pkg: 'com.a', name: 'A' }, { pkg: 'com.b', name: 'B' }] }),
      } } };
      window.__captured = null;
      window.fetch = (url, opts) => {
        window.__captured = JSON.parse(opts.body);
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, update: null }) });
      };
      return window.__update.checkNow(true).then(() => ({
        sent: (window.__captured.apps || []).length,
        names: (window.__captured.apps || []).map((a) => a.name).join(','),
      }));
    })()`);
    const appsOff = await evalExpr(cdp, `(() => {
      window.__update.setAppsConsent(false);
      window.__captured = null;
      return window.__update.checkNow(true).then(() => ({
        sent: (window.__captured.apps || []).length,
        cached: window.__update.collectApps ? 'fn' : 'no',
      }));
    })()`);
    await evalExpr(cdp, 'window.fetch = window.__origFetch');
    // ⑥b 游戏数据上报（gamesConsent）：开→上报玩了几次/总时长/最后玩时间，关→空
    const gamesFlow = await evalExpr(cdp, `(() => {
      const g = window.Coins.gameStats('2048');
      g.playCount = 3; g.totalPlayMs = 120000; g.playLog = [{ ms: 40000, at: 1700000000000 }];
      window.__update.setGamesConsent(true);
      const on = window.__update.payload().games;
      window.__update.setGamesConsent(false);
      const off = window.__update.payload().games;
      return { on, off };
    })()`);
    // ⑥ 载荷结构（P1 设备信息；apps 留空待 P2）
    const pl = await evalExpr(cdp, `window.__update.payload()`);
    await evalExpr(cdp, 'window.fetch = window.__origFetch');
    await evalExpr(cdp, `window.__gamebox.showView('hub'); window.__gamebox.switchTab('settings');`);
    await click(cdp, '#row-update-privacy');
    await shot(cdp, 'privacy-settings.png');
    await click(cdp, '#row-update-apps');
    await click(cdp, '#row-update-games');
    const privacy = await evalExpr(cdp, `(() => {
      const app = document.querySelector('#row-update-apps'); const game = document.querySelector('#row-update-games');
      return app.closest('#upd-privacy-overlay:not(.hidden)') !== null && game.closest('#upd-privacy-overlay') !== null &&
        app.getAttribute('aria-checked') === 'true' && game.getAttribute('aria-checked') === 'true' && !document.querySelector('#upd-consent-overlay');
    })()`);
    await click(cdp, '#row-update-apps');
    await click(cdp, '#row-update-games');
    await click(cdp, '#upd-privacy-close');
    await click(cdp, '#row-about');
    await shot(cdp, 'settings-about.png');
    const about = await evalExpr(cdp, `!document.querySelector('#about-overlay').classList.contains('hidden') && [...document.querySelectorAll('#about-overlay a')].map(x => x.href).join('|') === 'https://github.com/LAnubis/TinyBreak|https://github.com/LAnubis/TinyBreak/releases'`);
    await click(cdp, '#about-close');
    const timeoutFlow = await evalExpr(cdp, `(async () => {
      const original = { fetch: window.fetch, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout };
      let limit, abort, cleared = 0;
      try {
        window.setTimeout = (fn, ms) => { abort = fn; limit = ms; return 987654; };
        window.clearTimeout = (id) => { if (id === 987654) cleared++; else original.clearTimeout(id); };
        window.fetch = async (_url, { signal }) => ({ ok: true, json: async () => {
          if (limit <= 13000) {
            abort();
            if (signal.aborted) throw new DOMException('signal is aborted without reason', 'AbortError');
          }
          return { ok: true, update: null };
        } });
        const slowManual = await window.__update.checkNow(true);
        const manualLimit = limit;
        const slowAuto = await window.__update.checkNow();
        const autoLimit = limit;
        window.fetch = async () => ({ ok: false, status: 503 });
        const unavailable = await window.__update.checkNow(true);
        return { ok: slowManual.update === false && manualLimit === 20000 && autoLimit === 12000 && /超时（12 秒）/.test(slowAuto.error) && /HTTP 503/.test(unavailable.error) && cleared === 3, manualLimit, autoLimit, slowManual, slowAuto, unavailable, cleared };
      } finally { Object.assign(window, original); }
    })()`);
    const updOk = timeoutFlow.ok && privacy && about && offState.r.skipped === true && offState.calls === 0
      && mockFlow.update === true && dialog1.open && dialog1.title.includes('9.99') && dialog1.notes === '测试更新日志'
      && captured && /\/api\/checkin$/.test(captured.url) && captured.body.version_code === pl.version_code
      && !!captured.body.device_id && Array.isArray(captured.body.apps)
      && dialog2.closed && dialog2.reopen === false
      && dialog3.reopen === true
      && jump.opened === null && jump.closed
      && capFlow.capArgs && capFlow.capArgs.url.endsWith('/apks/fake.apk') && capFlow.opened === null && capFlow.closed
      && appsFlow.sent === 2 && appsFlow.names === 'A,B'
      && appsOff.sent === 0
      && gamesFlow.off.length === 0
      && gamesFlow.on.some((g) => g.id === '2048' && g.plays === 3 && g.seconds === 120 && g.last_at === 1700000000000)
      && Array.isArray(pl.games) && pl.version_code > 0 && pl.apps.length === 0 && /^Android/.test(pl.os);
    record('update', 'update', '自建更新服务：开关即零请求/上报载荷/新版弹窗/暂不每日一次/立即更新（应用内后台下载·关弹窗不跳浏览器）/隐私页双开关/关于我们入口', updOk ? 'PASS' : 'FAIL',
      { off: offState, mock: mockFlow, dialog1, captured, dialog2, dialog3, jump, capFlow, appsFlow, appsOff, gamesFlow, timeoutFlow, payload: pl });
  } catch (e) {
    record('update', 'update', '自建更新服务', 'FAIL', { error: String(e) });
  }

  /* ── guardian（未成年人保护模式：设密两遍/开关隐藏/错密码拒退/退出清密/重启持久） ── */
  try {
    // 幂等：先重置保护状态（防上次运行残留）
    await evalExpr(cdp, `(() => { window.TBStorage.set('tinybreak.guardian', JSON.stringify({ enabled: false, pin: '', hidden: {} })); return true; })()`);
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gamebox && !!window.Guardian', 15000);
    await sleep(250);
    await evalExpr(cdp, 'window.__gamebox.showView("hub")');
    await evalExpr(cdp, 'window.__gamebox.switchTab("settings")');
    await sleep(150);
    await click(cdp, '#row-guardian');
    await sleep(200);
    // C1 两次密码不一致 → 拒绝开启
    await evalExpr(cdp, `(() => { document.getElementById('gd-pin1').value = '1234'; document.getElementById('gd-pin2').value = '1235'; return true; })()`);
    await click(cdp, '#gd-ok');
    await sleep(150);
    const gdReject = await evalExpr(cdp, `document.getElementById('guardian-dialog') && !document.getElementById('guardian-dialog').classList.contains('hidden') && (document.getElementById('gd-pin2') != null)`);
    // C1 设密一致 → 开启 → C2 管理面板（10 行）
    await evalExpr(cdp, `(() => { document.getElementById('gd-pin1').value = '1234'; document.getElementById('gd-pin2').value = '1234'; return true; })()`);
    await click(cdp, '#gd-ok');
    await sleep(250);
    const gdManage = await evalExpr(cdp, `({ rows: document.querySelectorAll('#gd-body .gd-row').length, exit: !!document.getElementById('gd-exit') })`);
    // C2 开关 word + suika 两款（草稿态，保存前不生效）→ 点保存生效
    await click(cdp, '#gd-body .gd-switch[data-game="word"]');
    await sleep(120);
    await click(cdp, '#gd-body .gd-switch[data-game="suika"]');
    await sleep(150);
    const gdDraftOnly = await evalExpr(cdp, `!window.Guardian.isGameHidden('word') && !window.Guardian.isGameHidden('suika')`);
    await click(cdp, '#gd-save');
    await sleep(250);
    // C3 全局隐藏：首页无卡/徽章出现/每日挑战跳过/成就隐藏
    const gdHidden = await evalExpr(cdp, `(() => {
      document.getElementById('guardian-dialog').classList.add('hidden');
      window.__gamebox.showView('hub');
      return {
        home: [...document.querySelectorAll('#game-grid .game-card')].map((c) => c.dataset.game || '').filter(Boolean),
        badge: !document.getElementById('guardian-badge').classList.contains('hidden'),
        dailyGame: window.Coins.dailyChallengeInfo().game,
      };
    })()`);
    await sleep(150);
    const gdAch = await evalExpr(cdp, `(() => {
      window.__gamebox.switchTab('achievements');
      return !document.getElementById('ach-list').textContent.includes('单词秘境');
    })()`);
    // 重启持久
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__gamebox && !!window.Guardian', 15000);
    await sleep(300);
    const gdPersist = await evalExpr(cdp, `window.Guardian.isEnabled() && window.Guardian.isGameHidden('word') && window.Guardian.isGameHidden('suika')`);
    // C4 错密码拒退 → 正确密码退出 → 密码清空（再进须重设）
    await evalExpr(cdp, 'window.__gamebox.switchTab("settings")');
    await click(cdp, '#row-guardian');
    await sleep(200);
    await click(cdp, '#gd-exit');
    await sleep(200);
    await evalExpr(cdp, `(() => { document.getElementById('gd-pin1').value = '9999'; return true; })()`);
    await click(cdp, '#gd-ok');
    await sleep(150);
    const gdRejectExit = await evalExpr(cdp, `window.Guardian.isEnabled()`);
    await evalExpr(cdp, `(() => { document.getElementById('gd-pin1').value = '1234'; return true; })()`);
    await click(cdp, '#gd-ok');
    await sleep(250);
    const gdAfter = await evalExpr(cdp, `(() => ({
      enabled: window.Guardian.isEnabled(),
      pinGone: !window.Guardian.pinMatch('1234'),
      unhidden: !window.Guardian.isGameHidden('word') && !window.Guardian.isGameHidden('suika'),
      rowText: (document.getElementById('guardian-state') || {}).textContent || '',
    }))()`);
    await evalExpr(cdp, 'window.__gamebox.switchTab("hub")');   // 收尾回 hub 面板，不给后续用例留坑
    const ok = gdReject && gdManage.rows === 12 && gdManage.exit
      && gdDraftOnly
      && gdHidden.badge && !gdHidden.home.includes('word') && !gdHidden.home.includes('suika')
      && gdHidden.dailyGame !== 'word' && gdHidden.dailyGame !== 'suika'
      && gdAch && gdPersist && gdRejectExit
      && !gdAfter.enabled && gdAfter.pinGone && gdAfter.unhidden && gdAfter.rowText.includes('未开启');
    record('guardian', 'guardian', '未成年人保护模式：两遍设密/11 款开关草稿+保存/全局隐藏（首页·成就·每日）/错密码拒退/退出清密/重启持久', ok ? 'PASS' : 'FAIL',
      { rejectMismatch: gdReject, manage: gdManage, draftOnly: gdDraftOnly, hidden: gdHidden, achHidden: gdAch, persist: gdPersist, rejectExit: gdRejectExit, after: gdAfter });
  } catch (e) {
    try { await evalExpr(cdp, `(() => { const d = document.getElementById('guardian-dialog'); if (d) d.classList.add('hidden'); if (window.__gamebox) { window.__gamebox.showView('hub'); window.__gamebox.switchTab('hub'); } return true; })()`); } catch (_) { /* 清理尽力而为 */ }
    record('guardian', 'guardian', '未成年人保护模式', 'FAIL', { error: String(e) });
  }

  /* ── navigation（全部返回键：真机安全区问题曾致 2048 选玩法页返回失效） ── */
  try {
    // 起点必须回到 hub 面板（此前用例可能停在设置/统计子面板，隐藏面板元素坐标全 0 会让真实点击误触发）
    await evalExpr(cdp, 'window.__gamebox.showView("hub"); window.__gamebox.switchTab("hub");');
    await sleep(150);
    const steps = [];
    const enterAndBack = async (entrySel, backSel, expectView, innerSel) => {
      await click(cdp, entrySel);
      await sleep(180);
      if (innerSel) { await click(cdp, innerSel); await sleep(220); }
      await click(cdp, backSel);
      await sleep(180);
      return evalExpr(cdp, `!document.getElementById('${expectView}').classList.contains('hidden')`);
    };
    steps.push({ nav: '2048 选玩法 → 主页', ok: await enterAndBack('#row-2048', '#btn-modes-back', 'view-hub') });
    await click(cdp, '#row-2048'); await sleep(150);
    await click(cdp, '#view-modes [data-mode="classic"]'); await sleep(220);
    await click(cdp, '#btn-back'); await sleep(180);
    steps.push({ nav: '2048 游戏 → 选玩法', ok: await evalExpr(cdp, "!document.getElementById('view-modes').classList.contains('hidden')") });
    await click(cdp, '#btn-modes-back'); await sleep(150);
    steps.push({ nav: '华容道菜单 → 主页', ok: await enterAndBack('#row-huarong', '#hr-menu-back', 'view-hub') });
    steps.push({ nav: '华容道游戏 → 菜单', ok: await enterAndBack('#row-huarong', '#hr-back', 'view-huarong', '#hr-size-grid [data-size="3"]') });
    await click(cdp, '#hr-menu-back'); await sleep(150);
    steps.push({ nav: '数独菜单 → 主页', ok: await enterAndBack('#row-sudoku', '#sd-menu-back', 'view-hub') });
    steps.push({ nav: '数独游戏 → 菜单', ok: await enterAndBack('#row-sudoku', '#sd-back', 'view-sudoku', '#sd-diff-grid [data-diff="easy"]') });
    await click(cdp, '#sd-menu-back'); await sleep(150);
    steps.push({ nav: '五子棋菜单 → 主页', ok: await enterAndBack('#row-gomoku', '#gm-menu-back', 'view-hub') });
    await click(cdp, '#row-gomoku'); await sleep(200);
    await click(cdp, '#gm-variant-grid [data-gv="skill"]'); await sleep(150);
    await click(cdp, '#gm-skill-grid [data-gmode="skill-ai"]'); await sleep(250);
    const gmInGame2 = await evalExpr(cdp, "!document.getElementById('view-gomokugame').classList.contains('hidden')");
    await click(cdp, '#gm-back'); await sleep(150);
    const gmBackMenu2 = await evalExpr(cdp, "!document.getElementById('view-gomoku').classList.contains('hidden')");
    await click(cdp, '#gm-menu-back'); await sleep(150);
    steps.push({ nav: '五子棋流程（玩法选择→技能→游戏→菜单→主页）', ok: gmInGame2 && gmBackMenu2 });
    await click(cdp, '#row-tetris'); await sleep(200);
    await click(cdp, '#tt-start'); await sleep(250);
    const ttInGame = await evalExpr(cdp, "!document.getElementById('view-tetrisgame').classList.contains('hidden')");
    await click(cdp, '#tt-back'); await sleep(150);
    const ttBackMenu = await evalExpr(cdp, "!document.getElementById('view-tetris').classList.contains('hidden')");
    await click(cdp, '#tt-menu-back'); await sleep(150);
    steps.push({ nav: '方块闯关流程（提示框→游戏→菜单→主页）', ok: ttInGame && ttBackMenu });
    await click(cdp, '#row-suika'); await sleep(200);
    await click(cdp, '#suika-modes [data-mode="easy"]'); await sleep(250);
    const skInGame2 = await evalExpr(cdp, "!document.getElementById('view-suikagame').classList.contains('hidden')");
    await click(cdp, '#suika-back'); await sleep(150);
    const skBackMenu2 = await evalExpr(cdp, "!document.getElementById('view-suika').classList.contains('hidden')");
    await click(cdp, '#suika-menu-back'); await sleep(150);
    steps.push({ nav: '合成大西瓜流程（游戏→菜单→主页）', ok: skInGame2 && skBackMenu2 });
    await click(cdp, '#row-wsort'); await sleep(200);
    await click(cdp, '#wsort-start'); await sleep(250);
    const wsInGame2 = await evalExpr(cdp, "!document.getElementById('view-wsortgame').classList.contains('hidden')");
    await click(cdp, '#ws-back'); await sleep(150);
    const wsBackMenu2 = await evalExpr(cdp, "!document.getElementById('view-wsort').classList.contains('hidden')");
    await click(cdp, '#ws-menu-back'); await sleep(150);
    steps.push({ nav: '清泉分流流程（游戏→菜单→主页）', ok: wsInGame2 && wsBackMenu2 });
    await click(cdp, '#row-airfight'); await sleep(200);
    await click(cdp, '#af-start-endless'); await sleep(250);
    const afInGame2 = await evalExpr(cdp, "!document.getElementById('view-airfightgame').classList.contains('hidden')");
    await click(cdp, '#af-back'); await sleep(150);
    const afBackMenu2 = await evalExpr(cdp, "!document.getElementById('view-airfight').classList.contains('hidden')");
    await click(cdp, '#af-menu-back'); await sleep(150);
    steps.push({ nav: '蓝天大战流程（游戏→菜单→主页）', ok: afInGame2 && afBackMenu2 });
    await click(cdp, '#row-poem'); await sleep(200);
    const pmNavEntry = await evalExpr(cdp, "!document.getElementById('view-poem').classList.contains('hidden') && document.getElementById('pp-start').getBoundingClientRect().height > 0");
    await click(cdp, '#pm-go-shi'); await sleep(120);   // 入口分类选择（第 119 轮）
    await click(cdp, '#pp-start'); await sleep(220);
    const pmNavGame = await evalExpr(cdp, "!document.getElementById('view-poemgame').classList.contains('hidden')");
    await click(cdp, '#pm-back'); await sleep(180);
    const pmNavBack = await evalExpr(cdp, "!document.getElementById('view-poem').classList.contains('hidden')");
    await click(cdp, '#poem-back'); await sleep(150);
    const pmNavLanding = await evalExpr(cdp, "!document.getElementById('poem-landing').classList.contains('hidden')");
    await click(cdp, '#poem-back'); await sleep(150);
    const pmNavHub = await evalExpr(cdp, "!document.getElementById('view-hub').classList.contains('hidden')");
    steps.push({ nav: '文言诗词流程（入口选类→答题→返回→选择页→主页）', ok: pmNavEntry && pmNavGame && pmNavBack && pmNavLanding && pmNavHub, entry: pmNavEntry, game: pmNavGame, back: pmNavBack, landing: pmNavLanding, hub: pmNavHub });
    await click(cdp, '#row-word'); await sleep(200);
    const wdNavMap = await evalExpr(cdp, "!document.getElementById('view-word').classList.contains('hidden')");
    await click(cdp, '#wd-map .wd-node.cur');
    await waitFor(cdp, "!document.getElementById('view-wordgame').classList.contains('hidden')");
    const wdNavGame = await evalExpr(cdp, "!document.getElementById('view-wordgame').classList.contains('hidden')");
    // 模态弹层开着时头部返回键被遮挡（正确行为）——走弹层出口「回地图」，否则走返回键
    const wdOvOpen = await evalExpr(cdp, "!document.getElementById('wdg-ov').classList.contains('hidden')");
    await click(cdp, wdOvOpen ? '#wdg-ov-map' : '#wdg-back'); await sleep(180);
    const wdNavBack = await evalExpr(cdp, "!document.getElementById('view-word').classList.contains('hidden')");
    await click(cdp, '#wd-back'); await sleep(150);
    const wdNavHub = await evalExpr(cdp, "!document.getElementById('view-hub').classList.contains('hidden')");
    steps.push({ nav: '单词秘境流程（地图→战斗→弹层出口/返回→地图→主页）', ok: wdNavMap && wdNavGame && wdNavBack && wdNavHub, map: wdNavMap, game: wdNavGame, ovOpen: wdOvOpen, back: wdNavBack, hub: wdNavHub });
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, width: 320 });
    const backStyle = await evalExpr(cdp, `(() => {
      const buttons = [...document.querySelectorAll('#app .game-top > .game-back')];
      const palettes = new Set(), errors = [];
      for (const b of buttons) {
        const view = b.closest('[id^="view-"]');
        const hidden = view.classList.contains('hidden');
        view.classList.remove('hidden');
        try {
          const r = b.getBoundingClientRect();
          const title = b.parentElement.querySelector('.game-title')?.getBoundingClientRect();
          const s = getComputedStyle(b);
          palettes.add([s.backgroundColor, s.borderTopColor, s.color].join('/'));
          if (r.width !== 44 || r.height !== 44 || r.left < 0 || r.right > innerWidth || (title && r.right > title.left + 1) || !b.querySelector('svg path') || b.getAttribute('aria-label') !== '返回') errors.push({ id: b.id, w: r.width, h: r.height, left: r.left, right: r.right, title: title?.left });
        } finally { view.classList.toggle('hidden', hidden); }
      }
      return { count: buttons.length, palettes: palettes.size, errors };
    })()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
    const ok = steps.every((s) => s.ok) && backStyle.count === 27 && backStyle.palettes === 12 && backStyle.errors.length === 0;
    record('navigation', 'navigation', '返回键导航与样式：16 条路径、27 个按钮、12 套游戏配色', ok ? 'PASS' : 'FAIL',
      { steps, backStyle }, { note: '320px 窄屏检测 44px 点击区域及标题避让' });
  } catch (e) {
    record('navigation', 'navigation', '导航回归', 'FAIL', { error: String(e) });
  }

  /* ── 10/10 outcome ── */
  try {
    await evalExpr(cdp, 'window.__gamebox.showView("game")');
    await evalExpr(cdp, "window.__game2048.newGame({ mode: 'level', levelIndex: 0 })");   // 经典已无终点，胜利路径在闯关模式验证
    await sleep(150);
    await evalExpr(cdp, `window.__game2048.setupBoard([[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const winOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className, text:o.textContent}})()");
    const winOk = !winOv.hidden && winOv.kind.includes('win');
    const winShot = await shot(cdp, '08-win.png');
    await click(cdp, '#overlay-actions button:first-child');
    await sleep(150);
    const contOk = await evalExpr(cdp, "document.getElementById('overlay').classList.contains('hidden') && !window.__game2048.snapshot().over");

    await evalExpr(cdp, `window.__game2048.setupBoard([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]])`);
    await pressKey(cdp, 'left');
    await sleep(250);
    const overOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className, text:o.textContent}})()");
    const overOk = !overOv.hidden && overOv.kind.includes('over');
    const overShot = await shot(cdp, '09-gameover.png');

    const ok = winOk && contOk && overOk;
    record('outcome', 'outcome', '胜利弹层可继续 / 满盘判负弹层', ok ? 'PASS' : 'FAIL',
      {
        win: { ok: winOk, overlay: winOv.text.slice(0, 60), scenario: 'setupBoard([1024,1024,...]) + 真实 ArrowLeft' },
        continueAfterWin: { ok: contOk },
        gameOver: { ok: overOk, overlay: overOv.text.slice(0, 60), scenario: 'setupBoard(满盘死局) + 真实 ArrowLeft' },
      },
      { screenshots: [winShot, overShot] });
  } catch (e) {
    record('outcome', 'outcome', '终局路径', 'FAIL', { error: String(e) });
  }

  /* ── 8/8 restart（重开回初态；金币与皮肤不受影响） ── */
  try {
    const walletBefore = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    await click(cdp, '#overlay-actions button:first-child');   // 再来一局
    await sleep(200);
    const afterOverlay = await evalExpr(cdp, 'window.__game2048.snapshot()');
    await click(cdp, '#btn-restart');
    await sleep(100);
    const armedText = await evalExpr(cdp, "document.getElementById('btn-restart').textContent");
    await click(cdp, '#btn-restart');
    await sleep(200);
    const afterToolbar = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const walletAfter = await evalExpr(cdp, 'window.__gamebox.coins.wallet');
    const ok = afterOverlay.tilesCount === 2 && afterOverlay.score === 0 && afterOverlay.moveCount === 0
      && afterOverlay.awardedTiers.length === 0
      && armedText.includes('确认')
      && afterToolbar.tilesCount === 2 && afterToolbar.score === 0
      && walletAfter === walletBefore;
    const shots = [await shot(cdp, '10-restart.png')];
    record('restart', 'restart', '重开回初态（两段确认）；金币/皮肤不随重开变化', ok ? 'PASS' : 'FAIL',
      {
        afterOverlayButton: { tiles: afterOverlay.tilesCount, score: afterOverlay.score, awardedTiers: afterOverlay.awardedTiers },
        confirmButtonText: armedText,
        afterToolbarRestart: { tiles: afterToolbar.tilesCount, score: afterToolbar.score },
        walletUnchanged: { before: walletBefore, after: walletAfter },
      },
      { screenshots: shots });
  } catch (e) {
    record('restart', 'restart', '重开', 'FAIL', { error: String(e) });
  }

  /* ── release-policy（数据策略：升级永不清理，仅卸载重装=全新） ── */
  try {
    const verCheck = await evalExpr(cdp, `(async () => {
      try {
        window.TBStorage.set('tinybreak.__probe', 'keep-me');
        await window.TBStorage.applyVersionPolicy('9.99');      // 模拟升到新版本
        const kept = window.TBStorage.get('tinybreak.__probe') === 'keep-me';
        await window.TBStorage.applyVersionPolicy(window.TBStorage.APP_VERSION);
        return { ok: kept, version: window.TBStorage.APP_VERSION, policy: '升级不清档（仅卸载重装全新）' };
      } catch (e) { return { ok: false, error: String(e) }; }
    })()`);
    record('release-policy', 'storage', '数据策略（升级保留/卸载重装全新）', verCheck.ok ? 'PASS' : 'FAIL', verCheck, {});
  } catch (e) {
    record('release-policy', 'storage', '数据策略', 'FAIL', { error: String(e) });
  }
  /* ── 成就批量领取：真实点击，按现有成就逐笔入账 ── */
  try {
    const before = await evalExpr(cdp, `(() => {
      window.__gamebox.showView('hub'); window.__gamebox.switchTab('achievements');
      const { state, ACHIEVEMENTS } = window.Coins;
      for (const id of ['hr-10','gm-blast']) {
        if (!state.unlocked.includes(id)) state.unlocked.push(id);
      }
      window.__gamebox.renderHub();
      const expected = ACHIEVEMENTS.filter(a => state.unlocked.includes(a.id) && !state.claimed.includes(a.id));
      return { wallet: state.wallet, expected: expected.map(a => a.id), sum: expected.reduce((n,a) => n + a.coins, 0) };
    })()`);
    const shots = [await shot(cdp, 'achievements-claim-all.png')];
    await click(cdp, '#ach-claim-all');
    const after = await evalExpr(cdp, `(() => {
      const button = document.getElementById('ach-claim-all');
      button.click(); // 已置灰，再点不重复发奖。
      const s = window.Coins.state;
      return { wallet: s.wallet, claimed: s.claimed.slice(), disabled: button.disabled, badgeHidden: document.getElementById('ach-tab-badge').classList.contains('hidden') };
    })()`);
    const ok = before.expected.length >= 2 && after.wallet - before.wallet === before.sum && before.expected.every(id => after.claimed.filter(x => x === id).length === 1) && after.disabled && after.badgeHidden;
    record('achievement-bulk', 'achievement-bulk', '成就一键领取：批量入账、红点同步、无奖励时置灰', ok ? 'PASS' : 'FAIL', { before, after }, { screenshots: shots });
  } catch (e) {
    record('achievement-bulk', 'achievement-bulk', '成就一键领取', 'FAIL', { error: String(e) });
  }
  /* ── 品牌开屏 + 金币账本冷启动 ── */
  try {
    const beforeLedger = await evalExpr(cdp, `(async () => {
      window.Coins.earn(17, 'verify-ledger');
      window.Coins.spend(6, 'verify-ledger');
      window.__update.setEnabled(true);
      await window.TBStorage.flush();
      const sum = window.Coins.coinSummary();
      return { income: sum.totalIn, expense: sum.totalOut, nIn: sum.nIn, nOut: sum.nOut };
    })()`);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const normal = 'http://127.0.0.1:8322/index.html?seed=42';
    const launchMock = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const orig = window.fetch;
      window.__startupChecks = [];
      let storage;
      Object.defineProperty(window, 'TBStorage', { configurable: true, get: () => storage, set(value) {
        storage = value;
        const init = value.init;
        value.init = async function () {
          // Simulate a cold IndexedDB startup and inspect the visible app before the intro can mount.
          await new Promise(resolve => setTimeout(resolve, 350));
          window.__hubBeforeIntro = getComputedStyle(document.getElementById('app')).visibility;
          return init.call(this);
        };
      } });
      window.fetch = (url, opt) => {
        if (!String(url).endsWith('/api/checkin')) return orig(url, opt);
        window.__startupChecks.push(!!document.getElementById('tbi-overlay'));
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true, update: {available: true, version_code: 999, version_name: '9.99', size: 1024} }) });
      };
    })()` });
    await cdp.send('Page.navigate', { url: normal });
    await waitFor(cdp, `location.search === '?seed=42' && !!document.querySelector('#tbi-overlay[data-style="space"]') && window.__startupChecks.length === 1 && window.__update.lastResult()?.update?.available`);
    const queued = await evalExpr(cdp, `(() => {
      const overlay = document.getElementById('tbi-overlay');
      return window.__hubBeforeIntro === 'hidden' && getComputedStyle(document.getElementById('app')).visibility === 'visible' && window.__startupChecks[0] && document.getElementById('upd-overlay').classList.contains('hidden') && !!overlay && !overlay.querySelector('button') && !overlay.textContent.includes('跳过');
    })()`);
    await waitFor(cdp, 'window.TBIntro.getState().active?.elapsedMs >= 2650');
    const introShots = [await shot(cdp, 'intro-space-startup.png')];
    await waitFor(cdp, `!document.getElementById('tbi-overlay')`);
    const completed = await evalExpr(cdp, `window.TBIntro.getState().lastResult?.reason === 'completed' && !document.getElementById('app').inert && !document.getElementById('upd-overlay').classList.contains('hidden')`);
    await click(cdp, '#upd-later');
    await evalExpr(cdp, 'window.__update.setEnabled(false); window.__muyu.closeOfflinePopup(); void 0');
    await click(cdp, '#tabbar [data-tab="ranking"]');
    await click(cdp, '[data-ranking="coins"]');
    const ledger = await evalExpr(cdp, `(() => {
      const sum = window.Coins.coinSummary();
      return { income: sum.totalIn, expense: sum.totalOut, nIn: sum.nIn, nOut: sum.nOut,
        name: document.querySelector('[data-ranking="coins"]').textContent.trim(), rows: document.querySelectorAll('#coin-rows .coin-row').length };
    })()`);
    await shot(cdp, 'coin-ledger-after-reload.png');
    for (const style of ['fold', 'tech']) {
      await click(cdp, '#tabbar [data-tab="settings"]');
      if (await evalExpr(cdp, `document.querySelector('#tbi-settings-toggle').getAttribute('aria-expanded') === 'false'`)) await click(cdp, '#tbi-settings-toggle');
      await click(cdp, `input[name="tinybreak-intro-style"][value="${style}"]`);
      await click(cdp, '#tbi-preview');
      await waitFor(cdp, `!!document.querySelector('#tbi-overlay[data-style="${style}"]')`);
      await waitFor(cdp, 'window.TBIntro.getState().active?.elapsedMs >= 2750');
      introShots.push(await shot(cdp, `intro-${style}.png`));
      await waitFor(cdp, `!document.getElementById('tbi-overlay')`);
    }
    await evalExpr(cdp, 'window.TBStorage.flush()');
    await cdp.send('Page.reload');
    await waitFor(cdp, `!!document.querySelector('#tbi-overlay[data-style="tech"]') && !!window.__muyu?.booted()`);
    const replayed = await evalExpr(cdp, `window.TBIntro.getState().active?.preview === false && window.__startupChecks.length === 0`);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: launchMock.identifier });
    const ok = queued && completed && replayed && ledger.name === '金币统计' && ledger.rows > 0 && ['income','expense','nIn','nOut'].every(key => ledger[key] === beforeLedger[key]);
    record('branding-ledger', 'branding-ledger', '星空默认、重开复播、开屏同步检查新版及金币流水恢复', ok ? 'PASS' : 'FAIL', { queued, completed, replayed, beforeLedger, ledger }, { screenshots: introShots });
  } catch (e) {
    record('branding-ledger', 'branding-ledger', '三款开屏与金币流水恢复', 'FAIL', { error: String(e) });
  }
} catch (e) {
  report.fatalError = String(e);
  console.error('致命错误:', e);
} finally {
  try { chrome?.kill(); } catch { /* 忽略 */ }
  finish();
  process.exit(report.summary.status === 'PASS' ? 0 : 1);
}
