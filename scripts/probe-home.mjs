/* 首页改版体检（第 110 轮 G1-A）：造一点游玩历史后截图，含浅色主题对照。
 * 用法：node scripts/probe-home.mjs   （file:// 直开 build/app/index.html?fast=1）
 * 产出 build/selftest/shots/probe-home-*.png */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9525;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(ROOT, 'build', 'selftest', 'shots'), { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-home')}`,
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

// 造历史：三家游戏各玩过，产生「最常玩/玩得最久」与卡片徽章
await ev(`(() => {
  const C = window.Coins;
  C.state.wallet = 585;
  const plays = [['suika', 420000], ['suika', 260000], ['sudoku', 300000], ['gomoku', 90000]];
  for (const [g, ms] of plays) { C.playStart(g); C.playEnd(g, ms); }
  return true;
})()`);
await ev(`window.__gamebox.renderHub(); window.__gamebox.showView('hub')`);
await sleep(500);
await shot('probe-home-g1a.png');

// 皮肤页对照（收藏徽章跳转目标 + 水果套系）
await ev(`window.__gamebox.switchTab('skins')`);
await sleep(350);
await shot('probe-home-g1a-skins.png');

// 浅色主题（明亮糖果）下同屏对比
await ev(`window.__gamebox.setSkin('b'); window.__gamebox.switchTab('hub')`);
await sleep(400);
await shot('probe-home-g1a-light.png');

// 数值自检：三件卡与收藏徽章
const info = await ev(`(() => ({
  weekly: (document.getElementById('weekly-card') || {}).textContent.replace(/\\s+/g, ' ').trim().slice(0, 60),
  sign: (document.getElementById('hub-sign-label') || {}).textContent,
  chip: (document.getElementById('hub-col-count') || {}).textContent,
  bandHidden: document.getElementById('home-stats-band').classList.contains('hidden'),
  ribbon: document.getElementById('daily-challenge').textContent.replace(/\\s+/g, ' ').trim().slice(0, 40),
}))()`);
console.log(JSON.stringify({ info, errors }, null, 1));
chrome.kill();
process.exit(0);
