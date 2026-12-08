/* 初中·文言卷（wy-junior）草稿校验（新建文件，不动任何现有文件）
 * 用法：node data/drafts/wyj-check.mjs
 * 注：data/drafts/wy-check.mjs 已被「小学文言」批占用，本批校验器独立命名 wyj-check.mjs。
 * 复用 scripts/check-poems.mjs 的 checkPack（构建期规则），并叠加本批纪律：
 *   1. wy-junior-*.json 逐文件过 checkPack（接句/译文干扰项须在本文件诗库内）
 *   2. 全部 wy 文件合并后仍过 checkPack
 *   3. 诗/题 id 与 data/ 现有全部 JSON（poem-pack + 其余草稿）不撞车；本批题干零重复
 *      （与并行批次题干撞车只记警告——合并器按「诗+题型+题干」内容去重）
 *   4. 诗字段：genre=wenyan / stage=初中 / notes 恰 3 条 / sources 恰 2 条 /
 *      pinyinLines 等长 / lines 无重复 / theme 非空 / 作者朝代非空
 *   5. 每篇题型配比恰为 next×3 fill×2 author×1 meaning×1 judge×2 order×1 trans×1 scene×1
 *   6. judge 结构化字段齐全；order options=items 浅拷贝；fill 6 项且 answer 单字
 *   7. 每文件 ≤8 篇；skipped 条目含 title/reason；顶层 stage/genre 正确
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

/* ── 现有数据全集（poem-pack + data/ 下其余草稿，排除本批） ── */
const basePoems = [];
const baseQuestions = [];
const scan = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!e.name.startsWith('_wy')) scan(p); continue; }
    if (!e.name.endsWith('.json')) continue;
    if (/^wy-junior-/.test(e.name)) continue;
    if (e.name.startsWith('_')) continue;
    try {
      const j = read(p);
      if (Array.isArray(j.poems)) basePoems.push(...j.poems);
      if (Array.isArray(j.questions)) baseQuestions.push(...j.questions);
    } catch { /* 非内容 JSON 跳过 */ }
  }
};
scan(path.join(ROOT, 'data'));
const baseIds = new Set([...basePoems.map((p) => p.id), ...baseQuestions.map((q) => q.id)]);
const basePrompts = new Map(baseQuestions.map((q) => [q.prompt, q.id]));

/* ── 本批文件 ── */
const names = readdirSync(HERE).filter((f) => /^wy-junior-\d+\.json$/.test(f)).sort((a, b) => {
  return +/(\d+)/.exec(a)[1] - +/(\d+)/.exec(b)[1];
});
if (!names.length) err('未找到任何 wy-junior-*.json');
if (names.length && names[0] !== 'wy-junior-1.json') err('成品文件应从 wy-junior-1.json 起编号');

const packs = names.map((n) => [n, read(path.join(HERE, n))]);
const MIX = { next: 3, fill: 2, author: 1, meaning: 1, judge: 2, order: 1, trans: 1, scene: 1 };

const allQPrompts = new Map();
const allQIds = new Set();
const allPoemIds = new Set();
const mergedPoems = [];
const mergedQuestions = [];

