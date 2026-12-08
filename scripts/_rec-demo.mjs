/* TapTap 实机演示录屏：CDP 抓帧（5fps）→ ffmpeg 合成 mp4（≥15s，9:21 竖屏）
 * 前置：scripts/serve.mjs 跑在 8322。产出 taptmp/frames/*.png → taptmp/gameplay-demo.mp4 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 8338;
const FPS = 5;
const FRAMES = 'taptmp/frames';
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--disable-gpu', '--no-first-run', `--user-data-dir=${process.env.TEMP}\\tb-rec2`, 'about:blank'], { stdio: 'ignore' });
let list = null;
for (let i = 0; i < 40 && !list; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch (e) { /* 还没起来 */ }
}
if (!list) { console.error('Chrome 未就绪'); process.exit(1); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

let frameNo = 0;
let recording = true;
async function snap() {
  if (!recording) return;
  const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  writeFileSync(`${FRAMES}/f${String(frameNo++).padStart(4, '0')}.jpg`, Buffer.from(s.data, 'base64'));
}
const tick = setInterval(() => { snap().catch(() => {}); }, 1000 / FPS);

async function ev(x) { return send('Runtime.evaluate', { expression: x, returnByValue: true }); }
async function click(sel) {
  const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  const v = r.result && r.result.value;
  if (!v) { console.log('miss', sel); return; }
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: v.x, y: v.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: v.x, y: v.y, button: 'left', clickCount: 1 });
}
async function key(k) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: 'http://127.0.0.1:8322/index.html?seed=42&fast=1' });
await wait(3500);

// 1) 大厅
await wait(2500);
// 2) 进文言诗词大冒险 → 分类选择
await click('#row-poem'); await wait(2200);
// 3) 选文言文 → 面板 → 开始
await click('#pm-go-wen'); await wait(1800);
await click('#pp-start'); await wait(1600);
// 4) 答题 4 题（点第一个选项，错误就点讲解继续）
for (let i = 0; i < 4; i++) {
  await click('#pm-options .pm-opt'); await wait(1100);
  await click('#fb-next'); await wait(400);
}
// 5) 返回：答题→面板→选择页→大厅
await click('#pm-back'); await wait(700);
await click('#poem-back'); await wait(900);
await click('#poem-back'); await wait(900);
// 6) 2048 玩几手
await click('#row-2048'); await wait(1500);
for (const k of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) { await key(k); await wait(420); }
await ev(`window.__gamebox.showView('hub')`); await wait(1000);
// 7) 合成大西瓜 掉几个
await click('#row-suika'); await wait(1600);
for (let i = 0; i < 5; i++) { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 195, y: 120, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 195, y: 120, button: 'left', clickCount: 1 }); await wait(1000); }
await ev(`window.__gamebox.showView('hub')`); await wait(1200);

recording = false;
await wait(300);
clearInterval(tick);
console.log('frames:', frameNo);
ws.close();
chrome.kill();
process.exit(0);
