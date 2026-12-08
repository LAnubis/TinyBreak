/* 诗书闯关 · 内容构建 v2：核心包 + 各学段草稿合并 → 关卡编排 → 飞花令 → build/app/js/poem-data.js
 * 输入：
 *   data/poem-pack.json      核心包（已双源核对）
 *   data/drafts/poems-*.json 各学段草稿（子代理生产，格式 {stage,poems,questions,skipped}）
 * 规则：
 *   - 合并去重（同题名优先核心包；id 冲突丢后者）
 *   - 「宁缺毋错」：草稿诗逐首过 check-poems，不达标自动隔离（不阻塞构建，隔离清单打印）
 *   - 关卡线性编排：按学段排关，每首诗至多当一次 A（接句+识人+释义）一次 B（补字+接句），
 *     题目跨关绝不重复（用户红线）；每 10 关一场飞花令 BOSS
 * 用法：node scripts/build-poem-data.mjs */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from './check-poems.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_PATH = path.join(ROOT, 'data', 'poem-pack.json');
const DRAFTS_DIR = path.join(ROOT, 'data', 'drafts');
const OUT_PATH = path.join(ROOT, 'build', 'app', 'js', 'poem-data.js');
const STAGES = ['小学', '初中', '高中'];
const MAX_LEVELS_PER_STAGE = 20;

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

const core = JSON.parse(readFileSync(PACK_PATH, 'utf8'));

/* ── 草稿合并：去重键 = 作者 + 首句（同诗必同首句；《凉州词》王翰/王之涣、《绝句》两首、
 *    《四时田园杂兴》系列等同题名不同诗不误伤）；id 冲突丢后者；题目只留存活诗的 ── */
const normLine = (l) => String(l).replace(/[，。、！？；：""''（）《》\s]/g, '');
const dedupeKey = (p) => `${String(p.author).trim()}|${normLine((p.lines || [])[0] || '')}`;
function loadDrafts() {
  if (!existsSync(DRAFTS_DIR)) return { poems: [], questions: [] };
  const poems = [], questions = [];
  for (const f of readdirSync(DRAFTS_DIR).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const d = JSON.parse(readFileSync(path.join(DRAFTS_DIR, f), 'utf8'));
      poems.push(...(d.poems || []));
      questions.push(...(d.questions || []));
    } catch (e) {
      console.error(`草稿 ${f} JSON 解析失败：${e.message}`);
      process.exit(1);
    }
  }
  return { poems, questions };
}
const drafts = loadDrafts();
const seenTitle = new Set(core.poems.map((p) => dedupeKey(p)));
const seenId = new Set(core.poems.map((p) => p.id));
const mergedPoems = [];
const dupSkipped = [];
for (const p of drafts.poems) {
  const key = dedupeKey(p);
  if (seenTitle.has(key) || seenId.has(p.id)) { dupSkipped.push(p.title); continue; }
  seenTitle.add(key); seenId.add(p.id);
  mergedPoems.push({ ...p, stage: p.stage || '小学' });
}

/* ── 「宁缺毋错」隔离（不动点）：逐首跑校验，不达标整首剔除；
 *    干扰项银行含全部候选草稿（A 引 B、B 引 A 不再互相误伤），淘汰后重收敛到稳定 ── */
let remaining = mergedPoems.map((p) => ({ p, qs: drafts.questions.filter((q) => q.poemId === p.id) }));
const keptPoems = [];
const keptQuestions = [];
const quarantined = [];
for (let pass = 0; pass < 20 && remaining.length; pass++) {
  const trialPoems = [...core.poems, ...keptPoems, ...remaining.map((r) => r.p)];
  const droppedNow = [];
  for (const r of remaining) {
    const { errors } = checkPack({
      poems: trialPoems,
      questions: [...core.questions, ...keptQuestions, ...r.qs],
    });
    if (errors.length) droppedNow.push({ ...r, errors: errors.slice(0, 2) });
  }
  if (!droppedNow.length) break;
  for (const d of droppedNow) quarantined.push({ id: d.p.id, title: d.p.title, errors: d.errors });
  const dropIds = new Set(droppedNow.map((d) => d.p.id));
  remaining = remaining.filter((r) => !dropIds.has(r.p.id));
}
keptPoems.push(...remaining.map((r) => r.p));
keptQuestions.push(...remaining.flatMap((r) => r.qs));
const poems = [...core.poems, ...keptPoems];
const questions = [...core.questions, ...keptQuestions];

