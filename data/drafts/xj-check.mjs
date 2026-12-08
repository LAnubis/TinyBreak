/* 初中补录（xj-*）草稿校验 —— data/drafts 自检脚本（只读现有文件，不改动任何现有文件）
 * 用法：node data/drafts/xj-check.mjs
 * 规则：
 *  1. 合并包（poem-pack + poems-junior* + 全部 xj-*.json）过 checkPack（构建期规则）
 *  2. A 包（xj-poems-*）每首 10~12 题且 8 题型全覆盖；B 包（xj-supp-*）每首 judge×2/order×1/trans×1/scene×1
 *  3. B 包 poem 字段与 poems-junior* 原诗逐字段一致（照抄，供合并匹配）
 *  4. 接句/译文选句干扰项必须是「本批 + 现有草稿 + poem-pack」某诗一字不差的原句
 *  5. judge 判错题 claimLine 必须是诗库其他句（不得凭空编句）；options=对/错
 *  6. 同批（全部 xj 文件）题干零重复；且不与现有草稿/poem-pack 题干重复
 *  7. 字段纪律：notes 恰好 3 条 {word,gloss}；sources 恰好 2 条；pinyinLines 与 lines 等长；stage=初中
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const core = read(path.join(ROOT, 'data', 'poem-pack.json'));
const jun1 = read(path.join(HERE, 'poems-junior.json'));
const jun2 = read(path.join(HERE, 'poems-junior-2.json'));
const xjFiles = readdirSync(HERE).filter((f) => /^xj-.*\.json$/.test(f)).sort();
const xjPacks = xjFiles.map((f) => [f, read(path.join(HERE, f))]);

const errors = [];
const err = (m) => errors.push(m);

/* ── 合并包全量校验（构建期规则） ── */
const merged = {
  poems: [core.poems, jun1.poems, jun2.poems, ...xjPacks.map(([, p]) => p.poems)].flat(),
  questions: [core.questions, jun1.questions, jun2.questions, ...xjPacks.map(([, p]) => p.questions)].flat(),
};
{
  // checkPack 对整包跑（含关卡/飞花令部分为空即跳过）
  const r = checkPack(merged);
  for (const e of r.errors) err(`合并包：${e}`);
}

const allLines = new Set(merged.poems.flatMap((p) => p.lines || []));
const poemsById = new Map(merged.poems.map((p) => [p.id, p]));
const existingPrompts = new Map();
for (const q of [...core.questions, ...jun1.questions, ...jun2.questions]) existingPrompts.set(q.prompt, q.id);