for (const [name, pack] of packs) {
  if (pack.stage !== '初中') err(`${name}：顶层 stage 应为「初中」`);
  if (pack.genre !== 'wenyan') err(`${name}：顶层 genre 应为「wenyan」`);
  if (!Array.isArray(pack.skipped)) err(`${name}：顶层缺 skipped 数组`);
  if ((pack.poems || []).length > 8) err(`${name}：${pack.poems.length} 篇 > 8`);
  for (const s of pack.skipped || []) if (!s.title || !s.reason) err(`${name}：skipped 条目缺 title/reason`);

  /* checkPack（本文件独立成立：干扰项须在本文件诗库内） */
  const r = checkPack(pack);
  for (const e of r.errors) err(`${name}：${e}`);
  for (const w of r.warnings) warn(`${name}：${w}`);

  mergedPoems.push(...(pack.poems || []));
  mergedQuestions.push(...(pack.questions || []));

  for (const p of pack.poems || []) {
    if (allPoemIds.has(p.id)) err(`${name}：诗 id 批内重复 ${p.id}`);
    allPoemIds.add(p.id);
    if (baseIds.has(p.id)) err(`${name}：诗 id 与现有数据撞车 ${p.id}`);
    if (p.genre !== 'wenyan') err(`${p.id}：genre 应为「wenyan」`);
    if (p.stage !== '初中') err(`${p.id}：stage 应为「初中」`);
    if (!p.author || !p.dynasty || !p.title) err(`${p.id}：缺 author/dynasty/title`);
    if (!Array.isArray(p.theme) || !p.theme.length) err(`${p.id}：theme 缺失`);
    if ((p.notes || []).length !== 3) err(`${p.id}：notes 应恰 3 条（实 ${(p.notes || []).length}）`);
    for (const n of p.notes || []) if (!n.word || !n.gloss) err(`${p.id}：notes 缺 word/gloss`);
    if ((p.sources || []).length !== 2) err(`${p.id}：sources 应恰 2 条`);
    if ((p.pinyinLines || []).length !== (p.lines || []).length) err(`${p.id}：pinyinLines 行数不符`);
    if (new Set(p.lines || []).size !== (p.lines || []).length) err(`${p.id}：lines 有重复句`);
    if (!p.translation) warn(`${p.id}：缺译文`);
    if (!p.appreciation) warn(`${p.id}：缺赏析`);
    if (!Array.isArray(p.variants)) err(`${p.id}：缺 variants 数组`);
  }

  /* 每篇题型配比 */
  const byPoem = new Map();
  for (const q of pack.questions || []) {
    if (allQIds.has(q.id)) err(`${name}：题 id 批内重复 ${q.id}`);
    allQIds.add(q.id);
    if (baseIds.has(q.id)) err(`${name}：题 id 与现有数据撞车 ${q.id}`);
    /* order 题干为题型规范固定文本（「把下面四句按原诗顺序排好」），不参与题干判重；
       判重以「诗+题型+题干」为界（构建器同此口径） */
    if (q.type !== 'order') {
      if (allQPrompts.has(q.prompt)) err(`${name}：题干批内重复「${q.prompt}」`);
      if (basePrompts.has(q.prompt)) warn(`${name}：题干与并行批次重复「${q.prompt}」（${basePrompts.get(q.prompt)}）`);
    }
    allQPrompts.set(q.prompt, q.id);
    if (!q.explain) err(`${q.id}：缺 explain`);
    if (!(q.difficulty >= 1 && q.difficulty <= 3)) warn(`${q.id}：difficulty 越界`);
    if (!byPoem.has(q.poemId)) byPoem.set(q.poemId, {});
    byPoem.get(q.poemId)[q.type] = (byPoem.get(q.poemId)[q.type] | 0) + 1;
    if (q.type === 'judge') {
      if (typeof q.claimOk !== 'boolean' || !q.claimLine) err(`${q.id}：judge 缺 claimLine/claimOk`);
    }
    if (q.type === 'order') {
      if (!Array.isArray(q.items) || q.items.length !== 4) err(`${q.id}：order 缺 items[4]`);
      if (JSON.stringify(q.options) !== JSON.stringify(q.items)) err(`${q.id}：order options 应为 items 浅拷贝`);
    }
    if (q.type === 'fill') {
      if ((q.options || []).length !== 6) err(`${q.id}：fill options 应 6 个`);
      if ([...(q.answer || '')].length !== 1) err(`${q.id}：fill answer 应为单字`);
      for (const o of q.options || []) if ([...o].length !== 1) err(`${q.id}：fill 选项「${o}」非单字`);
    }
  }
  for (const p of pack.poems || []) {
    const mix = byPoem.get(p.id) || {};
    for (const [t, n] of Object.entries(MIX)) {
      if ((mix[t] | 0) !== n) err(`${p.id}：${t} 应 ${n} 题（实 ${mix[t] | 0}）`);
    }
    const totalQ = Object.values(mix).reduce((a, b) => a + b, 0);
    if (totalQ !== 12) err(`${p.id}：题量 ${totalQ} ≠ 12`);
    if (!byPoem.has(p.id)) err(`${p.id}：无题目`);
  }
}

/* 合并包再过一次（跨文件干扰项/重复） */
for (const e of checkPack({ poems: mergedPoems, questions: mergedQuestions }).errors) err(`合并包：${e}`);

/* 异文不进选项（本批 variants 统一为空，再兜一层） */
const variantTexts = new Set();
for (const p of mergedPoems) for (const v of p.variants || []) {
  const ms = [...v.matchAll(/「(.+?)」/g)];
  if (ms.length) variantTexts.add(ms[ms.length - 1][1]);
}
for (const q of mergedQuestions) for (const o of q.options || []) {
  if (variantTexts.has(o)) err(`${q.id}：选项「${o}」是异文`);
}

/* judge 假判断的 claimLine 统计（题型规范允许「本诗被篡改的句子」，这里仅统计提示） */
const tampered = mergedQuestions.filter((q) => q.type === 'judge' && q.claimOk === false);
const realElsewhere = tampered.filter((q) => mergedPoems.some((p) => p.lines.includes(q.claimLine)));
warn(`judge 假判断 ${tampered.length} 条，其中 claimLine 为他篇原句 ${realElsewhere.length} 条、其余为本诗改字句（题型规范允许）`);

const stats = {
  files: packs.length, poems: mergedPoems.length, questions: mergedQuestions.length,
  skipped: packs.reduce((a, [, p]) => a + (p.skipped || []).length, 0),
  errors: errors.length, warnings: warnings.length,
};
console.log(`初中文言卷校验 · ${stats.files} 文件 / ${stats.poems} 篇 / ${stats.questions} 题 / skipped ${stats.skipped} 条`);
for (const w of warnings) console.log('  [警告]', w);
for (const e of errors) console.log('  [错误]', e);
if (errors.length) process.exit(1);
console.log('文言卷校验通过 ✓（含 scripts/check-poems.mjs 全部规则）');