/* ── 关卡编排：按学段线性；每首诗至多 1×A + 1×B；题目跨关去重；每 10 关 BOSS ── */
const usedQ = new Set();
function takeQ(type, poemId) {
  const q = questions.find((x) => x.type === type && x.poemId === poemId && !usedQ.has(x.id));
  if (q) usedQ.add(q.id);
  return q ? q.id : null;
}
function poemReadyFor(poemId, role) {
  const free = (t) => questions.some((x) => x.type === t && x.poemId === poemId && !usedQ.has(x.id));
  return role === 'A' ? (free('next') && free('author') && free('meaning')) : (free('fill') && free('next'));
}
const levels = [];
const feihua = {};
if (core.feihua) Object.assign(feihua, core.feihua);   // 手写轮次优先
const rng = mulberry32(20261207);
for (const stage of STAGES) {
  const list = poems.filter((p) => (p.stage || '小学') === stage);
  if (!list.length) continue;
  let cursor = 0;
  for (let j = 0; j < MAX_LEVELS_PER_STAGE; j++) {
    const index = levels.length;
    const boss = index % 10 === 9;
    if (boss) {
      levels.push({ index, stage, boss: true, title: `第 ${index + 1} 关 · 飞花令`, questionIds: null });
      continue;
    }
    // 找一对可用诗（A：接句+识人+释义；B：补字+接句），题绝不重复
    let A = null, B = null, ai = -1;
    for (let t = 0; t < list.length; t++) {
      const cand = list[(cursor + t) % list.length];
      if (poemReadyFor(cand.id, 'A')) { A = cand; ai = (cursor + t) % list.length; break; }
    }
    if (A) {
      for (let t = 1; t <= list.length; t++) {
        const cand = list[(ai + t) % list.length];
        if (cand.id !== A.id && poemReadyFor(cand.id, 'B')) { B = cand; cursor = (ai + t + 1) % list.length; break; }
      }
    }
    if (!A || !B) {
      // 题目用尽：该学段到此为止（保持 ≥4 关成段）
      if (j < 4) { console.error(`${stage}篇题目不足以排满 4 关`); process.exit(1); }
      break;
    }
    const qids = [takeQ('next', A.id), takeQ('fill', B.id), takeQ('author', A.id), takeQ('next', B.id), takeQ('meaning', A.id)];
    if (qids.some((x) => !x)) { console.error(`关卡编排内部错误：${stage} 第 ${j + 1} 关题目不足`); process.exit(1); }
    levels.push({ index, stage, boss: false, title: `第 ${index + 1} 关`, questionIds: qids });
  }
}
// BOSS 关兜底：该位置没有飞花令轮次就补普通 5 题（诗库太小时）
function buildFeihuaRound(kw, bankLines) {
  const hits = bankLines.filter((x) => x.line.includes(kw));
  const missAll = bankLines.filter((x) => !x.line.includes(kw));
  if (hits.length < 3 || missAll.length < 3) return null;
  const hitPoems = new Set(hits.map((x) => x.poemId));
  const scored = missAll.map((x) => ({ ...x, s: hitPoems.has(x.poemId) ? 2 : 0 }))
    .sort((a, b) => b.s - a.s || (a.line < b.line ? -1 : 1));
  // 第 115 轮重设计（用户反馈「扫一眼就秒答」）：候选句全部挖字——
  // 含关键字的句子挖掉关键字本身，不含的随机挖 1 字，玩家须背出原句才能判断
  const mkHit = (x) => ({
    masked: [...x.line].map((c) => (c === kw ? '□' : c)).join(''),
    char: [...x.line].filter((c) => c === kw).join(''),
    line: x.line, has: true,
  });
  const mkMiss = (x) => {
    const pos = Math.floor(rng() * x.line.length);
    return {
      masked: x.line.slice(0, pos) + '□' + x.line.slice(pos + 1),
      char: x.line[pos],
      line: x.line, has: false,
    };
  };
  const yes = shuffled(hits, rng).slice(0, 3).map(mkHit);
  const no = shuffled(scored.slice(0, Math.min(8, scored.length)), rng).slice(0, 3).map(mkMiss);
  return { keyword: kw, options: shuffled([...yes, ...no], rng) };
}
const KEYWORDS = ['月', '花', '风', '春', '山', '水', '云', '雨', '雪', '夜', '天', '人', '来', '日', '白', '红', '绿', '声', '江', '千'];
for (const lv of levels.filter((l) => l.boss)) {
  if (feihua[String(lv.index)]) continue;
  const bank = [];
  for (const p of poems.filter((x) => (x.stage || '小学') === lv.stage)) {
    for (const line of p.lines) bank.push({ line, poemId: p.id });
  }
  const rounds = [];
  for (const kw of KEYWORDS) {
    const rd = buildFeihuaRound(kw, bank);
    if (rd) { rounds.push(rd); if (rounds.length === 3) break; }
  }
  if (rounds.length === 3) feihua[String(lv.index)] = rounds;
}
for (const lv of levels) {
  if (!lv.boss || feihua[String(lv.index)]) continue;
  // 兜底成普通关
  const list = poems.filter((p) => (p.stage || '小学') === lv.stage);
  let A = list.find((p) => poemReadyFor(p.id, 'A'));
  let B = list.find((p) => p !== A && poemReadyFor(p.id, 'B'));
  if (!A || !B) { console.error(`BOSS 兜底失败：${lv.stage} 第 ${lv.index + 1} 关`); process.exit(1); }
  lv.boss = false;
  lv.title = `第 ${lv.index + 1} 关`;
  lv.questionIds = [takeQ('next', A.id), takeQ('fill', B.id), takeQ('author', A.id), takeQ('next', B.id), takeQ('meaning', A.id)];
}

