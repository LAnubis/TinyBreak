/* TapTap 商店素材（图标 512x512 + 宣传图 1920x1080）→ taptmp/
 * 用法：$env:FRUIT_API_KEY='<key>'; node scripts/gen-taptap-assets.mjs */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'taptmp');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const SHOTS = [
  {
    name: 'icon-512.png', size: '1024x1024',
    prompt: 'square mobile game app icon, 1:1 composition: a cute small vermilion-lacquered treasure box slightly open, a rolled Chinese silk scroll and a writing brush resting inside, a small red seal stamp, plum blossom branch accent, gold trim, on a warm cream rice paper background with subtle ink wash mountains, traditional Chinese art style, flat decorative illustration, centered, clean edges, no text, no watermark',
  },
  {
    name: 'banner-1920x1080.png', size: '1920x1080' in {} ? '' : '1536x1024',
    prompt: 'wide promotional store banner (16:9) for a Chinese casual mini-game collection called 碎片小盒: cream xuan rice paper background with pale ink wash green mountains and clouds, an ornate open silk scroll centered with large elegant vermilion calligraphy title 碎片小盒, around it small cheerful game motifs: a watermelon slice, sliding puzzle tiles, bamboo slips book, black and white go stones, tetris blocks, an airplane, a sudoku grid, plum blossoms and gold auspicious clouds, vermilion red jade green gold palette, festive polished game art, no other text, no watermark',
  },
  {
    name: 'square-promo-full.png', size: '1024x1024',
    prompt: 'square 1:1 store promotional image, FULL-BLEED composition filling the entire square frame edge to edge: a large ornate open silk scroll with dark red lacquered rollers and tassels fills the center, on its cream silk face bold elegant vermilion Chinese calligraphy title 碎片小盒 with a red seal stamp, around the scroll lively game motifs packed to the corners: watermelon slice, sliding puzzle tiles, bamboo slips book, go stones, colorful tetris blocks, small airplane, sudoku grid, plum blossom branches, gold auspicious clouds and pale ink wash mountains filling all background, vermilion red jade green gold palette on warm cream rice paper texture, festive polished game art, no empty margins, no other text, no watermark',
  },
];

for (const s of SHOTS) {
  const file = path.join(OUT, s.name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${s.name}`); continue; }
  console.log(`生成：${s.name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: s.prompt, n: 1, size: s.size === '1536x1024' ? '1536x1024' : '1024x1024' }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${s.name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${s.name}`);
}
console.log('素材生成完毕 →', OUT);
