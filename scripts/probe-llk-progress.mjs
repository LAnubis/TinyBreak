/* 临时探针：复现"通一关→重进→应弹提示"流程（含重启模拟） */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9525;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile')}`,
  '--window-size=390,844', 'http://127.0.0.1:8321/index.html'], { stdio: 'ignore' });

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

await send('Runtime.enable');
await send('Page.enable');
await ev("document.readyState === 'complete' && !!window.__llk && !!window.__gamebox");

// ① 通第一关（直接走结算链，和真实通关同一函数）
const step1 = await ev(`(() => {
  window.__llk.setupBoard(${JSON.stringify((() => { const g = Array.from({ length: 8 }, () => new Array(8).fill(0)); g[1][1] = 1; g[1][2] = 1; return g; })())}, 0);
  window.__llk.tapTile(1, 1);
  window.__llk.tapTile(1, 2);
  return { progress: window.__llk.levelInfo().progress, over: window.__llk.snapshot().over };
})()`);
console.log('通一关后:', JSON.stringify(step1));

// ② 退出 + 冲刷 + 重启（reload 模拟杀进程重开）
await ev('window.TBStorage.flush()');
await send('Page.reload');
await sleep(900);
await ev("document.readyState === 'complete' && !!window.__llk && !!window.__gamebox");

// ③ 重进：菜单 → 点开始闯关 → 提示框该不该弹
const step3 = await ev(`(() => {
  const info = window.__llk.levelInfo();
  window.__gamebox.showView('llk');
  document.getElementById('llk-start').click();
  return new Promise((res) => setTimeout(() => {
    res({
      info,
      promptVisible: !document.getElementById('lvlp-dialog').classList.contains('hidden'),
      promptTitle: (document.getElementById('lvlp-title') || {}).textContent || '',
    });
  }, 300));
})()`);
console.log('重进后:', JSON.stringify(step3));
chrome.kill();
process.exit(0);
