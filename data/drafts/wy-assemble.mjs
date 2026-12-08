/* 初中·文言卷（wy-junior）装配脚本（新建文件，不动任何现有文件）
 * 用法：node data/drafts/wy-assemble.mjs
 * 把 data/drafts/_wy-parts/part-*.json（每片 1~2 篇：{"poems":[...],"questions":[...]}）
 * 装配为 data/drafts/wy-junior-1.json 起的成品文件（每文件 ≤8 篇，数量均衡）。
 * 顶层结构：{"stage":"初中","genre":"wenyan","poems":[],"questions":[],"skipped":[]}。 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PARTS = path.join(HERE, '_wy-parts');

const SKIPPED = [
  { title: '木兰诗', reason: '乐府歌行属诗歌体，归诗词卷，不入文言散文卷' },
  { title: '陈涉世家', reason: '人教旧版篇目，不在统编初中语文目录内' },
  { title: '公输', reason: '不在统编初中语文目录内' },
  { title: '答谢中书书·与朱元思书合卷', reason: '两篇已各自独立成篇收录，无需合并条目' },
];

const files = readdirSync(PARTS).filter((f) => /^part-.*\.json$/.test(f)).sort();
const poems = [];
const questions = [];
for (const f of files) {
  const chunk = JSON.parse(readFileSync(path.join(PARTS, f), 'utf8'));
  poems.push(...(chunk.poems || []));
  questions.push(...(chunk.questions || []));
}
console.log(`装配：${files.length} 片 / ${poems.length} 篇 / ${questions.length} 题`);

/* 按篇归属整理题目顺序（同篇 12 题连续） */
const byPoem = new Map();
for (const q of questions) {
  if (!byPoem.has(q.poemId)) byPoem.set(q.poemId, []);
  byPoem.get(q.poemId).push(q);
}

/* 均衡切分：每文件 ≤8 篇 */
const total = poems.length;
const nFiles = Math.ceil(total / 8);
const base = Math.floor(total / nFiles);
const rem = total % nFiles;
const sizes = Array.from({ length: nFiles }, (_, i) => base + (i < rem ? 1 : 0));

let idx = 0;
for (let fi = 0; fi < nFiles; fi++) {
  const slice = poems.slice(idx, idx + sizes[fi]);
  idx += sizes[fi];
  const qs = slice.flatMap((p) => byPoem.get(p.id) || []);
  const out = {
    stage: '初中',
    genre: 'wenyan',
    poems: slice,
    questions: qs,
    skipped: fi === 0 ? SKIPPED : [],
  };
  const name = `wy-junior-${fi + 1}.json`;
  writeFileSync(path.join(HERE, name), JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`写出 ${name}：${slice.length} 篇 / ${qs.length} 题`);
}
mkdirSync(PARTS, { recursive: true });
console.log('装配完成 ✓');
