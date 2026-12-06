/* 五子棋边界点击实测（第 82 轮，"棋子可以放到棋盘外面去"）：
 * 对棋盘矩形内外的多个点位真实派发点击，记录每击后的落子变化——
 * 用数据定位"盘外落子"的确切路径。
 * 用法：node scripts/probe-gomoku-edge.mjs */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9533;
const WEB = 8338;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-gmedge')}`,
  '--window-size=390,844', `http://127.0.0.1:${WEB}/index.html?fast=1`], { stdio: 'ignore' });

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
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value ?? r.result?.value;
};
await send('Runtime.enable');
for (let i = 0; i < 100; i++) {
  const ready = await ev("document.readyState === 'complete' && !!window.__gomoku && !!window.__gamebox");
  if (ready === true) break;
  await sleep(300);
}
await ev("window.__gamebox.showView('gomokugame')");
await ev("window.__gomoku.setupBoard(Array.from({length:15},()=>new Array(15).fill(0)), 1, { mode: 'pvp' })");
await sleep(150);

const rect = await ev(`(() => { const r = document.getElementById('gm-board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
console.log('gm-board 矩形:', JSON.stringify(rect));

// 测试点位：左上角内沿 / 第一条线外侧半步 / 框外 8px / 左边线上方 / 右下角外
const step = rect.w / 16;
const pts = [
  ['左上角(0,0)', rect.x + 1, rect.y + 1],
  ['左边框内半步(0.6步)', rect.x + step * 0.6, rect.y + rect.h * 0.5],
  ['框外左 8px', rect.x - 8, rect.y + rect.h * 0.5],
  ['框外上 8px', rect.x + rect.w * 0.5, rect.y - 8],
  ['左线外侧(0.9步)', rect.x + step * 0.9, rect.y + step * 8],
  ['右下角外 8px', rect.x + rect.w + 8, rect.y + rect.h + 8],
  ['第一个交叉(1步,1步)', rect.x + step, rect.y + step],
];
for (const [label, x, y] of pts) {
  const before = await ev(`(() => { const b = window.__gomoku.snapshot().board; const s = new Set(); for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) if (b[r][c] !== 0) s.add(r + ',' + c); return [...s]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(120);
  const after = await ev(`(() => { const b = window.__gomoku.snapshot().board; const s = new Set(); for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) if (b[r][c] !== 0) s.add(r + ',' + c); return [...s]; })()`);
  const added = after.filter((k) => !before.includes(k));
  console.log(`${label}: ${added.length ? '落子 @ ' + added.join(' / ') : '未落子'}`);
}

chrome.kill();
server.kill();
process.exit(0);
