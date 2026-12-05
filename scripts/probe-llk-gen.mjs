/* 临时探针：复刻 llk.js 生成逻辑，定位 generateGrid 尝试失败点（用完可删） */
const inB = (rows, cols, r, c) => r >= 0 && r <= rows + 1 && c >= 0 && c <= cols + 1;

function findPath(grid, rows, cols, a, b) {
  if (!a || !b || (a.r === b.r && a.c === b.c)) return null;
  if (grid[a.r][a.c] === 0 || grid[b.r][b.c] === 0) return null;
  const isEnd = (p) => (p.r === a.r && p.c === a.c) || (p.r === b.r && p.c === b.c);
  const hClear = (r, c1, c2) => {
    for (let c = Math.min(c1, c2) + 1; c < Math.max(c1, c2); c++) if (grid[r][c] !== 0) return false;
    return true;
  };
  const vClear = (c, r1, r2) => {
    for (let r = Math.min(r1, r2) + 1; r < Math.max(r1, r2); r++) if (grid[r][c] !== 0) return false;
    return true;
  };
  if (a.r === b.r && hClear(a.r, a.c, b.c)) return [a, b];
  if (a.c === b.c && vClear(a.c, a.r, b.r)) return [a, b];
  {
    const k = { r: a.r, c: b.c };
    if ((isEnd(k) || grid[k.r][k.c] === 0) && hClear(a.r, a.c, b.c) && vClear(b.c, a.r, b.r)) return [a, k, b];
  }
  {
    const k = { r: b.r, c: a.c };
    if ((isEnd(k) || grid[k.r][k.c] === 0) && vClear(a.c, a.r, b.r) && hClear(b.r, a.c, b.c)) return [a, k, b];
  }
  for (let r = 0; r <= rows + 1; r++) {
    const p1 = { r, c: a.c }, p2 = { r, c: b.c };
    if (!isEnd(p1) && grid[p1.r][p1.c] !== 0) continue;
    if (!isEnd(p2) && grid[p2.r][p2.c] !== 0) continue;
    if (vClear(a.c, a.r, r) && hClear(r, a.c, b.c) && vClear(b.c, r, b.r)) return [a, p1, p2, b];
  }
  for (let c = 0; c <= cols + 1; c++) {
    const p1 = { r: a.r, c }, p2 = { r: b.r, c };
    if (!isEnd(p1) && grid[p1.r][p1.c] !== 0) continue;
    if (!isEnd(p2) && grid[p2.r][p2.c] !== 0) continue;
    if (hClear(a.r, a.c, c) && vClear(c, a.r, b.r) && hClear(b.r, c, b.c)) return [a, p1, p2, b];
  }
  return null;
}

function tryGenerate(rows, cols, rng) {
  const grid = Array.from({ length: rows + 2 }, () => new Array(cols + 2).fill(0));
  const P = (rows * cols) / 2;
  const edge = Math.floor(rng() * 4);
  const cellsOnEdge = [];
  for (let i = 1; i <= (edge < 2 ? cols : rows); i++) {
    cellsOnEdge.push(edge === 0 ? { r: 1, c: i } : edge === 1 ? { r: rows, c: i } : edge === 2 ? { r: i, c: 1 } : { r: i, c: cols });
  }
  const i0 = Math.floor(rng() * cellsOnEdge.length);
  let i1 = Math.floor(rng() * cellsOnEdge.length);
  for (let t = 0; t < 12 && Math.abs(i1 - i0) < 2; t++) i1 = Math.floor(rng() * cellsOnEdge.length);
  if (Math.abs(i1 - i0) < 2) return { failAt: 'reserve' };
  const a0 = cellsOnEdge[Math.min(i0, i1)], b0 = cellsOnEdge[Math.max(i0, i1)];
  const reserved = (r, c) => (r === a0.r && c === a0.c) || (r === b0.r && c === b0.c);
  for (let k = 0; k < P - 1; k++) {
    const empties = [];
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) if (grid[r][c] === 0 && !reserved(r, c)) empties.push({ r, c });
    let placed = false;
    for (let t = 0; t < 60 && !placed; t++) {
      const i = Math.floor(rng() * empties.length);
      let j = Math.floor(rng() * empties.length);
      if (j === i) j = (j + 1) % empties.length;
      const a = empties[i], b = empties[j];
      if (t < 40 && Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1) continue;
      grid[a.r][a.c] = 1; grid[b.r][b.c] = 1;
      if (findPath(grid, rows, cols, a, b)) placed = true;
      else { grid[a.r][a.c] = 0; grid[b.r][b.c] = 0; }
    }
    if (!placed) return { failAt: 'pair', k, empties: empties.length };
  }
  return { failAt: null };
}

const rng = Math.random;
for (const [rows, cols] of [[6, 6], [8, 8], [10, 12]]) {
  const stats = {};
  for (let n = 0; n < 200; n++) {
    const r = tryGenerate(rows, cols, rng);
    const key = r.failAt ? `${r.failAt}@k=${r.k}e=${r.empties}` : 'OK';
    stats[key] = (stats[key] || 0) + 1;
  }
  console.log(rows + 'x' + cols, JSON.stringify(stats));
}
