/* 补题生成器（judge×2 / order / trans / scene）——只产出 data/drafts/supp-questions-*.json
 * 用法：node data/drafts/_supp-gen.mjs   （在仓库根目录运行）
 * 种子：data/drafts/_supp-seed*.json    逐诗人工命题种子
 * 校验：复用 scripts/check-poems.mjs 的 checkPack（含 judge/order/trans 全部红线） */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { checkPack } from '../../scripts/check-poems.mjs';

const ROOT = process.cwd();
const DRAFTS = path.join(ROOT, 'data', 'drafts');
const PACK_PATH = path.join(ROOT, 'data', 'poem-pack.json');

/* ── 载入诗库（核心包 + 草稿，保留来源） ── */
const core = JSON.parse(readFileSync(PACK_PATH, 'utf8'));
const entries = [];
for (const p of core.poems) entries.push({ ...p, _file: 'poem-pack.json' });
for (const f of readdirSync(DRAFTS).filter((x) => /^poems.*\.json$/.test(x)).sort()) {
  const d = JSON.parse(readFileSync(path.join(DRAFTS, f), 'utf8'));
  for (const p of d.poems || []) entries.push({ ...p, _file: f });
}
const byId = new Map(entries.map((p) => [p.id, p]));

/* 诗库全句 / 异文（异文只注不考：任何选项与 claimLine 都不得用） */
const normLine = (l) => String(l).replace(/[，。、！？；：""''（）《》\s]/g, '');
const poemKey = (p) => `${String(p.author).trim()}|${normLine((p.lines || [])[0] || '')}`;
const allLines = new Map(); // line text -> [{id,title,author}]
for (const p of entries) {
  for (const l of p.lines) {
    if (!allLines.has(l)) allLines.set(l, []);
    allLines.get(l).push({ id: p.id, title: p.title, author: p.author });
  }
}
const variantTexts = new Set();
for (const p of entries) {
  for (const v of p.variants || []) {
    const ms = [...v.matchAll(/「(.+?)」/g)];
    if (ms.length) variantTexts.add(ms[ms.length - 1][1]);
  }
}

/* 同内容重复条目（合并器按 作者+首句 去重） */
const twinGroups = new Map();
for (const p of entries) {
  const k = poemKey(p);
  if (!twinGroups.has(k)) twinGroups.set(k, []);
  twinGroups.get(k).push(p.id);
}

/* ── 载入种子 ── */
const seed = {};
for (const f of readdirSync(DRAFTS).filter((x) => /^_supp-seed.*\.json$/.test(x)).sort()) {
  const d = JSON.parse(readFileSync(path.join(DRAFTS, f), 'utf8'));
  Object.assign(seed, d);
}

/* ── 确定性随机 ── */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function shuffled(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const hamming1 = (a, b) => {
  if (a.length !== b.length) return -1;
  let pos = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) { if (pos >= 0) return -1; pos = i; }
  }
  return pos;
};

/* ── 难度：按学段自动，种子可覆盖 ── */
const DIFF = {
  '小学': { jt: 1, jf: 2, order: 1, trans: 2, scene: 1 },
  '初中': { jt: 1, jf: 2, order: 2, trans: 2, scene: 2 },
  '高中': { jt: 2, jf: 3, order: 2, trans: 3, scene: 2 },
};
const diffOf = (stage, kind) => (DIFF[stage] || DIFF['小学'])[kind];

const ORDER_TPL = [
  (t) => `把下面四句按《${t}》的原诗顺序排好`,
  (t) => `将《${t}》中的下面四句按原诗先后顺序排列`,
];

const errors = [];
const questions = [];
const usedPrompts = new Set();
function addQ(q, tag) {
  if (usedPrompts.has(q.prompt)) errors.push(`${tag}：题干与批内重复「${q.prompt}」`);
  usedPrompts.add(q.prompt);
  questions.push(q);
}

/* ── 合并视图（合并器语义：诗按作者+首句去重，核心包优先；题目双保险挂接） ── */
const byKey = new Map();
for (const p of entries) { const k = poemKey(p); if (!byKey.has(k)) byKey.set(k, p); }
const mergedPoems = [...byKey.values()];
const mergedById = new Map(mergedPoems.map((p) => [p.id, p]));

/* 重复条目中标题与保留条目不一致 → 双保险挂接不上 → 宁缺毋错，跳过并记录 */
const skipped = [];
function remappable(p) {
  return mergedPoems.some((x) => x.title === p.title && x.author === p.author);
}

