/* xa 批次草稿校验（data/drafts 自检脚本，不改动任何现有文件）
 * 用法：node data/drafts/check-xa.mjs
 * 复用 scripts/check-poems.mjs 的 checkPack（构建期规则），并对 xa 批次叠加：
 *   - 每个 xa 文件单独过 checkPack（干扰项须在本文件诗库内）
 *   - 五份合并后仍通过（跨文件题干/去重）
 *   - 诗/题 id 与 data/poem-pack.json 及其他草稿全局不撞车
 *   - 与已有诗库不撞「作者+首句」；批内 title 不重复
 *   - 同批题干（prompt）不重复
 *   - 每首 notes 恰好 3 条、sources 恰好 2 条、pinyinLines 与 lines 等长、stage="小学"
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const base = read(path.join(ROOT, 'data', 'poem-pack.json'));
const xaFiles = readdirSync(HERE).filter((f) => /^xa-poems-\d+\.json$/.test(f)).sort();
const packs = xaFiles.map((f) => [f, read(path.join(HERE, f))]);

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);

/* ── 1. 各文件单独过 checkPack（干扰项须在本文件诗库内） ── */
for (const [name, pack] of packs) {
  const r = checkPack(pack);
  for (const e of r.errors) err(`${name}：${e}`);
  for (const w of r.warnings) warnings.push(`${name}：${w}`);
}

/* ── 2. 五份合并再过一次（跨文件题干池） ── */
const merged = {
  poems: packs.flatMap(([, p]) => p.poems),
  questions: packs.flatMap(([, p]) => p.questions),
};
for (const e of checkPack(merged).errors) err(`合并包：${e}`);

/* ── 3. id 全局唯一：与 poem-pack.json 及其他草稿不撞 ── */
const otherIds = new Set([...(base.poems || []).map((p) => p.id), ...(base.questions || []).map((q) => q.id)]);
for (const f of readdirSync(HERE).filter((x) => x.endsWith('.json') && !/^xa-poems-/.test(x))) {
  try {
    const d = read(path.join(HERE, f));
    for (const p of d.poems || []) otherIds.add(p.id);
    for (const q of d.questions || []) otherIds.add(q.id);
  } catch { /* 非内容草稿文件忽略 */ }
}
const allIds = new Set();
for (const p of merged.poems) {
  if (otherIds.has(p.id)) err(`诗 id 与现有库撞车：${p.id}`);
  if (allIds.has(p.id)) err(`诗 id 批内重复：${p.id}`);
  allIds.add(p.id);
}
for (const q of merged.questions) {
  if (otherIds.has(q.id)) err(`题 id 与现有库撞车：${q.id}`);
  if (allIds.has(q.id)) err(`题 id 批内重复：${q.id}`);
  allIds.add(q.id);
}

/* ── 4. 与已有诗库（poem-pack + poems-* 原有草稿）不撞「作者+首句」；批内 title/首句不重复 ── */
/* 说明：data/drafts 下 x?-poems-*.json / xx-poems-*.json 为并行批次（其他代理）产出，不作为「现有库」比对；
   与并行批次的撞篇目以警告形式列出，构建期 build-poem-data.mjs 按「同作者+首句」自动去重。 */
const isParallel = (f) => /^x[a-z]+-poems-/.test(f) && !/^xa-poems-/.test(f);
const legacyFiles = readdirSync(HERE).filter((x) => x.endsWith('.json') && !/^x[a-z]+-poems-/.test(x));
const baseKeys = new Set([
  ...(base.poems || []),
  ...legacyFiles.flatMap((f) => { try { return read(path.join(HERE, f)).poems || []; } catch { return []; } }),
].map((p) => `${p.author}|${(p.lines || [])[0]}`));
const seenKeys = new Set();
const seenTitles = new Set();
for (const p of merged.poems) {
  const k = `${p.author}|${(p.lines || [])[0]}`;
  if (baseKeys.has(k)) err(`${p.id}：与现有诗库撞「作者+首句」：${k}`);
  if (seenKeys.has(k)) err(`${p.id}：批内撞「作者+首句」：${k}`);
  seenKeys.add(k);
  if (seenTitles.has(p.title)) err(`${p.id}：批内 title 重复：${p.title}`);
  seenTitles.add(p.title);
}
/* 并行批次撞篇目（仅警告） */
const parallelKeys = new Map();
for (const f of readdirSync(HERE).filter((x) => isParallel(x))) {
  try {
    for (const p of read(path.join(HERE, f)).poems || []) parallelKeys.set(`${p.author}|${(p.lines || [])[0]}`, `${f}:${p.id}《${p.title}》`);
  } catch { /* 并行批次未写完，忽略 */ }
}
for (const p of merged.poems) {
  const hit = parallelKeys.get(`${p.author}|${(p.lines || [])[0]}`);
  if (hit) warnings.push(`跨批撞篇目（合并期自动去重）：${p.id}《${p.title}》 ~ ${hit}`);
}

