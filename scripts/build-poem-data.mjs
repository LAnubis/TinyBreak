/* 诗书闯关 · 内容构建：data/poem-pack.json → build/app/js/poem-data.js
 * 生成 20 关编排（每关 5 题：接句×2/补字×1/识人×1/释义×1，同诗不连续）+ 飞花令 BOSS 轮次，
 * 先跑 check-poems 校验，全绿才写出。用法：node scripts/build-poem-data.mjs */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from './check-poems.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_PATH = path.join(ROOT, 'data', 'poem-pack.json');
const OUT_PATH = path.join(ROOT, 'build', 'app', 'js', 'poem-data.js');

/* 确定性随机（可复现构建） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pack = JSON.parse(readFileSync(PACK_PATH, 'utf8'));
const poems = pack.poems;
const P = poems.length;
if (P < 2) throw new Error('至少需要 2 首诗');

/** 按 (题型, 诗) 取题，按 salt 轮换（内容阶段每首每型多题时自动分散） */
function pickQ(type, poemId, salt) {
  const list = pack.questions.filter((q) => q.type === type && q.poemId === poemId);
  if (!list.length) throw new Error(`缺题：${poemId}/${type}`);
  return list[salt % list.length].id;
}

/* ── 关卡编排：2 章 × 10 关，题目只从本章篇目取；
 *    普通关 5 题 = [接句A, 补字B, 识人A, 接句B, 释义A]（A/B 交替，不连续同诗） ── */
const chapterPoems = (ch) => poems.filter((p) => (p.chapter | 0) === ch);
const levels = [];
for (let i = 0; i < 20; i++) {
  const chapter = i < 10 ? 0 : 1;
  const boss = i % 10 === 9;
  const list = chapterPoems(chapter);
  const j = i % 10;
  // A/B 相邻取诗：10 关内每首至多当一次 A、一次 B → 题目不跨关重复（用户反馈「出现重复的题目」）
  const A = list[j % list.length];
  const B = list[(j + 1) % list.length];
  levels.push({
    index: i,
    chapter,
    boss,
    title: boss ? `第 ${i + 1} 关 · 飞花令` : `第 ${i + 1} 关`,
    questionIds: boss ? null : [
      pickQ('next', A.id, i),
      pickQ('fill', B.id, i),
      pickQ('author', A.id, i),
      pickQ('next', B.id, i),
      pickQ('meaning', A.id, i),
    ],
  });
}

/* ── 飞花令生成：从诗库按字检索（3 句含字 + 3 句不含字），不含字优先同作者/同题材「像可能含」 ── */
const bank = [];
for (const p of poems) {
  for (const line of p.lines) bank.push({ line, poemId: p.id, author: p.author, theme: p.theme || [] });
}
function buildRound(kw, rng) {
  const hits = bank.filter((x) => x.line.includes(kw));
  const missAll = bank.filter((x) => !x.line.includes(kw));
  if (hits.length < 3 || missAll.length < 3) return null;
  // 钩子排序：与含字句同作者/同题材的不含字句优先（看起来可能含）
  const hitPoems = new Set(hits.map((x) => x.poemId));
  const scored = missAll.map((x) => {
    let s = 0;
    if (hitPoems.has(x.poemId)) s += 2;
    const hitThemes = new Set(hits.flatMap((h) => h.theme));
    if (x.theme.some((t) => hitThemes.has(t))) s += 1;
    return { ...x, s };
  }).sort((a, b) => b.s - a.s || (a.line < b.line ? -1 : 1));
  const yes = shuffled(hits, rng).slice(0, 3).map((x) => ({ line: x.line, has: true }));
  const no = shuffled(scored.slice(0, Math.min(6, scored.length)), rng).slice(0, 3).map((x) => ({ line: x.line, has: false }));
  return { keyword: kw, options: shuffled([...yes, ...no], rng) };
}
const KEYWORDS = ['月', '花', '风', '春', '山', '水', '云', '雨', '雪', '夜', '天', '人', '来', '日', '白', '红', '绿', '声'];
const feihua = {};
if (pack.feihua) Object.assign(feihua, pack.feihua);   // 手写轮次优先
{
  const rng = mulberry32(20261207);
  const kwPool = KEYWORDS.filter((kw) => bank.filter((x) => x.line.includes(kw)).length >= 3);
  for (const lv of levels.filter((l) => l.boss)) {
    if (feihua[String(lv.index)]) continue;
    const rounds = [];
    for (const kw of kwPool) {
      const rd = buildRound(kw, rng);
      if (rd) { rounds.push(rd); if (rounds.length === 3) break; }
    }
    if (rounds.length === 3) feihua[String(lv.index)] = rounds;
  }
}

/* boss 关兜底：无飞花令数据时用普通 5 题（样例诗库太小时） */
for (const lv of levels) {
  if (!lv.boss || feihua[String(lv.index)]) continue;
  const list = chapterPoems(lv.chapter);
  const j = lv.index % 10;
  const A = list[j % list.length];
  const B = list[(j + 1) % list.length];
  lv.boss = false;
  lv.title = `第 ${lv.index + 1} 关`;
  lv.questionIds = [
    pickQ('next', A.id, lv.index),
    pickQ('fill', B.id, lv.index),
    pickQ('author', A.id, lv.index),
    pickQ('next', B.id, lv.index),
    pickQ('meaning', A.id, lv.index),
  ];
}

const outPack = {
  version: pack.version || 1,
  generatedAt: new Date().toISOString(),
  poems,
  questions: pack.questions,
  levels,
  feihua,
};

/* ── 校验全绿才写出 ── */
const { errors, warnings, stats } = checkPack(outPack);
if (errors.length) {
  console.error(`题库校验失败（${errors.length} 错误）：`);
  for (const e of errors) console.error('  [错误]', e);
  process.exit(1);
}
mkdirSync(path.dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `/* 由 scripts/build-poem-data.mjs 生成，请勿手改；源数据 data/poem-pack.json */\nwindow.PoemPack = ${JSON.stringify(outPack)};\n`, 'utf8');
console.log(`poem-data.js 已生成：诗 ${stats.poems} / 题 ${stats.questions} / 关卡 ${stats.levels} / 飞花令 ${stats.feihua} 关，警告 ${warnings.length}`);
