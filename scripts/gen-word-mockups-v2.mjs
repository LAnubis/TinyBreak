/* 《单词游戏》UI 重设计 v2（12+ 受众，去儿童画风）→ docs/效果图-单词游戏/word-v2-*.png
 * 生图：gpt-image-2，用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-word-mockups-v2.mjs
 * 产出 4 张 1024x1536 竖屏效果图；已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', '效果图-单词游戏');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'Modern sleek dark fantasy RPG-lite mobile game UI mockup, portrait phone screen, deep navy and charcoal gradient background (#141A2E), teal (#2DD4BF) and amber gold (#F5B841) accent colors, flat vector illustration with subtle geometric line patterns, elegant thin sans-serif Chinese typography, minimalist premium icons, soft glow highlights, clean mature casual game interface for teenage audience age 12 plus, sophisticated and cool, no kawaii, no childish cartoon mascots, no crayon texture, high quality, no watermark';

const SHOTS = [
  {
    name: 'word-v2-01-dungeon-map.png',
    prompt: `${STYLE}. Game dungeon map screen titled "单词秘境" in elegant thin gold Chinese calligraphy on a dark banner. A vertical tower map with glowing teal path nodes labeled "1F" "5F" "10F" "20F" "30F" climbing a dark silhouette castle, boss nodes at 10F 20F 30F marked with sleek dragon skull icons in amber, treasure nodes with minimal line-art chest icons, the current floor node glowing teal with a small hooded adventurer silhouette. At top three rounded outline chips labeled "小学" "初中" "高中" with "小学" active in teal fill. Bottom navigation bar with three thin line icons: map, word book, gear.`,
  },
  {
    name: 'word-v2-02-battle-quiz.png',
    prompt: `${STYLE}. Word game battle screen: upper half shows a sleek shadow wraith monster with glowing amber eyes and a red HP bar, facing a hooded adventurer silhouette with a glowing sword and teal HP bar, sharp minimal hit spark effect, dark castle rampart background at night. Below a large dark glass-morphism question card with a small teal tag "词义选择" and the English word "apple" in big elegant white serif letters, then four dark rounded outline answer pills with Chinese text "苹果" "香蕉" "橙子" "葡萄", one highlighted with teal glow border and a thin check icon. Top bar with thin back arrow, "第 12 层" text and three small heart line icons.`,
  },
  {
    name: 'word-v2-03-chest-spell.png',
    prompt: `${STYLE}. Word game treasure chest screen: a sleek dark metal treasure chest with gold trim and a glowing teal gem lock in the center, floating on a dark pedestal with subtle magic particles, above it a small tag "拼写开门" and a glass card showing Chinese "橙子" with a minimal line-art orange icon. Below the chest, seven dark rounded square letter tiles with glowing teal letters spelling "ORANGE" and one empty dashed slot. Bottom a wide amber outline pill button "开箱". Dark navy background with faint geometric runes.`,
  },
  {
    name: 'word-v2-04-review-build.png',
    prompt: `${STYLE}. Game review and equipment screen with two dark glass panels: upper panel titled "错词本" in gold showing three word rows ("sheep" "horse" "river") each with a thin mastery progress bar in teal, an amber dot badge "3 个待复习", and a small teal outline button "开始复习"; lower panel titled "装备" showing three minimal line-art equipment slots (sword, amulet, boots) with small stat tags "反伤 +5" "连击 +3%" "闪避 +2%" and a hooded adventurer silhouette with total power "2,680" in amber on the side. Deep navy background, subtle grid texture.`,
  },
  {
    name: 'word-v2-05-battle-quiz-vertical.png',
    prompt: `${STYLE}. Word game battle screen with VERTICAL battle composition: the battle scene panel is stacked top-to-bottom — a shadow wraith monster floating at the TOP of the panel facing downward with a red HP bar above it, far below at the BOTTOM of the panel a hooded adventurer silhouette facing upward with a glowing sword raised and a teal HP bar below him, a vertical stone tower corridor with spiral stairs and torches between them, a vertical teal sword-light beam connecting the two, small hit spark near the monster. Below the battle panel a large dark glass question card with teal tag "词义选择" and the English word "apple" in big elegant white serif letters, then four dark rounded outline answer pills "苹果" "香蕉" "橙子" "葡萄" with "苹果" highlighted by teal glow and a check icon. Top bar with thin back arrow, "第 12 层" text and three small heart line icons.`,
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
console.log('UI v2 效果图生成完毕 →', OUT);
