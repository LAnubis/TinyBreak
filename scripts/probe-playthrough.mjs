/* 真实引擎整局试玩 v2（第 58 轮）：逐关分段执行 + 错误回传 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9527;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--incognito',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(ROOT, 'build', 'selftest', 'chrome-profile3')}`,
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
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value ?? r.result?.value;
};

await send('Runtime.enable');
// 就绪轮询（曾因单次检查竞态致前 10 关空跑）
for (let i = 0; i < 100; i++) {
  const ready = await ev("document.readyState === 'complete' && !!window.__game2048 && !!window.__llk && !!window.__gamebox");
  if (ready === true) break;
  await sleep(300);
}

const PLAY_ONE = (li) => `(async () => {
  try {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    function simMove(b, dir) {
      const n = b.length;
      const nb = Array.from({ length: n }, () => new Array(n).fill(0));
      let changed = false;
      const get = (i, j) => (dir === 'left' ? b[i][j] : dir === 'right' ? b[i][n - 1 - j] : dir === 'up' ? b[j][i] : b[n - 1 - j][i]);
      const set = (i, j, v) => { if (dir === 'left') nb[i][j] = v; else if (dir === 'right') nb[i][n - 1 - j] = v; else if (dir === 'up') nb[j][i] = v; else nb[n - 1 - j][i] = v; };
      for (let i = 0; i < n; i++) {
        const line = []; for (let j = 0; j < n; j++) line.push(get(i, j));
        const a = line.filter((v) => v); const out = [];
        for (let k = 0; k < a.length; k++) { if (a[k] === a[k + 1]) { out.push(a[k] * 2); k++; } else out.push(a[k]); }
        while (out.length < n) out.push(0);
        if (out.some((v, k) => v !== line[k])) changed = true;
        for (let j = 0; j < n; j++) set(i, j, out[j]);
      }
      return { board: nb, changed };
    }
    function policy(b) {
      const n = b.length;
      let best = null, bestScore = -Infinity;
      for (const d of ['down', 'left', 'right', 'up']) {
        const r = simMove(b, d); if (!r.changed) continue;
        const nb = r.board;
        let empties = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!nb[i][j]) empties++;
        const corner = Math.max(nb[0][0], nb[0][n - 1], nb[n - 1][0], nb[n - 1][n - 1]);
        let mono = 0;
        for (let i = 0; i < n; i++) for (let j = 0; j < n - 1; j++) mono += nb[i][j] >= nb[i][j + 1] ? 1 : -1;
        const score = empties * 12 + Math.log2(corner || 1) * 4 + mono * 0.6;
        if (score > bestScore) { bestScore = score; best = d; }
      }
      return best;
    }
    window.__game2048.newGame({ mode: 'level', levelIndex: ${li} }); window.__gamebox.showView('game');
    await sleep(150);
    for (let step = 0; step < 3200; step++) {
      const s = window.__game2048.snapshot();
      if (s.over || s.won) break;
      const d = policy(s.board);
      if (!d) break;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: ({ left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' })[d], bubbles: true }));
      await sleep(115);
    }
    const s = window.__game2048.snapshot();
    const L = window.__game2048.LEVELS[${li}];
    return { level: ${li} + 1, target: L.target, size: L.size, moves: s.moveCount, win: !!s.won, dead: s.over && !s.won };
  } catch (e) { return { level: ${li} + 1, error: String(e) }; }
})()`;

console.log('== 2048 闯关真实试玩（每关 1 局，认真策略） ==');
console.log('关 | 目标@盘 | 限步 | 用步 | 结果');
const ONLY = process.argv[2] ? process.argv[2].split(',').map(Number) : null;
for (const li of (ONLY ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])) {
  const r = await ev(PLAY_ONE(li));
  const L = { 0: [32, 40], 1: [64, 72], 2: [64, 88], 3: [128, 118], 4: [128, 152], 5: [256, 270], 6: [256, 282], 7: [512, 440], 8: [512, 519], 9: [1024, 890], 10: [1024, 690], 11: [2048, 1580] }[li];
  if (r && r.error) console.log(`L${li + 1} | ERROR: ${r.error}`);
  else console.log(`L${r.level} | ${r.target}@${r.size}x${r.size} | ${L[1]} | ${r.moves} | ${r.win ? '✅通' : r.dead ? '❌步尽/死' : '…'}`);
}

console.log('== 连连看贪婪试玩 ==');
const llk = await ev(`(async () => {
  try {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = [];
    for (const li of [0, 9, 24, 49, 99]) {
      window.__llk.newGame(li);
      await sleep(150);
      let guard = 0;
      while (guard++ < 3000) {
        const s = window.__llk.snapshot();
        if (s.over) break;
        const p = window.__llk.findPair();
        if (!p) break;
        const x = Array.isArray(p) ? p[0] : p.a;
        const y = Array.isArray(p) ? p[1] : p.b;
        if (!x || !y) break;
        window.__llk.tapTile(x.r, x.c);
        window.__llk.tapTile(y.r, y.c);
        await sleep(55);
      }
      const s = window.__llk.snapshot();
      out.push({ level: li + 1, done: s.over && s.remaining === 0, remaining: s.remaining, guard });
    }
    return out;
  } catch (e) { return { error: String(e) }; }
})()`);
if (llk && llk.error) console.log('LLK ERROR:', llk.error);
else for (const r of llk) console.log(`L${r.level} | ${r.done ? '✅通' : '❌'} | 剩余 ${r.remaining} | 步 ${r.guard}`);

chrome.kill();
process.exit(0);


