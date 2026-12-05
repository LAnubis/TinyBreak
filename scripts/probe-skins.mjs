/* 临时探针：六套主题下 首页/数独 屏截图体检（用完可删） */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9523;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile')}`,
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

for (const skin of ['b', 'd', 'f', 'g', 'h', 'i']) {
  await ev(`window.__gamebox.setSkin('${skin}'); window.__gamebox.showView('hub')`);
  await sleep(250);
  await shot(`probe-skin-${skin}-hub.png`);
  await ev(`window.__gamebox.showView('sudokugame')`);
  await sleep(250);
  await shot(`probe-skin-${skin}-game.png`);
}
chrome.kill();
process.exit(0);
