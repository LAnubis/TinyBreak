#!/usr/bin/env node
/* 临时探针：定位 verify 中"按键失效"现象（用完可删） */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9522;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile')}`,
  '--window-size=390,844', pathToFileURL(path.join(ROOT, 'build', 'app', 'index.html')).href + '?seed=42&fast=1'], { stdio: 'ignore' });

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
const press = async (key, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await ev("document.readyState === 'complete' && !!window.__game2048");

const probe = async (label) => {
  const s = await ev('window.__game2048.snapshot()');
  const viewGameHidden = await ev("document.getElementById('view-game').classList.contains('hidden')");
  await press('ArrowLeft', 37);
  await sleep(180);
  const s2 = await ev('window.__game2048.snapshot()');
  console.log(`${label}: viewHidden=${viewGameHidden} busy=${s.busy} over=${s.over} moveCount ${s.moveCount}->${s2.moveCount}`);
};

await probe('① 初始（大厅）');
await ev('window.__gamebox.showView("game")');
await probe('② 游戏视图');
await ev('window.__gamebox.showView("hub")');
await probe('③ 回大厅');
await ev('window.__gamebox.showView("game")');
await ev('window.__game2048.setupBoard([[2,0,0,0],[2,0,0,0],[0,0,0,0],[0,0,0,0]])');
await probe('④ 游戏视图 setup 后（左滑应无效）');

// 重载后再测（对应 verify 中"reload 后按键恢复"的谜团）
await send('Page.reload');
await sleep(800);
await ev("document.readyState === 'complete' && !!window.__game2048");
await probe('⑤ reload 后（默认视图）');
await ev('window.__gamebox.showView("game")');
await probe('⑥ reload 后进游戏视图');
chrome.kill();
process.exit(0);
