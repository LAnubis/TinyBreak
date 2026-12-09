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
// App 级界面（未成年人保护模式）严格贴合 App 现有 UI：紫粉蓝渐变 + 玻璃拟态圆角行 + emoji 行图标 + 青色强调值
const STYLE_APP = 'Glassmorphism mobile app UI mockup, portrait phone screen, purple pink blue gradient background (indigo purple top fading to teal blue bottom), translucent frosted rounded card rows with thin light borders, bold white Chinese text, teal cyan accent values on the right, small emoji-style icons at the left of each row, pill toggle buttons, bottom navigation bar with 4 emoji tab icons labeled 大厅 成就 皮肤 设置, UI of a casual offline mini-game collection app named 碎片小盒, clean flat modern Chinese mobile app design, consistent simple styling, no fantasy scenery, no castles, no characters, no game world art, high quality, no watermark';

const SHOTS = [
  {
    name: 'b12-learning-record.png',
    prompt: `${STYLE}. Game learning statistics screen titled "学习记录" in gold. Top: a title banner card showing current title "单词达人" with a laurel icon and progress bar toward "单词学霸 500/1500". Below: four stat tiles in a 2x2 grid showing "掌握词数 328", "答题总数 2,140", "正确率 86%", "最高连击 24". Below: three horizontal tier distribution bars labeled "小学 210", "初中 88", "高中 30" in teal amber and purple. Bottom: a row with "错词本 46 词" card and a small footer "累计学习 12 天".`,
  },
  {
    name: 'b3-boss-20f.png',
    size: '1024x1024',
    prompt: `Character concept art of ONE single monster on a plain pure white background: a towering magma stone golem, dark obsidian rock body with glowing orange magma cracks, floating rock fragments around its shoulders, two glowing amber eyes. Full body, centered, stylized flat painterly game art. STRICTLY a character sprite only: NO user interface, NO panels, NO buttons, NO text, NO numbers, NO scene, NO background scenery, NO borders. Just the monster on white.`,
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
    prompt: `${STYLE_APP}. Settings page of this exact app style: top app header row "碎片小盒 TINYBREAK · 离线小游戏合集" with a gamepad app icon and a gear button, below a purple-pink gradient coin card "我的金币 0" with a 7-day sign-in dot strip, then a small grey section label "设置" followed by frosted glass rows: "🎨 主题皮肤" with right value "玻璃拟态 ›", "🔊 音效" with a small round "开" button, a NEW highlighted row "🛡 未成年人保护模式" with right value "未开启 ›" highlighted with a teal glow border, then section label "统计" with rows "🎮 游戏统计 暂无记录 ›" and "💰 金币统计 收 0 · 用 0 ›". Over the page a dark translucent overlay with a centered frosted modal card titled "设置密码", subtitle "请输入 4-6 位数字密码", a rounded password input with six dots, label "再次输入密码", a second rounded input with six dots, two buttons "确认开启" (teal filled pill) and "取消" (grey outline pill), and a small hint "密码仅保存在本机，忘记无法找回".`,
  },
  {
    name: 'c2-guardian-panel.png',
    prompt: `${STYLE_APP}. Guardian management sub-page in this exact app style: top header row with a back chevron and title "未成年人保护模式", a frosted banner card with a shield icon, the text "未成年人保护模式" and a teal "已开启" pill. Below a vertical list of exactly these 10 frosted glass rows in this order, each with an emoji-style icon on the left, the exact game name in white bold, and a pill toggle switch on the right: "文言诗词大冒险" 开启(teal), "单词秘境" 关闭(grey), "2048" 开启, "合成大西瓜" 关闭(grey), "清泉分流" 开启, "五子棋" 开启, "蓝天大战" 开启, "数独 9×9" 开启, "数字华容道" 开启, "俄罗斯方块" 关闭(grey). Every game name must be exactly these Chinese names and no other game names anywhere. At the bottom a red outline pill button "关闭未成年人保护模式".`,
  },
  {
    name: 'c3-hidden-games-home.png',
    prompt: `${STYLE_APP}. Home page of this exact app style (same layout as the app's real lobby): top identity card with the app icon and title "碎片小盒 TINYBREAK", a "Lv.1" experience bar, a coin chip "5 / 629" and a "签到 +1" chip; a small teal shield pill "🛡 保护模式" added at the top-right corner of the identity card. Below a purple-to-teal gradient ribbon banner "今日挑战 · 10 款轮换 / 俄罗斯方块 · 玩一局 / 玩一局即完成 · +8 金币" with a white "去玩 →" button; a frosted weekly stats row "本周盘数 0 盘 · 本周时长 0 分 · 金币 +0" with a "战报" button; a row of category chips "全部 语文 数学 英语 游戏" with 全部 active; a teal-purple gradient banner "最近在玩 · 清泉分流 继续". Below a two-column grid of exactly 6 frosted dark game cards with emoji icons and gold accent detail lines: "🔢 2048", "🍉 合成大西瓜", "📜 文言诗词大冒险", "🧩 数独 9×9", "⚫ 五子棋", "🧱 俄罗斯方块". No other game cards anywhere. Bottom navigation bar 大厅 成就 皮肤 设置.`,
  },
  {
    name: 'c4-guardian-exit.png',
    prompt: `${STYLE_APP}. The same settings page as this app (app header "碎片小盒 TINYBREAK · 离线小游戏合集", gradient coin card, section label "设置", frosted rows "🎨 主题皮肤 玻璃拟态 ›", "🛡 未成年人保护模式 已开启 ›", "🔊 音效"), dimmed under a dark translucent overlay with a centered frosted modal card titled "关闭未成年人保护模式", subtitle "请输入密码验证", a rounded password input with six dots, a red warning line "关闭后所有游戏将恢复显示，下次开启需重新设置密码", and two buttons "确认关闭" (red outline pill) and "取消" (grey outline pill).`,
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
