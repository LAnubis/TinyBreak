/* 风格样张（第 63 轮）：同一水果两种替代画风各出一张，供用户对比挑选。
 * 用法：$env:FRUIT_API_KEY='sk-...'; node scripts/gen-style-sample.mjs
 * 输出 build/fruit-raw/style-flat.png / style-watercolor.png */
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

const SUBJECT = 'a pair of red cherries with green stem';
const STYLES = {
  'style-flat': ', flat 2D vector illustration, kawaii cute, bold clean shapes, simple soft shading, bright saturated colors, mobile game asset, centered composition, pure white background, no text, no shadow',
  'style-watercolor': ', soft watercolor illustration, hand-painted storybook style, gentle pastel colors, delicate brush texture, kawaii cute, centered composition, pure white background, no text, no shadow',
};

for (const [name, style] of Object.entries(STYLES)) {
  process.stdout.write(`${name} … `);
  const res = await fetch(`${BASE}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, prompt: SUBJECT + style, n: 1, size: '1024x1024' }),
  });
  if (!res.ok) { console.log(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`); continue; }
  const j = await res.json();
  const d = j.data && j.data[0];
  if (d && d.b64_json) {
    writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(d.b64_json, 'base64'));
    console.log('saved');
  } else if (d && d.url) {
    writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(await (await fetch(d.url)).arrayBuffer()));
    console.log('saved url');
  } else {
    console.log('未知响应: ' + JSON.stringify(j).slice(0, 200));
  }
}
