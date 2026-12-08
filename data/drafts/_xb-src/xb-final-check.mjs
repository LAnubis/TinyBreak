/* xb 终检（本会话新建）：题型配比 / A 批与现有库「作者+首句」查重 / poemId 覆盖。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DIR, '..', '..');
const normLine = (l) => String(l).replace(/[，。、！？；：""''（）《》\s]/g, '');
const poemKey = (p) => `${String(p.author).trim()}|${normLine((p.lines || [])[0] || '')}`;

const existing = [];
for (const f of ['poems-primary-1.json','poems-primary-2.json','poems-primary-3.json','poems-primary-4.json','poems-primary-5.json']) {
  existing.push(...JSON.parse(readFileSync(path.join(DIR, f), 'utf8')).poems);
}
existing.push(...JSON.parse(readFileSync(path.join(ROOT, 'data', 'poem-pack.json'), 'utf8')).poems);
const exKeys = new Set(existing.map(poemKey));
const exIds = new Set(existing.map((p) => p.id));

const files = readdirSync(DIR).filter((f) => /^xb-poems-.*\.json$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
let dupPoem = 0, badPoemId = 0, typeBad = 0, aPoems = 0, bPoems = 0, aQ = 0, bQ = 0;
const cover = new Map();
for (const f of files) {
  const d = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  const isA = Number(f.match(/\d+/)[0]) <= 12;
  for (const p of d.poems) {
    if (isA) {
      aPoems++;
      if (exKeys.has(poemKey(p))) { console.log(`A 批与现有重复：${p.title}（${p.author}）`); dupPoem++; }
    } else {
      bPoems++;
      if (!exIds.has(p.id)) { console.log(`B 批诗 id 不在现有库：${p.id}`); badPoemId++; }
    }
  }
  for (const q of d.questions) {
    if (isA) aQ++; else bQ++;
    cover.set(q.poemId, (cover.get(q.poemId) | 0) + 1);
    if (isA) {
      const want = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };
      // 逐诗统计在下方统一做
    }
  }
}
// A 批逐诗题型配比
const perPoemType = new Map();
for (const f of files.filter((x) => Number(x.match(/\d+/)[0]) <= 12)) {
  const d = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  for (const q of d.questions) {
    const k = q.poemId;
    if (!perPoemType.has(k)) perPoemType.set(k, {});
    perPoemType.get(k)[q.type] = (perPoemType.get(k)[q.type] | 0) + 1;
  }
}
const want = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };
for (const [pid, t] of perPoemType) {
  for (const [ty, n] of Object.entries(want)) if ((t[ty] | 0) !== n) { console.log(`A ${pid} ${ty}=${t[ty] | 0} 应 ${n}`); typeBad++; }
}
// B 批逐诗 5 题（judge2/order1/trans1/scene1）
const bPer = new Map();
for (const f of files.filter((x) => Number(x.match(/\d+/)[0]) > 12)) {
  const d = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  for (const q of d.questions) {
    if (!bPer.has(q.poemId)) bPer.set(q.poemId, {});
    bPer.get(q.poemId)[q.type] = (bPer.get(q.poemId)[q.type] | 0) + 1;
  }
}
const wantB = { judge: 2, order: 1, trans: 1, scene: 1 };
for (const [pid, t] of bPer) {
  for (const [ty, n] of Object.entries(wantB)) if ((t[ty] | 0) !== n) { console.log(`B ${pid} ${ty}=${t[ty] | 0} 应 ${n}`); typeBad++; }
}
console.log(`A: 诗 ${aPoems} 首 / 题 ${aQ}；B: 诗 ${bPoems} 首 / 题 ${bQ}（覆盖 ${bPer.size} 首现有诗）`);
console.log(`A 批与现有重复 ${dupPoem} · B 批 poemId 异常 ${badPoemId} · 题型配比异常 ${typeBad}`);
process.exit(dupPoem + badPoemId + typeBad ? 1 : 0);
