/* 倒水动画视觉验证（第 79 轮，"修完自己测试看下"）：
 * 触发一次倒水，在动画窗口内截图（抬瓶倾斜/液柱可见），
 * 并断言动画元素真实存在于 DOM——上一版动画被 render() 重建抹掉，此处长期把守。
 * 用法：node scripts/probe-wsort-anim.mjs */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9532;
const WEB = 8337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-wsortanim')}`,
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
  const ready = await ev("document.readyState === 'complete' && !!window.__wsort");
  if (ready === true) break;
  await sleep(300);
}
await ev("window.__gamebox.showView('wsortgame')");

// 摆盘：b0 顶部两个 1 → 倒入空瓶 b2（动画向右）
await ev(`window.__wsort.setupLevel({ levelIndex: 0, bottles: [[0,0,1,1],[1,1,0,0],[]], par: 3 })`);
await sleep(150);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="0"]').click()`);
await sleep(80);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="2"]').click()`);

// 动画窗口内断言 + 双时点截图（水柱 520ms、液滴 3×95ms 错峰）
await sleep(140);
const anim = await ev(`(() => ({
  pourClass: document.querySelectorAll('.ws-bottle.pour-left, .ws-bottle.pour-right').length,
  arc: document.querySelectorAll('.ws-stream-svg .ws-arc').length,
  shine: document.querySelectorAll('.ws-stream-svg .ws-arc-shine').length,
  drops: document.querySelectorAll('.ws-drop').length,
}))()`);
const msg = await send('Page.captureScreenshot', { format: 'png' });
const data = msg.result && msg.result.data;
if (data) {
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '31-wsort-pour-anim.png'), Buffer.from(data, 'base64'));
  console.log('水流早段截图: build/selftest/shots/31-wsort-pour-anim.png');
}
await sleep(200);
const msgFlow = await send('Page.captureScreenshot', { format: 'png' });
const dataFlow = msgFlow.result && msgFlow.result.data;
if (dataFlow) {
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '35-wsort-pour-flow.png'), Buffer.from(dataFlow, 'base64'));
  console.log('水流中段截图: build/selftest/shots/35-wsort-pour-flow.png');
}
const ok = anim.pourClass === 1 && anim.arc === 1 && anim.shine === 1 && anim.drops >= 2;
console.log(`倒水动画元素：倾斜瓶 ${anim.pourClass} · 水柱 ${anim.arc}+高光 ${anim.shine} · 液滴 ${anim.drops} → ${ok ? '✅ 水流真实存在' : '✗ 水流缺失'}`);
// 液面刻度验证（第 80 轮）：1/3/4 格应分别占瓶高 1/4 附近——曾因 flex:1 平分把 1 格画成满瓶
await ev(`window.__wsort.setupLevel({ levelIndex: 0, bottles: [[3], [1,1,2], [0,0,0,0], []] })`);
await sleep(150);
const units = await ev(`(() => {
  const q = (i) => {
    const b = document.querySelector('#ws-board .ws-bottle[data-idx="' + i + '"]');
    const segs = b.querySelectorAll('.ws-seg');
    const h = b.getBoundingClientRect().height;
    return [...segs].map((s) => +(s.getBoundingClientRect().height / h).toFixed(2));
  };
  return { one: q(0), three: q(1), four: q(2) };
})()`);
const msg2 = await send('Page.captureScreenshot', { format: 'png' });
const data2 = msg2.result && msg2.result.data;
if (data2) {
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '32-wsort-units.png'), Buffer.from(data2, 'base64'));
  console.log('液面刻度截图: build/selftest/shots/32-wsort-units.png');
}
const unitOk = units.one.every((r) => r > 0.18 && r < 0.30)
  && units.three.every((r) => r > 0.18 && r < 0.30)
  && units.four.every((r) => r > 0.18 && r < 0.30);
console.log(`液面刻度：1格=${units.one} 3格=${units.three} 4格=${units.four} → ${unitOk ? '✅ 每格 1/4 瓶' : '✗ 刻度不对（应≈0.25/格）'}`);

// 封口光影（第 90 轮）：满瓶瞬间光环/高光/星屑出现，随后消散
await ev(`window.__wsort.setupLevel({ levelIndex: 0, bottles: [[0,0,1,1],[1,1,0,0],[]], par: 3 })`);
await sleep(120);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="0"]').click()`);
await sleep(60);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="2"]').click()`); // 倒出 1
await sleep(420);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="1"]').click()`);
await sleep(60);
await ev(`document.querySelector('#ws-board .ws-bottle[data-idx="0"]').click()`); // 并入 → 封口
await sleep(150);
const seal = await ev(`(() => ({
  glow: document.querySelectorAll('.ws-seal-glow').length,
  sweep: document.querySelectorAll('.ws-seal-sweep').length,
  sparks: document.querySelectorAll('.ws-spark').length,
}))()`);
const msgSeal = await send('Page.captureScreenshot', { format: 'png' });
const dataSeal = msgSeal.result && msgSeal.result.data;
if (dataSeal) {
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '36-wsort-seal.png'), Buffer.from(dataSeal, 'base64'));
  console.log('封口光影截图: build/selftest/shots/36-wsort-seal.png');
}
const sealOk = seal.glow === 1 && seal.sweep === 1 && seal.sparks >= 3;
console.log(`封口光影：光环 ${seal.glow} · 扫光 ${seal.sweep} · 星屑 ${seal.sparks} → ${sealOk ? '✅ 光影绽放' : '✗ 光影缺失'}`);

chrome.kill();
server.kill();
process.exit(ok && unitOk && sealOk ? 0 : 1);
