/* 单词卡主题插画（B5 卡面背景，22 个有词主题）→ build/word-raw/theme-*.png
 * 生图：gpt-image-2，用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-word-themes.mjs
 * 已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'word-raw');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'Atmospheric painterly card background illustration for a vocabulary word card, dark navy and deep teal palette with warm amber gold highlights, soft vignette edges fading to dark, dreamy fantasy world of 碎片小盒 word adventure, subtle texture, portrait composition with calmer darker area in the lower half for text overlay, no text, no letters, no numbers, no watermark';

const SHOTS = [
  ['theme-t01.png', 'Floating glowing golden number glyphs, counting beads and abacus over ancient dark ruins, moonlit'],
  ['theme-t02.png', 'Floating colorful geometric shapes, paint splashes and prisms of light drifting over a dark misty valley'],
  ['theme-t03.png', 'A giant celestial clock mechanism with moon phases and four seasonal trees around it, starry night'],
  ['theme-t04.png', 'Moonlit forest with silhouettes of deer, rabbits and owls among glowing plants and fireflies'],
  ['theme-t05.png', 'A dark tavern feast table with fruits, bread, goblets and steaming soup under warm lantern light'],
  ['theme-t06.png', 'A cozy village of small houses with warm glowing windows, families and craftsmen silhouettes at dusk'],
  ['theme-t07.png', 'A healer scene: glowing golden heart, medicinal herbs, potion bottles and a warm hearth'],
  ['theme-t08.png', 'Ancient study desk with scrolls, quill ink bottle, stacked books and a starry chalkboard behind'],
  ['theme-t09.png', 'Cozy cottage interior with stone fireplace, hanging lantern, wardrobe and woven baskets'],
  ['theme-t10.png', 'A horse carriage on a winding road heading to a walled medieval city with bridges and towers'],
  ['theme-t11.png', 'Dynamic sky with storm clouds breaking into rainbow, kites, balls and skates floating in the wind'],
  ['theme-t12.png', 'Dynamic silhouettes of figures running, jumping, climbing and reaching, motion trails in teal light'],
  ['theme-t13.png', 'Abstract floating mirrors, arrows, question marks and compass directions in a starry void'],
  ['theme-t15.png', 'A blacksmith forge with glowing hammer strikes, tools and sparks, hands working metal'],
  ['theme-t16.png', 'Ancient gates with floating keys, swirling wind trails and opening doorways of light'],
  ['theme-t18.png', 'A bustling night market with festival lanterns, banners, storytellers and crowd silhouettes'],
  ['theme-t19.png', 'Interlocking brass gears, glowing leaves, water streams and a luminous sphere of nature and tech'],
  ['theme-t20.png', 'Flowing spectrum ribbons of light and shadow contrasts draping over crystal cliffs'],
  ['theme-t21.png', 'Stone blocks connected by glowing threads and small bridges forming a floating web of links'],
  ['theme-t23.png', 'A grand observatory with marble pillars, floating open books, star charts and telescope'],
  ['theme-t24.png', 'Dramatic warrior silhouettes in dynamic action poses with a dragon soaring above storm clouds'],
  ['theme-t25.png', 'Majestic snow mountains under a teal and gold aurora, vast and awe-inspiring'],
];

for (const [name, subject] of SHOTS) {
  const file = path.join(OUT, name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${name}`); continue; }
  console.log(`生成：${name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: `${STYLE}. Scene: ${subject}.`, n: 1, size: '1024x1536' }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${name}`);
}
console.log('主题插画生成完毕 →', OUT);
