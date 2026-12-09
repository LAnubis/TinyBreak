/* 诗书闯关 · 内容构建 v3（第 115 轮）：五模式 × 50 关 × 20 题
 * 输入：data/poem-pack.json（核心）+ data/drafts/*.json（各批草稿/补题/家长池）
 * 编排：每模式独立 50 关线性（混合/小学/初中/高中/家长）；每关 20 题
 *   接句4 补字3 识人2 释义2 判断3 排序2 译文选句2 意象2；每 10 关飞花令 BOSS（挖字回忆）
 * 红线：同模式跨关题目不重复（题型+题干判重）；同诗一关 ≤2 次且不连续；宁缺毋错逐首隔离。
 * 用法：node scripts/build-poem-data.mjs [--dev]   （--dev 允许题库不足时少排关，仅本地调试） */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from './check-poems.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_PATH = path.join(ROOT, 'data', 'poem-pack.json');
const DRAFTS_DIR = path.join(ROOT, 'data', 'drafts');
const OUT_PATH = path.join(ROOT, 'build', 'app', 'js', 'poem-data.js');
const DEV = process.argv.includes('--dev');
const STAGES = ['小学', '初中', '高中', '家长'];
/* 第 117 轮：两大分类（诗词 cat:'shi' / 文言文 cat:'wen'）；文言轨道按篇目学段分层 */
const TRACKS = [
  { id: 'mixed', name: '混合', cat: 'shi', genre: 'shi', stages: null, maxLevels: 50 },
  { id: 'primary', name: '小学', cat: 'shi', genre: 'shi', stages: ['小学'], maxLevels: 50 },
  { id: 'junior', name: '初中', cat: 'shi', genre: 'shi', stages: ['初中'], maxLevels: 50 },
  { id: 'senior', name: '高中', cat: 'shi', genre: 'shi', stages: ['高中'], maxLevels: 50 },
  { id: 'parent', name: '家长', cat: 'shi', genre: 'shi', stages: ['家长'], maxLevels: 50 },
  { id: 'wen-mixed', name: '混合', cat: 'wen', genre: 'wenyan', stages: null, maxLevels: 50 },
  { id: 'wen-primary', name: '小学', cat: 'wen', genre: 'wenyan', stages: ['小学'], maxLevels: 50 },
  { id: 'wen-junior', name: '初中', cat: 'wen', genre: 'wenyan', stages: ['初中'], maxLevels: 50 },
  { id: 'wen-senior', name: '高中', cat: 'wen', genre: 'wenyan', stages: ['高中'], maxLevels: 50 },
];
const LEVELS_PER_TRACK = 50;
const MIX = [['next', 4], ['fill', 3], ['author', 2], ['meaning', 2], ['judge', 3], ['order', 2], ['trans', 2], ['scene', 2]];

/* 确定性随机 */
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

/* ── 合并：诗按「作者+首句」去重（优先核心包），题目按「诗+题型+题干」内容去重 ── */
/* 归一化比对键：剥全部标点/引号（含 ASCII 直引号，转义写死防字面量打偏） */
const normLine = (l) => String(l).replace(/[\uFF0C\u3002\u3001\uFF01\uFF1F\uFF1B\uFF1A\u201C\u201D\u2018\u2019\u300C\u300D\u300E\u300F\u0022\u0027\u0060\uFF02\uFF07\uFF08\uFF09\u300A\u300B\s]/g, '');
/* 诗词按「作者+首句」去重（绝句两首互不吞）；文言按「作者+篇名+学段」（篇目制，两版《论语》十二章并存） */
const poemKey = (p) => p.genre === 'wenyan'
  ? `${String(p.author).trim()}|${String(p.title).trim()}|${p.stage || ''}`
  : `${String(p.author).trim()}|${normLine((p.lines || [])[0] || '')}`;
const qKey = (pid, q) => {
  if (q.type === 'order') return `order|${(q.items || []).map(normLine).join('‖')}`;
  if (q.type === 'judge') return `judge|${normLine(q.claimLine || '')}#${q.claimOk ? 1 : 0}|${pid}`;   // judge 题面含篇名，跨诗不重复
  return `${q.type}|${String(q.prompt || '').replace(/\s/g, '')}`;
};
// 判重键不含 poemId：跨诗同题面也算重复（用户红线）；order 以句块区分、judge 以 claimLine 区分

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

