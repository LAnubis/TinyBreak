/* 小学文言卷草稿校验（data/drafts 自检脚本，不改动任何现有文件）
 * 用法：node data/drafts/wy-check.mjs
 * 复用 scripts/check-poems.mjs 的 checkPack（构建期规则），并对本批叠加：
 *   - 两文件各自过 checkPack（接句/译文干扰项须在本文件诗库内），合并再过一次
 *   - 诗/题 id 与 data/poem-pack.json 及 data/drafts 现有草稿全局不撞车
 *   - 全批题干（prompt）零重复
 *   - 每首 genre=wenyan / stage=小学 / notes 恰 3 条 / sources 恰 2 条 / pinyinLines 等长
 *   - 每首恰 12 题且配比为 next×3 fill×2 author×1 meaning×1 judge×2 order×1 trans×1 scene×1
 *   - judge：claimOk ⇔ 原句；假判断 claimLine 须是诗库其他句（本批/基准包/现有草稿）
 *   - 异文（两文件合并收集）不得出现在任何选项中
 *   - 补字 answer/干扰项均单字
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const base = read(path.join(ROOT, 'data', 'poem-pack.json'));
const f1 = read(path.join(HERE, 'wy-primary-1.json'));
const f2 = read(path.join(HERE, 'wy-primary-2.json'));

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const MIX = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };

/* ── 0. 顶层与字段纪律 ── */
for (const [name, pack] of [['wy-primary-1.json', f1], ['wy-primary-2.json', f2]]) {
  if (pack.stage !== '小学') err(`${name}：stage 应为「小学」`);
  if (pack.genre !== 'wenyan') err(`${name}：顶层 genre 应为「wenyan」`);
  if (!Array.isArray(pack.skipped)) err(`${name}：缺 skipped 数组`);
  for (const s of pack.skipped || []) if (!s.title || !s.reason) err(`${name}：skipped 条目缺 title/reason`);
  for (const p of pack.poems || []) {
    if ((p.notes || []).length !== 3) err(`${p.id}：notes 应恰好 3 条（实 ${(p.notes || []).length}）`);
    if ((p.sources || []).length !== 2) err(`${p.id}：sources 应恰好 2 条（实 ${(p.sources || []).length}）`);
    if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${p.id}：pinyinLines 行数不符`);
    if (p.stage !== '小学') err(`${p.id}：stage 应为「小学」`);
    if (p.genre !== 'wenyan') err(`${p.id}：缺 genre=wenyan`);
    if (!p.id.startsWith('wyp_')) err(`${p.id}：id 前缀应为 wyp_`);
    for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${p.id}：notes 字段缺失 word/gloss`);
  }
}

/* ── 1. 各文件单独过 checkPack（干扰项须在本文件诗库内） ── */
for (const [name, pack] of [['wy-primary-1.json', f1], ['wy-primary-2.json', f2]]) {
  const r = checkPack(pack);
  for (const e of r.errors) err(`${name}：${e}`);
  for (const w of r.warnings) warnings.push(`${name}：${w}`);
}

/* ── 2. 合并再过一次 ── */
const merged = { poems: [...f1.poems, ...f2.poems], questions: [...f1.questions, ...f2.questions] };
for (const e of checkPack(merged).errors) err(`合并包：${e}`);

/* ── 3. 与现有诗库/草稿不撞 id ── */
const otherIds = new Set([...(base.poems || []).map((p) => p.id), ...(base.questions || []).map((q) => q.id)]);
for (const f of readdirSync(ROOT + '/data/drafts')) {
  if (!f.endsWith('.json') || f.startsWith('wy-')) continue;
  try {
    const p = read(path.join(HERE, f));
    for (const x of p.poems || []) otherIds.add(x.id);
    for (const x of p.questions || []) otherIds.add(x.id);
  } catch { /* 跳过无法解析的辅助文件 */ }
}
for (const p of merged.poems) if (otherIds.has(p.id)) err(`诗 id 与现有库撞车：${p.id}`);
for (const q of merged.questions) if (otherIds.has(q.id)) err(`题 id 与现有库撞车：${q.id}`);