/* ── 5. 同批题干不重复（含题型+题干、题干两种口径） ── */
const prompts = new Map();
const typePrompts = new Map();
for (const q of merged.questions) {
  if (prompts.has(q.prompt)) err(`题干重复：「${q.prompt}」（${prompts.get(q.prompt)} / ${q.id}）`);
  prompts.set(q.prompt, q.id);
  const k = `${q.type}|${q.prompt}`;
  if (typePrompts.has(k)) err(`题型+题干重复：${k}`);
  typePrompts.set(k, q.id);
}

/* ── 6. 草稿字段纪律 ── */
for (const p of merged.poems) {
  if ((p.notes || []).length !== 3) err(`${p.id}：notes 应恰好 3 条（实 ${(p.notes || []).length}）`);
  if ((p.sources || []).length !== 2) err(`${p.id}：sources 应恰好 2 条（实 ${(p.sources || []).length}）`);
  if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${p.id}：pinyinLines 行数不符`);
  if (p.stage !== '小学') err(`${p.id}：stage 应为「小学」（实 ${p.stage}）`);
  if (!Array.isArray(p.theme) || !p.theme.length) err(`${p.id}：缺 theme`);
  for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${p.id}：notes 字段缺失 word/gloss`);
  for (const v of p.variants || []) if (typeof v !== 'string') err(`${p.id}：variants 应为字符串`);
}
for (const q of merged.questions) {
  const want = q.type === 'fill' ? 6 : q.type === 'judge' ? 2 : 4;
  if (q.type !== 'order' && (q.options || []).length !== want) err(`${q.id}：options 数量 ${q.options?.length} ≠ ${want}`);
  if (q.type === 'fill' && [...(q.answer || '')].length !== 1) err(`${q.id}：补字 answer 应为单字`);
  if (!q.explain) err(`${q.id}：缺 explain`);
  if (!(q.difficulty >= 1 && q.difficulty <= 3)) err(`${q.id}：difficulty 应为 1~3`);
  if (q.type === 'order') {
    if (!Array.isArray(q.items) || q.items.length !== 4) err(`${q.id}：order items 应 4 句`);
    if (JSON.stringify(q.options) !== JSON.stringify(q.items)) err(`${q.id}：order options 应为 items 浅拷贝`);
    if (!Array.isArray(q.answer) || q.answer.length !== 4) err(`${q.id}：order answer 应为长度 4 的下标数组`);
  }
}

/* ── 7. 每首题型覆盖：next×3 fill×2 author×1 meaning×1 judge×2 order×1 trans×1 scene×1 ── */
const wantMix = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };
for (const p of merged.poems) {
  const mix = {};
  for (const q of merged.questions.filter((x) => x.poemId === p.id)) mix[q.type] = (mix[q.type] | 0) + 1;
  const total = Object.values(mix).reduce((a, b) => a + b, 0);
  if (total < 10 || total > 12) err(`${p.id}：题量 ${total} 不在 10~12`);
  for (const [t, n] of Object.entries(wantMix)) if ((mix[t] | 0) !== n) err(`${p.id}：${t} 应 ${n} 题（实 ${mix[t] | 0}）`);
}

/* ── 8. skipped 结构 ── */
for (const [name, pack] of packs) for (const s of pack.skipped || []) if (!s.title || !s.reason) err(`${name}：skipped 条目缺 title/reason`);

const stats = {
  files: xaFiles.length,
  poems: merged.poems.length,
  questions: merged.questions.length,
  skipped: packs.reduce((a, [, p]) => a + (p.skipped || []).length, 0),
  errors: errors.length,
  warnings: warnings.length,
};
console.log(`xa 批次草稿校验 · ${stats.files} 文件 / 诗 ${stats.poems} 首 / 题 ${stats.questions} 道 / skipped ${stats.skipped} 条`);
for (const w of warnings) console.log('  [警告]', w);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('xa 草稿校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