/* ── 逐诗组装 ── */
const twinRank = new Map();
for (const p of entries) {
  const k = poemKey(p);
  const rank = twinRank.get(k) || 0;
  twinRank.set(k, rank + 1);

  const s = seed[p.id];
  const tag = `${p.id}(${p.title})`;
  if (!s) { errors.push(`${tag}：缺种子`); continue; }
  if (!mergedById.has(p.id) && !remappable(p)) {
    skipped.push({ poemId: p.id, title: p.title, author: p.author, reason: `与 ${byKey.get(poemKey(p)).id} 同内容重复条目，且标题「${p.title}」与保留条目「${byKey.get(poemKey(p)).title}」不一致，双保险挂接会成孤儿；该诗已有 ${byKey.get(poemKey(p)).id} 的补题覆盖，宁缺毋错` });
    continue;
  }
  const L = p.lines;
  const pos = (line) => L.indexOf(line) + 1; // 1-based

  /* judge×2 */
  const jt = s.jt;
  if (!L.includes(jt)) errors.push(`${tag}：judge 对句「${jt}」非本诗原句`);
  const promptJt = (cl) => `判断：「${cl}」是《${p.title}》中的句子。`;
  if (s.jf && s.jf.alter) {
    const al = s.jf.alter;
    const hits = L.map((l) => hamming1(l, al)).filter((x) => x >= 0);
    if (hits.length !== 1) errors.push(`${tag}：改字句「${al}」与原句 1 字之差的匹配数=${hits.length}`);
    if (allLines.has(al)) errors.push(`${tag}：改字句「${al}」恰是他诗原句（应错句需非原文）`);
    if (variantTexts.has(al)) errors.push(`${tag}：改字句「${al}」是异文`);
  } else if (s.jf && s.jf.borrow) {
    const b = s.jf.borrow;
    if (L.includes(b)) errors.push(`${tag}：错句「${b}」实为本诗原句`);
    if (!allLines.has(b)) errors.push(`${tag}：错句「${b}」不在诗库`);
    if (variantTexts.has(b)) errors.push(`${tag}：错句「${b}」是异文`);
  } else errors.push(`${tag}：缺 judge 错句 spec`);

  /* order */
  const ordIdx = s.ord || [0, 1, 2, 3];
  const quad = ordIdx.map((i) => L[i]);
  if (quad.length !== 4 || new Set(quad).size !== 4) errors.push(`${tag}：order 句块非法`);
  const rndO = mulberry32(hashStr(p.id + '|order'));
  const items = shuffled(quad, rndO);
  const answer = [];
  for (const line of quad) answer.push(items.indexOf(line)); // answer[k] = 第 k 句在 items 中的下标
  // 校验：ans.map(i=>L.indexOf(items[i])) 严格递增
  const seq = answer.map((i) => L.indexOf(items[i]));
  if (seq.some((x, i) => i > 0 && x <= seq[i - 1])) errors.push(`${tag}：order answer 顺序错误`);

  /* trans（answer = jt 行） */
  const rndT = mulberry32(hashStr(p.id + '|trans'));
  const own = new Set(L);
  const pool = [...allLines.keys()].filter((l) => !own.has(l) && !variantTexts.has(l) && l !== jt);
  const dists = shuffled(pool, rndT).slice(0, 3);
  if (dists.length !== 3) errors.push(`${tag}：trans 干扰项不足`);
  const rndTO = mulberry32(hashStr(p.id + '|trans-opts'));
  const transOpts = shuffled([jt, ...dists], rndTO);

  /* scene */
  const sc = s.sc;
  if (!sc || !sc.q || !Array.isArray(sc.opts) || sc.opts.length !== 4 || new Set(sc.opts).size !== 4) {
    errors.push(`${tag}：scene 种子非法`);
  } else if (!sc.opts.includes(sc.ans)) errors.push(`${tag}：scene answer 不在选项`);
  if (sc && sc.line && !L.includes(sc.line)) errors.push(`${tag}：scene 关联句「${sc.line}」非本诗原句`);
  if (sc && variantTexts.has(sc.ans)) errors.push(`${tag}：scene answer 是异文`);

  const stage = p.stage || (p._file === 'poem-pack.json' ? '小学' : '小学');
  const n = (line) => `第${pos(line)}句`;

  /* —— 组装 —— */
  if (errors.some((e) => e.startsWith(tag))) continue; // 该诗有硬错则不出题
  addQ({
    id: `sup_${p.id}_judge1`, type: 'judge', poemId: p.id, poemTitle: p.title, poemAuthor: p.author,
    difficulty: s.d?.jt ?? diffOf(stage, 'jt'),
    prompt: promptJt(jt), claimLine: jt, claimOk: true, answer: '对', options: ['对', '错'],
    explain: `出自《${p.title}》${n(jt)}：「${jt}」，${s.jtg}`,
  }, tag);
  let jfClaim, jfExplain;
  if (s.jf.alter) {
    const al = s.jf.alter;
    const orig = L.find((l) => hamming1(l, al) >= 0) || '?';
    const hp = hamming1(orig, al);
    jfClaim = al;
    jfExplain = `《${p.title}》${n(orig)}原句作「${orig}」，此处「${orig[hp]}」误作「${al[hp]}」，并非原文。`;
  } else {
    const b = s.jf.borrow;
    const src = allLines.get(b)[0];
    jfClaim = b;
    jfExplain = `「${b}」出自《${src.title}》（${src.author}），不是《${p.title}》中的句子。`;
  }
  addQ({
    id: `sup_${p.id}_judge2`, type: 'judge', poemId: p.id, poemTitle: p.title, poemAuthor: p.author,
    difficulty: s.d?.jf ?? diffOf(stage, 'jf'),
    prompt: promptJt(jfClaim), claimLine: jfClaim, claimOk: false, answer: '错', options: ['对', '错'],
    explain: jfExplain,
  }, tag);
  addQ({
    id: `sup_${p.id}_order`, type: 'order', poemId: p.id, poemTitle: p.title, poemAuthor: p.author,
    difficulty: s.d?.order ?? diffOf(stage, 'order'),
    prompt: ORDER_TPL[rank % 2](p.title), items, answer, options: items.slice(),
    explain: `出自《${p.title}》，按原诗顺序为：${quad.join(' → ')}。${s.ordg}`,
  }, tag);
  addQ({
    id: `sup_${p.id}_trans`, type: 'trans', poemId: p.id, poemTitle: p.title, poemAuthor: p.author,
    difficulty: s.d?.trans ?? diffOf(stage, 'trans'),
    prompt: s.vern, answer: jt, options: transOpts,
    explain: `「${jt}」出自《${p.title}》${n(jt)}，${s.jtg}`,
  }, tag);
  addQ({
    id: `sup_${p.id}_scene`, type: 'scene', poemId: p.id, poemTitle: p.title, poemAuthor: p.author,
    difficulty: s.d?.scene ?? diffOf(stage, 'scene'),
    prompt: sc.q, answer: sc.ans, options: sc.opts,
    explain: `出自《${p.title}》${n(sc.line || jt)}：「${sc.line || jt}」。${sc.why}`,
  }, tag);
}

