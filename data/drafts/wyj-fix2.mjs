/* wy-junior 第二轮修复（一次性；只改本批 _wy-parts 自产文件） */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = (f) => path.join(HERE, '_wy-parts', f);

const FIXES = [
  /* 卖油翁 next-2 漏改的合并句干扰项 */
  ['part-05.json', '"options": ["但微颔之", "睨之久而不去", "尔安敢轻吾射", "以我酌油知之"]', '"options": ["但微颔之", "睨之久而不去", "尔安敢轻吾射", "翁曰：以我酌油知之"]'],

  /* 曹刿论战 fill-1：「必□情」唯一可还原的挖字是「以」（虚词），答案随之更正 */
  ['part-18.json', '"answer": "情",\n      "options": ["情", "实", "信", "礼", "理", "法"],\n      "explain": "「必以情」的「情」古义为实情：一定以实情判断。"', '"answer": "以",\n      "options": ["以", "按", "据", "因", "由", "依"],\n      "explain": "「必以情」的「以」是介词，按、根据——一定按照实情来处理（「情」即实情）。"'],

  /* 大道之行也 next-1 换一组接句，避免与小学文言批同题干 */
  ['part-14.json', '"prompt": "大道之行也，______。",\n      "answer": "天下为公",\n      "options": ["天下为公", "选贤与能", "男有分", "是谓大同"],\n      "explain": "出自《大道之行也》第二句：「大道之行也，天下为公」，开篇立骨。"', '"prompt": "天下为公，______。",\n      "answer": "选贤与能",\n      "options": ["选贤与能", "讲信修睦", "男有分", "大道之行也"],\n      "explain": "出自《大道之行也》第二、三句：「天下为公，选贤与能」，开篇立骨。"'],

  /* 伯牙鼓琴 judge-1 换句，避免与小学文言批同题干；顺带标注「足」古义 */
  ['part-17.json', '"prompt": "判断：「伯牙破琴绝弦」是《伯牙鼓琴》中的句子。",\n      "claimLine": "伯牙破琴绝弦",\n      "claimOk": true,\n      "answer": "对",\n      "options": ["对", "错"],\n      "explain": "出自《伯牙鼓琴》：「伯牙破琴绝弦」，「绝」即断绝，写伯牙以破琴绝弦悼知音。"', '"prompt": "判断：「以为世无足复为鼓琴者」是《伯牙鼓琴》中的句子。",\n      "claimLine": "以为世无足复为鼓琴者",\n      "claimOk": true,\n      "answer": "对",\n      "options": ["对", "错"],\n      "explain": "出自《伯牙鼓琴》：「以为世无足复为鼓琴者」，「足」古义为值得，不是「脚」或「足够」。"'],
];

let bad = 0;
for (const [file, oldS, newS] of FIXES) {
  const p = P(file);
  const src = readFileSync(p, 'utf8');
  const n = src.split(oldS).length - 1;
  if (n !== 1) { console.error(`[中止] ${file}：命中 ${n} 次（应 1）→ ${oldS.slice(0, 40)}…`); bad++; continue; }
  writeFileSync(p, src.replace(oldS, newS), 'utf8');
  console.log(`[修复] ${file}：${oldS.slice(0, 32).replace(/\n/g, ' ')}…`);
}
if (bad) { console.error(`共 ${bad} 条未命中`); process.exit(1); }
console.log(`全部 ${FIXES.length} 条修复已应用 ✓`);
