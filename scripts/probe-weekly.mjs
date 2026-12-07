/* 本周战报卡片体检（第 111 轮视觉美化）：造一周历史后点「战报」导出 PNG。
 * 用法：node scripts/probe-weekly.mjs   （file:// 直开 build/app/index.html?fast=1）
 * 产出 build/selftest/shots/probe-weekly-card.png（卡片本体）+ probe-weekly-overlay.png（弹层实景） */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9527;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(ROOT, 'build', 'selftest', 'shots'), { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-weekly')}`,
  '--window-size=390,844', pathToFileURL(path.join(ROOT, 'build', 'app', 'index.html')).href + '?fast=1&seed=7'], { stdio: 'ignore' });

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
  } catch {}
}
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0; const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.text || 'exc');
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', name), Buffer.from(data, 'base64'));
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev("document.readyState === 'complete' && !!window.__gamebox");
await sleep(500);

// 造一周历史：三家游戏不同盘数/时长 + 金币收支流水
const hist = await ev(`(() => {
  const C = window.Coins;
  C.state.wallet = 585;
  const plays = [['suika', 420000], ['suika', 260000], ['suika', 130000], ['sudoku', 300000], ['sudoku', 90000], ['gomoku', 45000]];
  for (const [g, ms] of plays) { C.playStart(g); C.playEnd(g, ms); }
  const now = Date.now();
  for (const d of [120, 50, 30, -80, -15]) C.state.coinLog.push({ t: now - 3600000, d, tag: 'probe' });
  return { plays: plays.length };
})()`);
await ev(`window.__gamebox.showView('hub'); window.__gamebox.renderHub();`);
await sleep(400);
await shot('probe-weekly-hub.png');

// 点「战报」→ 导出卡片 PNG 本体（可见性必须查 rect，不能只查 class——第 111 轮踩过坑）
await ev(`document.getElementById('wk-report').click()`);
await sleep(300);
const card = await ev(`(() => {
  const img = document.getElementById('weekly-img');
  const o = document.getElementById('weekly-overlay');
  const r = o.getBoundingClientRect();
  return {
    src: img.src,
    overlayOpen: !o.classList.contains('hidden') && getComputedStyle(o).display !== 'none' && r.width > 100 && r.height > 100,
  };
})()`);
if (card.src && card.src.startsWith('data:image/png;base64,')) {
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', 'probe-weekly-card.png'), Buffer.from(card.src.slice(22), 'base64'));
}
await shot('probe-weekly-overlay.png');

// 宽窗口对照（第 111 轮追加修复）：.prompt 铺满整窗而 #app 限宽 480px，
// 战报图曾在大窗下爆炸到上千像素——宽窗截图核对尺寸收敛
await ev(`document.getElementById('weekly-close').click()`);
await sleep(150);
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(300);
await ev(`document.getElementById('wk-report').click()`);
await sleep(300);
const wide = await ev(`(() => {
  const img = document.getElementById('weekly-img');
  const r = img.getBoundingClientRect();
  return { imgW: Math.round(r.width), imgH: Math.round(r.height), winW: window.innerWidth };
})()`);
await shot('probe-weekly-desktop.png');
console.log(JSON.stringify({ hist, overlayOpen: card.overlayOpen, cardSaved: !!card.src, wide, errors }, null, 1));
chrome.kill();
process.exit(0);
