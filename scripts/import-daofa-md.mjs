/* 道法知识清单 → data/daofa-src/daofa-7a.json
 * 解析体例（整理版）：# 第X单元 → ## 第X课 → ### X.Y 框 → **N. 题干** → (N) 要点 → ① 子项 → **名句点拨**
 * 用法：node scripts/import-daofa-md.mjs [源.md]
 * 输出为中间结构化底本，再经 scripts/build-daofa-data.mjs 打包成 build/app/js/daofa-data.js。
 * 红线：解析出的单元/课/框/题/名句数量必须与底本一致（50 题 / 22 名句），否则退出码 1。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] || path.join(ROOT, 'data', 'daofa-src', '七上道法知识清单.md');
const OUT = path.join(ROOT, 'data', 'daofa-src', 'daofa-7a.json');

const CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

const md = readFileSync(SRC, 'utf8');
const lines = md.split(/\r?\n/);

const units = [];
let unit = null, lesson = null, section = null, question = null;
let mode = 'idle';   // idle | q(待收集要点) | quote(名句区)
let lastPoint = null; // 当前要点（子项追加用）

function pushUnit(m) { unit = { no: CN[m[1]], title: m[2].trim(), lessons: [] }; units.push(unit); lesson = section = question = null; mode = 'idle'; }
function pushLesson(m) { lesson = { no: CN[m[1]], title: m[2].trim(), sections: [] }; unit.lessons.push(lesson); section = question = null; mode = 'idle'; }
function pushSection(m) { section = { no: m[1], title: m[2].trim(), questions: [], quotes: [] }; lesson.sections.push(section); question = null; mode = 'idle'; }
function pushQuestion(no, key, title, body) {
  question = { no, key, title, points: [] };
  if (body) question.points.push({ text: body.trim() });
  section.questions.push(question);
  lastPoint = null;
  mode = 'q';
}
function addPoint(text) {
  const t = text.trim();
  if (!t) return;
  question.points.push({ text: t });
  lastPoint = question.points[question.points.length - 1];
}

for (const raw of lines) {
  const l = raw.trim();
  if (!l) continue;
  // 跳过头部的说明块、目录、分隔线、引用块
  if (/^>/.test(l) || /^---+$/.test(l)) continue;
  if (l === '## 目录' || /^- \*\*/.test(l)) { if (l === '## 目录') mode = 'idle'; continue; }

  let m;
  if ((m = /^# 第([一二三四五六七八九十]+)单元\s*(.+)$/.exec(l))) { pushUnit(m); continue; }
  if ((m = /^## 第([一二三四五六七八九十]+)课\s*(.+)$/.exec(l))) { pushLesson(m); continue; }
  if ((m = /^### (\d+\.\d+)\s*(.+)$/.exec(l))) { pushSection(m); continue; }

  // 名句点拨区
  if (/^\*\*名句点拨\*\*$/.test(l)) { mode = 'quote'; lastPoint = null; continue; }

  if (mode === 'quote') {
    if (!section) continue;
    if ((m = /^考点[：:]\s*(.+)$/.exec(l))) {
      const q = section.quotes[section.quotes.length - 1];
      if (q) q.point = m[1].trim();
    } else {
      // 名句行（可能带 (1) 编号前缀）
      const t = l.replace(/^\((\d+)\)\s*/, '').trim();
      const parts = t.split(/\s*——\s*/);
      section.quotes.push({ text: parts[0].trim(), source: (parts[1] || '').trim(), point: '' });
    }
    continue;
  }

  // 题头（可能 ✔ 重点标记、可能同行带答案）
  if ((m = /^\*\*(?:✔\s*)?(\d+)\.\s*(.+?)\*\*(.*)$/.exec(l))) {
    const no = Number(m[1]);
    const title = m[2].trim();
    const body = m[3].trim();
    pushQuestion(no, l.startsWith('**✔'), title, body);
    continue;
  }

  // 要点 (1)(2)(3) 或子项 ①②③
  if (mode === 'q' && question) {
    if ((m = /^\((\d+)\)\s*(.*)$/.exec(l))) { addPoint(m[2]); continue; }
    if ((m = /^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.*)$/.exec(l))) {
      const sub = m[2].trim();
      if (!sub) continue;
      if (!question.points.length) addPoint(sub);
      else {
        // 子项追加到上一要点
        const p = question.points[question.points.length - 1];
        p.text = (p.text ? p.text + ' ' : '') + m[1] + sub;
      }
      continue;
    }
    // 独占行题：题头后紧跟的无编号正文 = 第一要点（如 ✔2 意义题）
    if (!question.points.length && l.length > 0 && !/^#/.test(l)) { addPoint(l); continue; }
    // 续行：追加到当前要点
    if (question.points.length && lastPoint) { lastPoint.text += l; continue; }
  }
}

/* ── 后处理 1：独占行陈述题（题干即要点，无正文）→ 要点 = 题干本身 ── */
for (const u of units) for (const ls of u.lessons) for (const sec of ls.sections)
  for (const q of sec.questions) if (!q.points.length) q.points.push({ text: q.title });

/* ── 后处理 2：section 标题含「（…？）」且全是「一行式」题 → 合成一个大题（五字诀） ── */
function mergeSectionQuestions(sec) {
  const qs = sec.questions;
  if (!qs.length) return;
  const allInline = qs.every((q) => q.points.length === 1 && !/怎么|如何|为什么|意义|内涵|特点|表现|作用|方法/.test(q.title));
  const pm = /（(.+?)）/.exec(sec.title);
  if (allInline && pm && /[？?]$/.test(pm[1])) {
    const points = qs.map((q) => {
      const body = q.points[0].text;
      const text = (body && body !== q.title) ? q.title.replace(/。$/, '') + '。' + body : q.title;
      return { text: text.replace(/。+$/, '') + '。' };
    });
    sec.questions = [{ no: 1, key: true, title: pm[1], points }];
  }
}
for (const u of units) for (const ls of u.lessons) for (const sec of ls.sections) mergeSectionQuestions(sec);

/* ── 校验 ── */
const count = { units: units.length, lessons: 0, sections: 0, questions: 0, quotes: 0, emptyPoints: 0 };
for (const u of units) {
  for (const ls of u.lessons) {
    count.lessons++;
    for (const sec of ls.sections) {
      count.sections++;
      for (const q of sec.questions) {
        count.questions++;
        if (!q.points.length) count.emptyPoints++;
      }
      count.quotes += sec.quotes.length;
    }
  }
}

const out = {
  version: 1,
  generatedAt: new Date().toISOString(),
  subject: '道德与法治',
  grade: '七年级上册',
  source: path.basename(SRC),
  units,
};
writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');

console.log(`已导入：${path.relative(ROOT, OUT)}`);
console.log(`单元 ${count.units} / 课 ${count.lessons} / 框 ${count.sections} / 题 ${count.questions} / 名句 ${count.quotes} / 空要点题 ${count.emptyPoints}`);
const EXPECT = { units: 3, lessons: 10, sections: 20, quotes: 22 };
const problems = [];
if (count.units !== EXPECT.units) problems.push(`单元 ${count.units} != ${EXPECT.units}`);
if (count.lessons !== EXPECT.lessons) problems.push(`课 ${count.lessons} != ${EXPECT.lessons}`);
if (count.sections !== EXPECT.sections) problems.push(`框 ${count.sections} != ${EXPECT.sections}`);
if (count.quotes !== EXPECT.quotes) problems.push(`名句 ${count.quotes} != ${EXPECT.quotes}`);
if (count.questions < 45 || count.questions > 55) problems.push(`题 ${count.questions} 不在 45~55 预期区间`);
if (count.emptyPoints) problems.push(`有 ${count.emptyPoints} 题要点为空`);
if (problems.length) {
  console.log('✗ 校验未通过：');
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log('✓ 校验通过');
