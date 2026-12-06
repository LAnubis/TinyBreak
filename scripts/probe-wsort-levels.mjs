/* 清泉分流 200 关全量可解审计（第 75 轮）：
 * 逐关生成并用求解器验证——「全部可解保证」的证据。
 * 用法：node scripts/probe-wsort-levels.mjs [起关] [止关]   （缺省 0..199） */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9530;
const WEB = 8335;
const FROM = process.argv[2] ? parseInt(process.argv[2], 10) : 0;
const TO = process.argv[3] ? parseInt(process.argv[3], 10) : 199;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-wsort')}`,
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

console.log(`== 清泉分流 ${FROM + 1}~${TO + 1} 关全量可解审计 ==`);
let bad = 0;
let parMin = Infinity, parMax = 0, parSum = 0;
const colorsSeen = {};
const bands = {}; // 20 关一段：难度曲线
for (let li = FROM; li <= TO; li++) {
  const r = await ev(`(() => { const lv = window.__wsort.buildLevel(${li}); const s = window.__wsort.solve(lv.bottles, 2000000); return { par: lv.par, cfg: lv.cfg, solvable: s.solvable, nodes: s.nodes }; })()`);
  if (r.error || !r.solvable) {
    bad++;
    console.log(`L${li + 1}: ✗ ${r.error || '求解器判定不可解'}`);
    continue;
  }
  parMin = Math.min(parMin, r.par);
  parMax = Math.max(parMax, r.par);
  parSum += r.par;
  const band = Math.floor(li / 20) * 20;
  (bands[band] = bands[band] || []).push(r.par);
  const key = `${r.cfg.colors}色${r.cfg.empties}空`;
  colorsSeen[key] = (colorsSeen[key] || 0) + 1;
}
console.log(`\n不可解: ${bad} 关（应为 0）· 参考步数 ${parMin}~${parMax}（均值 ${(parSum / (TO - FROM + 1 - bad)).toFixed(1)}）`);
console.log('难度分布:', JSON.stringify(colorsSeen));
console.log('\n分段难度曲线（每 20 关求解器步数均值）：');
for (const k of Object.keys(bands).map(Number).sort((a, b) => a - b)) {
  const arr = bands[k];
  const avg = (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(0);
  console.log(`L${k + 1}-${k + 20}: 均值 ${avg} 步 · 范围 ${Math.min(...arr)}~${Math.max(...arr)}`);
}
console.log(bad === 0 ? '\n✅ 200 关全部可解' : '\n✗ 存在不可解关卡');

chrome.kill();
server.kill();
process.exit(bad === 0 ? 0 : 1);
