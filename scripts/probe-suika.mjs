/* 水果合成（suika）真实引擎整局试玩（第 59 轮）：
 * 自起 serve + 无头 Chrome，贪婪策略真实投放 5 局，
 * 验证物理稳定（无 NaN/飞出）、合成链可玩性（≥1 局合成 128+）、判负节奏。
 * 用法：node scripts/probe-suika.mjs [局数]   （默认 5 局） */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9528;
const WEB = 8333;
const GAMES = process.argv[2] ? parseInt(process.argv[2], 10) : 5;
const RANDOM = process.argv[3] === 'random'; // 随机策略 ≈ 休闲玩家手感对照
const MODE = process.argv[4] || 'easy';     // 难度档 easy|medium|hard（第 69 轮）
const MAXD = process.argv[5] ? parseInt(process.argv[5], 10) : 160; // 投放预算（第 94 轮：清洁物理后 160 投只是中局）
const TRAJ = process.argv.includes('traj');  // 轨迹模式：每 20 投打印堆顶高度
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 自起无头服务器
const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-suika')}`,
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
  const ready = await ev("document.readyState === 'complete' && !!window.__suika && !!window.__gamebox");
  if (ready === true) break;
  await sleep(300);
}
await ev("window.__gamebox.showView('suikagame')");

const W = 360;
/* 贪婪策略：优先投向同级果（促成合成）；否则投向堆面更低的一侧压平堆叠 */
function chooseX(s) {
  if (RANDOM) return 30 + Math.random() * (W - 60);
  const held = s.queue[0];
  const same = s.fruits.filter((f) => f.level === held);
  if (same.length) {
    const t = same.reduce((a, f) => (f.y > a.y ? f : a), same[0]);
    return Math.max(30, Math.min(W - 30, t.x + ((Math.random() * 12) - 6)));
  }
  const left = s.fruits.filter((f) => f.x < W / 2);
  const right = s.fruits.filter((f) => f.x >= W / 2);
  const top = (arr) => (arr.length ? Math.max(...arr.map((f) => f.y - f.r)) : -Infinity); // 堆面（y 越小堆越高）
  const l = top(left), r = top(right);
  if (l === -Infinity && r === -Infinity) return W / 2;
  if (l === -Infinity) return W * 0.25;
  if (r === -Infinity) return W * 0.75;
  return l <= r ? W * 0.75 + (Math.random() * 40 - 20) : W * 0.25 + (Math.random() * 40 - 20);
}

console.log(`== 水果合成真实试玩（${RANDOM ? '随机' : '贪婪'}策略 ${GAMES} 局，${MODE} 档，fast=1） ==`);
console.log('局 | 分数 | 最大果 | 合成次数 | 投放 | 结果 | NaN | 果数 | 堆顶y');
const results = [];
for (let g = 0; g < GAMES; g++) {
  await ev(`window.__suika.newGame(${JSON.stringify(MODE)})`);
  let nanOk = true;
  const traj = [];
  for (let drop = 0; drop < MAXD; drop++) {
    const s = await ev('window.__suika.snapshot()');
    if (s.error) { nanOk = false; break; }
    if (s.over) break;
    const RADII0 = [17, 24, 30, 36, 43, 52, 59, 67, 78, 89, 103];
    const top0 = s.fruits.length ? Math.round(Math.min(...s.fruits.map((f) => f.y - RADII0[f.level - 1]))) : 580;
    traj.push({ d: drop, top: top0 });
    if (TRAJ && drop % 20 === 0) console.log(`  [G${g + 1}] 投 ${drop} · 堆顶 ${top0} · 果 ${s.fruits.length}`);
    const x = chooseX(s);
    await ev(`window.__suika.drop(${x.toFixed(1)})`);
    await ev('window.__suika.step(1800)'); // 真人投放节奏 ≈1.8s/投（判负缓冲 1.5s 需要余量）
    if (drop % 10 === 9) {
      const chk = await ev(`(() => { const s = window.__suika.snapshot(); return s.fruits.every((f) => Number.isFinite(f.x) && Number.isFinite(f.y) && f.x > -60 && f.x < 420 && f.y > -80 && f.y < 700); })()`);
      if (chk !== true) { nanOk = false; break; }
    }
  }
  const s = await ev('window.__suika.snapshot()');
  const name = ['', '樱桃', '草莓', '葡萄', '柠檬', '橘子', '苹果', '梨', '桃子', '菠萝', '哈密瓜', '西瓜', '椰子', '菠萝蜜', '火龙果', '山竹', '榴莲', '金西瓜'][Math.log2(s.maxFruit)] || String(s.maxFruit);
  const RADII = [17, 24, 30, 36, 43, 52, 59, 67, 78, 89, 103];
  const topY = s.fruits.length ? Math.round(Math.min(...s.fruits.map((f) => f.y - RADII[f.level - 1]))) : -1;
  const r = { score: s.score, maxFruit: s.maxFruit, merges: s.totalMerges, drops: s.drops, over: s.over, nanOk };
  results.push(r);
  console.log(`${g + 1} | ${s.score} | ${s.maxFruit}(${name}) | ${s.totalMerges} | ${s.drops} | ${s.over ? '判负' : '自停'} | ${nanOk ? '✅' : '❌'} | ${s.fruits.length} | ${topY}`);
  const crossings = [340, 300, 260, 220, 180, 140].map((th) => {
    const hit = traj.find((t) => t.top < th);
    return `<${th}@${hit ? hit.d + '投' : '-'}`;
  });
  console.log(`    越线映射: ${crossings.join(' · ')}`);
}

const best = results.reduce((a, r) => Math.max(a, r.maxFruit), 0);
const stable = results.every((r) => r.nanOk);
const pass = stable && (RANDOM || best >= 128);
console.log(`\n最大合成: ${best} · 稳定性: ${stable ? '全绿' : '有异常'} · 验收(${RANDOM ? '仅稳定性' : '≥1 局合成 128+'}): ${pass ? '✅ PASS' : '❌ FAIL'}`);

// 终局果堆实景（验证果与果接触无缝、碰撞视觉一致）
try {
  const msg = await send('Page.captureScreenshot', { format: 'png' });
  const data = msg.result && msg.result.data;
  if (!data) throw new Error('no data: ' + JSON.stringify(msg).slice(0, 120));
  const shotPath = path.join(ROOT, 'build', 'selftest', 'shots', '26-suika-pile.png');
  writeFileSync(shotPath, Buffer.from(data, 'base64'));
  console.log('果堆实景: build/selftest/shots/26-suika-pile.png');
} catch (e) { console.log('截图失败: ' + e); }

// 首页统计带实景（第 70 轮：有数据时展示最常玩/玩得最久；先造一条 ≥3s 真实记录绕过误触过滤）
try {
  await ev('window.Coins.playStart("suika")');
  await sleep(3300);
  await ev('window.Coins.playEnd()');
  await ev('window.__gamebox.showView("hub")');
  await sleep(400);
  const msg2 = await send('Page.captureScreenshot', { format: 'png' });
  const data2 = msg2.result && msg2.result.data;
  if (!data2) throw new Error('no data');
  writeFileSync(path.join(ROOT, 'build', 'selftest', 'shots', '27-home-band.png'), Buffer.from(data2, 'base64'));
  console.log('首页统计带: build/selftest/shots/27-home-band.png');
} catch (e) { console.log('截图失败: ' + e); }

chrome.kill();
server.kill();
process.exit(pass ? 0 : 1);
