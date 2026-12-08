/* 初中诗词补全·续批（xj2-*）草稿校验 —— 只读现有文件，不改动任何现有文件
 * 用法：node data/drafts/xj2-check.mjs
 * 规则：
 *  1. 合并包（poem-pack + 全部 data/drafts/*.json 草稿 + xj2-*）过 checkPack（构建期规则）
 *  2. A 包（xj2-poems-*）每首恰 12 题：next×3/fill×2/author×1/meaning×1/judge×2/order×1/trans×1/scene×1
 *  3. B 包（xj2-supp-*）每首恰 5 题：judge×2/order×1/trans×1/scene×1；poem 照抄 poems-junior*；
 *     每题附 poemTitle+poemAuthor；poems-junior* 41 首全覆盖
 *  4. 接句/译文选句干扰项、判错题 claimLine 必须是诗库（全部草稿+poem-pack）一字不差的原句
 *  5. A 首不得与现有草稿重复（作者+首句去重口径）
 *  6. 题干零重复：同批内 + 不与现有草稿/poem-pack 任何题干重复
 *  7. 字段纪律：notes 恰 3 条 {word,gloss}；sources 恰 2 条；pinyinLines 与 lines 等长；stage=初中
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const core = read(path.join(ROOT, 'data', 'poem-pack.json'));
const junFiles = ['poems-junior.json', 'poems-junior-2.json'];
const junPoems = junFiles.flatMap((f) => read(path.join(HERE, f)).poems || []);
const origById = new Map(junPoems.map((p) => [p.id, p]));

const jsonFiles = readdirSync(HERE).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
const packs = [];
for (const f of jsonFiles) {
  try {
    const p = read(path.join(HERE, f));
    if (p && (Array.isArray(p.poems) || Array.isArray(p.questions))) packs.push([f, p]);
  } catch { /* 未完成/损坏的草稿跳过（如 xs-poems-4.json） */ }
}
const isXj2 = (f) => /^xj2-.*\.json$/.test(f);
const xj2Packs = packs.filter(([f]) => isXj2(f));
const otherPacks = packs.filter(([f]) => !isXj2(f));

const errors = [];
const err = (m) => errors.push(m);

/* ── 合并包（诗按 id 去重：B 包是 poems-junior 的照抄副本，属预期重复） ── */
const mergedPoems = [];
const seenPoemIds = new Set();
for (const p of [core.poems || [], ...otherPacks.map(([, x]) => x.poems || []), ...xj2Packs.map(([, x]) => x.poems || [])].flat()) {
  if (seenPoemIds.has(p.id)) continue;
  seenPoemIds.add(p.id);
  mergedPoems.push(p);
}
const mergedQuestions = [core.questions || [], ...packs.map(([, x]) => x.questions || [])].flat();
const preexisting = [];
{
  const r = checkPack({ poems: mergedPoems, questions: mergedQuestions });
  for (const e of r.errors) {
    // 合并包错误若不涉及 xj2 条目，属既有草稿问题（如 xa/xx 填字干扰项踩异文），只报告不阻断
    if (/xj2_/.test(e)) err(`合并包：${e}`);
    else preexisting.push(e);
  }
}

const allLines = new Set([core.poems, ...packs.map(([, x]) => x.poems || [])].flat().flatMap((p) => p.lines || []));
const poemsById = new Map(mergedPoems.map((p) => [p.id, p]));
const existingPrompts = new Map();
for (const q of [core.questions || [], ...otherPacks.map(([, x]) => x.questions || [])].flat()) {
  if (q.prompt) existingPrompts.set(q.prompt, q.id);
}