const byKey = new Map(core.poems.map((p) => [poemKey(p), p]));
const byId = new Map(core.poems.map((p) => [p.id, p]));
const alias = new Map();   // 被去重条目的 id → 保留条目 id（让双录条目的题自动挂回，不丢题）
const dupSkipped = [];
for (const p of drafts.poems) {
  const key = poemKey(p);
  if (byKey.has(key)) {
    // 同诗：并入补充题（内容去重在题目阶段做），诗体保留核心版
    dupSkipped.push(p.title);
    alias.set(p.id, byKey.get(key).id);
    continue;
  }
  if (byId.has(p.id)) continue;
  const entry = { ...p, stage: p.stage || '小学' };
  byKey.set(key, entry);
  byId.set(entry.id, entry);
}
const poems = [...byId.values()];

/* 题目挂接：poemId 直连；补题批可用 poemTitle+poemAuthor 双保险 */
const questions = [];
const seenQ = new Set();
const orphanQ = [];
const dupQ = [];
/* 规范化：跨批标点/异体差异对齐到保留诗的原句（normLine 命中即替换为库内写法） */
const canonByNorm = new Map();
for (const p of poems) {
  for (const l of p.lines) {
    const k = normLine(l);
    if (!canonByNorm.has(k)) canonByNorm.set(k, l);
  }
}
function canon(str) {
  if (typeof str !== 'string') return str;
  return canonByNorm.get(normLine(str)) || str;
}
function canonQ(q) {
  const out = { ...q };
  if (out.type === 'order') out.items = (out.items || []).map(canon);
  else if (out.type === 'judge') out.claimLine = canon(out.claimLine);
  else out.options = (out.options || []).map((o) => (out.type === 'fill' ? o : canon(o)));
  if (out.type !== 'order' && out.type !== 'fill' && out.type !== 'judge') out.answer = canon(out.answer);
  // 2026-12-09 断句补题自动批②：next/trans 题干也归一化（引号残留曾致「题干不是原句」）
  if (out.prompt && out.type !== 'fill' && out.type !== 'order') out.prompt = canon(out.prompt);
  // 2026-12-09 断句补题自动批③：next 干扰项修复——库内化 / 去重 / 补齐含答案（§5.3 只从诗库取）
  if (out.type === 'next') {
    const allLines = new Set(poems.flatMap((p) => p.lines));
    const uniq = [];
    for (const o of out.options || []) {
      if (o === out.answer || !allLines.has(o) || uniq.includes(o)) continue;
      uniq.push(o);
    }
    if (allLines.has(out.answer)) {
      const pos = (out.id || '').length % (uniq.length + 1);   // 答案位置按题号确定性分散
      uniq.splice(pos, 0, out.answer);
    }
    const mine = byId.get(out.poemId);
    const pool = (mine ? mine.lines : []).slice();
    while (uniq.length < 4 && pool.length) {
      const l = pool.shift();
      if (l !== out.answer && allLines.has(l) && !uniq.includes(l)) uniq.push(l);
    }
    out.options = uniq;
  }
  return out;
}
for (const q of [...core.questions, ...drafts.questions]) {
  let pid = q.poemId;
  if (alias.has(pid)) pid = alias.get(pid);   // 双录条目的题挂回保留条目
  if (!byId.has(pid) && q.poemTitle) {
    const hit = poems.find((p) => p.title === q.poemTitle && p.author === q.poemAuthor);
    if (hit) pid = hit.id;
  }
  if (!byId.has(pid)) { orphanQ.push(q.id); continue; }
  const qq = canonQ({ ...q, poemId: pid });
  const key = qKey(pid, qq);
  if (seenQ.has(key)) { dupQ.push(`${q.id}（${q.type}）`); continue; }
  seenQ.add(key);
  questions.push(qq);
}
const qByPoem = new Map();
for (const q of questions) {
  if (!qByPoem.has(q.poemId)) qByPoem.set(q.poemId, []);
  qByPoem.get(q.poemId).push(q);
}

