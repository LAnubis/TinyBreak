/* xs2 高中补量批 · 草稿自检（本会话新建，只读现有文件、只写本报告到控制台）
 * 校验内容：
 *   1) 三个 A 批（xs2-poems-1..3.json）各自过 scripts/check-poems.mjs 的 checkPack（含异文不进选项、
 *      干扰项须在本文件诗库、补字位置唯一、接句相邻、排序合法等全部构建期规则）
 *   2) 两个 B 批（xs2-poems-4..5.json）按「既有高中诗加量题」规则对合并诗库逐题校验
 *   3) 全局：诗/题 id 不与 poem-pack.json 及既有草稿撞车；题型+题干在本批内与既有题库零重复；
 *      B 路接句挖的上句/补字挖的字与既有题错开
 * 用法：node data/drafts/xs2-check.mjs   退出码 0=通过 / 1=有错误 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const at = (f) => path.join(HERE, f);

const SRC = ['poems-senior.json', 'poems-senior-2.json', 'xs-poems-1.json', 'xs-poems-2.json', 'xs-poems-3.json', 'xs-poems-4.json'];
const A = ['xs2-poems-1.json', 'xs2-poems-2.json', 'xs2-poems-3.json'];
const B = ['xs2-poems-4.json', 'xs2-poems-5.json'];

const errors = [];
const err = (m) => errors.push(m);

/* ── 既有池 ── */
const base = read(path.join(ROOT, 'data', 'poem-pack.json'));
const poolPoems = new Map();      // poemId -> poem（既有草稿 + poem-pack）
const poolLines = new Set();
const existingIds = new Set([...(base.poems || []).map((p) => p.id), ...(base.questions || []).map((q) => q.id)]);
const existingPrompts = new Set();            // 「题型+题干」判重键
const existingNextLines = new Map();          // poemId -> Set(已出接句题的上句)
const existingFillPrompts = new Map();        // poemId -> Set(已出补字题的题干)
const variantTexts = new Set();
for (const f of SRC) {
  const j = read(at(f));
  for (const p of j.poems || []) if (!poolPoems.has(p.id)) poolPoems.set(p.id, p);
  for (const q of j.questions || []) {
    existingIds.add(q.id);
    existingPrompts.add(q.type + '|' + q.prompt);
    if (q.type === 'next') {
      const m = /^(.+)，______。$/.exec(q.prompt);
      if (m) {
        if (!existingNextLines.has(q.poemId)) existingNextLines.set(q.poemId, new Set());
        existingNextLines.get(q.poemId).add(m[1]);
      }
    }
    if (q.type === 'fill') {
      if (!existingFillPrompts.has(q.poemId)) existingFillPrompts.set(q.poemId, new Set());
      existingFillPrompts.get(q.poemId).add(q.prompt);
    }
  }
}
for (const p of poolPoems.values()) {
  for (const l of p.lines || []) poolLines.add(l);
  for (const v of p.variants || []) {
    const ms = [...v.matchAll(/「(.+?)」/g)];
    if (ms.length) variantTexts.add(ms[ms.length - 1][1]);
  }
}

/* ── 1. A 批合并后过 checkPack（干扰项可跨本批文件取自诗库原句，与构建器合并口径一致） ── */
const mergedA = { poems: [], questions: [] };
for (const f of A) {
  const pack = read(at(f));
  mergedA.poems.push(...pack.poems);
  mergedA.questions.push(...pack.questions);
}
for (const e of checkPack(mergedA).errors) err(`A 批合并包：${e}`);

/* ── 2. B 批加量题规则 ── */
const myPrompts = new Set();
const myIds = new Set();
for (const f of A.concat(B)) {
  const pack = read(at(f));
  for (const p of pack.poems || []) {
    if (existingIds.has(p.id)) err(`${f}：诗 id 撞车 ${p.id}`);
    existingIds.add(p.id);
  }
  for (const q of pack.questions || []) {
    const tag = `${f} 题 ${q.id}`;
    if (myIds.has(q.id)) err(`${tag}：批内 id 重复`);
    myIds.add(q.id);
    if (existingIds.has(q.id)) err(`${tag}：id 与既有题库撞车`);
    existingIds.add(q.id);
    const key = q.type + '|' + q.prompt;
    if (myPrompts.has(key)) err(`${tag}：批内题型+题干重复`);
    myPrompts.add(key);
    if (existingPrompts.has(key)) err(`${tag}：题型+题干与既有题库重复`);
    if (!q.explain) err(`${tag}：缺 explain`);
  }
}