/* ── 逐文件纪律 ── */
const batchPrompts = new Map();
const A_DISTRIB = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };
const B_DISTRIB = { judge: 2, order: 1, trans: 1, scene: 1 };
const coveredB = new Map();   // poemId -> [file]
for (const [fname, pack] of xj2Packs) {
  const isB = fname.startsWith('xj2-supp');
  if (pack.stage !== '初中') err(`${fname}：顶层 stage 应为「初中」`);
  if (!Array.isArray(pack.skipped)) err(`${fname}：顶层缺 skipped 数组`);
  const filePoemIds = new Set((pack.poems || []).map((p) => p.id));
  for (const p of pack.poems || []) {
    const tag = `${fname}/${p.id}`;
    if (isB) {
      const orig = origById.get(p.id);
      if (!orig) err(`${tag}：B 包诗 id 不在 poems-junior* 中`);
      else if (JSON.stringify(p) !== JSON.stringify(orig)) err(`${tag}：与 poems-junior* 原诗不一致（须照抄）`);
      continue;
    }
    if (!/^xj2_/.test(p.id)) err(`${tag}：诗 id 应以 xj2_ 开头`);
    if (p.stage !== '初中') err(`${tag}：stage 应为「初中」`);
    if (!Array.isArray(p.theme) || !p.theme.length) err(`${tag}：缺 theme`);
    if ((p.notes || []).length !== 3) err(`${tag}：notes 应恰好 3 条`);
    for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${tag}：notes 缺 word/gloss`);
    if ((p.sources || []).length !== 2) err(`${tag}：sources 应恰好 2 条`);
    if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${tag}：pinyinLines 行数不符`);
    if (!p.translation || !p.appreciation) err(`${tag}：缺 translation/appreciation`);
    if (!Array.isArray(p.variants)) err(`${tag}：缺 variants 数组`);
    /* 只补未收录：与现有草稿（含 poem-pack、poems-junior*、各批）按作者+首句去重 */
    const dup = [core.poems, ...otherPacks.map(([, x]) => x.poems || [])].flat()
      .find((o) => o.author === p.author && o.lines && o.lines[0] === p.lines[0]);
    if (dup) err(`${tag}：与现有草稿重复（${dup.id} 同作者+首句）`);
  }
  for (const q of pack.questions || []) {
    const tag = `${fname}/${q.id}`;
    if (!/^xj2_/.test(q.id)) err(`${tag}：题 id 应以 xj2_ 开头`);
    if (isB && !/^xj2_supp_/.test(q.id)) err(`${tag}：B 包题 id 应以 xj2_supp_ 开头`);
    if (!isB && /^xj2_supp_/.test(q.id)) err(`${tag}：A 包题 id 不应带 supp`);
    if (q.prompt) {
      if (existingPrompts.has(q.prompt)) err(`${tag}：题干与现有题库重复（${existingPrompts.get(q.prompt)}）`);
      if (batchPrompts.has(q.prompt)) err(`${tag}：题干与同批重复（${batchPrompts.get(q.prompt)}）`);
      batchPrompts.set(q.prompt, q.id);
    }
    if (isB) {
      const orig = origById.get(q.poemId);
      if (!orig) err(`${tag}：B 包 poemId 不在 poems-junior* 中`);
      else {
        if (q.poemTitle !== orig.title) err(`${tag}：poemTitle 与原诗不一致`);
        if (q.poemAuthor !== orig.author) err(`${tag}：poemAuthor 与原诗不一致`);
      }
    } else if (!filePoemIds.has(q.poemId)) {
      err(`${tag}：poemId 不在本文件 poems 中`);
    }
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
    if (q.type === 'author' && !/哪个时期/.test(q.prompt || '') && !(q.prompt || '').startsWith('下列哪首诗')) {
      if (!mergedPoems.some((p) => p.author === q.answer)) err(`${tag}：识人 answer「${q.answer}」不是真实诗人名`);
    }
    if (q.type === 'author' && (q.prompt || '').startsWith('下列哪首诗')) {
      for (const o of q.options || []) {
        const other = mergedPoems.find((p) => p.title === o);
        if (!other) err(`${tag}：「哪首诗」干扰项篇名「${o}」不在诗库`);
      }
    }
    if (q.type === 'order') {
      for (const it of q.items || []) if (!allLines.has(it)) err(`${tag}：order 句块「${it}」不在诗库`);
    }
    if (!q.explain) err(`${tag}：缺 explain`);
    if (isB) {
      if (!coveredB.has(q.poemId)) coveredB.set(q.poemId, []);
      if (!coveredB.get(q.poemId).includes(fname)) coveredB.get(q.poemId).push(fname);
    }
  }
  /* 题型配比 */
  const byPoem = new Map();
  for (const q of pack.questions || []) {
    if (!byPoem.has(q.poemId)) byPoem.set(q.poemId, []);
    byPoem.get(q.poemId).push(q);
  }
  for (const p of pack.poems || []) {
    const qs = byPoem.get(p.id) || [];
    const counts = {};
    for (const q of qs) counts[q.type] = (counts[q.type] | 0) + 1;
    const want = isB ? B_DISTRIB : A_DISTRIB;
    for (const [t, n] of Object.entries(want)) {
      if ((counts[t] | 0) !== n) err(`${fname}/${p.id}：${t} 应 ${n} 题（实 ${counts[t] | 0}）`);
    }
    const extra = Object.keys(counts).filter((t) => !(t in want));
    if (extra.length) err(`${fname}/${p.id}：出现计划外题型 ${extra.join(',')}`);
    const total = isB ? 5 : 12;
    if (qs.length !== total) err(`${fname}/${p.id}：应恰 ${total} 题（实 ${qs.length}）`);
  }
}

/* ── B 包覆盖：poems-junior* 41 首每首恰一次 ── */
if (xj2Packs.some(([f]) => f.startsWith('xj2-supp'))) {
  for (const p of junPoems) {
    const files = coveredB.get(p.id) || [];
    if (files.length === 0) err(`B 包：${p.id}（${p.title}）未补题`);
    if (files.length > 1) err(`B 包：${p.id}（${p.title}）在多个文件重复补题（${files.join(',')}）`);
  }
}

const aFiles = xj2Packs.filter(([f]) => f.startsWith('xj2-poems'));
const bFiles = xj2Packs.filter(([f]) => f.startsWith('xj2-supp'));
const count = (list) => list.reduce((n, [, p]) => n + ((p.poems || []).length), 0);
const countQ = (list) => list.reduce((n, [, p]) => n + ((p.questions || []).length), 0);
console.log(`xj2 续批校验 · A ${aFiles.length} 文件/诗 ${count(aFiles)} 首/题 ${countQ(aFiles)} 道 · B ${bFiles.length} 文件/诗 ${count(bFiles)} 首/题 ${countQ(bFiles)} 道`);
for (const [f, p] of xj2Packs) console.log(`  ${f}: 诗 ${p.poems?.length ?? 0} / 题 ${p.questions?.length ?? 0} / skipped ${(p.skipped || []).length}`);
for (const e of errors) console.log('  [错误]', e);
for (const e of preexisting) console.log('  [既有]', e);
if (preexisting.length) console.log(`  （既有草稿问题 ${preexisting.length} 条，不属本批、未改动既有文件）`);
if (errors.length) process.exit(1);
console.log('xj2 续批校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