/* ── 「宁缺毋错」按题隔离：坏题丢题不丢诗；诗体结构性问题再整首隔离 ── */
const keptQuestions = [];
const droppedQ = [];
for (const [pid, qs] of qByPoem.entries()) {
  for (const q of qs) {
    const { errors } = checkPack({ poems, questions: [q] });
    // 只看归属本题的错误（诗体级错误留给下面的整首隔离流程，不许连坐题目）
    const mine = errors.filter((e) => e.includes(`题 ${q.id}`) || e.includes(`题目 ${q.id}`));
    if (mine.length) droppedQ.push({ id: q.id, errors: mine.slice(0, 1) });
    else keptQuestions.push(q);
  }
}
// 诗体结构过滤：错误信息带「诗 <id>」的整首剔除（连带其题）
const quarantined = [];
for (let pass = 0; pass < 10; pass++) {
  const livePoems = poems.filter((p) => !quarantined.some((x) => x.id === p.id));
  const liveQ = keptQuestions.filter((q) => livePoems.some((p) => p.id === q.poemId));
  const { errors } = checkPack({ poems: livePoems, questions: liveQ });
  const badPoem = errors.map((e) => {
    const m = /诗 ([a-zA-Z0-9_]+)/.exec(e);
    return m ? m[1] : null;
  }).filter(Boolean);
  if (!badPoem.length) {
    if (errors.length) {
      // 兜底：按题丢弃剩余错误涉及的题
      for (const e of errors) {
        const m = /题 ([a-zA-Z0-9_]+)/.exec(e);
        if (m) {
          const idx = keptQuestions.findIndex((q) => q.id === m[1]);
          if (idx >= 0) { droppedQ.push({ id: m[1], errors: [e] }); keptQuestions.splice(idx, 1); }
        }
      }
    }
    break;
  }
  for (const id of [...new Set(badPoem)]) {
    quarantined.push({ id, title: (poems.find((p) => p.id === id) || {}).title, errors });
    const idx = keptQuestions.findIndex((q) => q.poemId === id);
    // 其题随诗丢弃
    for (let i = keptQuestions.length - 1; i >= 0; i--) if (keptQuestions[i].poemId === id) keptQuestions.splice(i, 1);
    void idx;
  }
}
const finalPoems = poems.filter((p) => !quarantined.some((x) => x.id === p.id));
const finalQuestions = keptQuestions;

/* ── 飞花令（挖字回忆）── */
const rngFeihua = mulberry32(20261208);
function buildFeihuaRound(kw, bankLines) {
  const hits = bankLines.filter((x) => x.line.includes(kw));
  const missAll = bankLines.filter((x) => !x.line.includes(kw));
  if (hits.length < 3 || missAll.length < 3) return null;
  const hitPoems = new Set(hits.map((x) => x.poemId));
  const scored = missAll.map((x) => ({ ...x, s: hitPoems.has(x.poemId) ? 2 : 0 }))
    .sort((a, b) => b.s - a.s || (a.line < b.line ? -1 : 1));
  const mkHit = (x) => ({
    masked: [...x.line].map((c) => (c === kw ? '□' : c)).join(''),
    char: [...x.line].filter((c) => c === kw).join(''),
    line: x.line, has: true,
  });
  const mkMiss = (x) => {
    const pos = Math.floor(rngFeihua() * x.line.length);
    return { masked: x.line.slice(0, pos) + '□' + x.line.slice(pos + 1), char: x.line[pos], line: x.line, has: false };
  };
  const yes = shuffled(hits, rngFeihua).slice(0, 3).map(mkHit);
  const no = shuffled(scored.slice(0, Math.min(8, scored.length)), rngFeihua).slice(0, 3).map(mkMiss);
  return { keyword: kw, options: shuffled([...yes, ...no], rngFeihua) };
}
const KEYWORDS = ['月', '花', '风', '春', '山', '水', '云', '雨', '雪', '夜', '天', '人', '来', '日', '白', '红', '绿', '声', '江', '千', '心', '梦'];
const WEN_KEYWORDS = ['之', '而', '以', '者', '于', '不', '曰', '人', '年', '天', '一', '大', '子', '为'];

