/* 一次性：拍大厅游戏卡（含 文言诗词大冒险 推荐标）→ build/selftest/shots/hub-poem-card.png */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 8335;
mkdirSync('build/selftest/shots', { recursive: true });

const chrome = spawn(CHROME, [`--headless=new`, `--remote-debugging-port=${PORT}`, '--disable-gpu', '--no-first-run', '--user-data-dir=' + process.env.TEMP + '\\tb-card-shot', 'about:blank'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));

async function cdp() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  return { ws, send };
}
const { ws, send } = await cdp();
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: `http://127.0.0.1:8322/index.html?seed=42&fast=1` });
await new Promise((r) => setTimeout(r, 3500));
await send('Runtime.evaluate', { expression: `(() => { document.querySelector('#game-grid')?.scrollIntoView(); return 1; })()` });
await new Promise((r) => setTimeout(r, 600));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('build/selftest/shots/hub-poem-card.png', Buffer.from(shot.data, 'base64'));
const txt = await send('Runtime.evaluate', { expression: `document.getElementById('game-grid') ? [...document.querySelectorAll('#game-grid .game-card')].map(c => c.textContent.trim().slice(0, 30)).join(' | ') : 'no grid'`, returnByValue: true });
console.log('cards:', txt.result && txt.result.value);
// 入口分类选择层实景（第 119 轮）
await send('Runtime.evaluate', { expression: `window.__gamebox.showView('poem')` });
await new Promise((r) => setTimeout(r, 700));
const shot2 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('build/selftest/shots/poem-landing.png', Buffer.from(shot2.data, 'base64'));
console.log('已保存 build/selftest/shots/poem-landing.png');
ws.close();
chrome.kill();
console.log('已保存 build/selftest/shots/hub-poem-card.png');
process.exit(0);
