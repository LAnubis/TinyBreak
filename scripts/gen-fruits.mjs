/* 水果立绘生成（第 61 轮）：share-codex.top OpenAI 兼容生图 API → build/fruit-raw/fruit-N.png
 * 用法：$env:FRUIT_API_KEY='sk-...'; node scripts/gen-fruits.mjs [编号|all]
 * 可选：$env:FRUIT_MODEL 覆盖模型（默认 gpt-image-2）。
 * 原图 1024×1024 白底，交 scripts/fruits-post.py 去底/裁切/压 256px 成精灵图。 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'fruit-raw');
const BASE = 'https://share-codex.top/v1';
const KEY = process.env.FRUIT_API_KEY || '';
const MODEL = process.env.FRUIT_MODEL || 'gpt-image-2';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const STYLE = ', adorable glossy 3D game icon style, plump and smooth, soft studio lighting, vibrant saturated colors, clean rounded shading, subtle specular highlights, kawaii, centered composition filling the frame, pure white background, no text, no shadow, no border';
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

const only = process.argv[2] && process.argv[2] !== 'all' ? parseInt(process.argv[2], 10) : null;
for (let i = 0; i < FRUITS.length; i++) {
  if (only && i + 1 !== only) continue;
  const prompt = 'Adorable glossy 3D game icon of ' + FRUITS[i] + STYLE;
  process.stdout.write(`[${i + 1}/${FRUITS.length}] ${FRUITS[i].slice(0, 30)}… `);
  const res = await fetch(`${BASE}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, prompt, n: 1, size: '1024x1024' }),
  });
  if (!res.ok) { console.log(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`); continue; }
  const j = await res.json();
  const d = j.data && j.data[0];
  if (d && d.b64_json) {
    writeFileSync(path.join(OUT, `fruit-${i + 1}.png`), Buffer.from(d.b64_json, 'base64'));
    console.log('saved b64');
  } else if (d && d.url) {
    const img = Buffer.from(await (await fetch(d.url)).arrayBuffer());
    writeFileSync(path.join(OUT, `fruit-${i + 1}.png`), img);
    console.log('saved url');
  } else {
    console.log('未知响应: ' + JSON.stringify(j).slice(0, 200));
  }
}