const outPack = {
  version: core.version || 1,
  generatedAt: new Date().toISOString(),
  poems,
  questions,
  levels,
  feihua,
};

/* ── 终检：全绿才写出 ── */
const { errors, warnings, stats } = checkPack(outPack);
if (errors.length) {
  console.error(`终检失败（${errors.length} 错误）：`);
  for (const e of errors) console.error('  [错误]', e);
  process.exit(1);
}
mkdirSync(path.dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `/* 由 scripts/build-poem-data.mjs 生成，请勿手改；源数据 data/poem-pack.json + data/drafts/ */\nwindow.PoemPack = ${JSON.stringify(outPack)};\n`, 'utf8');

const byStage = STAGES.map((s) => `${s} ${poems.filter((p) => (p.stage || '小学') === s).length}`).join(' / ');
const reportLines = [
  `诗书闯关题库构建报告 · ${new Date().toISOString()}`,
  `诗 ${stats.poems} 首（${byStage}）/ 题 ${stats.questions} 道 / 关卡 ${stats.levels} / 飞花令 ${stats.feihua} 关`,
  `终检错误 ${errors.length} · 警告 ${warnings.length}`,
  `去重跳过（与核心包同篇）：${dupSkipped.length} 首`,
  `「宁缺毋错」隔离：${quarantined.length} 首`,
  ...quarantined.map((q) => `  [隔离] ${q.title}（${q.id}）：${q.errors[0] || ''}`),
  ...warnings.map((w) => `[警告] ${w}`),
];
mkdirSync(path.dirname(path.join(ROOT, 'data')), { recursive: true });
writeFileSync(path.join(ROOT, 'data', 'check-report.txt'), reportLines.join('\n'), 'utf8');
console.log(`poem-data.js 已生成：诗 ${stats.poems} 首（${byStage}）/ 题 ${stats.questions} / 关卡 ${stats.levels} / 飞花令 ${stats.feihua} 关`);
if (dupSkipped.length) console.log(`去重跳过（与核心包同篇）：${dupSkipped.length} 首 — ${dupSkipped.slice(0, 8).join('、')}${dupSkipped.length > 8 ? '…' : ''}`);
if (quarantined.length) {
  console.log(`「宁缺毋错」隔离 ${quarantined.length} 首：`);
  for (const q of quarantined.slice(0, 15)) console.log(`  - ${q.title}（${q.id}）：${q.errors[0]}`);
  if (quarantined.length > 15) console.log(`  …共 ${quarantined.length} 首`);
}
