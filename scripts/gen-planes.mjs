/* 蓝天大战 精灵图生成（第 97 轮）：share-codex.top gpt-image-2 管线（同水果）。
 * 用法：FRUIT_API_KEY=sk-... node scripts/gen-planes.mjs
 * 产出 build/plane-raw/*.png，再用 scripts/planes-post.py 处理成 256px RGBA 入 build/app/img/ */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'plane-raw');
mkdirSync(OUT, { recursive: true });
const KEY = process.env.FRUIT_API_KEY;
if (!KEY) { console.error('缺 FRUIT_API_KEY'); process.exit(1); }

const PROMPTS = {
  'plane-player': 'Highly detailed 3D rendered cute fighter jet, top-down view pointing UP, glossy teal and white paint with chrome accents, transparent glass cockpit canopy, studio product lighting, soft reflections and ambient occlusion, premium collectible toy quality, centered, isolated on pure white background, no shadow, no text',
  'plane-e1': 'Highly detailed 3D rendered small enemy drone, top-down view pointing DOWN, glossy crimson red metallic beetle-like round body with tiny chrome wings, single glowing cyan eye lens, studio product lighting, soft reflections, premium collectible toy quality, centered, isolated on pure white background, no shadow, no text',
  'plane-e2': 'Highly detailed 3D rendered medium enemy warplane, top-down view pointing DOWN, glossy orange and gunmetal stealth fighter with sharp angular wings, twin glowing blue engine nozzles, studio product lighting, soft reflections and ambient occlusion, premium collectible toy quality, centered, isolated on pure white background, no shadow, no text',
  'plane-e3': 'Highly detailed 3D rendered big enemy battleship, top-down view pointing DOWN, glossy deep purple heavy cruiser with gold trim, wide armored hull, twin rotating gun turrets, glowing red reactor core, studio product lighting, soft reflections, premium collectible toy quality, centered, isolated on pure white background, no shadow, no text',
  'plane-bg': 'Cinematic 3D rendered deep space nebula background, volumetric purple and indigo clouds, glowing white and pale blue stars with soft bloom, depth and atmosphere, vertical composition, no planets, no spaceships, no text',
};

async function gen(name, prompt, size = '1024x1024') {
  const dest = path.join(OUT, name + '.png');
  if (existsSync(dest)) { console.log(`${name}: 已存在跳过`); return; }
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt, size, n: 1 }),
  });
  if (!res.ok) { console.error(`${name}: HTTP ${res.status} ${await res.text()}`); return; }
  const j = await res.json();
  const b64 = j.data?.[0]?.b64_json;
  const url = j.data?.[0]?.url;
  if (b64) {
    writeFileSync(dest, Buffer.from(b64, 'base64'));
    console.log(`${name}: OK (b64)`);
  } else if (url) {
    const img = await fetch(url);
    writeFileSync(dest, Buffer.from(await img.arrayBuffer()));
    console.log(`${name}: OK (url)`);
  } else {
    console.error(`${name}: 无图数据`, JSON.stringify(j).slice(0, 200));
  }
}

const BASE = 'Highly detailed 3D rendered fighter jet, top-down view pointing UP, mobile game collectible toy quality, glossy paint, chrome accents, transparent glass canopy, studio product lighting, soft reflections and ambient occlusion, centered, isolated on pure white background, no shadow, no text, ';
const SKIN_PROMPTS = {
  'skin-2': BASE + 'racing livery in glossy red and white with bold stripe, classic trainer jet silhouette',
  'skin-3': BASE + 'sleek white and ice-blue glider jet with wide owl-like wings, frost decals',
  'skin-4': BASE + 'emerald green jet with gold trim and gold wingtips, jade luxury finish',
  'skin-5': BASE + 'matte black stealth fighter with glowing gold edge lines, angular stealth body',
  'skin-6': BASE + 'full polished gold luxury jet with engraved filigree, presidential finish',
  'skin-7': BASE + 'deep purple jet with electric blue lightning bolt decals and glowing thrusters',
  'skin-8': BASE + 'soft pink and white jet with cherry blossom petal livery, pastel finish',
  'skin-9': BASE + 'crimson red jet with golden dragon scale patterns and flame decals, oriental style',
};

const all = { ...PROMPTS, ...SKIN_PROMPTS };
for (const [name, prompt] of Object.entries(all)) {
  if (name === 'plane-player') continue; // 默认机已生成，跳过
  await gen(name, prompt, name === 'plane-bg' ? '1024x1536' : '1024x1024');
}
console.log('done ->', OUT);
