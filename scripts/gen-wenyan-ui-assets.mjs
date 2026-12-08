/* 《文言诗词大冒险》游戏内 UI 美术资产（对齐 docs/效果图-文言诗词大冒险/）
 * 用法：$env:FRUIT_API_KEY='<key>'; node scripts/gen-wenyan-ui-assets.mjs
 * 产出到 build/app/img/wenyan/，已存在跳过。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'app', 'img', 'wenyan');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'traditional Chinese ink wash art, xuan rice paper cream background (#F7F0E1), vermilion red and gold accents, elegant classical style, soft watercolor mountains, decorative game asset, high quality, no watermark';

const SHOTS = [
  {
    name: 'hero-banner.png', size: '1024x512',
    prompt: `${STYLE}. A horizontal decorative banner: an open silk scroll with dark red lacquered wooden rollers and hanging tassels centered on the frame, on the cream silk face of the scroll large elegant Chinese calligraphy title "文言诗词大冒险" written in dark vermilion ink, small red seal stamp beside the title, plum blossom branches entering from the top left corner, stylized gold auspicious clouds, distant pale ink wash mountains and a tiny boat behind, warm luxurious look, banner composition with the scroll fully visible`,
  },
  {
    name: 'cat-shi.png', size: '1024x1024',
    prompt: `${STYLE}. Game category icon illustration: a partially open poem silk scroll with two vertical lines of faint Chinese calligraphy and a red seal, pink plum blossoms and green leaves around it, pale ink wash mountains in the background, centered composition, decorative`,
  },
  {
    name: 'cat-wen.png', size: '1024x1024',
    prompt: `${STYLE}. Game category icon illustration: a rolled bundle of ancient Chinese bamboo slips (bamboo book) tied with a red ribbon, standing on a small rock, a tiny paper label on the slips reading "岳阳楼记", bamboo leaves and ink wash mountains in the background, centered composition, decorative`,
  },
  {
    name: 'quiz-bg.png', size: '1024x1536',
    prompt: `${STYLE}. Empty decorative page background for a mobile game: pale ink wash green mountains and misty clouds across the TOP third only, a small pine tree and a tiny pavilion on the right edge, the lower two thirds is plain empty cream rice paper texture with nothing on it, extremely subtle, no text, no UI, portrait`,
  },
];

for (const s of SHOTS) {
  const file = path.join(OUT, s.name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${s.name}`); continue; }
  console.log(`生成：${s.name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: s.prompt, n: 1, size: s.size }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${s.name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${s.name}`);
}
console.log('UI 资产生成完毕 →', OUT);
