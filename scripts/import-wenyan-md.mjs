/* 用户整理《小学至高中课内文言文全编》→ data/drafts/wy-0-user.json（文言内容包，权威底本）
 * 解析体例：### NN　篇名 + 【作者/朝代/出处/体裁】+ **原文**(引用块) + **译文** + **要点**(bullets)
 * 用法：node scripts/import-wenyan-md.mjs <源文件.md>  （默认 C:\Users\Lserver10\Downloads\小学至高中课内文言文全编.md）
 * 文件名以 wy-0- 开头保证排序先于 wy-* 子代理草稿（合并器先到先得 → 用户底本优先）。 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] || 'C:\\Users\\Lserver10\\Downloads\\小学至高中课内文言文全编.md';
const OUT = path.join(ROOT, 'data', 'drafts', 'wy-0-user.json');

const md = readFileSync(SRC, 'utf8');
const lines = md.split(/\r?\n/);

/* 目录表：| 编号 | 篇名 | 册次 | 作者 | → 编号 → { 册次, stage }（按所在「第X部分」） */
const bookInfo = {};
let curStage = '';
for (const l of lines) {
  const part = /^###\s*第[一二三]部分[　\s]*(小学|初中|高中)/.exec(l);
  if (part) { curStage = part[1]; continue; }
  const row = /^\|\s*(\d{2})\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/.exec(l);
  if (row && curStage) bookInfo[row[1]] = { stage: curStage, book: row[3].trim() };
}

/* 正文条目状态机 */
function splitSentences(text) {
  const t = String(text).replace(/\s+/g, '');
  const segs = t.split(/[。！？；…，、：]/).filter(Boolean);
  return segs
    .map((x) => x.replace(/^[「『“（《]+|[」』”）》]+$/g, ''))
    .filter((x) => x.length >= 2);
}
function extractNotes(bullets) {
  const notes = [];
  for (const b of bullets) {
    const m = /\*\*(.+?)\*\*/.exec(b) || /[「『“]([^」』”]+)[」』”]/.exec(b) || /['']([^'']+)['']/.exec(b);
    const word = m ? m[1] : '要点';
    const gloss = b.replace(/\*\*/g, '').replace(/^- /, '').trim();
    notes.push({ word, gloss });
    if (notes.length >= 3) break;
  }
  return notes;
}

const poems = [];
let cur = null, mode = '';
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  const head = /^###\s*(\d{2})[　\s]+(.+?)\s*$/.exec(l);
  if (head) {
    if (cur) poems.push(cur);
    const info = bookInfo[head[1]] || { stage: '高中', book: '' };
    cur = {
      id: `wyu_${head[1]}`, genre: 'wenyan', title: head[2].trim(),
      author: '', dynasty: '', stage: info.stage, book: info.book,
      theme: [], lines: [], pinyinLines: [], variants: [],
      notes: [], translation: '', appreciation: '', sources: [], points: [],
    };
    mode = '';
    continue;
  }
  if (!cur) continue;
  const field = /^-\s*\*\*(作者|朝代|出处|体裁)\*\*：(.+)$/.exec(l);
  if (field) {
    const v = field[2].trim();
    if (field[1] === '作者') cur.author = v;
    else if (field[1] === '朝代') cur.dynasty = v;
    else if (field[1] === '出处') cur.sources.push(v);
    else if (field[1] === '体裁') cur.theme = [v.replace(/（.*$/, '').trim()].filter(Boolean);
    continue;
  }
  if (/^\*\*原文/.test(l)) { mode = 'src'; continue; }
  if (/^\*\*译文/.test(l)) { mode = 'tr'; continue; }
  if (/^\*\*要点/.test(l)) { mode = 'pt'; continue; }
  if (/^---\s*$/.test(l)) { mode = ''; continue; }
  if (mode === 'src' && l.startsWith('>')) {
    cur.lines.push(...splitSentences(l.replace(/^>\s?/, '')));
  } else if (mode === 'tr' && l.trim()) {
    cur.translation += (cur.translation ? ' ' : '') + l.trim();
  } else if (mode === 'pt') {
    const b = /^-\s*(.+)$/.exec(l);
    if (b) cur.points.push(b[1].trim());
    else if (l.trim() && !/^#/.test(l)) cur.points.push(l.trim());
  }
}
if (cur) poems.push(cur);

for (const p of poems) {
  p.notes = extractNotes(p.points);
  p.appreciation = p.points.join('；');
  p.sources.push('统编版教材（用户整理《小学至高中课内文言文全编》2026-12-08）');
  delete p.points;
  delete p.pinyinLines;   // 拼音后补；留空数组会触发「行数不符」校验错
}

const bad = poems.filter((p) => !p.author || !p.dynasty || !p.lines.length || !p.translation || p.notes.length < 1 || p.sources.length < 2);
const out = { stage: '文言', genre: 'wenyan', poems, questions: [], skipped: bad.map((p) => ({ id: p.id, title: p.title, why: '字段不全' })) };
writeFileSync(OUT, JSON.stringify(out), 'utf8');

const stages = {};
for (const p of poems) stages[p.stage] = (stages[p.stage] || 0) + 1;
console.log(`已导入：${OUT}`);
console.log(`篇目 ${poems.length}（${Object.entries(stages).map(([k, v]) => `${k} ${v}`).join(' / ')}）· 句数合计 ${poems.reduce((n, p) => n + p.lines.length, 0)} · 字段不全 ${bad.length}`);
for (const b of bad.slice(0, 10)) console.log(`  [字段不全] ${b.title}: author=${b.author} dyn=${b.dynasty} lines=${b.lines.length} tr=${b.translation ? 1 : 0} notes=${b.notes.length}`);
