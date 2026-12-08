/* 《单词游戏玩法方案》示意图 → docs/效果图-单词游戏/
 * 生图：gpt-image-2（项目立绘 API），用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-word-mockups.mjs
 * 产出 4 张 1024x1536 竖屏效果图；已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', '效果图-单词游戏');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'Cute storybook watercolor game UI mockup, portrait phone screen layout, warm cream parchment background, soft pastel colors (teal, coral, gold), hand-painted fantasy castle and mountains in the distance, clean modern flat educational casual game interface, rounded cards, soft shadows, kawaii cute style, high quality, no watermark';

const SHOTS = [
  {
    name: 'word-01-dungeon-map.png',
    prompt: `${STYLE}. Mobile game dungeon map screen titled "单词秘境" on a decorative banner at top. A winding vertical path of round floor nodes going up through a storybook castle tower, floor labels "1F" "5F" "10F" "20F" "30F", some nodes are treasure chest icons and dragon boss icons at floors 10 20 30, the current floor node glowing gold with a small hero avatar standing on it. At the top a row of three rounded difficulty chips labeled "小学" "初中" "高中" with "小学" highlighted. Bottom bar with three icons: map, word book, backpack.`,
  },
  {
    name: 'word-02-battle-quiz.png',
    prompt: `${STYLE}. Mobile word game battle screen: on the upper half a cute cartoon green slime monster with an angry-cute face and a red HP bar above it, facing a small hero character with a sword and blue HP bar, spark hit effect. Below a large rounded question card with a small tag "词义选择" and the English word "apple" in big bold letters, then four rounded answer pills with Chinese text "苹果", "香蕉", "橙子", "葡萄", one highlighted with a gold border and a green check. Top bar with back arrow, "第 12 层" label and three red hearts.`,
  },
  {
    name: 'word-03-chest-spell.png',
    prompt: `${STYLE}. Mobile word game treasure chest screen: a big ornate wooden treasure chest with gold trims in the center, locked with a glowing golden padlock, above it a small tag "拼写开门" and a hint card showing Chinese "橙子" with an orange fruit illustration. Below the chest, seven rounded letter tiles spelling "ORANGE" with one empty slot remaining, the letter tiles in pastel colors. Bottom a large teal pill button "开箱". Magical sparkles around the chest.`,
  },
  {
    name: 'word-04-review-build.png',
    prompt: `${STYLE}. Mobile game review and equipment screen with two stacked panels: upper panel titled "错词本" showing three word cards (the words "sheep", "horse", "river") each with a small progress bar of mastery in gold, a red dot badge "3 个待复习", and a teal button "开始复习"; lower panel titled "装备" showing three equipment slots (a sword icon, an amulet icon, boot icons) with small stat tags "反伤 +5", "连击 +3%", "闪避 +2%" and a hero avatar with total power number on the side.`,
  },
];

for (const s of SHOTS) {
  const file = path.join(OUT, s.name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${s.name}`); continue; }
  console.log(`生成：${s.name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: s.prompt, n: 1, size: '1024x1536' }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${s.name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${s.name}`);
}
console.log('效果图生成完毕 →', OUT);