for (const f of B) {
  const pack = read(at(f));
  if ((pack.poems || []).length) err(`${f}：B 批不应含新诗`);
  for (const q of pack.questions || []) {
    const tag = `${f} 题 ${q.id}`;
    const poem = poolPoems.get(q.poemId);
    if (!poem) { err(`${tag}：poemId 不在既有高中池（${q.poemId}）`); continue; }
    if (!String(q.id).startsWith('xs2_extra_')) err(`${tag}：id 前缀应为 xs2_extra_`);
    if (q.poemTitle !== poem.title) err(`${tag}：poemTitle 与现库不符`);
    if (q.poemAuthor !== poem.author) err(`${tag}：poemAuthor 与现库不符`);
    if (!['next', 'fill', 'meaning', 'scene'].includes(q.type)) err(`${tag}：B 批仅收 next/fill/meaning/scene`);
    const want = q.type === 'fill' ? 6 : 4;
    const opts = q.options || [];
    if (opts.length !== want) err(`${tag}：options 应 ${want} 个（实 ${opts.length}）`);
    if (new Set(opts).size !== opts.length) err(`${tag}：options 有重复`);
    if (!opts.includes(q.answer)) err(`${tag}：answer 不在 options`);
    for (const o of opts) if (variantTexts.has(o)) err(`${tag}：干扰项是异文「${o}」`);
    if (q.type === 'next') {
      const m = /^(.+)，______。$/.exec(q.prompt);
      if (!m) err(`${tag}：next 题干格式应为「句，______。」`);
      else {
        const i = poem.lines.indexOf(m[1]);
        if (i < 0) err(`${tag}：题干不是《${poem.title}》原句`);
        else if (i >= poem.lines.length - 1) err(`${tag}：题干是末句，无下一句`);
        else if (poem.lines[i + 1] !== q.answer) err(`${tag}：answer 应为「${poem.lines[i + 1]}」`);
        const used = existingNextLines.get(q.poemId) || new Set();
        if (used.has(m[1])) err(`${tag}：接句上句与既有接句题重复（挖点未错开）`);
      }
      for (const o of opts) if (!poolLines.has(o)) err(`${tag}：干扰项「${o}」不在诗库`);
    }
    if (q.type === 'fill') {
      const hits = [];
      for (const line of poem.lines) {
        for (let i = 0; i < line.length; i++) {
          if (line.slice(0, i) + '□' + line.slice(i + 1) === q.prompt) hits.push(line[i]);
        }
      }
      if (hits.length !== 1) err(`${tag}：挖字位置不唯一（${hits.length} 处吻合）`);
      else if (hits[0] !== q.answer) err(`${tag}：answer「${q.answer}」≠ 原句「${hits[0]}」`);
      if ([...q.answer].length !== 1) err(`${tag}：补字 answer 应为单字`);
      const used = existingFillPrompts.get(q.poemId) || new Set();
      if (used.has(q.prompt)) err(`${tag}：补字挖点与既有补字题重复`);
    }
    if (q.type === 'meaning' || q.type === 'scene') {
      if (!q.answer) err(`${tag}：answer 为空`);
    }
  }
}

/* ── 3. 统计 ── */
let aQ = 0, bQ = 0, aP = 0;
for (const f of A) { const j = read(at(f)); aQ += j.questions.length; aP += j.poems.length; }
for (const f of B) bQ += read(at(f)).questions.length;
console.log(`xs2 批校验 · 新诗 ${aP} 首 / A 路 ${aQ} 题 / B 路 ${bQ} 题 / 合计 ${aQ + bQ} 题`);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('xs2 草稿校验通过 ✓（含 checkPack 全部构建期规则 + 全局判重）');