/* ── 五模式排关 ── */
const tracksOut = {};
const feihuaOut = {};
for (const tr of TRACKS) {
  // 轨道池按大类过滤：shi 轨道只取诗词、wen 轨道只取文言篇目（genre 字段区分）
  const isWen = tr.genre === 'wenyan';
  const poolPoems = finalPoems.filter((p) => ((p.genre === 'wenyan') === isWen) && (!tr.stages || tr.stages.includes(p.stage || '小学')));
  const poolIds = new Set(poolPoems.map((p) => p.id));
  const poolQ = finalQuestions.filter((q) => poolIds.has(q.poemId));
  const wantLevels = (() => {
    if (!isWen) return tr.maxLevels || 50;   // 诗词池大：五模式固定 50 关（不达标直接报错）
    // 文言池按篇目配：关数由最紧题型决定（扣掉每 10 关的 BOSS），留 10% 消耗余量
    const typeCount = {};
    for (const q of poolQ) typeCount[q.type] = (typeCount[q.type] | 0) + 1;
    let capN = Infinity;
    for (const [t, n] of MIX) capN = Math.min(capN, Math.floor((typeCount[t] | 0) / n));
    capN = Math.max(1, Math.floor(capN * 0.9));
    let L = capN;
    while (L - Math.floor(L / 10) > capN) L--;
    return Math.min(tr.maxLevels || 50, L);
  })();
  const rng = mulberry32(tr.id.split('').reduce((n, c) => n + c.charCodeAt(0), 7) * 7919);
  const usedQ = new Set();
  const levels = [];
  // 题目按 (诗,题型) 分桶，桶内打乱
  const bucket = new Map();
  for (const q of poolQ) {
    const k = q.poemId + '|' + q.type;
    if (!bucket.has(k)) bucket.set(k, []);
    bucket.get(k).push(q);
  }
  for (const arr of bucket.values()) shuffledInPlace(arr, rng);
  function shuffledInPlace(a, r) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  }
  const poemUse = {};   // 本关每诗计数（每关重置）
  function take(type, poemFilter) {
    const candidates = [...bucket.entries()].filter(([k]) => k.endsWith('|' + type));
    // 从随机起点找可用（未用过、本关 <2 次、不与上一题同诗）
    const start = Math.floor(rng() * Math.max(1, candidates.length));
    for (let t = 0; t < candidates.length; t++) {
      const [k, arr] = candidates[(start + t) % candidates.length];
      const pid = k.slice(0, k.lastIndexOf('|'));
      if (poemFilter && !poemFilter(pid)) continue;
      if ((poemUse[pid] | 0) >= 2) continue;
      const qi = arr.findIndex((q) => !usedQ.has(q.id));
      if (qi < 0) continue;
      const q = arr[qi];
      usedQ.add(q.id);
      poemUse[pid] = (poemUse[pid] | 0) + 1;
      return q;
    }
    return null;
  }
  let cursorPoems = shuffled(poolPoems.map((p) => p.id), rng);
  for (let j = 0; j < wantLevels; j++) {
    const index = j;
    const boss = index % 10 === 9;
    if (boss) {
      levels.push({ index, track: tr.id, stage: tr.name, boss: true, title: `第 ${index + 1} 关 · 飞花令`, questionIds: null });
      continue;
    }
    // 20 槽：打乱后按槽位轮换填充；take 失败不消费，换下一槽位类型
    // 排不满时换种子整关重试（贪心交错的局部卡壳，换序往往能排满）
    let qids = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      const slots = [];
      for (const [t, n] of MIX) for (let i = 0; i < n; i++) slots.push(t);
      shuffledInPlace(slots, rng);
      for (const k of Object.keys(poemUse)) delete poemUse[k];
      qids = [];
      let lastPid = null;
      const pending = slots.slice();
      const usedBackup = new Set(usedQ);
      while (pending.length && qids.length < 20) {
        let picked = -1;
        for (let t = 0; t < pending.length; t++) {
          const q = take(pending[t], (pid) => pid !== lastPid);
          if (q) { qids.push(q.id); lastPid = q.poemId; picked = t; break; }
        }
        if (picked < 0) break;
        pending.splice(picked, 1);
      }
      if (qids.length === 20) break;
      // 回滚本关已用题，换序重试
      usedQ.clear();
      for (const id of usedBackup) usedQ.add(id);
    }
    if (qids.length < 20) {
      if (DEV) {
        console.warn(`[dev] ${tr.id} 第 ${index + 1} 关只排到 ${qids.length} 题`);
        if (qids.length < 10) break;
      } else {
        const avail = {};
        for (const [k, arr] of bucket) {
          const t = k.slice(k.lastIndexOf('|') + 1);
          avail[t] = (avail[t] | 0) + arr.filter((q) => !usedQ.has(q.id)).length;
        }
        console.error(`${tr.name}模式题目不足：第 ${index + 1} 关只排到 ${qids.length} 题（池 ${poolQ.length} / 已用 ${usedQ.size} / 各型余量 ${JSON.stringify(avail)}）`);
        process.exit(1);
      }
    }
    levels.push({ index, track: tr.id, stage: tr.name, boss: false, title: `第 ${index + 1} 关`, questionIds: qids });
  }
  // 飞花令轮次（诗词用物象词表；文言用虚词/常用字词表，句长 ≤16 字保 UI 可读）
  const bank = [];
  for (const p of poolPoems) for (const line of p.lines) {
    if (isWen && line.length > 16) continue;
    bank.push({ line, poemId: p.id });
  }
  const kws = isWen ? WEN_KEYWORDS : KEYWORDS;
  for (const lv of levels.filter((l) => l.boss)) {
    const key = `${tr.id}:${lv.index}`;
    if (feihuaOut[key]) continue;
    const rounds = [];
    for (const kw of kws) {
      const rd = buildFeihuaRound(kw, bank);
      if (rd) { rounds.push(rd); if (rounds.length === 3) break; }
    }
    if (rounds.length === 3) feihuaOut[key] = rounds;
    else if (!DEV) {
      // 兜底：BOSS 关降级普通关
      console.warn(`${tr.name} 第 ${lv.index + 1} 关飞花令轮次不足，降级普通关`);
    }
  }
  for (const lv of levels) {
    const key = `${tr.id}:${lv.index}`;
    if (!lv.boss || feihuaOut[key]) continue;
    // 降级为普通关（题量不足时保底）
    const slots = [];
    for (const [t, n] of MIX) for (let i = 0; i < n; i++) slots.push(t);
    shuffledInPlace(slots, rng);
    for (const k of Object.keys(poemUse)) delete poemUse[k];
    const qids = [];
    let lastPid = null;
    for (const type of slots) {
      const q = take(type, (pid) => pid !== lastPid);
      if (!q) break;
      qids.push(q.id);
      lastPid = q.poemId;
    }
    if (qids.length < 10) { console.error(`${tr.name} 第 ${lv.index + 1} 关兜底失败`); process.exit(1); }
    lv.boss = false;
    lv.title = `第 ${lv.index + 1} 关`;
    lv.questionIds = qids;
  }
  tracksOut[tr.id] = levels;
}

