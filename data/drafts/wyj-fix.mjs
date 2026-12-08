/* wy-junior 批次问题修复脚本（一次性使用；只改本批 _wy-parts 下自产文件） */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const P = (f) => path.join(HERE, '_wy-parts', f);

/* [文件, 原文, 替换]；每条须恰好命中一次，否则中止 */
const FIXES = [
  /* part-05 卖油翁：两处「翁曰」重复句 → 与引语合并 */
  ['part-05.json', '"翁曰",\n        "无他，但手熟尔",', '"翁曰：无他，但手熟尔",'],
  ['part-05.json', '"wēng yuē",\n        "wú tā, dàn shǒu shú ěr",', '"wēng yuē: wú tā, dàn shǒu shú ěr",'],
  ['part-05.json', '"翁曰",\n        "以我酌油知之",', '"翁曰：以我酌油知之",'],
  ['part-05.json', '"wēng yuē",\n        "yǐ wǒ zhuó yóu zhī zhī",', '"wēng yuē: yǐ wǒ zhuó yóu zhī zhī",'],
  ['part-05.json', '"options": ["以钱覆其口", "徐以杓酌油沥之", "自钱孔入，而钱不湿", "无他，但手熟尔"]', '"options": ["以钱覆其口", "徐以杓酌油沥之", "自钱孔入，而钱不湿", "翁曰：无他，但手熟尔"]'],
  ['part-05.json', '"answer": "无他，但手熟尔",\n      "options": ["无他，但手熟尔", "尔安敢轻吾射", "以我酌油知之", "但微颔之"]', '"answer": "翁曰：无他，但手熟尔",\n      "options": ["翁曰：无他，但手熟尔", "尔安敢轻吾射", "翁曰：以我酌油知之", "但微颔之"]'],
  ['part-05.json', '"prompt": "判断：「无他，但熟练尔」是《卖油翁》中的句子。"', '"prompt": "判断：「翁曰：无他，但熟练尔」是《卖油翁》中的句子。"'],
  ['part-05.json', '"claimLine": "无他，但熟练尔"', '"claimLine": "翁曰：无他，但熟练尔"'],

  /* part-08 fill 掩码须覆盖整句 */
  ['part-08.json', '"prompt": "鸢飞戾天□"', '"prompt": "鸢飞戾天□，望峰息心"'],
  ['part-08.json', '"prompt": "以顺为正□"', '"prompt": "以顺为正□，妾妇之道也"'],

  /* part-09 */
  ['part-09.json', '"prompt": "困□心"', '"prompt": "困□心，衡于虑，而后作"'],

  /* part-10 */
  ['part-10.json', '"prompt": "天子□动"', '"prompt": "天子□动，改容式车"'],

  /* part-11 trans 答案须为单句原句 */
  ['part-11.json', '"prompt": "花草鲜艳美丽，落花繁多缤纷。",\n      "answer": "芳草鲜美，落英缤纷",\n      "options": ["芳草鲜美，落英缤纷", "土地平旷，屋舍俨然", "阡陌交通，鸡犬相闻", "黄发垂髫，并怡然自乐"]', '"prompt": "花草开得鲜艳美丽。",\n      "answer": "芳草鲜美",\n      "options": ["芳草鲜美", "落英缤纷", "土地平旷，屋舍俨然", "阡陌交通，鸡犬相闻"]'],
  ['part-11.json', '"explain": "对应《桃花源记》「芳草鲜美，落英缤纷」：「鲜美」古义为鲜艳美丽。"', '"explain": "对应《桃花源记》「芳草鲜美」：「鲜美」古义为鲜艳美丽。"'],

  /* part-13 干扰项/掩码 */
  ['part-13.json', '"options": ["庄子曰：鯈鱼出游从容", "是鱼之乐也", "请循其本", "我知之濠上也"]', '"options": ["庄子曰：鯈鱼出游从容", "是鱼之乐也", "庄子曰：请循其本", "我知之濠上也"]'],
  ['part-13.json', '"options": ["子之不知鱼之乐全矣", "请循其本", "既已知吾知之而问我", "是鱼之乐也"]', '"options": ["子之不知鱼之乐全矣", "庄子曰：请循其本", "既已知吾知之而问我", "是鱼之乐也"]'],
  ['part-13.json', '"prompt": "教学相□"', '"prompt": "教学相□也"'],

  /* part-16 掩码/判断句改整句 */
  ['part-16.json', '"prompt": "湖中人鸟声俱□"', '"prompt": "大雪三日，湖中人鸟声俱□"'],
  ['part-16.json', '"prompt": "判断：「湖中人鸟声俱绝」是《湖心亭看雪》中的句子。"', '"prompt": "判断：「大雪三日，湖中人鸟声俱绝」是《湖心亭看雪》中的句子。"'],
  ['part-16.json', '"claimLine": "湖中人鸟声俱绝"', '"claimLine": "大雪三日，湖中人鸟声俱绝"'],
  ['part-16.json', '"prompt": "判断：「湖中人鸟声俱灭」是《湖心亭看雪》中的句子。"', '"prompt": "判断：「大雪三日，湖中人鸟声俱灭」是《湖心亭看雪》中的句子。"'],
  ['part-16.json', '"claimLine": "湖中人鸟声俱灭"', '"claimLine": "大雪三日，湖中人鸟声俱灭"'],
  ['part-16.json', '"prompt": "转转不□"', '"prompt": "如是再啮，石又再转，转转不□"'],

  /* part-17 干扰项/掩码 */
  ['part-17.json', '"options": ["熊掌，亦我所欲也", "舍鱼而取熊掌者也", "生，亦我所欲也", "贤者能勿丧耳"]', '"options": ["熊掌，亦我所欲也", "二者不可得兼，舍鱼而取熊掌者也", "生，亦我所欲也", "贤者能勿丧耳"]'],
  ['part-17.json', '"prompt": "舍鱼□取熊掌者也"', '"prompt": "二者不可得兼，舍鱼□取熊掌者也"'],

  /* part-18 掩码 */
  ['part-18.json', '"prompt": "以头抢地□"', '"prompt": "秦王曰：布衣之怒，亦免冠徒跣，以头抢地□"'],
  ['part-18.json', '"prompt": "小大之狱，虽不能察，必以□"', '"prompt": "必□情"'],
  ['part-18.json', '"prompt": "肉食者谋之，又何间□"', '"prompt": "其乡人曰：肉食者谋之，又何间□"'],

  /* part-19 掩码 */
  ['part-19.json', '"prompt": "能面刺寡人□过者"', '"prompt": "群臣吏民能面刺寡人□过者，受上赏"'],
  ['part-19.json', '"prompt": "俯身倾耳□请"', '"prompt": "援疑质理，俯身倾耳□请"'],

  /* part-21 掩码/trans */
  ['part-21.json', '"prompt": "局□一室之内"', '"prompt": "局□一室之内，欲出不得"'],
  ['part-21.json', '"prompt": "自己好像从笼子里飞出去的天鹅。",\n      "answer": "若脱笼之鹄",\n      "options": ["若脱笼之鹄", "麦田浅鬣寸许", "而城居者未之知也", "鳞浪层层，清澈见底"]', '"prompt": "一眼望去空旷开阔，自己好像从笼子里飞出去的天鹅。",\n      "answer": "一望空阔，若脱笼之鹄",\n      "options": ["一望空阔，若脱笼之鹄", "麦田浅鬣寸许", "而城居者未之知也", "鳞浪层层，清澈见底"]'],
];

let bad = 0;
for (const [file, oldS, newS] of FIXES) {
  const p = P(file);
  const src = readFileSync(p, 'utf8');
  const n = src.split(oldS).length - 1;
  if (n !== 1) { console.error(`[中止] ${file}：命中 ${n} 次（应 1）→ ${oldS.slice(0, 40)}…`); bad++; continue; }
  writeFileSync(p, src.replace(oldS, newS), 'utf8');
  console.log(`[修复] ${file}：${oldS.slice(0, 30).replace(/\n/g, ' ')}…`);
}
if (bad) { console.error(`共 ${bad} 条未命中，未全部应用`); process.exit(1); }
console.log(`全部 ${FIXES.length} 条修复已应用 ✓`);
