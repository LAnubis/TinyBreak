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

for (const [name, prompt] of Object.entries(PROMPTS)) {
  await gen(name, prompt, name === 'plane-bg' ? '1024x1536' : '1024x1024');
}
console.log('done ->', OUT);