/* ── 全量 checkPack（合并器视角） ── */
function remap(q) {
  let pid = q.poemId;
  if (!mergedById.has(pid) && q.poemTitle) {
    const hit = mergedPoems.find((p) => p.title === q.poemTitle && p.author === q.poemAuthor);
    if (hit) pid = hit.id;
  }
  return { ...q, poemId: pid };
}
const existingQs = [...(core.questions || [])];
for (const f of readdirSync(DRAFTS).filter((x) => /^poems.*\.json$/.test(x)).sort()) {
  const d = JSON.parse(readFileSync(path.join(DRAFTS, f), 'utf8'));
  existingQs.push(...(d.questions || []));
}
const mergedQs = [...existingQs, ...questions].map(remap);
const orphan = mergedQs.filter((q) => !mergedById.has(q.poemId)).map((q) => q.id);
const myOrphan = orphan.filter((id) => id.startsWith('sup_'));
const packForCheck = { poems: mergedPoems, questions: mergedQs.filter((q) => mergedById.has(q.poemId)) };
const { errors: chkErr, warnings: chkWarn } = checkPack(packForCheck);
const myIds = new Set(questions.map((q) => q.id));
const myErr = chkErr.filter((e) => [...myIds].some((id) => e.includes(id)));

console.log(`诗条目 ${entries.length}（去重后 ${mergedPoems.length}）· 出题 ${questions.length} 道 · 跳过条目 ${skipped.length}`);
console.log(`本地错误 ${errors.length} · checkPack 错误 ${chkErr.length}（其中本批 ${myErr.length}）· 警告 ${chkWarn.length} · 孤儿题 ${orphan.length}（本批 ${myOrphan.length}，其余为既有草稿题目）`);
for (const e of errors) console.log('  [本地]', e);
for (const e of chkErr) console.log('  [check]', e);
for (const id of myOrphan) console.log('  [孤儿·本批]', id);
for (const s of skipped) console.log('  [跳过]', s.poemId, s.reason);

if (errors.length || myErr.length || myOrphan.length) {
  console.log('未通过，不写文件');
  process.exit(1);
}

/* ── 切分输出：每文件 ≤200 题，按诗聚簇 ── */
const byPoem = new Map();
for (const q of questions) {
  if (!byPoem.has(q.poemId)) byPoem.set(q.poemId, []);
  byPoem.get(q.poemId).push(q);
}
const chunks = [];
let cur = [];
for (const [, qs] of byPoem) {
  if (cur.length + qs.length > 200) { chunks.push(cur); cur = []; }
  cur.push(...qs);
}
if (cur.length) chunks.push(cur);
chunks.forEach((qs, i) => {
  const out = { stage: 'supplement', poems: [], questions: qs, skipped: i === 0 ? skipped : [] };
  const fp = path.join(DRAFTS, `supp-questions-${i + 1}.json`);
  writeFileSync(fp, JSON.stringify(out, null, 1), 'utf8');
  console.log(`写出 ${fp}：${qs.length} 题`);
});
console.log(`共 ${chunks.length} 个文件 / ${questions.length} 题`);
