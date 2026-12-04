#!/usr/bin/env node
/**
 * 2048 demo 端到端验证命令（真实执行，非编译推断）
 * ═══════════════════════════════════════════════════════════════
 * 用法：
 *   node scripts/verify.mjs [--out <report.json>] [--shots <dir>]
 *
 * 默认输出：build/selftest/verify-report.json + build/selftest/shots/*.png
 * （构建自测记录写在 qa/ 之外；正式 qa/verification.json 由 game-qa 盲玩后
 *   运行同一条命令加 --out qa/verification.json 写入）
 *
 * 覆盖 game-qa 六项检查：launch / render / input / coreLoop / outcome / restart
 * 执行方式：无头 Chrome（无窗口）+ CDP 真实输入事件（键盘/触摸/鼠标）+ 截图。
 * 无论成败报告整份重写，不预填、不残留旧结果。
 *
 * 声明：状态改动全部走真实输入事件；window.__game2048 测试接口仅用于
 * ①纯逻辑边界断言（slideLine）②场景构造（setupBoard：胜负弹层路径）
 * ③只读状态观察（snapshot/evaluateMove），并如实记录在报告 evidence 里。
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

/* ── 参数 ── */
const argv = process.argv.slice(2);
function argVal(name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const OUT = path.resolve(ROOT, argVal('--out', 'build/selftest/verify-report.json'));
const SHOTS = path.resolve(ROOT, argVal('--shots', 'build/selftest/shots'));
mkdirSync(path.dirname(OUT), { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 3, mobile: true };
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
  const res = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  });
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
    } catch { /* 上下文切换时短暂失败，继续轮询 */ }
    if (Date.now() - t0 > timeoutMs) throw new Error(`waitFor 超时: ${expression.slice(0, 80)}`);
    await sleep(intervalMs);
  }
}

