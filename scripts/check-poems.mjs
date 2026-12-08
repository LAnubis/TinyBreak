/* 诗书闯关 · 构建期题库校验（docs/诗书闯关-数据来源与生产.md §9.1 / 需求文档 §13.6）
 * 用法：node scripts/check-poems.mjs            校验 data/poem-pack.json，报告写 data/check-report.txt
 * 规则拍板（2026-12-07）：接句干扰项【允许】同诗其他句（非答案本身）——按需求 §7.1 + 数据文档 §5.5 样例执行。
 * 退出码：0 = 通过；1 = 有错误。 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_PATH = path.join(ROOT, 'data', 'poem-pack.json');
const REPORT_PATH = path.join(ROOT, 'data', 'check-report.txt');
const TYPES = new Set(['next', 'fill', 'author', 'meaning']);
const LEVEL_TYPES = { next: 2, fill: 1, author: 1, meaning: 1 };

/** 校验一个内容包（也供 build-poem-data.mjs 复用） */
export function checkPack(pack) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);

  /* ── 诗库 ── */
  const poemIds = new Set();
  const allLines = new Set();
  for (const p of pack.poems || []) {
    if (!p.id) err(`诗缺 id：${p.title || '?'}`);
    if (poemIds.has(p.id)) err(`诗 id 重复：${p.id}`);
    poemIds.add(p.id);
    if (!p.title) err(`${p.id}：缺 title`);
    if (!p.author) err(`${p.id}：缺 author`);
    if (!p.dynasty) err(`${p.id}：缺 dynasty`);
    if (!Array.isArray(p.lines) || p.lines.length < 2) err(`${p.id}：lines 少于 2 句`);
    for (const l of p.lines || []) allLines.add(l);
    if (!Array.isArray(p.sources) || p.sources.length < 2) err(`${p.id}：sources 少于 2 条（双源核对）`);
    if (!p.translation) warn(`${p.id}：缺译文`);
    if (!p.appreciation) warn(`${p.id}：缺赏析`);
    if (!Array.isArray(p.notes) || !p.notes.length) warn(`${p.id}：缺注释`);
    if (Array.isArray(p.lines) && new Set(p.lines).size !== p.lines.length) err(`${p.id}：lines 有重复句`);
    if (Array.isArray(p.pinyinLines) && p.pinyinLines.length !== (p.lines || []).length) err(`${p.id}：pinyinLines 与 lines 行数不符`);
  }

  /* ── 题目 ── */
  const qIds = new Set();
  const variantTexts = new Set();
  for (const p of pack.poems || []) {
    for (const v of p.variants || []) {
      // 「正句」一作「异文」/ 一作「异文」——取最后一个「」（异文本身），正句不是异文
      const ms = [...v.matchAll(/「(.+?)」/g)];
      if (ms.length) variantTexts.add(ms[ms.length - 1][1]);
    }
  }
  for (const q of pack.questions || []) {
    const tag = `题 ${q.id || '?'}`;
    if (!q.id) err('题缺 id');
    if (qIds.has(q.id)) err(`${tag}：id 重复`);
    qIds.add(q.id);
    if (!TYPES.has(q.type)) err(`${tag}：type 非法（${q.type}）`);
    const poem = (pack.poems || []).find((p) => p.id === q.poemId);
    if (!poem) { err(`${tag}：poemId 不存在（${q.poemId}）`); continue; }
    if (!q.prompt) err(`${tag}：缺 prompt`);
    if (!q.explain) err(`${tag}：缺 explain`);
    const opts = q.options || [];
    const want = q.type === 'fill' ? 6 : 4;
    if (opts.length !== want) err(`${tag}：options 应为 ${want} 个（实为 ${opts.length}）`);
    if (new Set(opts).size !== opts.length) err(`${tag}：options 有重复`);
    if (!opts.includes(q.answer)) err(`${tag}：answer 不在 options 中`);
    for (const o of opts) if (variantTexts.has(o)) err(`${tag}：干扰项是异文「${o}」——异文只注不考`);
    if (q.type === 'fill') {
      // □ 唯一可还原：能找到且只能找到一个「诗句 + 挖 1 字」与 prompt 吻合，且挖掉的字 = answer
      const hits = [];
      for (const line of poem.lines) {
        for (let i = 0; i < line.length; i++) {
          const masked = line.slice(0, i) + '□' + line.slice(i + 1);
          if (masked === q.prompt) hits.push({ line, ch: line[i] });
        }
      }
      if (hits.length === 0) err(`${tag}：prompt 与 ${poem.id} 任何「挖 1 字」句都不吻合`);
      if (hits.length > 1) err(`${tag}：挖字位置不唯一（${hits.length} 处吻合）`);
      if (hits.length === 1 && hits[0].ch !== q.answer) err(`${tag}：answer「${q.answer}」≠ 原句「${hits[0].ch}」`);
      if ([...q.answer].length !== 1) err(`${tag}：补字 answer 应为单字`);
    }
    if (q.type === 'next') {
      // prompt 应是「lines[i]，______。」，answer 必须是相邻下一句；干扰项必须出自本项目诗库（§5.3）
      const m = /^(.+)，______。$/.exec(q.prompt);
      if (!m) err(`${tag}：next 题干格式应为「句，______。」`);
      else {
        const i = poem.lines.indexOf(m[1]);
        if (i < 0) err(`${tag}：题干不是 ${poemIdShort(poem)} 的原句`);
        else if (i >= poem.lines.length - 1) err(`${tag}：题干已是末句，无下一句可接`);
        else if (poem.lines[i + 1] !== q.answer) err(`${tag}：answer 不是相邻下一句（应为「${poem.lines[i + 1]}」）`);
      }
      for (const o of opts) {
        if (!allLines.has(o)) err(`${tag}：干扰项「${o}」不在本项目诗库（§5.3 干扰项只从诗库取）`);
      }
    }
    if (q.type === 'author') {
      // 识人问法：篇名→作者 / 名句→作者（answer = 作者）；「下列哪首诗是X写的」（answer = 篇名）；「哪个时期」（answer = 朝代）
      const titleForm = q.prompt.startsWith('下列哪首诗');
      const eraForm = q.prompt.includes('哪个时期');
      if (titleForm) {
        if (q.answer !== poem.title) err(`${tag}：「哪首诗」形态 answer「${q.answer}」≠ ${poem.id} 篇名「${poem.title}」`);
        for (const o of opts) {
          if (o === q.answer) continue;
          const other = (pack.poems || []).find((p) => p.title === o);
          if (!other) err(`${tag}：干扰项篇名「${o}」不在诗库`);
          else if (other.author === poem.author) err(`${tag}：干扰项「${o}」也是 ${poem.author} 的作品（两个正确答案）`);
        }
      } else if (eraForm) {
        if (q.answer !== poem.dynasty) err(`${tag}：「哪个时期」形态 answer「${q.answer}」≠ ${poem.id} 朝代「${poem.dynasty}」`);
      } else {
        if (q.answer !== poem.author) err(`${tag}：answer「${q.answer}」≠ ${poem.id} 作者「${poem.author}」`);
        for (const o of opts) {
          if (o !== q.answer && o === poem.author) err(`${tag}：干扰项「${o}」也是正确答案`);
        }
      }
    }
    if (q.type === 'meaning' && q.answer === '') err(`${tag}：meaning answer 为空`);
  }

  /* ── 关卡 ── */
  const levels = pack.levels || [];
  if (levels.length && levels.length !== 20) warn(`关卡数 ${levels.length} ≠ 20（P0 规格）`);
  const usedQ = new Set();
  for (const lv of levels) {
    const tag = `关 ${lv.index}`;
    if (lv.boss) continue;   // boss 关走飞花令，题目配比不适用
    const qs = (lv.questionIds || []).map((id) => (pack.questions || []).find((q) => q.id === id));
    if (qs.length !== 5) { err(`${tag}：题量 ${qs.length} ≠ 5`); continue; }
    if (qs.some((q) => !q)) { err(`${tag}：有未知题目 id`); continue; }
    for (const id of lv.questionIds) {
      if (usedQ.has(id)) err(`${tag}：题目 ${id} 跨关重复（用户反馈红线）`);
      usedQ.add(id);
    }
    const mix = {};
    for (const q of qs) mix[q.type] = (mix[q.type] | 0) + 1;
    for (const [t, n] of Object.entries(LEVEL_TYPES)) {
      if ((mix[t] | 0) !== n) err(`${tag}：${t} 应 ${n} 题（实 ${mix[t] | 0}）`);
    }
    for (let i = 1; i < qs.length; i++) {
      if (qs[i].poemId === qs[i - 1].poemId) err(`${tag}：第 ${i + 1} 题与上一题同诗（${qs[i].poemId}）`);
    }
    const poemCount = new Set(qs.map((q) => q.poemId)).size;
    if (poemCount > 2) err(`${tag}：涉及 ${poemCount} 首诗（应 1~2 首）`);
  }

  /* ── 飞花令（第 115 轮挖字回忆模式） ── */
  for (const [key, rounds] of Object.entries(pack.feihua || {})) {
    const tag = `飞花令 关${key}`;
    if (!Array.isArray(rounds) || rounds.length !== 3) { err(`${tag}：应 3 轮`); continue; }
    rounds.forEach((rd, ri) => {
      const kw = rd.keyword;
      if (!kw || [...kw].length !== 1) err(`${tag} 轮${ri + 1}：keyword 应为单字`);
      const opts = rd.options || [];
      if (opts.length !== 6) err(`${tag} 轮${ri + 1}：应 6 句候选`);
      const yes = opts.filter((o) => o.has).length;
      if (yes !== 3) err(`${tag} 轮${ri + 1}：含字句应 3 句（实 ${yes}）`);
      for (const o of opts) {
        const real = o.line.includes(kw);
        if (real !== !!o.has) err(`${tag} 轮${ri + 1}：「${o.line}」含「${kw}」=${real}，但标 ${o.has}`);
        if (!o.masked || o.masked.length !== o.line.length) {
          err(`${tag} 轮${ri + 1}：masked 长度与原句不符（${o.line}）`);
          continue;
        }
        let hidden = 0;
        let bad = false;
        for (let i = 0; i < o.line.length; i++) {
          if (o.masked[i] === '□') hidden++;
          else if (o.masked[i] !== o.line[i]) bad = true;
        }
        if (bad) err(`${tag} 轮${ri + 1}：masked 与原句不吻合（${o.line}）`);
        if (hidden < 1) err(`${tag} 轮${ri + 1}：masked 未隐字（${o.line}）`);
        if (o.has && o.masked.includes(kw)) err(`${tag} 轮${ri + 1}：含字句关键字未隐去（秒答漏洞：${o.line}）`);
        if (!o.has && hidden !== 1) err(`${tag} 轮${ri + 1}：不含字句应恰好隐 1 字（${o.line}）`);
        const hiddenChars = [...o.line].filter((c, i) => o.masked[i] === '□').join('');
        if (o.char !== hiddenChars) err(`${tag} 轮${ri + 1}：char「${o.char}」≠ 隐去字「${hiddenChars}」`);
      }
    });
  }

  const stats = {
    poems: (pack.poems || []).length,
    questions: (pack.questions || []).length,
    levels: levels.length,
    feihua: Object.keys(pack.feihua || {}).length,
    errors: errors.length,
    warnings: warnings.length,
  };
  return { errors, warnings, stats };
}

function poemIdShort(p) { return `《${p.title}》`; }

/* ── CLI ── */
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const pack = JSON.parse(readFileSync(PACK_PATH, 'utf8'));
  const { errors, warnings, stats } = checkPack(pack);
  const lines = [
    `诗书闯关题库校验报告 · ${new Date().toISOString()}`,
    `诗 ${stats.poems} 首 / 题 ${stats.questions} 道 / 关卡 ${stats.levels} / 飞花令 ${stats.feihua} 关`,
    `错误 ${errors.length} · 警告 ${warnings.length}`,
    '',
    ...errors.map((e) => `[错误] ${e}`),
    ...warnings.map((w) => `[警告] ${w}`),
  ];
  mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, lines.join('\n'), 'utf8');
  console.log(lines.slice(0, 4).join('\n'));
  if (errors.length) {
    for (const e of errors) console.log('  [错误]', e);
    process.exit(1);
  }
  console.log('题库校验通过 ✓');
}
