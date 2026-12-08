/* 诗书闯关 · 全量诗词导出：build/app/js/poem-data.js → docs/全量诗词.md
 * 按学段分组（小学/初中/高中/家长），每首含标题/作者/原文/异文注记。
 * 用法：node scripts/export-poems-md.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'build', 'app', 'js', 'poem-data.js');
const OUT = path.join(ROOT, 'docs', '全量诗词.md');

const src = readFileSync(SRC, 'utf8');
const P = JSON.parse(src.slice(src.indexOf('=') + 1).trim().replace(/;\s*$/, ''));

const STAGES = ['小学', '初中', '高中', '家长'];
const stageOf = (p) => p.stage || '小学';
const byStage = STAGES.map((s) => ({ stage: s, poems: P.poems.filter((p) => stageOf(p) === s) }));

const lines = [];
lines.push('# 诗书闯关 · 全量诗词');
lines.push('');
lines.push(`> 共 **${P.poems.length} 首**（${byStage.map((g) => `${g.stage} ${g.poems.length}`).join(' / ')}）。`);
lines.push('> 原文经联网双源核对（识典古籍/维基文库等），异文只注不考；由 `scripts/export-poems-md.mjs` 从游戏数据包自动生成，与 App 内容一致。');
lines.push(`> 生成时间：${new Date().toISOString().slice(0, 10)}。`);
lines.push('');

for (const g of byStage) {
  if (!g.poems.length) continue;
  lines.push(`---`);
  lines.push('');
  lines.push(`# ${g.stage}篇 · ${g.poems.length} 首`);
  lines.push('');
  g.poems.forEach((p, i) => {
    lines.push(`## ${i + 1}. 《${p.title}》`);
    lines.push('');
    lines.push(`**${p.dynasty} · ${p.author}**${p.theme && p.theme.length ? `　｜　${p.theme.map((t) => `#${t}`).join(' ')}` : ''}`);
    lines.push('');
    for (const l of p.lines) lines.push(`> ${l}`);
    lines.push('');
    if (p.variants && p.variants.length) {
      lines.push(`*异文：${p.variants.join('；')}（仅注不考）*`);
      lines.push('');
    }
  });
}

writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log(`已导出：${OUT}（${P.poems.length} 首）`);