const KEYS = {
  left: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
};
async function pressKey(cdp, dir) {
  const k = KEYS[dir];
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
}
async function click(cdp, selector) {
  const pt = await evalExpr(cdp, `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('no element ${selector}');const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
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
  const file = path.join(SHOTS, name);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return path.relative(ROOT, file).replaceAll('\\', '/');
}
async function settle(cdp) {
  await waitFor(cdp, 'window.__game2048 && !window.__game2048.snapshot().busy', 4000);
}

/* ── 报告骨架（只在收尾时写盘，整份重写） ── */
const report = {
  tool: '2048-demo-verify',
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
}

/* ── 主流程 ── */
let chrome = null;
try {
  const url = pathToFileURL(ENTRY).href + '?seed=42&fast=1';
  console.log(`启动无头 Chrome: ${url}`);

  chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--incognito',                       // 每次运行干净存储（刷新恢复检查仍在会话内存中生效）
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile')}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    '--hide-scrollbars',
    url,
  ], { stdio: 'ignore' });

  // 等待 DevTools 端点就绪
  let wsUrl = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
    } catch { /* Chrome 未就绪 */ }
  }
  if (!wsUrl) throw new Error('Chrome DevTools 端点 20s 内未就绪');

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  const cdp = new CDP(ws);

  /* 收集控制台错误与外部网络请求 */
  const consoleErrors = [];
  const externalRequests = [];
  cdp.on('Runtime.exceptionThrown', (p) => consoleErrors.push(p.exceptionDetails?.text ?? 'exception'));
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push(JSON.stringify(p.args?.map(a => a.value ?? a.description) ?? [])); });
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') consoleErrors.push(p.entry.text); });
  cdp.on('Network.requestWillBeSent', (p) => { if (/^https?:/i.test(p.request.url)) externalRequests.push(p.request.url); });

  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORT);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  /* ── 1/6 launch ── */
  let launchOk = false;
  try {
    await waitFor(cdp, "document.readyState === 'complete' && !!window.__game2048", 15000);
    await sleep(300);
    const title = await evalExpr(cdp, 'document.title');
    const config = await evalExpr(cdp, 'JSON.parse(JSON.stringify(window.__game2048.config))');
    report.runtime.url = url;
    report.runtime.gameConfig = config;   // 调参表证据
    const errs = consoleErrors.slice();
    const ext = externalRequests.slice();
    const ok = title === '2048 Demo' && errs.length === 0 && ext.length === 0;
    record('launch', 'launch', '页面加载、无报错、零外部请求（离线可用）', ok ? 'PASS' : 'FAIL',
      { title, consoleErrors: errs, externalRequests: ext });
    launchOk = ok || title === '2048 Demo'; // 只要页面在，继续后续检查
  } catch (e) {
    record('launch', 'launch', '页面加载', 'FAIL', { error: String(e) });
    throw e;
  }

  /* ── 2/6 render ── */
  try {
    const snap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const cells = await evalExpr(cdp, "document.querySelectorAll('#board .cell').length");
    const tiles = await evalExpr(cdp, "document.querySelectorAll('#board .tile').length");
    const ok = snap.size === 4 && snap.tilesCount === 2 && tiles === 2 && cells === 16
      && snap.board.flat().every((v) => v === 0 || v === 2 || v === 4) && snap.score === 0;
    const shots = [await shot(cdp, '01-render.png')];
    record('render', 'render', '棋盘 4×4 渲染、开局恰 2 个方块', ok ? 'PASS' : 'FAIL',
      { board: snap.board, tilesCount: snap.tilesCount, cells, tileEls: tiles }, { screenshots: shots });
  } catch (e) {
    record('render', 'render', '棋盘渲染', 'FAIL', { error: String(e) });
  }

  /* ── 3/6 input ── */
  try {
    const shots = [];
    const before = await evalExpr(cdp, 'window.__game2048.snapshot()');
    // 键盘：找一个有效方向真实按键
    let keyMove = null;
    for (const dir of ['left', 'up', 'right', 'down']) {
      await pressKey(cdp, dir);
      await settle(cdp);
      const s = await evalExpr(cdp, 'window.__game2048.snapshot()');
      if (s.moveCount > before.moveCount) { keyMove = dir; break; }
    }
    const afterKey = await evalExpr(cdp, 'window.__game2048.snapshot()');
    // 触摸滑动：找一个有效方向真实滑动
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
    shots.push(await shot(cdp, '02-after-input.png'));
    const ok = keyMove !== null && afterKey.moveCount > before.moveCount && afterKey.tilesCount === 3 && swipeOk;
    record('input', 'input', '键盘方向键 + 触摸滑动均产生有效移动', ok ? 'PASS' : 'FAIL',
      { keyMoveDir: keyMove, moveCount: `${before.moveCount} -> ${afterKey.moveCount}`, tilesAfterFirstMove: afterKey.tilesCount, swipeDir, swipeProducedMove: swipeOk },
      { screenshots: shots });
  } catch (e) {
    record('input', 'input', '输入通路', 'FAIL', { error: String(e) });
  }

  /* ── 4/6 coreLoop（边界回归 + 计分 + 存档恢复 + 真实对局） ── */
  try {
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
      units.push({ input: c.line, expected: c.expect, actual: res.out, expectedGained: c.gained, actualGained: res.gained, ok });
    }

    // 无效移动：不生成、不计分、不耗步
    await evalExpr(cdp, `window.__game2048.setupBoard([[2,0,0,0],[2,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    const invBefore = await evalExpr(cdp, 'window.__game2048.snapshot()');
    await pressKey(cdp, 'left');
    await sleep(250);
    const invAfter = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const invalidOk = invAfter.tilesCount === invBefore.tilesCount && invAfter.moveCount === invBefore.moveCount && invAfter.score === invBefore.score;

    // 计分 = 合并值累计（真实按键）：[2,2] -> 4 分；[4,4,8] -> 8 分
    await evalExpr(cdp, `window.__game2048.setupBoard([[2,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], {score: 0})`);
    await pressKey(cdp, 'left'); await settle(cdp);
    const score1 = await evalExpr(cdp, 'window.__game2048.snapshot().score');
    await evalExpr(cdp, `window.__game2048.setupBoard([[4,4,8,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], {score: 0})`);
    await pressKey(cdp, 'left'); await settle(cdp);
    const s2 = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const scoreOk = score1 === 4 && s2.score === 8 && JSON.stringify(s2.board[0].slice(0, 2)) === JSON.stringify([8, 8]);

    // 生成概率 90/10（真实 spawnValue 代码路径，统计 2000 次）
    const dist = await evalExpr(cdp, 'window.__game2048.simulateSpawns(2000)');
    const distOk = dist.twoRatio >= 0.85 && dist.twoRatio <= 0.95;

    // 刷新恢复：真实 reload 后状态一致
    const pre = await evalExpr(cdp, 'window.__game2048.snapshot()');
    await cdp.send('Page.reload');
    await waitFor(cdp, '!!window.__game2048', 15000);
    await settle(cdp);
    const post = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const persistOk = JSON.stringify(pre.board) === JSON.stringify(post.board) && pre.score === post.score && pre.moveCount === post.moveCount;

    // 真实对局：贪心自动玩到终局（种子局，可复现）
    await evalExpr(cdp, 'window.__game2048.restart()');
    await settle(cdp);
    const shots = [];
    let moves = 0, winSeenReal = false, overSeenReal = false;
    for (let i = 0; i < 900; i++) {
      const evs = await evalExpr(cdp, "['left','down','right','up'].map(d=>({d, ...window.__game2048.evaluateMove(d)}))");
      const valid = evs.filter((e) => e.changed);
      if (!valid.length) break;
      valid.sort((a, b) => (b.emptyAfter * 10 + b.gained) - (a.emptyAfter * 10 + a.gained));
      await pressKey(cdp, valid[0].d);
      moves++;
      if (i % 25 === 0) await settle(cdp); // 允许动画追帧
      await waitFor(cdp, '!window.__game2048.snapshot().busy', 4000);
      if (moves === 40) shots.push(await shot(cdp, '03-midgame.png'));
      const ov = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className}})()");
      if (!ov.hidden && ov.kind.includes('win')) {
        winSeenReal = true;
        await click(cdp, '#overlay-actions button:first-child'); // 继续挑战
        await sleep(150);
      }
      if (!ov.hidden && ov.kind.includes('over')) { overSeenReal = true; break; }
    }
    const finalSnap = await evalExpr(cdp, 'window.__game2048.snapshot()');
    shots.push(await shot(cdp, '04-autoplay-end.png'));
    const autoplayOk = moves > 20 && finalSnap.score >= 100;

    const ok = unitsOk && invalidOk && scoreOk && distOk && persistOk && autoplayOk;
    record('coreLoop', 'coreLoop', '边界合并/无效移动/计分/生成概率/刷新恢复/真实对局', ok ? 'PASS' : 'FAIL',
      {
        mergeUnits: units,
        invalidMoveNoSpawn: { ok: invalidOk, before: invBefore, after: invAfter },
        scoring: { ok: scoreOk, case22: score1, case448: { score: s2.score, firstRow: s2.board[0].slice(0, 2) } },
        spawnDistribution: { ...dist, ok: distOk, note: '2000 次采样，期望 twoRatio≈0.90' },
        refreshRestore: { ok: persistOk, pre: { score: pre.score, moveCount: pre.moveCount }, post: { score: post.score, moveCount: post.moveCount } },
        autoplay: { ok: autoplayOk, moves, finalScore: finalSnap.score, maxTile: Math.max(...finalSnap.board.flat()), winSeenReal, overSeenReal },
      },
      { screenshots: shots, testApis: ['slideLine(纯逻辑)', 'setupBoard(场景构造)', 'snapshot/evaluateMove(只读)', 'restart(真实重开)'] });
  } catch (e) {
    record('coreLoop', 'coreLoop', '核心循环', 'FAIL', { error: String(e) });
  }

  /* ── 5/6 outcome（两条终局路径） ── */
  try {
    // 胜利路径（构造 1024+1024，走真实按键合并）
    await evalExpr(cdp, `window.__game2048.setupBoard([[1024,1024,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]])`);
    await pressKey(cdp, 'left');
    await settle(cdp);
    const winOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className, text:o.textContent}})()");
    const winOk = !winOv.hidden && winOv.kind.includes('win');
    const winShot = await shot(cdp, '05-win.png');
    // 继续挑战后可继续玩
    await click(cdp, '#overlay-actions button:first-child');
    await sleep(150);
    const contOk = await evalExpr(cdp, "document.getElementById('overlay').classList.contains('hidden') && !window.__game2048.snapshot().over");

    // 失败路径（构造满盘死局，走真实按键触发判负）
    await evalExpr(cdp, `window.__game2048.setupBoard([[2,4,2,4],[4,2,4,2],[2,4,2,4],[4,2,4,2]])`);
    await pressKey(cdp, 'left');
    await sleep(250);
    const overOv = await evalExpr(cdp, "(()=>{const o=document.getElementById('overlay');return {hidden:o.classList.contains('hidden'), kind:o.className, text:o.textContent}})()");
    const overOk = !overOv.hidden && overOv.kind.includes('over');
    const overShot = await shot(cdp, '06-gameover.png');

    const ok = winOk && contOk && overOk;
    record('outcome', 'outcome', '胜利弹层可继续 / 满盘判负弹层', ok ? 'PASS' : 'FAIL',
      {
        win: { ok: winOk, overlay: winOv.text.slice(0, 60), scenario: 'setupBoard([1024,1024,...]) + 真实 ArrowLeft' },
        continueAfterWin: { ok: contOk },
        gameOver: { ok: overOk, overlay: overOv.text.slice(0, 60), scenario: 'setupBoard(满盘死局) + 真实 ArrowLeft 触发判负' },
      },
      { screenshots: [winShot, overShot] });
  } catch (e) {
    record('outcome', 'outcome', '终局路径', 'FAIL', { error: String(e) });
  }

  /* ── 6/6 restart（重开回初态 + 防误触两段确认） ── */
  try {
    // 弹层里的「再来一局」
    await click(cdp, '#overlay-actions button');
    await sleep(200);
    const afterOverlay = await evalExpr(cdp, 'window.__game2048.snapshot()');
    // 工具栏重开：两段确认（第一次=武装确认，第二次=执行）
    await click(cdp, '#btn-restart');
    await sleep(100);
    const armedText = await evalExpr(cdp, "document.getElementById('btn-restart').textContent");
    await click(cdp, '#btn-restart');
    await sleep(200);
    const afterToolbar = await evalExpr(cdp, 'window.__game2048.snapshot()');
    const ok = afterOverlay.tilesCount === 2 && afterOverlay.score === 0 && afterOverlay.moveCount === 0
      && armedText.includes('确认')
      && afterToolbar.tilesCount === 2 && afterToolbar.score === 0 && afterToolbar.moveCount === 0;
    const shots = [await shot(cdp, '07-restart.png')];
    record('restart', 'restart', '重开回初态（弹层按钮 + 工具栏两段确认防误触）', ok ? 'PASS' : 'FAIL',
      { afterOverlayButton: { tiles: afterOverlay.tilesCount, score: afterOverlay.score, moveCount: afterOverlay.moveCount }, confirmButtonText: armedText, afterToolbarRestart: { tiles: afterToolbar.tilesCount, score: afterToolbar.score, moveCount: afterToolbar.moveCount } },
      { screenshots: shots });
  } catch (e) {
    record('restart', 'restart', '重开', 'FAIL', { error: String(e) });
  }
} catch (e) {
  report.fatalError = String(e);
  console.error('致命错误:', e);
} finally {
  try { chrome?.kill(); } catch { /* 忽略 */ }
  finish();
  process.exit(report.summary.status === 'PASS' ? 0 : 1);
}
