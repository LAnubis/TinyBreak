/* 开发清单 B/C 效果图（待用户确认后按图实现）→ docs/效果图-开发清单/
 * 生图：gpt-image-2，用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-dev-mockups.mjs
 * 9 张：B1+B2 学习记录+称号 / B3 两 BOSS 立绘 / B4 装备图鉴 / B5 单词卡图鉴
 *      / C1 设置+设密 / C2 管理面板 / C3 首页隐藏效果 / C4 退模式密码
 * 已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', '效果图-开发清单');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

const STYLE = 'Modern sleek dark fantasy RPG-lite mobile game UI mockup, portrait phone screen, deep navy and charcoal gradient background (#141A2E), teal (#2DD4BF) and amber gold (#F5B841) accent colors, flat vector illustration with subtle geometric line patterns, elegant thin sans-serif Chinese typography, minimalist premium icons, soft glow highlights, clean mature casual game interface for teenage audience age 12 plus, sophisticated and cool, no kawaii, no childish cartoon mascots, high quality, no watermark';

const SHOTS = [
  {
    name: 'b12-learning-record.png',
    prompt: `${STYLE}. Game learning statistics screen titled "学习记录" in gold. Top: a title banner card showing current title "单词达人" with a laurel icon and progress bar toward "单词学霸 500/1500". Below: four stat tiles in a 2x2 grid showing "掌握词数 328", "答题总数 2,140", "正确率 86%", "最高连击 24". Below: three horizontal tier distribution bars labeled "小学 210", "初中 88", "高中 30" in teal amber and purple. Bottom: a row with "错词本 46 词" card and a small footer "累计学习 12 天".`,
  },
  {
    name: 'b3-boss-20f.png',
    size: '1024x1024',
    prompt: `${STYLE}. Game boss monster sprite: a towering shadow golem overlord, dark obsidian stone body with glowing amber magma cracks, broad shoulders, floating rock fragments around it, menacing orange eyes, stylized flat painterly game art, centered, isolated on pure white background, no shadow, no text`,
  },
  {
    name: 'b3-boss-30f.png',
    size: '1024x1024',
    prompt: `${STYLE}. Game final boss sprite: an ancient lich dragon overlord, skeletal dragon skull with a dark crown, tattered royal cape, ethereal teal ghost-fire wings, glowing teal eye sockets, gold-trimmed dark armor plates, imposing and majestic, stylized flat painterly game art, centered, isolated on pure white background, no shadow, no text`,
  },
  {
    name: 'b4-equip-gallery.png',
    prompt: `${STYLE}. Game equipment collection gallery screen titled "装备图鉴" in gold, subtitle "收集进度 4 / 9". A 3x3 grid of equipment cards: first row sword amulet boots all lit with teal glow and small check marks (owned), second row three greyed-out silhouettes with lock icons (not owned), third row two owned items and one locked. Each owned card shows the item icon and a small stat tag like "攻击 +4". Bottom bar shows an achievement strip "🏆 装备收藏家 · 集齐 9 件 · 进度 4/9".`,
  },
  {
    name: 'b5-word-card-gallery.png',
    prompt: `${STYLE}. Game word card collection gallery screen titled "单词卡册" in gold. Top segmented tabs "小学 210/655" "初中 88/366" "高中 30/257" with the first tab active in teal. Below a 2-column grid of elegant dark word cards: each card shows the English word in big serif letters, phonetic symbols below it, a Chinese meaning line, and a thin mastery progress bar at the bottom; one card slot is empty dashed outline labeled "未获得". Cards shown: "apple", "library", "brave". Bottom progress strip "集齐 30 张解锁成就 · 210/30".`,
  },
  {
    name: 'c1-guardian-setup.png',
    prompt: `${STYLE}. App settings screen showing a list of setting rows; one row highlighted "🛡 未成年人保护模式 未开启" with a toggle switch. Over the screen a centered dark modal dialog titled "设置密码" with subtitle "请输入 4-6 位数字密码，用于管理模式退出验证", showing six password dots "● ● ● ● ● ●", below it a second row of dots labeled "再次输入密码", and two buttons "确认开启" (teal) and "取消" (ghost). A small hint "密码仅保存在本机，忘记无法找回".`,
  },
  {
    name: 'c2-guardian-panel.png',
    prompt: `${STYLE}. App parental control management screen titled "未成年人保护模式 · 管理" in gold with a small shield icon and "已开启" badge. A vertical list of 10 game rows, each row with a small game icon, game name, and a pill toggle switch on the right: some toggles teal "开启", three toggles grey "关闭" (dimmed row). Games shown include "文言诗词大冒险 开启", "单词秘境 关闭", "数独 9×9 开启", "合成大西瓜 关闭". At the very bottom a red outline button "关闭未成年人保护模式".`,
  },
  {
    name: 'c3-hidden-games-home.png',
    prompt: `${STYLE}. App home game list screen under parental control: category chips "全部 语文 数学 英语 游戏" at top, below a grid of game cards where several slots are simply absent leaving fewer cards than usual (6 cards instead of 10), the visible cards are "文言诗词大冒险", "数独 9×9", "2048", "五子棋", "数字华容道", "俄罗斯方块"; no trace of hidden games. A small shield badge "未成年人保护模式 · 已开启" sits in the top-right corner of the header.`,
  },
  {
    name: 'c4-guardian-exit.png',
    prompt: `${STYLE}. App screen with a centered dark modal dialog titled "关闭未成年人保护模式" with subtitle "请输入密码验证", a single row of six password dots "● ● ● ● ● ●", a small red warning line "关闭后所有游戏将恢复显示，下次开启需重新设置密码", and two buttons "确认关闭" (red outline) and "取消" (ghost). Background is a dimmed settings list.`,
  },
];

for (const s of SHOTS) {
  const file = path.join(OUT, s.name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${s.name}`); continue; }
  console.log(`生成：${s.name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: s.prompt, n: 1, size: s.size || '1024x1536' }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${s.name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${s.name}`);
}
console.log('B/C 效果图生成完毕 →', OUT);