/* ── 逐文件纪律 ── */
const batchPrompts = new Map();
for (const [fname, pack] of xjPacks) {
  const isB = fname.startsWith('xj-supp');
  if (pack.stage !== '初中') err(`${fname}：顶层 stage 应为「初中」`);
  for (const p of pack.poems || []) {
    const tag = `${fname}/${p.id}`;
    if (!/^xj_/.test(p.id)) err(`${tag}：诗 id 应以 xj_ 开头`);
    if (p.stage !== '初中') err(`${tag}：stage 应为「初中」`);
    if ((p.notes || []).length !== 3) err(`${tag}：notes 应恰好 3 条`);
    for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${tag}：notes 缺 word/gloss`);
    if ((p.sources || []).length !== 2) err(`${tag}：sources 应恰好 2 条`);
    if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${tag}：pinyinLines 行数不符`);
    if (!p.translation || !p.appreciation) err(`${tag}：缺 translation/appreciation`);
  }
  for (const q of pack.questions || []) {
    const tag = `${fname}/${q.id}`;
    if (!/^xj_/.test(q.id)) err(`${tag}：题 id 应以 xj_ 开头`);
    if (isB && !/^xj_supp_/.test(q.id)) err(`${tag}：B 包题 id 应以 xj_supp_ 开头`);
    if (existingPrompts.has(q.prompt)) err(`${tag}：题干与现有题库重复（${existingPrompts.get(q.prompt)}）`);
    if (batchPrompts.has(q.prompt)) err(`${tag}：题干与同批重复（${batchPrompts.get(q.prompt)}）`);
    batchPrompts.set(q.prompt, q.id);
    if (q.type === 'judge') {
      const poem = poemsById.get(q.poemId);
      if (q.claimOk === false && poem && poem.lines.includes(q.claimLine)) err(`${tag}：判错题 claimLine 却是本诗原句`);
      if (q.claimOk === false && !allLines.has(q.claimLine)) err(`${tag}：判错题 claimLine 不是诗库其他句（凭空编句）`);
    }
    if (q.type === 'next' || q.type === 'trans') {
      for (const o of q.options || []) {
        if (o !== q.answer && !allLines.has(o)) err(`${tag}：干扰项「${o}」不在诗库（本批/现有草稿/poem-pack）`);
      }
    }
    if (q.type === 'author' && !/哪个时期/.test(q.prompt) && !q.prompt.startsWith('下列哪首诗')) {
      if (!merged.poems.some((p) => p.author === q.answer)) err(`${tag}：识人 answer「${q.answer}」不是真实诗人名`);
    }
    if (q.type === 'author' && q.prompt.startsWith('下列哪首诗')) {
      for (const o of q.options || []) {
        const other = merged.poems.find((p) => p.title === o);
        if (!other) err(`${tag}：「哪首诗」干扰项篇名「${o}」不在诗库`);
      }
    }
    if (q.type === 'order') {
      for (const it of q.items || []) if (!allLines.has(it)) err(`${tag}：order 句块「${it}」不在诗库`);
    }
    if (!q.explain) err(`${tag}：缺 explain`);
  }
  /* 题型覆盖 */
  const byPoem = new Map();
  for (const q of pack.questions || []) {
    if (!byPoem.has(q.poemId)) byPoem.set(q.poemId, []);
    byPoem.get(q.poemId).push(q);
  }
  for (const p of pack.poems || []) {
    const qs = byPoem.get(p.id) || [];
    const types = new Set(qs.map((q) => q.type));
    if (isB) {
      const want = { judge: 2, order: 1, trans: 1, scene: 1 };
      for (const [t, n] of Object.entries(want)) {
        const got = qs.filter((q) => q.type === t).length;
        if (got !== n) err(`${fname}/${p.id}：${t} 应 ${n} 题（实 ${got}）`);
      }
      if (qs.length !== 5) err(`${fname}/${p.id}：B 包应恰 5 题（实 ${qs.length}）`);
    } else {
      if (qs.length < 10 || qs.length > 12) err(`${fname}/${p.id}：A 包应 10~12 题（实 ${qs.length}）`);
      for (const t of ['next', 'fill', 'author', 'meaning', 'judge', 'order', 'trans', 'scene']) {
        if (!types.has(t)) err(`${fname}/${p.id}：缺题型 ${t}`);
      }
    }
  }
}

/* ── B 包 poem 照抄校验 ── */
const origById = new Map([...jun1.poems, ...jun2.poems].map((p) => [p.id, p]));
for (const [fname, pack] of xjPacks.filter(([f]) => f.startsWith('xj-supp'))) {
  for (const p of pack.poems || []) {
    const orig = origById.get(p.id);
    if (!orig) { err(`${fname}/${p.id}：B 包诗 id 不在 poems-junior* 中`); continue; }
    if (JSON.stringify(p) !== JSON.stringify(orig)) err(`${fname}/${p.id}：与原诗不一致（须照抄）`);
  }
  for (const q of pack.questions || []) {
    if (!origById.has(q.poemId)) err(`${fname}/${q.id}：poemId 不在 poems-junior* 中`);
  }
}

const stats = {
  files: xjFiles.length,
  poems: xjPacks.reduce((n, [, p]) => n + (p.poems || []).length, 0),
  questions: xjPacks.reduce((n, [, p]) => n + (p.questions || []).length, 0),
};
console.log(`xj 补录校验 · ${stats.files} 个文件 / 诗 ${stats.poems} 首 / 题 ${stats.questions} 道`);
console.log(xjPacks.map(([f, p]) => `  ${f}: 诗 ${p.poems?.length ?? 0} / 题 ${p.questions?.length ?? 0}`).join('\n'));
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('xj 补录校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
