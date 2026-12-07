/* 高中篇草稿校验（data/drafts 自检脚本，不改动任何现有文件）
 * 用法：node data/drafts/check-draft.mjs
 * 复用 scripts/check-poems.mjs 的 checkPack（构建期规则），并对草稿批次叠加：
 *   - 草稿诗/题 id 与现有 data/poem-pack.json 全局不撞车
 *   - 两份草稿合并后仍通过（接句干扰项跨文件也须在诗库内）
 *   - 同批题干（prompt）不重复
 *   - 每首 notes 恰好 3 条、sources 恰好 2 条、pinyinLines 与 lines 等长
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const base = read(path.join(ROOT, 'data', 'poem-pack.json'));
const draftA = read(path.join(HERE, 'poems-senior.json'));
const draftB = read(path.join(HERE, 'poems-senior-2.json'));

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);

/* ── 1. 各文件单独过 checkPack（干扰项须在本文件诗库内） ── */
for (const [name, pack] of [['poems-senior.json', draftA], ['poems-senior-2.json', draftB]]) {
  const r = checkPack(pack);
  for (const e of r.errors) err(`${name}：${e}`);
  for (const w of r.warnings) warnings.push(`${name}：${w}`);
}

/* ── 2. 合并再过一次 ── */
const merged = { poems: [...draftA.poems, ...draftB.poems], questions: [...draftA.questions, ...draftB.questions] };
for (const e of checkPack(merged).errors) err(`合并包：${e}`);

/* ── 3. 与现有诗库不撞 id ── */
const baseIds = new Set([...(base.poems || []).map((p) => p.id), ...(base.questions || []).map((q) => q.id)]);
for (const p of merged.poems) if (baseIds.has(p.id)) err(`诗 id 与现有包撞车：${p.id}`);
for (const q of merged.questions) if (baseIds.has(q.id)) err(`题 id 与现有包撞车：${q.id}`);

/* ── 4. 批内题干不重复 ── */
const prompts = new Map();
for (const q of merged.questions) {
  if (prompts.has(q.prompt)) err(`题干重复：「${q.prompt}」（${prompts.get(q.prompt)} / ${q.id}）`);
  prompts.set(q.prompt, q.id);
}

/* ── 5. 草稿字段纪律 ── */
for (const p of merged.poems) {
  if ((p.notes || []).length !== 3) err(`${p.id}：notes 应恰好 3 条（实 ${(p.notes || []).length}）`);
  if ((p.sources || []).length !== 2) err(`${p.id}：sources 应恰好 2 条（实 ${(p.sources || []).length}）`);
  if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${p.id}：pinyinLines 行数不符`);
  if (p.stage !== '高中') err(`${p.id}：stage 应为「高中」`);
  for (const n of p.notes || []) {
    if (!n.word || !n.gloss) err(`${p.id}：notes 字段缺失 word/gloss`);
  }
}
for (const q of merged.questions) {
  const want = q.type === 'fill' ? 6 : 4;
  if ((q.options || []).length !== want) err(`${q.id}：options 数量 ${q.options?.length} ≠ ${want}`);
  if (q.type === 'fill' && [...(q.answer || '')].length !== 1) err(`${q.id}：补字 answer 应为单字`);
  if (!q.explain) err(`${q.id}：缺 explain`);
}

/* ── 6. skipped 结构 ── */
for (const s of draftA.skipped || []) if (!s.title || !s.reason) err(`skipped 条目缺 title/reason：${JSON.stringify(s)}`);

const stats = {
  poemsA: draftA.poems.length, poemsB: draftB.poems.length,
  questionsA: draftA.questions.length, questionsB: draftB.questions.length,
  skipped: (draftA.skipped || []).length,
  errors: errors.length, warnings: warnings.length,
};
console.log(`高中篇草稿校验 · 诗 ${stats.poemsA}+${stats.poemsB} 首 / 题 ${stats.questionsA}+${stats.questionsB} 道 / skipped ${stats.skipped} 条`);
for (const w of warnings) console.log('  [警告]', w);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('草稿校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
