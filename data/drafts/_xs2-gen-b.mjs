/* xs2 B 路 · 既有高中诗「接句加量题」生成器（本会话新建，仅写 data/drafts/ 下文件）
 * 规则：每首取一个【尚未出过接句题】的相邻句对；题干「上句，______。」与 lines[] 逐字一致；
 * 干扰项 3 个 = 诗库其他诗的原句（逐字照抄 lines[]）；id 前缀 xs2_extra_。 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => JSON.parse(readFileSync(path.join(HERE, f), 'utf8'));

const SRC = ['poems-senior.json', 'poems-senior-2.json', 'xs-poems-1.json', 'xs-poems-2.json', 'xs-poems-3.json', 'xs-poems-4.json'];
const poems = new Map();
const usedPrompts = new Set();      // 全库已有题干（含 next 的「句，______。」）
const usedNextLines = new Map();    // poemId -> Set(已出接句题的上句)
for (const f of SRC) {
  const j = read(f);
  for (const p of j.poems || []) if (!poems.has(p.id)) poems.set(p.id, p);
  for (const q of j.questions || []) {
    usedPrompts.add(q.prompt);
    if (q.type === 'next') {
      const m = /^(.+)，______。$/.exec(q.prompt);
      if (m) {
        if (!usedNextLines.has(q.poemId)) usedNextLines.set(q.poemId, new Set());
        usedNextLines.get(q.poemId).add(m[1]);
      }
    }
  }
}

const pool = [];
for (const p of poems.values()) for (const line of p.lines) pool.push(line);

const out = [];
const genPrompts = new Set();
for (const p of poems.values()) {
  const used = usedNextLines.get(p.id) || new Set();
  let picked = -1;
  for (let i = 0; i < p.lines.length - 1; i++) {
    const prompt = `${p.lines[i]}，______。`;
    if (used.has(p.lines[i])) continue;
    if (usedPrompts.has(prompt) || genPrompts.has(prompt)) continue;
    picked = i;
    break;
  }
  if (picked < 0) { console.log('跳过（无可用新句对）：', p.id, p.title); continue; }
  const prompt = `${p.lines[picked]}，______。`;
  genPrompts.add(prompt);
  const answer = p.lines[picked + 1];
  // 干扰项：从诗库其他句中确定性取样，逐字照抄 lines[] 写法
  const opts = [answer];
  let seed = picked * 13 + p.id.length * 7;
  let guard = 0;
  while (opts.length < 4 && guard++ < pool.length * 2) {
    const cand = pool[(seed += 37) % pool.length];
    if (!opts.includes(cand)) opts.push(cand);
  }
  out.push({
    id: `xs2_extra_${p.id}-next-1`,
    type: 'next',
    poemId: p.id,
    poemTitle: p.title,
    poemAuthor: p.author,
    difficulty: 1,
    prompt,
    answer,
    options: opts,
    explain: `出自《${p.title}》第${picked + 2}句：「${answer}」，紧接上句「${p.lines[picked]}」。`,
  });
}

const pack = { stage: '高中', poems: [], questions: out, skipped: [] };
writeFileSync(path.join(HERE, 'xs2-poems-4.json'), JSON.stringify(pack, null, 1), 'utf8');
console.log('生成接句加量题', out.length, '道，写入 xs2-poems-4.json');
