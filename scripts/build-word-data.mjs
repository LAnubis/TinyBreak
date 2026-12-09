/* 《单词秘境》词库构建：data/words-src/ → build/app/js/word-data.js
 * 来源一（详解版）：小初高英语核心词汇详解.md —— 单词/音标/词性/意思/用法/例句 全字段
 * 来源二（词表版补充）：小初高英语单词表.md —— 单词/短语 + 中文释义（无音标/用法/例句）
 *   · 详解版优先：同学段去重保详解；跨学段全局去重（低学段先入，基础词不重复进高学段）
 *   · 词表版条目：ph/例句为空（预习卡与题干自适应显示），单词可进拼写题，短语只进词义题
 * 用法：node scripts/build-word-data.mjs            （严格模式：校验失败退出码 1，不出包）
 *       node scripts/build-word-data.mjs --loose   （仅告警仍出包，开发用）
 * 校验红线（宁缺毋错）：字段非空 / 重复 / 音标格式 / 学段最低词条量 / 例句完整性（详解版条目）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'data', 'words-src', '小初高英语核心词汇详解.md');
const DST = path.join(ROOT, 'build', 'app', 'js', 'word-data.js');
const LOOSE = process.argv.includes('--loose');

const TIER_BY_PART = { 第一部分: 'primary', 第二部分: 'junior', 第三部分: 'senior' };
const TIER_NAME = { primary: '小学', junior: '初中', senior: '高中', mixed: '混合' };
const MIN_COUNT = { primary: 500, junior: 280, senior: 250 };

const lines = readFileSync(SRC, 'utf8').split(/\r?\n/);
let tier = null;
let theme = null;
let themeIdx = 0;
const words = [];
const themes = [];       // { idx, id, name, tier }
const errors = [];
const seen = new Set();

function splitExample(raw) {
  const s = raw.trim();
  const m = s.match(/([\s\S]*?)([\u4e00-\u9fff][\s\S]*)$/);
  if (!m) return { ex: '', exCn: '' };
  return { ex: m[1].trim(), exCn: m[2].trim().replace(/。$/, '') };
}

for (const line of lines) {
  const part = line.match(/^## (第[一二三]部分)/);
  if (part) { tier = TIER_BY_PART[part[1]] || null; continue; }
  const sec = line.match(/^### \d+\.\d+\s+(.+?)\s*$/);        // 主题小节（B5 卡面插画按主题配）
  if (sec && tier) {
    theme = sec[1].replace(/\s+/g, '');
    themeIdx++;
    themes.push({ idx: themeIdx, id: 't' + String(themeIdx).padStart(2, '0'), name: theme, tier });
    continue;
  }
  if (!tier || !line.startsWith('|')) continue;
  const cells = line.split('|').slice(1, -1).map((c) => c.trim());
  if (cells.length < 6) continue;
  const [w, ph, pos, m, u, exRaw] = cells;
  if (!/^\/.+\/$/.test(ph)) continue;             // 无音标行（短语/辨析/表头）不入
  if (/^[-\s]*$/.test(cells.join(''))) continue;  // 分隔行
  const row = words.length + 1;
  const tag = `${TIER_NAME[tier]}#${row}「${w}」`;
  if (!w) errors.push(`${tag}: 单词为空`);
  if (!/^[A-Za-z][A-Za-z'’\-/ ]*$/.test(w)) errors.push(`${tag}: 单词含非英文字母`);
  if (!pos) errors.push(`${tag}: 词性为空`);
  if (!m) errors.push(`${tag}: 意思为空`);
  const { ex, exCn } = splitExample(exRaw);
  if (!ex || !/^[A-Za-z]/.test(ex)) errors.push(`${tag}: 例句缺英文`);
  if (!exCn) errors.push(`${tag}: 例句缺中文`);
  const key = `${tier}:${w.toLowerCase()}`;
  if (seen.has(key)) { console.log(`  ⚠ 去重跳过：${tag}`); continue; }  // 同学段重复保首个
  seen.add(key);
  // single=false：代词组/形近组（含 / 或空格），只进词义题，不进拼写题
  words.push({ w, ph, pos, m, u: u || '', ex, exCn, t: tier, single: !/[\s/]/.test(w), th: themeIdx, src: 'd' });
}

/* ── 来源二：词表版补充（2026-12-09 用户补充；单词/短语 + 释义） ──
   全局去重：详解版与低学段优先；短语与非纯字母词只进词义题 */
const SRC2 = path.join(ROOT, 'data', 'words-src', '小初高英语单词表.md');
const detailCount = words.length;
const seenAll = new Set(words.map((x) => x.w.toLowerCase()));
{
  const lines2 = readFileSync(SRC2, 'utf8').split(/\r?\n/);
  const T2 = { 小学: 'primary', 初中: 'junior', 高中: 'senior' };
  let t2 = null, kind2 = null;
  for (const line of lines2) {
    const sec2 = line.match(/^## (小学|初中|高中)/);
    if (sec2) { t2 = T2[sec2[1]]; continue; }
    const k2 = line.match(/^### (单词|固定短语)/);
    if (k2) { kind2 = k2[1] === '单词' ? 'word' : 'phrase'; continue; }
    if (!t2 || !line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    const [w2, m2] = cells;
    if (!w2 || !m2 || w2 === '单词' || /^[-:\s]+$/.test(w2)) continue;
    const key2 = w2.toLowerCase();
    if (seenAll.has(key2)) continue;
    seenAll.add(key2);
    words.push({
      w: w2, ph: '', pos: '', m: m2, u: '', ex: '', exCn: '',
      t: t2, th: 0, src: 'l',
      single: kind2 === 'word' && /^[A-Za-z]+(?:['’\-][A-Za-z]+)*$/.test(w2),
    });
  }
}

const counts = { primary: 0, junior: 0, senior: 0 };
for (const wd of words) counts[wd.t]++;
for (const [t, min] of Object.entries(MIN_COUNT)) {
  if (counts[t] < min) errors.push(`${TIER_NAME[t]}词条 ${counts[t]} < 最低 ${min}`);
}

console.log(`解析词条：小学 ${counts.primary} / 初中 ${counts.junior} / 高中 ${counts.senior} / 合计 ${words.length}`);
if (errors.length) {
  console.log(`校验错误 ${errors.length} 条（前 20）：`);
  for (const e of errors.slice(0, 20)) console.log('  ✗ ' + e);
  if (!LOOSE) { process.exit(1); }
  console.log('（--loose 模式：忽略错误继续出包）');
}

const pack = {
  version: 3,
  generatedAt: new Date().toISOString(),
  tiers: ['primary', 'junior', 'senior'],
  tierName: TIER_NAME,
  counts,
  sources: { detail: detailCount, list: words.length - detailCount },
  themes,
  words,
};
const js = `/* 本文件由 scripts/build-word-data.mjs 生成，勿手改。来源：data/words-src/小初高英语核心词汇详解.md */\nwindow.WordPack = ${JSON.stringify(pack)};\n`;
writeFileSync(DST, js);
console.log(`已生成：${DST}（${(js.length / 1024).toFixed(0)}KB）`);
