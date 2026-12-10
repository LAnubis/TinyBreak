/* 道法知识底本 → build/app/js/daofa-data.js
 * 输入：data/daofa-src/daofa-7a.json（scripts/import-daofa-md.mjs 生成）
 * 输出：window.DaofaPack（扁平 questions/quotes + 单元树引用，游戏运行时按需动态生成题型）
 * 校验红线：单元/课/框/题/名句数量、每题要点非空、每框至少一题、名句 text+考点非空。
 * 用法：node scripts/build-daofa-data.mjs [--loose]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'data', 'daofa-src', 'daofa-7a.json');
const DST = path.join(ROOT, 'build', 'app', 'js', 'daofa-data.js');
const LOOSE = process.argv.includes('--loose');

const data = JSON.parse(readFileSync(SRC, 'utf8'));
const errors = [];

const questions = [];
const quotes = [];
const units = [];

for (const u of data.units) {
  const lessons = [];
  for (const ls of u.lessons) {
    const sections = [];
    for (const sec of ls.sections) {
      const questionIds = [];
      for (const q of sec.questions) {
        if (!q.points.length) errors.push(`题无要点：${u.no}-${ls.no}-${sec.no}「${q.title}」`);
        for (const p of q.points) {
          if (!p.text || p.text.trim().length < 4) errors.push(`要点过短：${u.no}-${ls.no}-${sec.no}「${q.title}」→ ${JSON.stringify(p.text)}`);
        }
        const id = `u${u.no}l${ls.no}s${sec.no}q${q.no}`;
        questions.push({ id, unitNo: u.no, lessonNo: ls.no, sectionNo: sec.no, no: q.no, key: !!q.key, title: q.title, points: q.points.map((p) => p.text) });
        questionIds.push(id);
      }
      const quoteIds = [];
      for (const c of sec.quotes) {
        if (!c.text) errors.push(`名句空：${u.no}-${ls.no}-${sec.no}`);
        if (!c.point) errors.push(`名句缺考点：${u.no}-${ls.no}-${sec.no}「${c.text}」`);
        const id = `u${u.no}l${ls.no}s${sec.no}c${quoteIds.length + 1}`;
        quotes.push({ id, unitNo: u.no, lessonNo: ls.no, sectionNo: sec.no, text: c.text, source: c.source || '', point: c.point });
        quoteIds.push(id);
      }
      if (!questionIds.length) errors.push(`框无题：${u.no}-${ls.no}-${sec.no}「${sec.title}」`);
      sections.push({ id: `u${u.no}l${ls.no}s${sec.no}`, no: sec.no, title: sec.title, questionIds, quoteIds });
    }
    lessons.push({ id: `u${u.no}l${ls.no}`, no: ls.no, title: ls.title, sections });
  }
  units.push({ id: `u${u.no}`, no: u.no, title: u.title, lessons });
}

const counts = { units: units.length, lessons: units.reduce((n, u) => n + u.lessons.length, 0), sections: units.reduce((n, u) => n + u.lessons.reduce((m, l) => m + l.sections.length, 0), 0), questions: questions.length, quotes: quotes.length };
const EXPECT = { units: 3, lessons: 10, sections: 20, quotes: 22 };
if (counts.units !== EXPECT.units) errors.push(`单元 ${counts.units} != ${EXPECT.units}`);
if (counts.lessons !== EXPECT.lessons) errors.push(`课 ${counts.lessons} != ${EXPECT.lessons}`);
if (counts.sections !== EXPECT.sections) errors.push(`框 ${counts.sections} != ${EXPECT.sections}`);
if (counts.quotes !== EXPECT.quotes) errors.push(`名句 ${counts.quotes} != ${EXPECT.quotes}`);
if (counts.questions < 45 || counts.questions > 55) errors.push(`题 ${counts.questions} 不在 45~55`);

console.log(`解析：单元 ${counts.units} / 课 ${counts.lessons} / 框 ${counts.sections} / 题 ${counts.questions} / 名句 ${counts.quotes}`);
if (errors.length) {
  console.log(`校验错误 ${errors.length} 条（前 20）：`);
  for (const e of errors.slice(0, 20)) console.log('  ✗ ' + e);
  if (!LOOSE) process.exit(1);
  console.log('（--loose 模式：忽略错误继续出包）');
}

const pack = {
  version: 1,
  generatedAt: new Date().toISOString(),
  subject: data.subject,
  grade: data.grade,
  counts,
  units,
  questions,
  quotes,
};
const js = `/* 本文件由 scripts/build-daofa-data.mjs 生成，勿手改。来源：data/daofa-src/daofa-7a.json（底本 data/daofa-src/七上道法知识清单.md） */\nwindow.DaofaPack = ${JSON.stringify(pack)};\n`;
writeFileSync(DST, js);
console.log(`已生成：${path.relative(ROOT, DST)}（${(js.length / 1024).toFixed(0)}KB）`);
