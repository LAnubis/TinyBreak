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
  'plane-player': 'Cute cartoon fighter jet sprite, top-down view pointing UP, teal and white glossy metal, small wings, single cockpit bubble, mobile game asset, clean flat shading with soft highlights, centered, isolated on pure white background, no shadow, no text',
  'plane-e1': 'Cute cartoon small enemy drone sprite, top-down view pointing DOWN, round red beetle-like body with tiny wings, single glowing eye, mobile game asset, clean flat shading, centered, isolated on pure white background, no shadow, no text',
  'plane-e2': 'Cartoon medium enemy warplane sprite, top-down view pointing DOWN, orange and dark grey angular stealth wing shape, twin engines glowing, mobile game asset, clean flat shading, centered, isolated on pure white background, no shadow, no text',
  'plane-e3': 'Cartoon big enemy battleship sprite, top-down view pointing DOWN, deep purple heavy cruiser with wide hull, two side gun turrets and glowing red core, mobile game asset, clean flat shading, centered, isolated on pure white background, no shadow, no text',
  'plane-bg': 'Dark navy blue starfield background for vertical shooter game, tiny white and pale blue stars, faint purple nebula wisps at edges, deep space, seamless texture, no planets, no text, portrait',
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
