/* 水果皮肤套系体检（第 110 轮）：皮肤店水果页 + 合成大西瓜画布逐套截图。
 * 用法：node scripts/probe-fruitskin.mjs   （需先 node scripts/serve.mjs --port=8080）
 * 产出 build/selftest/shots/probe-fruit-*.png */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9524;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(ROOT, 'build', 'selftest', 'shots'), { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-fskin')}`,
  '--window-size=390,844', pathToFileURL(path.join(ROOT, 'build', 'app', 'index.html')).href + '?fast=1'], { stdio: 'ignore' });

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
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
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
await sleep(400);

// 1) 皮肤店 · 水果页
await ev(`window.__gamebox.switchTab('skins'); document.querySelector('#skin-tabs [data-skin="fruit"]').click()`);
await sleep(500);
await shot('probe-fruit-shop.png');

// 2) 果园图鉴（套系跟随当前皮肤）
await ev(`window.__gamebox.switchTab('hub')`);
await sleep(200);
await ev(`document.querySelector('#suika-book-open').click()`);
await sleep(400);
await shot('probe-fruit-book.png');

// 3) 逐套进对局截图（给金币后全解锁）
for (const s of ['classic', 'candy', 'gold', 'ocean', 'neon']) {
  await ev(`window.__gamebox.switchTab('hub')`);
  await ev(`window.__gamebox.coins.wallet += 200; window.GameSuika.setFruitSkin('${s}')`);
  await sleep(300);
  await ev(`window.__gamebox.showView('suikagame'); window.__suika.newGame();
    window.__suika.setupState({ fruits: [{ level: 9, x: 90, y: 520 }, { level: 11, x: 200, y: 520 }, { level: 6, x: 150, y: 400 }, { level: 14, x: 265, y: 500 }], queue: [3, 7], drops: 6, score: 1200 })`);
  await sleep(700);
  await shot(`probe-fruit-game-${s}.png`);
}
chrome.kill();
process.exit(0);
