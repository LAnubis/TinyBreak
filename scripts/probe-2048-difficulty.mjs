/* 2048 闯关标定：各目标"实际需要多少步"分布（三档玩家 × 300 局）→ 为限步提供数据 */
function newBoard(size) { return Array.from({ length: size }, () => new Array(size).fill(0)); }
function empties(b) { const o = []; for (let r = 0; r < b.length; r++) for (let c = 0; c < b.length; c++) if (!b[r][c]) o.push([r, c]); return o; }
function spawn(b) { const e = empties(b); if (!e.length) return; const [r, c] = e[Math.floor(Math.random() * e.length)]; b[r][c] = Math.random() < 0.9 ? 2 : 4; }
function slideLine(line) {
  const a = line.filter((v) => v); const out = []; let gained = 0;
  for (let i = 0; i < a.length; i++) { if (a[i] === a[i + 1]) { out.push(a[i] * 2); gained += a[i] * 2; i++; } else out.push(a[i]); }
  while (out.length < line.length) out.push(0);
  return { out, gained, changed: out.some((v, i) => v !== line[i]) };
}
function move(b, dir) {
  const n = b.length; const nb = newBoard(n); let changed = false, gained = 0;
  const get = (i, j) => (dir === 'left' ? b[i][j] : dir === 'right' ? b[i][n - 1 - j] : dir === 'up' ? b[j][i] : b[n - 1 - j][i]);
  const set = (i, j, v) => { if (dir === 'left') nb[i][j] = v; else if (dir === 'right') nb[i][n - 1 - j] = v; else if (dir === 'up') nb[j][i] = v; else nb[n - 1 - j][i] = v; };
  for (let i = 0; i < n; i++) {
    const line = []; for (let j = 0; j < n; j++) line.push(get(i, j));
    const r = slideLine(line); changed ||= r.changed; gained += r.gained;
    for (let j = 0; j < n; j++) set(i, j, r.out[j]);
  }
  return { board: nb, changed, gained };
}
const maxTile = (b) => Math.max(...b.flat());
function hasMove(b) { return ['left', 'right', 'up', 'down'].some((d) => move(b, d).changed); }

function policyRandom(b) { const d = ['left', 'right', 'up', 'down'].filter((x) => move(b, x).changed); return d[Math.floor(Math.random() * d.length)]; }
function policyCasual(b) {
  if (Math.random() < 0.25) return policyRandom(b);
  for (const d of ['down', 'left', 'right', 'up']) if (move(b, d).changed) return d;
  return null;
}
function policyGood(b) {
  const n = b.length; let best = null, bestScore = -Infinity;
  for (const d of ['down', 'left', 'right', 'up']) {
    const r = move(b, d); if (!r.changed) continue;
    const nb = r.board.map((x) => x.slice());
    const e = empties(nb); if (e.length) { const [rr, cc] = e[Math.floor(Math.random() * e.length)]; nb[rr][cc] = Math.random() < 0.9 ? 2 : 4; }
    const en = empties(nb).length;
    const corner = Math.max(nb[0][0], nb[0][n - 1], nb[n - 1][0], nb[n - 1][n - 1]);
    let mono = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n - 1; j++) mono += nb[i][j] >= nb[i][j + 1] ? 1 : -1;
    const score = en * 12 + Math.log2(corner || 1) * 4 + mono * 0.6 + r.gained * 0.02;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function playToTarget(size, target, policy, maxMoves = 2000) {
  const b = newBoard(size); spawn(b); spawn(b);
  for (let m = 1; m <= maxMoves; m++) {
    const d = policy(b); if (!d) return null;
    const r = move(b, d); if (!r.changed) continue;
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) b[i][j] = r.board[i][j];
    spawn(b);
    if (maxTile(b) >= target) return m;
    if (!hasMove(b)) return null;
  }
  return null;
}

const pct = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))] ?? '-'; };
const N = 300;
console.log('目标@盘面 | 玩家 | 样本 | 中位数 | P75 | P90 | P95');
for (const [size, target] of [[5, 256], [6, 256], [6, 512], [6, 1024], [5, 2048]]) {
  for (const [name, p] of [['休闲偏好', policyCasual], ['认真玩家', policyGood]]) {
    const moves = [];
    for (let t = 0; t < N; t++) { const m = playToTarget(size, target, p); if (m) moves.push(m); }
    console.log(`${target}@${size}x${size} | ${name} | ${moves.length}/${N} | ${pct(moves, 0.5)} | ${pct(moves, 0.75)} | ${pct(moves, 0.9)} | ${pct(moves, 0.95)}`);
  }
}


