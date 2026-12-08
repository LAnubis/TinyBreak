/* 《单词秘境》游戏素材生成 → build/word-raw/word-*.png
 * 生图：gpt-image-2，用法 $env:FRUIT_API_KEY='<key>'; node scripts/gen-word-assets.mjs
 * 后处理：scripts/word-assets-post.py（去底/切帧/压尺寸 → build/app/img/word/）
 * 约定：角色/装备/图标 = 纯白底（泛洪去底）；特效帧表 = 纯黑底（亮度转 alpha）；背景 = 满幅直用。
 * 已存在文件跳过（可断点续跑）。 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'word-raw');
mkdirSync(OUT, { recursive: true });

const KEY = process.env.FRUIT_API_KEY || '';
if (!KEY) { console.error('缺 FRUIT_API_KEY 环境变量'); process.exit(1); }

// 与 UI v2 同一世界观风格：深藏青 + 青/琥珀金、暗黑奇幻、12+
const WORLD = 'dark fantasy game art, deep navy and charcoal tones, teal (#2DD4BF) and amber gold (#F5B841) glow accents, flat painterly illustration, clean edges, mature style for teenage audience, no text, no watermark';

const SHOTS = [
  // ── 背景（满幅） ──
  { name: 'word-bg-map.png', size: '1024x1536', prompt: `${WORLD}. Vertical mobile game background: a dark mountain range at night with a tall gothic stone tower on a cliff, full moon, faint teal mist, waterfalls and pine forest silhouettes, empty center-left space for game path nodes, atmospheric, no characters, no UI, no text` },
  { name: 'word-bg-battle.png', size: '1024x1536', prompt: `${WORLD}. Vertical mobile game battle background: interior of a dark stone tower corridor seen vertically, spiral staircase wrapping around tall walls, wall torches with amber flames, banners with sword emblem, empty vertical space in the middle from top to bottom for two fighters, moody fog, no characters, no UI, no text` },
  { name: 'word-bg-chest.png', size: '1024x1536', prompt: `${WORLD}. Vertical mobile game background: a secret stone chamber inside the tower, circular magic rune platform glowing faint teal on the floor, ancient carved walls, dim amber braziers, dust particles in light shafts, empty center space for a treasure chest, no characters, no UI, no text` },

  // ── 角色（白底去底） ──
  { name: 'word-hero-idle.png', size: '1024x1024', prompt: `${WORLD}. Full body game character sprite: a hooded adventurer seen from BEHIND facing away toward the distance, dark navy cloak with gold trim and sword emblem, holding a glowing teal long sword pointed down, standing heroic pose, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-hero-attack.png', size: '1024x1024', prompt: `${WORLD}. Full body game character sprite: the same hooded adventurer seen from BEHIND facing away, dark navy cloak with gold trim and sword emblem, slashing a glowing teal long sword UPWARD in a dynamic attack pose with a arc of teal light, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-mob-wraith.png', size: '1024x1024', prompt: `${WORLD}. Game monster sprite: a shadow wraith, dark smoky phantom with tattered cloak-like wisps, glowing amber eyes, clawed hands, floating, menacing but stylized, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-mob-gargoyle.png', size: '1024x1024', prompt: `${WORLD}. Game monster sprite: a stone gargoyle creature, cracked dark grey slate body with glowing teal cracks, small folded stone wings, crouching pose, stylized, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-mob-shade.png', size: '1024x1024', prompt: `${WORLD}. Game monster sprite: a shadow beast, quadruped dark panther-like creature made of dark smoke with glowing amber eyes and teal rim light, snarling, stylized, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-boss-skull.png', size: '1024x1024', prompt: `${WORLD}. Game boss sprite: a giant dragon skull lord, golden dragon skull with large curved horns, dark ethereal flames in eye sockets, floating rib-bone armor pieces with gold trim, imposing, centered, isolated on pure white background, no shadow, no text` },

  // ── 装备图标（白底去底） ──
  { name: 'word-equip-sword.png', size: '1024x1024', prompt: `${WORLD}. Game equipment icon: a straight long sword with dark blade, gold guard and teal gem in pommel, three-quarter view, premium flat game icon style, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-equip-amulet.png', size: '1024x1024', prompt: `${WORLD}. Game equipment icon: an amulet, gold hexagonal pendant with a glowing teal crystal core on a dark chain, premium flat game icon style, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-equip-boots.png', size: '1024x1024', prompt: `${WORLD}. Game equipment icon: a pair of dark leather adventuring boots with gold buckles and teal stitching, three-quarter view, premium flat game icon style, centered, isolated on pure white background, no shadow, no text` },

  // ── 特效帧表 2×2（黑底亮度转 alpha） ──
  { name: 'word-fx-slash.png', size: '1024x1024', prompt: `${WORLD}. VFX sprite sheet on PURE BLACK background: a teal sword slash light arc effect in FOUR animation frames arranged in a 2x2 grid, each frame centered in its own quadrant cell, progressive motion from thin crescent to full bright arc to fading sparks, glowing energy only, additive light effect, no characters, no text` },
  { name: 'word-fx-hit.png', size: '1024x1024', prompt: `${WORLD}. VFX sprite sheet on PURE BLACK background: an impact hit spark effect in FOUR animation frames arranged in a 2x2 grid, each frame centered in its own quadrant cell, progressive motion from small flash to expanding star burst to fading embers, amber gold and white glow, additive light effect, no characters, no text` },
  { name: 'word-fx-spell.png', size: '1024x1024', prompt: `${WORLD}. VFX sprite sheet on PURE BLACK background: a vertical word magic beam effect with floating runic letters dissolving into light, in FOUR animation frames arranged in a 2x2 grid, each frame centered in its own quadrant cell, progressive motion from gathering runes to full teal beam to scattering particles, additive light effect, no readable text, no characters` },
  { name: 'word-fx-open.png', size: '1024x1024', prompt: `${WORLD}. VFX sprite sheet on PURE BLACK background: a treasure opening golden light burst effect in FOUR animation frames arranged in a 2x2 grid, each frame centered in its own quadrant cell, progressive motion from rising light rays to full golden burst to falling sparkles, amber gold glow, additive light effect, no chest, no characters, no text` },

  // ── HUD 图标（白底去底） ──
  { name: 'word-icon-heart.png', size: '1024x1024', prompt: `${WORLD}. Game HUD icon: a stylized heart shape in amber gold with subtle inner glow and thin dark outline, flat premium game icon, centered, isolated on pure white background, no shadow, no text` },
  { name: 'word-icon-gem.png', size: '1024x1024', prompt: `${WORLD}. Game HUD icon: a faceted teal crystal gem with gold setting accents, flat premium game icon style, centered, isolated on pure white background, no shadow, no text` },
];

for (const s of SHOTS) {
  const file = path.join(OUT, s.name);
  if (existsSync(file)) { console.log(`跳过（已存在）：${s.name}`); continue; }
  console.log(`生成：${s.name} …`);
  const res = await fetch('https://share-codex.top/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'gpt-image-2', prompt: s.prompt, n: 1, size: s.size }),
  });
  const j = await res.json();
  const b64 = j.data && j.data[0] && (j.data[0].b64_json || null);
  const url = j.data && j.data[0] && j.data[0].url;
  if (b64) writeFileSync(file, Buffer.from(b64, 'base64'));
  else if (url) writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  else { console.error(`失败：${s.name}`, JSON.stringify(j).slice(0, 300)); continue; }
  console.log(`完成：${s.name}`);
}
console.log('素材原图生成完毕 →', OUT);
