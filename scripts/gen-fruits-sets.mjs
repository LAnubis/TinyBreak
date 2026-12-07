/* 水果皮肤套系生成（第 110 轮）：4 套主题 × 17 果 = 68 张真·套系立绘（滤镜版已废弃）。
 * 保持原水果的"adorable glossy 3D"风格，只换主题调性。
 * 用法：FRUIT_API_KEY=sk-... node scripts/gen-fruits-sets.mjs [candy|gold|ocean|neon|all]
 * 产出 build/fruit-raw/fruit-N-<set>.png → fruits-post.py 处理入 build/app/img/ */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://share-codex.top/v1';
const OUT = path.join(ROOT, 'build', 'fruit-raw');
const KEY = process.env.FRUIT_API_KEY || '';
const MODEL = 'gpt-image-2';
if (!KEY) { console.error('缺 FRUIT_API_KEY'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const STYLE = ', adorable glossy 3D game icon style, plump and smooth, soft studio lighting, vibrant saturated colors, clean rounded shading, strong specular highlights, kawaii, centered composition filling the frame, pure white background, no text, no shadow, no border';
const FRUITS = [
  'a pair of shiny red cherries joined at a green stem',
  'a ripe red strawberry with green leafy cap and tiny seeds',
  'a round bunch of purple grapes with a short green stem',
  'a bright yellow lemon with slightly bumpy skin',
  'a plump orange tangerine with a small green leaf',
  'a shiny red apple with a small green leaf',
  'a fresh green-yellow pear with a short brown stem',
  'a soft pink peach with a green leaf',
  'a golden pineapple with green crown leaves',
  'a round golden-green cantaloupe melon with netted rind',
  'a whole watermelon with dark green stripes',
  'a round brown coconut with fibrous husk texture and a small green leaf',
  'a large green jackfruit with bumpy spiked skin and a short stem',
  'a vivid pink dragon fruit with bright green scales',
  'a deep purple mangosteen with a green calyx on top',
  'a spiky golden-yellow durian with a short stem',
  'a glossy golden watermelon with dark golden stripes wearing a small golden crown',
];
const SETS = {
  candy: 'candy pastel theme recolor, sweet pink mint lavender candy palette, glossy sugar-glazed surface',
  gold: 'elegant golden theme recolor, warm brushed gold and bronze metallic finish, rich glossy premium shine',
  ocean: 'ocean theme recolor, deep blue teal and aqua glossy glass-like finish, fresh water droplets',
  neon: 'neon iridescent theme recolor, purple pink cyan holographic gradient gloss, vivid glow',
};

const want = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : null;
for (const [set, suffix] of Object.entries(SETS)) {
  if (want && set !== want) continue;
  for (let i = 0; i < FRUITS.length; i++) {
    const dest = path.join(OUT, `fruit-${i + 1}-${set}.png`);
    if (existsSync(dest)) continue;
    const prompt = `Adorable glossy 3D game icon of ${FRUITS[i]}, ${suffix}${STYLE}`;
    process.stdout.write(`[${set} ${i + 1}/17] `);
    const res = await fetch(`${BASE}/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ model: MODEL, prompt, size: '1024x1024', n: 1 }),
    });
    if (!res.ok) { console.error(`HTTP ${res.status}`); continue; }
    const j = await res.json();
    const d = j.data?.[0];
    if (d?.b64_json) writeFileSync(dest, Buffer.from(d.b64_json, 'base64'));
    else if (d?.url) {
      const img = await fetch(d.url);
      writeFileSync(dest, Buffer.from(await img.arrayBuffer()));
    }
    console.log('OK');
  }
}
console.log('done ->', OUT);
