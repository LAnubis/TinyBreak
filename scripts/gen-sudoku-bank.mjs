#!/usr/bin/env node
/**
 * 数独 9×9 题库生成器（构建期运行，产物 js/sudoku-bank.js 提交入库）
 * ═══════════════════════════════════════════════
 * 流程：随机终盘 → 挖洞（保留唯一解）→ 技巧分级 → 按难度入桶
 * 难度口径（docs/数独-立项调查.md §2）：
 *   easy   = 仅用 唯余/排除（singles）可解
 *   medium = + 数对（naked/hidden pairs）
 *   hard   = + 指向排除（pointing）+ X-Wing
 *   expert = 上述技巧不够（需链/试数）
 * 技巧求解器真实落地候选数剪枝（分级准确性的关键）。
 * 用法：node scripts/gen-sudoku-bank.mjs [--per=50] [--out=build/app/js/sudoku-bank.js]
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const argVal = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PER = Number(argVal('--per', '50'));
const OUT = path.resolve(ROOT, argVal('--out', 'build/app/js/sudoku-bank.js'));

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const FULL = 0b111111111;
const DIFFS_ORDER = ['easy', 'medium', 'hard', 'expert'];
const shuffled = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const popcount = (m) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
const unitOf = (i) => ({ r: Math.floor(i / 9), c: i % 9, box: Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3) });

const UNITS = (() => {
  const units = [];
  for (let r = 0; r < 9; r++) units.push([...Array(9)].map((_, c) => r * 9 + c));
  for (let c = 0; c < 9; c++) units.push([...Array(9)].map((_, r) => r * 9 + c));
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
    const u = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) u.push((br * 3 + r) * 9 + (bc * 3 + c));
    units.push(u);
  }
  return units;
})();
const PEERS = (() => {
  const p = Array.from({ length: 81 }, () => new Set());
  for (const u of UNITS) for (const i of u) for (const j of u) if (i !== j) p[i].add(j);
  return p.map((s) => [...s]);
})();

function candidatesOf(grid) {
  const cand = Array(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    let mask = FULL;
    for (const j of PEERS[i]) if (grid[j]) mask &= ~(1 << (grid[j] - 1));
    cand[i] = mask;
  }
  return cand;
}

/* ── 终盘生成（随机回溯 + 前向检查） ── */
function generateSolved() {
  const grid = Array(81).fill(0);
  const fill = (i) => {
    if (i === 81) return true;
    const cand = candidatesOf(grid);
    const mask = cand[i];
    if (mask === 0) return false;
    for (const d of shuffled(DIGITS.filter((d) => mask & (1 << (d - 1))))) {
      grid[i] = d;
      if (fill(i + 1)) return true;
      grid[i] = 0;
    }
    return false;
  };
  fill(0);
  return grid;
}

/* ── 解计数（唯一性校验，limit 早停） ── */
function countSolutions(grid, limit = 2) {
  const g = grid.slice();
  let count = 0;
  const rec = () => {
    if (count >= limit) return;
    let best = -1, bestMask = 0, bestN = 10;
    const cand = candidatesOf(g);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = cand[i];
      if (m === 0) return;
      const n = popcount(m);
      if (n < bestN) { best = i; bestMask = m; bestN = n; if (n === 1) break; }
    }
    if (best === -1) { count++; return; }
    for (const d of DIGITS) {
      if (bestMask & (1 << (d - 1))) {
        g[best] = d;
        rec();
        g[best] = 0;
        if (count >= limit) return;
      }
    }
  };
  rec();
  return count;
}

/* ── 挖洞（保唯一解） ── */
function dig(grid, targetClues) {
  const g = grid.slice();
  let clues = 81;
  for (const i of shuffled([...Array(81).keys()])) {
    if (clues <= targetClues) break;
    if (!g[i]) continue;
    const save = g[i];
    g[i] = 0;
    if (countSolutions(g, 2) !== 1) g[i] = save;
    else clues--;
  }
  return g;
}

