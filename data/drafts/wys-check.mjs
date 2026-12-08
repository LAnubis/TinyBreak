/* 文言卷草稿校验（data/drafts 自检脚本，只读现有文件、不改动）
 * 用法：node data/drafts/wys-check.mjs
 * 复用 scripts/check-poems.mjs 的 checkPack（构建期规则），并对文言批次叠加：
 *   - 诗/题 id 全局不撞车（poem-pack + 现有全部草稿）
 *   - 4 份草稿合并后仍通过
 *   - 同批题干（prompt）零重复
 *   - 每篇 notes 恰 3 条、sources 恰 2 条、pinyinLines 等长、stage 高中、genre 文言
 *   - 每篇恰 12 题且题型配比 next×3 fill×2 author×1 meaning×1 judge×2 order×1 trans×1 scene×1
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const base = read(path.join(ROOT, 'data', 'poem-pack.json'));
const files = readdirSync(HERE).filter((f) => /^wys-poems-\d+\.json$/.test(f)).sort();
const drafts = files.map((f) => [f, read(path.join(HERE, f))]);

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const WANT = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };

/* ── 1. 各文件单独过 checkPack ── */
for (const [name, pack] of drafts) {
  const r = checkPack(pack);
  for (const e of r.errors) err(`${name}：${e}`);
  for (const w of r.warnings) warnings.push(`${name}：${w}`);
}

/* ── 2. 合并再过一次 ── */
const merged = { poems: drafts.flatMap(([, p]) => p.poems || []), questions: drafts.flatMap(([, p]) => p.questions || []) };
for (const e of checkPack(merged).errors) err(`合并包：${e}`);

/* ── 3. 与现有全部包/草稿不撞 id ── */
const ids = new Set([...(base.poems || []).map((p) => p.id), ...(base.questions || []).map((q) => q.id)]);
for (const f of readdirSync(HERE).filter((f) => f.endsWith('.json') && !f.startsWith('wys-'))) {
  try {
    const d = read(path.join(HERE, f));
    for (const p of d.poems || []) ids.add(p.id);
    for (const q of d.questions || []) ids.add(q.id);
  } catch { /* 忽略非内容 json */ }
}
for (const p of merged.poems) if (ids.has(p.id)) err(`诗 id 与现有包/草稿撞车：${p.id}`);
for (const q of merged.questions) if (ids.has(q.id)) err(`题 id 与现有包/草稿撞车：${q.id}`);

/* ── 4. 同批题干零重复 ── */
const prompts = new Map();
for (const q of merged.questions) {
  if (prompts.has(q.prompt)) err(`题干重复：「${q.prompt}」（${prompts.get(q.prompt)} / ${q.id}）`);
  prompts.set(q.prompt, q.id);
}

/* ── 5. 草稿字段纪律 ── */
for (const [name, pack] of drafts) {
  if (pack.stage !== '高中') err(`${name}：stage 应为「高中」`);
  if (pack.genre !== 'wenyan') err(`${name}：genre 应为「wenyan」`);
  for (const p of pack.poems || []) {
    if (p.genre !== 'wenyan') err(`${p.id}：poem.genre 应为「wenyan」`);
    if (p.stage !== '高中') err(`${p.id}：stage 应为「高中」`);
    if ((p.notes || []).length !== 3) err(`${p.id}：notes 应恰好 3 条（实 ${(p.notes || []).length}）`);
    if ((p.sources || []).length !== 2) err(`${p.id}：sources 应恰好 2 条（实 ${(p.sources || []).length}）`);
    if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${p.id}：pinyinLines 行数不符`);
    if (!p.note) err(`${p.id}：缺 note（节选说明）`);
    for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${p.id}：notes 字段缺失 word/gloss`);
    for (const s of p.sources || []) if (!/^https?:\/\//.test(s.replace(/^.*（/, '').replace(/）$/, ''))) err(`${p.id}：sources 需含 URL：${s}`);
    const qs = (pack.questions || []).filter((q) => q.poemId === p.id);
    const mix = {};
    for (const q of qs) mix[q.type] = (mix[q.type] | 0) + 1;
    for (const [t, n] of Object.entries(WANT)) {
      if ((mix[t] | 0) !== n) err(`${p.id}：${t} 应 ${n} 题（实 ${mix[t] | 0}）`);
    }
    if (qs.length !== 12) err(`${p.id}：题量 ${qs.length} ≠ 12`);
    const pp = new Set();
    for (const q of qs) { if (pp.has(q.prompt)) err(`${p.id}：同篇题干重复「${q.prompt}」`); pp.add(q.prompt); }
  }
  for (const s of pack.skipped || []) if (!s.title || !s.reason) err(`${name}：skipped 条目缺 title/reason`);
}

const stats = {
  files: files.length,
  poems: merged.poems.length,
  questions: merged.questions.length,
  skipped: drafts.reduce((n, [, p]) => n + ((p.skipped || []).length), 0),
  errors: errors.length,
  warnings: warnings.length,
};
console.log(`文言卷草稿校验 · ${files.length} 文件 / 诗 ${stats.poems} 篇 / 题 ${stats.questions} 道 / skipped ${stats.skipped} 条`);
for (const w of warnings) console.log('  [警告]', w);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('草稿校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