/* 展平给校验器（levels 带 track 字段，跨模式判重隔离） */
const allLevels = Object.values(tracksOut).flat();
const outPack = {
  version: 3,
  generatedAt: new Date().toISOString(),
  trackInfo: TRACKS.map((t) => ({ id: t.id, name: t.name, cat: t.cat })),
  poems: finalPoems,
  questions: finalQuestions,
  levels: allLevels,
  feihua: feihuaOut,
};

const { errors, warnings, stats } = checkPack(outPack);
if (errors.length && !DEV) {
  console.error(`终检失败（${errors.length} 错误）：`);
  for (const e of errors.slice(0, 30)) console.error('  [错误]', e);
  process.exit(1);
}
if (errors.length && DEV) console.warn(`[dev] 终检有 ${errors.length} 错误（内容未齐，仅联调放行）`);
mkdirSync(path.dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `/* 由 scripts/build-poem-data.mjs 生成，请勿手改；源数据 data/poem-pack.json + data/drafts/ */\nwindow.PoemPack = ${JSON.stringify(outPack)};\n`, 'utf8');

const perTrack = TRACKS.map((t) => `${t.name} ${tracksOut[t.id].length}关`).join(' / ');
const stageCount = ['小学', '初中', '高中', '家长'].map((s) => `${s} ${finalPoems.filter((p) => (p.stage || '小学') === s).length}`).join(' / ');
const reportLines = [
  `诗书闯关题库构建报告 v3 · ${new Date().toISOString()}`,
  `诗 ${stats.poems} 首（${stageCount}）/ 题 ${stats.questions} / 关卡 ${stats.levels}（${perTrack}）/ 飞花令 ${stats.feihua} 关`,
  `终检错误 ${errors.length} · 警告 ${warnings.length} · 去重跳过诗 ${dupSkipped.length} · 孤儿题 ${orphanQ.length} · 跨题干去重 ${dupQ.length} · 坏题丢弃 ${droppedQ.length} · 整首隔离 ${quarantined.length}`,
  ...(droppedQ.length ? [`  [坏题丢弃] ${droppedQ.map((d) => `${d.id}：${(d.errors && d.errors[0]) || ''}`).join(' | ')}`] : []),
  ...(dupQ.length ? [`  [同题干丢弃] ${dupQ.slice(0, 20).join('、')}${dupQ.length > 20 ? '…' : ''}`] : []),
  ...quarantined.slice(0, 40).map((q) => `  [隔离] ${q.title}（${q.id}）：${q.errors[0] || ''}`),
  ...warnings.map((w) => `[警告] ${w}`),
];
writeFileSync(path.join(ROOT, 'data', 'check-report.txt'), reportLines.join('\n'), 'utf8');
console.log(`poem-data.js 已生成：诗 ${stats.poems}（${stageCount}）/ 题 ${stats.questions} / ${perTrack} / 飞花令 ${stats.feihua} 关`);
if (quarantined.length) {
  console.log(`「宁缺毋错」隔离 ${quarantined.length} 首（详见 data/check-report.txt）：`);
  for (const q of quarantined.slice(0, 10)) console.log(`  - ${q.title}（${q.id}）：${q.errors[0]}`);
}
if (orphanQ.length) console.log(`孤儿题（找不到所属诗）丢弃 ${orphanQ.length} 道`);
