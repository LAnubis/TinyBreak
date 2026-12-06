/* 清泉分流「真玩」探针（第 78 轮，回应"你自己玩过吗"）：
 * 用游戏自身的 pour() 沿求解器解路完整打通各难度段关卡——
 * 证明的不只是"求解器说可解"，而是「玩得到通关结算」的端到端事实。
 * 用法：node scripts/probe-wsort-play.mjs [关号...]   （缺省抽测 1/5/20/50/100/130/170/200） */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9531;
const WEB = 8336;
const LEVELS = process.argv.slice(2).map(Number).filter((n) => n >= 1 && n <= 200);
const DEFAULTS = [1, 5, 20, 50, 100, 130, 170, 200];
const PICK = LEVELS.length ? LEVELS : DEFAULTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve.mjs'), `--port=${WEB}`], { stdio: 'ignore', cwd: ROOT });
for (let i = 0; i < 50; i++) {
  try { await fetch(`http://127.0.0.1:${WEB}/index.html`); break; } catch { await sleep(200); }
}
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile-wsortplay')}`,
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

console.log(`== 清泉分流真玩探针（沿解路打通 ${PICK.join('/')} 关） ==`);
console.log('关 | 色/空 | 参考步 | 实走步 | 结果');
let fails = 0;
for (const lv of PICK) {
  const li = lv - 1;
  const t0 = Date.now();
  const r = await ev(`(() => {
    const lv = window.__wsort.buildLevel(${li});
    window.__wsort.setupLevel({ levelIndex: ${li}, bottles: lv.bottles, par: lv.par });
    const s = window.__wsort.solve(lv.bottles, 4000000);
    if (!s.solvable) return { solvable: false };
    // 整解精确重放：一次解出、逐步 pour 原样执行（不逐步重解——重解贪心会兜圈）
    let guard = 0;
    for (const [i, j] of s.path) {
      if (guard++ > 400) break;
      window.__wsort.pour(i, j);
    }
    const st = window.__wsort.snapshot();
    return { solvable: true, won: st.won, moves: st.moves, par: lv.par, cfg: lv.cfg, over: st.over };
  })()`);
  const ms = Date.now() - t0;
  if (r.error || !r.solvable) { fails++; console.log(`${lv} | ✗ ${r.error || '求解器失败'}`); continue; }
  const ok = r.won && r.over;
  if (!ok) fails++;
  console.log(`${lv} | ${r.cfg.colors}/${r.cfg.empties} | ${r.par} | ${r.moves} | ${ok ? '✅ 通关' : `✗ ${JSON.stringify(r)}`} (${(ms / 1000).toFixed(1)}s)`);
}
// 真实点击走一关（DOM 路径）：第 50 关（逐步重解曾兜圈的难度段）
const clickPath = await ev(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lv = window.__wsort.buildLevel(49);
  window.__wsort.setupLevel({ levelIndex: 49, bottles: lv.bottles, par: lv.par });
  const s = window.__wsort.solve(lv.bottles, 4000000);
  if (!s.solvable) return { won: false, at: -2 };
  for (const [i, j] of s.path) {
    const st = window.__wsort.snapshot();
    if (st.won) return { won: true, moves: st.moves };
    // 每步重新查询元素：render() 会重建 DOM，缓存的旧节点点不到
    const el1 = document.querySelector('#ws-board .ws-bottle[data-idx="' + i + '"]');
    if (el1) el1.click();
    await sleep(45);
    const el2 = document.querySelector('#ws-board .ws-bottle[data-idx="' + j + '"]');
    if (el2) el2.click();
    await sleep(45);
  }
  const st = window.__wsort.snapshot();
  return { won: !!st.won, moves: st.moves };
})()`);
console.log(`\n真实点击通关第 50 关：${clickPath && clickPath.won ? `✅ ${clickPath.moves} 步` : '✗ ' + JSON.stringify(clickPath)}`);
if (!clickPath || !clickPath.won) fails++;

console.log(fails === 0 ? '\n✅ 全部真玩通关' : `\n✗ ${fails} 项失败`);
chrome.kill();
server.kill();
process.exit(fails === 0 ? 0 : 1);
