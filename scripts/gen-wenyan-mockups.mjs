/* 《文言诗词大冒险》改版效果图（②改名+两分类 ③S 级 8 题型）→ docs/效果图-文言诗词大冒险/
 * 生图：gpt-image-2（项目立绘 API），用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-wenyan-mockups.mjs
 * 产出 5 张 1024x1536 竖屏效果图；已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', '效果图-文言诗词大冒险');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'Chinese mobile game UI design mockup, portrait phone screen layout, xuan rice paper cream background (#F7F0E1), Chinese ink wash mountains and clouds, vermilion red (#B23A2E), jade green (#4F7A5A) and gold (#C9A45C) accents, elegant Chinese calligraphy titles, traditional motifs (scrolls, seals, bamboo), clean modern flat educational casual game UI, soft shadows, high quality, no watermark';

const SHOTS = [
  {
    name: 'wenyan-01-home-two-categories.png',
    prompt: `${STYLE}. Game home screen titled with large Chinese calligraphy "文言诗词大冒险" on a decorated silk banner. Below the title, a prominent segmented category switcher with two rounded tabs labeled "诗词" and "文言文", the "文言文" tab highlighted in vermilion as active. Below are two large category entry cards: one for "诗词" showing a poem scroll icon, one for "文言文" showing a bamboo slip icon with a progress ribbon "文言 3/60". Bottom navigation bar with 4 icons.`,
  },
  {
    name: 'wenyan-02-wenyan-level-panel.png',
    prompt: `${STYLE}. Game menu screen for the classical Chinese prose mode: a paper card panel titled "文言篇 · 第 1 关", showing progress "已通 0 / 60 关", a progress bar, a large jade green pill button "开始第 1 关", small hint text below, five mode chips at top ("混合 小学 初中 高中 家长"), bamboo slip and ink brush decorations.`,
  },
  {
    name: 'wenyan-03-jieju-question.png',
    prompt: `${STYLE}. Quiz screen of a classical Chinese game: top bar with back button, "第 3 关", five red heart icons and progress dots; a large paper question card vertically centered with a small vermilion tag "文言接句" and big calligraphy question text "先天下之忧而忧，______。"; below four rounded cream option pills with Chinese text "后天下之乐而乐", "处江湖之远则忧其君", "居庙堂之高则忧其民", "不以物喜不以己悲"; bottom jade green button "💡 提示 · 免费 3 次".`,
  },
  {
    name: 'wenyan-04-gujin-judge.png',
    prompt: `${STYLE}. Quiz screen of a classical Chinese game: question card with vermilion tag "古今异义" and centered question text "判断：「率妻子邑人来此绝境」中的「妻子」指妻子和儿女。", below two large option buttons "对" and "错" side by side with decorative borders, and a small hint line "□ 为隐去的注释，作答后显示讲解"; top bar with hearts and dots.`,
  },
  {
    name: 'wenyan-05-paixu-order.png',
    prompt: `${STYLE}. Quiz screen of a classical Chinese sentence ordering game: question card with tag "乱序还原" and text "把下面四句按原文顺序排好"; below four selectable sentence tiles in Chinese with small numbered circle badges at their left ("2" "4" "1" "3"), one tile highlighted with gold border as selected; below two buttons: ghost button "清空重选" and jade green primary button "确定"; top bar with hearts and progress dots.`,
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
