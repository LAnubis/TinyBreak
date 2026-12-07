/* 诗书闯关 · 小屏/布局体检：360 / 390 / 430 三档宽度实测各页
 * 验收口径（需求 §16.5）：不横向滚动；选项高度 ≥48px；题干不溢出。
 * 用法：node scripts/probe-poem.mjs   产出 build/selftest/shots/probe-poem-*.png + 控制台 JSON */
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9529;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(ROOT, 'build', 'selftest', 'shots'), { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-poem')}`,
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
await ev("document.readyState === 'complete' && !!window.__gamebox && !!window.__poem");
await sleep(400);

/** 各页布局量测：横向滚动 / 选项高度（只算可见项，含飞花令字块）/ 题干溢出 */
const measure = async (label) => ev(`(() => {
  const vw = document.documentElement.clientWidth;
  const hOverflow = document.documentElement.scrollWidth > vw + 1;
  const q = document.getElementById('pm-qcard');
  const box = document.getElementById('pm-options');
  const btns = [...document.querySelectorAll('#pm-options .pm-opt, #pm-boss .boss-opt')];
  const opts = btns.map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h > 0);
  return {
    label: ${JSON.stringify(label)}, vw, hOverflow,
    qOverflow: q && !q.classList.contains('hidden') ? q.scrollWidth > q.clientWidth + 1 : false,
    optHeights: opts,
    optMinOk: opts.length ? Math.min(...opts) >= 48 : true,
    dom: box ? { count: box.children.length, display: getComputedStyle(box).display, cols: getComputedStyle(box).gridTemplateColumns, w: Math.round(box.getBoundingClientRect().width), btnW: btns.map((b) => Math.round(b.getBoundingClientRect().width)) } : null,
  };
})()`);

const results = [];
for (const [w, h] of [[360, 780], [390, 844], [430, 932]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await sleep(250);
  // 章节页
  await ev(`window.__gamebox.showView('poem'); window.GamePoem.showPane('chapters')`);
  await sleep(200);
  results.push(await measure(`chapters@${w}`));
  await shot(`probe-poem-${w}-chapters.png`);
  // 地图
  await ev(`window.GamePoem.showPane('map')`);
  await sleep(200);
  results.push(await measure(`map@${w}`));
  await shot(`probe-poem-${w}-map.png`);
  // 答题（第 1 关）
  await ev(`window.__poem.startLevel(0)`);
  await sleep(250);
  results.push(await measure(`quiz@${w}`));
  await shot(`probe-poem-${w}-quiz.png`);
  // 补字题（6 字块）：答对第 1 题后到达 fill 题（编排 [接句,补字,识人,接句,释义]）
  await ev(`window.__poem.answerCorrect()`);
  await sleep(950);
  results.push(await measure(`fill@${w}`));
  await shot(`probe-poem-${w}-fill.png`);
  // 飞花令（真实轮次优先，无则注入）
  await ev(`(() => {
    for (let i = 0; i <= 8; i++) window.__poem.state.cleared[i] = true;
    const rounds = (window.PoemPack.feihua || {})['9'] || [{ keyword: '月', options: [{ line: '床前明月光', has: true }, { line: '举头望明月', has: true }, { line: '月落乌啼霜满天', has: true }, { line: '春眠不觉晓', has: false }, { line: '白毛浮绿水', has: false }, { line: '汗滴禾下土', has: false }] }, { keyword: '花', options: [{ line: '花落知多少', has: true }, { line: '感时花溅泪', has: true }, { line: '花重锦官城', has: true }, { line: '床前明月光', has: false }, { line: '白毛浮绿水', has: false }, { line: '锄禾日当午', has: false }] }, { keyword: '春', options: [{ line: '春眠不觉晓', has: true }, { line: '春风不度玉门关', has: true }, { line: '春风吹又生', has: true }, { line: '床前明月光', has: false }, { line: '汗滴禾下土', has: false }, { line: '更上一层楼', has: false }] }];
    return window.__poem.startBoss(9, rounds);
  })()`);
  await sleep(250);
  results.push(await measure(`boss@${w}`));
  await shot(`probe-poem-${w}-boss.png`);
  // 诗卡图鉴 + 详情 + 每日
  await ev(`window.__gamebox.showView('poem'); window.__poem.unlockCard('jingyesi'); window.GamePoem.showPane('cards')`);
  await sleep(200);
  results.push(await measure(`cards@${w}`));
  await shot(`probe-poem-${w}-cards.png`);
  await ev(`window.GamePoem.showDetail('jingyesi')`);
  await sleep(200);
  results.push(await measure(`detail@${w}`));
  await shot(`probe-poem-${w}-detail.png`);
  await ev(`document.getElementById('pd-close').click(); window.GamePoem.showPane('daily')`);
  await sleep(200);
  results.push(await measure(`daily@${w}`));
  await shot(`probe-poem-${w}-daily.png`);
}

console.log(JSON.stringify({ results, errors }, null, 1));
chrome.kill();
process.exit(0);
