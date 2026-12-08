/* 家长进阶诗词池 · 草稿生成器（px-x 自建，只写 data/drafts/ 下新文件）
 * 用法：node data/drafts/xx-gen.mjs
 * 读取 data/drafts/xx-seeds/*.seed.json（人工录入的诗 + 少量人工题），
 * 机器派生 next/order/judge/author 等可校验题，输出 data/drafts/xx-poems-N.json（每文件 ≤15 首）。
 * 输出前用 scripts/check-poems.mjs 的 checkPack 逐文件 + 合并校验，并检查 id 与现有诗库撞车。 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SEED_DIR = path.join(HERE, 'xx-seeds');
const CHUNK = 15;

/* 确定性随机（与 build 同法） */
function hash(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rngOf(seedStr) {
  let a = hash(seedStr);
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ── 载入种子 ── */
const seedFiles = existsSync(SEED_DIR) ? readdirSync(SEED_DIR).filter((x) => x.endsWith('.json')).sort() : [];
const poems = [];
const skipped = [];
const errors = [];
for (const f of seedFiles) {
  const d = JSON.parse(readFileSync(path.join(SEED_DIR, f), 'utf8'));
  for (const p of d.poems || []) poems.push({ ...p, __src: f });
  for (const s of d.skipped || []) skipped.push(s);
}
if (!poems.length) { console.log('无种子，退出'); process.exit(0); }

/* ── 诗字段校验 ── */
const req = ['id', 'title', 'author', 'dynasty', 'theme', 'lines', 'pinyinLines', 'variants', 'notes', 'translation', 'appreciation', 'sources'];
for (const p of poems) {
  const tag = `${p.id || '?'}(${p.__src})`;
  for (const k of req) if (p[k] === undefined) errors.push(`${tag}：缺字段 ${k}`);
  if (p.id && !p.id.startsWith('xx_')) errors.push(`${tag}：id 需 xx_ 前缀`);
  if (!Array.isArray(p.lines) || p.lines.length < 4) errors.push(`${tag}：lines 应 ≥4 句（order/next 需要）`);
  if (Array.isArray(p.lines) && Array.isArray(p.pinyinLines) && p.lines.length !== p.pinyinLines.length) errors.push(`${tag}：pinyinLines 行数不符`);
  if (Array.isArray(p.lines) && new Set(p.lines).size !== p.lines.length) errors.push(`${tag}：lines 有重复句`);
  if (!Array.isArray(p.notes) || p.notes.length !== 3) errors.push(`${tag}：notes 应恰好 3 条`);
  if (!Array.isArray(p.sources) || p.sources.length !== 2) errors.push(`${tag}：sources 应恰好 2 条`);
  for (const k of ['fills', 'meaning', 'scene', 'trans']) if (p[k] === undefined) errors.push(`${tag}：缺题型种子 ${k}`);
  if (Array.isArray(p.fills) && p.fills.length !== 2) errors.push(`${tag}：fills 应 2 条`);
}
const ids = new Set();
for (const p of poems) { if (ids.has(p.id)) errors.push(`id 重复：${p.id}`); ids.add(p.id); }

/* ── 生成题目 ── */
const questions = [];
const promptSeen = new Map();

function distractors(poolLines, answer, n, rng, tag) {
  const cands = shuffle(poolLines.filter((x) => x !== answer), rng);
  const out = [];
  for (const c of cands) { if (!out.includes(c)) out.push(c); if (out.length === n) break; }
  if (out.length !== n) errors.push(`${tag}：干扰项不足`);
  return out;
}

const allAuthors = [...new Set(poems.map((p) => p.author))];
/* 识人题干扰项用真实诗人名（红线允许），不限于本批 */
const POET_POOL = ['李白', '杜甫', '王维', '白居易', '李商隐', '杜牧', '孟浩然', '王昌龄', '刘禹锡', '柳宗元', '韩愈', '柳永', '苏轼', '李清照', '辛弃疾', '陆游', '王安石', '欧阳修', '秦观', '晏殊', '周邦彦', '姜夔', '陶渊明', '骆宾王', '王勃', '张九龄', '刘长卿', '韦应物', '孟郊', '贾岛', '李贺', '温庭筠', '高适', '岑参', '张继', '贺知章', '王之涣', '张若虚', '元稹', '罗隐', '范仲淹', '晏几道', '黄庭坚', '文天祥', '马致远', '张养浩', '关汉卿', '张可久', '白朴', '佚名'];

function genFor(p, filePool) {
  const L = p.lines;
  const out = [];
  const tag = p.id;
  const poolLines = [];
  for (const q of filePool) for (const l of q.lines) poolLines.push(l);
  const push = (q) => {
    const key = q.prompt || `order:${q.id}`;
    if (promptSeen.has(key)) errors.push(`${tag}：题干重复「${key}」（${promptSeen.get(key)} / ${q.id}）`);
    promptSeen.set(key, q.id);
    out.push(q);
  };

  /* next ×3（题干冲突时顺延换起句） */
  const starts = L.length <= 5 ? [0, 1, 2].filter((i) => i < L.length - 1) : [0, Math.floor((L.length - 2) / 2), L.length - 2];
  const allStarts = [];
  for (let i = 0; i < L.length - 1; i++) allStarts.push(i);
  const tryStarts = [...new Set([...starts, ...allStarts])];
  let made = 0;
  for (const i of tryStarts) {
    if (made >= 3) break;
    const prompt = `${L[i]}，______。`;
    if (promptSeen.has(prompt)) continue;
    const answer = L[i + 1];
    const rng = rngOf(`${p.id}-next-${made}`);
    const opts = [answer, ...distractors(poolLines, answer, 3, rng, tag)];
    push({
      id: `${p.id}-next-${made + 1}`, type: 'next', poemId: p.id, difficulty: 1,
      prompt, answer, options: shuffle(opts, rng),
      explain: `出自《${p.title}》：「${L[i]}，${answer}」，「${answer}」紧承上句。`,
    });
    made++;
  }
  if (made < 3) errors.push(`${tag}：next 只排到 ${made} 道（题干冲突）`);

  /* fill ×2（人工：挖字位置/选项/讲解） */
  p.fills.forEach((f, k) => {
    const idx = L.indexOf(f.line);
    if (idx < 0) { errors.push(`${tag}：fill 句不在 lines：${f.line}`); return; }
    const ch = f.line[f.pos];
    if (f.answer && ch !== f.answer) errors.push(`${tag}：fill answer「${f.answer}」≠ 该位「${ch}」`);
    const masked = f.line.slice(0, f.pos) + '□' + f.line.slice(f.pos + 1);
    const rng = rngOf(`${p.id}-fill-${k}`);
    const opts = f.options && f.options.length === 6 && f.options.includes(ch) ? f.options : [ch];
    if (opts.length !== 6) errors.push(`${tag}：fill 选项应 6 个且含「${ch}」`);
    push({
      id: `${p.id}-fill-${k + 1}`, type: 'fill', poemId: p.id, difficulty: 2,
      prompt: masked, answer: ch, options: shuffle([...new Set(opts)], rng),
      explain: f.explain,
    });
  });

  /* author ×1（形态 A） */
  {
    const rng = rngOf(`${p.id}-author-1`);
    const others = [...new Set([...POET_POOL, ...allAuthors])].filter((a) => a !== p.author);
    const opts = [p.author, ...distractors(others, p.author, 3, rng, tag)];
    push({
      id: `${p.id}-author-1`, type: 'author', poemId: p.id, difficulty: 1,
      prompt: `《${p.title}》的作者是？`, answer: p.author, options: shuffle(opts, rng),
      explain: `《${p.title}》的作者是${p.author}（${p.dynasty}）。`,
    });
  }

  /* meaning ×1 / scene ×1（人工） */
  push({ id: `${p.id}-meaning-1`, type: 'meaning', poemId: p.id, difficulty: 2, ...p.meaning });
  push({ id: `${p.id}-scene-1`, type: 'scene', poemId: p.id, difficulty: 2, ...p.scene });

  /* judge ×2：一真一假（假句取本文件他诗原句） */
  {
    const claimTrue = L[Math.floor(L.length / 2)];
    push({
      id: `${p.id}-judge-1`, type: 'judge', poemId: p.id, difficulty: 1,
      prompt: `判断：「${claimTrue}」是《${p.title}》中的句子。`,
      claimLine: claimTrue, claimOk: true, answer: '对', options: ['对', '错'],
      explain: `「${claimTrue}」确为《${p.title}》中的句子。`,
    });
    const other = filePool.find((q) => q.id !== p.id && q.lines.length);
    if (other) {
      const claimFalse = other.lines[0];
      push({
        id: `${p.id}-judge-2`, type: 'judge', poemId: p.id, difficulty: 2,
        prompt: `判断：「${claimFalse}」是《${p.title}》中的句子。`,
        claimLine: claimFalse, claimOk: false, answer: '错', options: ['对', '错'],
        explain: `「${claimFalse}」并非《${p.title}》中的句子，它出自《${other.title}》（${other.author}）。`,
      });
    } else errors.push(`${tag}：找不到判错题的他诗原句`);
  }

  /* order ×1 */
  {
    let idxs;
    if (L.length === 4) idxs = [0, 1, 2, 3];
    else {
      const step = (L.length - 1) / 3;
      idxs = [0, Math.round(step), Math.round(step * 2), L.length - 1];
      idxs = [...new Set(idxs)];
      for (let i = 1; i < L.length && idxs.length < 4; i++) if (!idxs.includes(i)) idxs.push(i);
      idxs.sort((a, b) => a - b);
    }
    const items = idxs.map((i) => L[i]);
    const rng = rngOf(`${p.id}-order-1`);
    const shuffledItems = shuffle(items, rng);
    const answer = items.map((it) => shuffledItems.indexOf(it));
    push({
      id: `${p.id}-order-1`, type: 'order', poemId: p.id, difficulty: 2,
      prompt: `把下面四句按原诗顺序排好：《${p.title}》`, answer,
      items: shuffledItems, options: shuffledItems.slice(),
      explain: `《${p.title}》原诗顺序为：${items.join(' → ')}。`,
    });
  }

  /* trans ×1（人工白话） */
  {
    const idx = L.indexOf(p.trans.line);
    if (idx < 0) { errors.push(`${tag}：trans 句不在 lines：${p.trans.line}`); return out; }
    const rng = rngOf(`${p.id}-trans-1`);
    const opts = [p.trans.line, ...distractors(poolLines, p.trans.line, 3, rng, tag)];
    push({
      id: `${p.id}-trans-1`, type: 'trans', poemId: p.id, difficulty: 3,
      prompt: p.trans.prompt, answer: p.trans.line, options: shuffle(opts, rng),
      explain: p.trans.explain,
    });
  }
  return out;
}

/* 按文件分组（每 CHUNK 首一个输出文件，干扰项只取同文件诗句） */
for (let i = 0; i < poems.length; i += CHUNK) {
  const group = poems.slice(i, i + CHUNK);
  for (const p of group) questions.push(...genFor(p, group));
}

if (errors.length) {
  console.error(`种子/生成错误 ${errors.length}：`);
  for (const e of errors.slice(0, 40)) console.error('  [错误]', e);
  process.exit(1);
}

/* ── 输出 + 校验 ── */
mkdirSync(HERE, { recursive: true });
const outPacks = [];
for (let i = 0; i < poems.length; i += CHUNK) {
  const group = poems.slice(i, i + CHUNK);
  const gids = new Set(group.map((p) => p.id));
  const qs = questions.filter((q) => gids.has(q.poemId));
  const pack = {
    stage: '家长',
    poems: group.map(({ __src, fills, meaning, scene, trans, ...p }) => ({ ...p, stage: '家长' })),
    questions: qs,
    skipped: i === 0 ? skipped : [],
  };
  outPacks.push(pack);
}

const allErrs = [];
for (let i = 0; i < outPacks.length; i++) {
  const r = checkPack(outPacks[i]);
  for (const e of r.errors) allErrs.push(`xx-poems-${i + 1}.json：${e}`);
}
const merged = {
  poems: outPacks.flatMap((p) => p.poems),
  questions: outPacks.flatMap((p) => p.questions),
};
for (const e of checkPack(merged).errors) allErrs.push(`合并包：${e}`);

/* 与现有诗库 id 撞车 */
const baseIds = new Set();
for (const f of ['poem-pack.json']) {
  const d = JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  for (const p of d.poems || []) baseIds.add(p.id);
  for (const q of d.questions || []) baseIds.add(q.id);
}
for (const f of readdirSync(HERE).filter((x) => x.endsWith('.json') && !x.startsWith('xx-poems'))) {
  try {
    const d = JSON.parse(readFileSync(path.join(HERE, f), 'utf8'));
    for (const p of d.poems || []) baseIds.add(p.id);
    for (const q of d.questions || []) baseIds.add(q.id);
  } catch { /* 非内容包跳过 */ }
}
for (const p of merged.poems) if (baseIds.has(p.id)) allErrs.push(`诗 id 与现有包撞车：${p.id}`);
for (const q of merged.questions) if (baseIds.has(q.id)) allErrs.push(`题 id 与现有包撞车：${q.id}`);

if (allErrs.length) {
  console.error(`校验失败 ${allErrs.length}：`);
  for (const e of allErrs.slice(0, 40)) console.error('  [错误]', e);
  process.exit(1);
}

for (let i = 0; i < outPacks.length; i++) {
  const file = path.join(HERE, `xx-poems-${i + 1}.json`);
  writeFileSync(file, JSON.stringify(outPacks[i], null, 1), 'utf8');
}
const byDyn = {};
for (const p of merged.poems) byDyn[p.dynasty] = (byDyn[p.dynasty] | 0) + 1;
console.log(`已生成 xx-poems-1..${outPacks.length}.json：诗 ${merged.poems.length} 首 / 题 ${merged.questions.length} 道 / skipped ${skipped.length} 条（${Object.entries(byDyn).map(([k, v]) => k + ' ' + v).join('、')}）`);