/* ── 4. 全批题干零重复；题目 id 零重复 ── */
const prompts = new Map();
const qids = new Set();
for (const q of merged.questions) {
  if (qids.has(q.id)) err(`题 id 重复：${q.id}`);
  qids.add(q.id);
  if (prompts.has(q.prompt)) err(`题干重复：「${q.prompt}」（${prompts.get(q.prompt)} / ${q.id}）`);
  prompts.set(q.prompt, q.id);
}

/* ── 5. 每首 12 题且题型配比达标 ── */
const byPoem = new Map();
for (const q of merged.questions) (byPoem.get(q.poemId) || byPoem.set(q.poemId, []).get(q.poemId)).push(q);
for (const p of merged.poems) {
  const qs = byPoem.get(p.id) || [];
  const mix = {};
  for (const q of qs) mix[q.type] = (mix[q.type] | 0) + 1;
  const total = Object.values(MIX).reduce((a, b) => a + b, 0);
  if (qs.length !== total) err(`${p.id}：题量 ${qs.length} ≠ ${total}`);
  for (const [t, n] of Object.entries(MIX)) {
    if ((mix[t] | 0) !== n) err(`${p.id}：${t} 应 ${n} 题（实 ${mix[t] | 0}）`);
  }
}

/* ── 6. 异文（两文件合并）不得进选项；假判断须有出处 ── */
const variantTexts = new Set();
for (const p of merged.poems) {
  for (const v of p.variants || []) {
    const ms = [...v.matchAll(/「(.+?)」/g)];
    if (ms.length) variantTexts.add(ms[ms.length - 1][1]);
  }
}
const pool = new Set(merged.poems.flatMap((p) => p.lines));
const basePool = new Set((base.poems || []).flatMap((p) => p.lines));
for (const f of readdirSync(ROOT + '/data/drafts')) {
  if (!f.endsWith('.json') || f.startsWith('wy-')) continue;
  try {
    const p = read(path.join(HERE, f));
    for (const x of p.poems || []) for (const l of x.lines || []) basePool.add(l);
  } catch { /* ignore */ }
}
for (const q of merged.questions) {
  for (const o of q.options || []) if (variantTexts.has(o)) err(`${q.id}：选项「${o}」是异文（异文只注不考）`);
  if (q.type === 'judge') {
    const poem = merged.poems.find((p) => p.id === q.poemId);
    const real = poem.lines.includes(q.claimLine);
    if (real !== q.claimOk) err(`${q.id}：claimOk 与原句不符`);
    if (!q.claimOk && !pool.has(q.claimLine) && !basePool.has(q.claimLine)) {
      err(`${q.id}：假判断 claimLine「${q.claimLine}」既非诗库其他句也非本诗篡改句`);
    }
    if (q.prompt !== `判断：「${q.claimLine}」是《${poem.title}》中的句子。`) {
      warn(`${q.id}：judge prompt 与自动组装格式不一致`);
    }
  }
  if (q.type === 'fill') {
    if ([...q.answer].length !== 1) err(`${q.id}：补字 answer 应为单字`);
    for (const o of q.options || []) if ([...o].length !== 1) err(`${q.id}：补字干扰项「${o}」非单字`);
  }
}

const stats = {
  poems: merged.poems.length,
  questions: merged.questions.length,
  skipped: (f1.skipped || []).length + (f2.skipped || []).length,
  errors: errors.length,
  warnings: warnings.length,
};
console.log(`小学文言卷草稿校验 · 诗 ${stats.poems} 篇 / 题 ${stats.questions} 道 / skipped ${stats.skipped} 条`);
for (const w of warnings) console.log('  [警告]', w);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('草稿校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