/* ── 技巧分级求解器（真实候选数剪枝） ── */
const RANK = { easy: 1, medium: 2, hard: 3 };
function techniqueSolve(grid) {
  const g = grid.slice();
  let cand = candidatesOf(g);
  let level = 'easy';

  const place = (i, d) => {
    g[i] = d;
    const bit = 1 << (d - 1);
    cand[i] = 0;
    for (const j of PEERS[i]) cand[j] &= ~bit;
  };

  const step = () => {
    // L1-a 唯余
    for (let i = 0; i < 81; i++) {
      if (!g[i] && popcount(cand[i]) === 1) {
        place(i, DIGITS.find((d) => cand[i] & (1 << (d - 1))));
        return 'easy';
      }
    }
    // L1-b 排除（hidden single）
    for (const u of UNITS) {
      for (let d = 1; d <= 9; d++) {
        const spots = u.filter((i) => !g[i] && cand[i] & (1 << (d - 1)));
        if (spots.length === 1) { place(spots[0], d); return 'easy'; }
      }
    }
    // L2-a 数对（naked pairs）→ 剔除同单元其余格的这两个数字
    for (const u of UNITS) {
      const empties = u.filter((i) => !g[i]);
      for (let a = 0; a < empties.length; a++) {
        for (let b = a + 1; b < empties.length; b++) {
          const m = cand[empties[a]];
          if (m === cand[empties[b]] && popcount(m) === 2) {
            for (const i of empties) {
              if (i === empties[a] || i === empties[b]) continue;
              const before = cand[i];
              cand[i] &= ~m;
              if (cand[i] !== before) return 'medium';
            }
          }
        }
      }
    }
    // L2-b 隐数对（hidden pairs）→ 两数字只出现在两格 → 两格剔除其余数字
    // 分级口径：隐数对归 hard（对休闲玩家比裸数对明显更难）
    for (const u of UNITS) {
      for (let d1 = 1; d1 <= 9; d1++) {
        for (let d2 = d1 + 1; d2 <= 9; d2++) {
          const mask = (1 << (d1 - 1)) | (1 << (d2 - 1));
          const inBoth = u.filter((i) => !g[i] && cand[i] & mask);
          if (inBoth.length === 2) {
            for (const i of inBoth) {
              const before = cand[i];
              cand[i] &= mask;
              if (cand[i] !== before) return 'hard';
            }
          }
        }
      }
    }
    // L3-a 指向排除（pointing pairs）：盒内某数字同行/列 → 从该行/列盒外剔除
    for (let box = 0; box < 9; box++) {
      const cells = UNITS[18 + box];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        const spots = cells.filter((i) => !g[i] && cand[i] & bit);
        if (spots.length < 2) continue;
        const rows = new Set(spots.map((i) => Math.floor(i / 9)));
        const cols = new Set(spots.map((i) => i % 9));
        if (rows.size === 1) {
          const r = [...rows][0];
          for (const i of UNITS[r]) {
            if (cells.includes(i) || g[i]) continue;
            const before = cand[i];
            cand[i] &= ~bit;
            if (cand[i] !== before) return 'hard';
          }
        }
        if (cols.size === 1) {
          const c = [...cols][0];
          for (const i of UNITS[9 + c]) {
            if (cells.includes(i) || g[i]) continue;
            const before = cand[i];
            cand[i] &= ~bit;
            if (cand[i] !== before) return 'hard';
          }
        }
      }
    }
    // L3-b X-Wing（行向对称列向）
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      for (const dir of ['row', 'col']) {
        const lines = [];
        for (let a = 0; a < 9; a++) {
          const line = dir === 'row' ? UNITS[a] : UNITS[9 + a];
          const cols = line.filter((i) => !g[i] && cand[i] & bit).map((i) => (dir === 'row' ? i % 9 : Math.floor(i / 9)));
          if (cols.length === 2) lines.push([a, cols]);
        }
        for (let x = 0; x < lines.length; x++) {
          for (let y = x + 1; y < lines.length; y++) {
            const [ca, cb] = lines[x][1];
            if (lines[y][1][0] === ca && lines[y][1][1] === cb) {
              for (let k = 0; k < 9; k++) {
                if (k === lines[x][0] || k === lines[y][0]) continue;
                for (const t of [ca, cb]) {
                  const i = dir === 'row' ? k * 9 + t : t * 9 + k;
                  if (g[i]) continue;
                  const before = cand[i];
                  cand[i] &= ~bit;
                  if (cand[i] !== before) return 'hard';
                }
              }
            }
          }
        }
      }
    }
    return null;
  };

  for (let guard = 0; guard < 400; guard++) {
    const r = step();
    if (!r) break;
    if (RANK[r] > RANK[level]) level = r;
  }
  const solved = g.every((v) => v > 0);
  return { solved, hardest: solved ? level : 'expert' };
}

/* ── 主流程（按目标难度定向挖洞：每档线索区间不同） ── */
const bank = {
  generatedAt: new Date().toISOString(),
  generator: 'gen-sudoku-bank.mjs',
  verified: false,
  counts: {},
  puzzles: { easy: [], medium: [], hard: [], expert: [] },
};
// 各难度目标线索区间（技巧分级仍为最终口径，区间只提高命中率）
const CLUE_RANGE = { easy: [31, 40], medium: [27, 33], hard: [23, 29], expert: [18, 25] };
const MAX_ATTEMPTS = PER * 300;
let attempts = 0;
const t0 = Date.now();
while (attempts < MAX_ATTEMPTS && Object.values(bank.puzzles).some((arr) => arr.length < PER)) {
  attempts++;
  // 优先补最缺的桶
  const bucket = DIFFS_ORDER.filter((k) => bank.puzzles[k].length < PER)
    .sort((a, b) => bank.puzzles[a].length - bank.puzzles[b].length)[0];
  const [lo, hi] = CLUE_RANGE[bucket];
  const clueTarget = lo + Math.floor(Math.random() * (hi - lo + 1));
  const full = generateSolved();
  const puzzle = dig(full, clueTarget);
  const clues = puzzle.filter((v) => v > 0).length;
  if (clues > 42 || clues < 17) continue;
  const { hardest } = techniqueSolve(puzzle);
  if (bank.puzzles[hardest].length < PER) {
    bank.puzzles[hardest].push(puzzle.join(''));
    const n = bank.puzzles[hardest].length;
    if (n % 10 === 0) console.log(`[${hardest}] ${n}/${PER} (attempts=${attempts}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
}
for (const k of Object.keys(bank.puzzles)) bank.counts[k] = bank.puzzles[k].length;

/* ── 入库前终检：逐题唯一解 + 分级自洽 ── */
let bad = 0;
for (const [k, list] of Object.entries(bank.puzzles)) {
  for (const s of list) {
    const g = s.split('').map(Number);
    if (countSolutions(g, 2) !== 1) bad++;
    const r = techniqueSolve(g);
    if (k !== 'expert' && !r.solved) bad++;
  }
}
bank.verified = bad === 0;

const js = `/* 自动生成：node scripts/gen-sudoku-bank.mjs —— 请勿手改（逐题唯一解已校验） */\nwindow.SUDOKU_BANK = ${JSON.stringify(bank)};\n`;
writeFileSync(OUT, js);
console.log(`完成：${JSON.stringify(bank.counts)} attempts=${attempts} bad=${bad} verified=${bank.verified} -> ${path.relative(ROOT, OUT)} (${(js.length / 1024).toFixed(1)}KB, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
