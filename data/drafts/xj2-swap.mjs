/* xj2 续批一次性换篇脚本（只改本批自建的 xj2-poems-1/2.json）：
 * 定风波（莫听穿林打叶声）与山坡羊·骊山怀古 在本批开写后被并发批次
 * （xs2-poems-2.json 高中 / xx-poems-7.json 家长）先行收录，按「只补未收录的」
 * 红线撤下，换入两首未收录篇目：临江仙·滚滚长江东逝水（杨慎）、海棠（苏轼）。
 * 用法：node data/drafts/xj2-swap.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => JSON.parse(readFileSync(path.join(HERE, f), 'utf8'));
const write = (f, o) => writeFileSync(path.join(HERE, f), JSON.stringify(o, null, 1) + '\n', 'utf8');

const poem1 = {
  id: 'xj2_ljyz', title: '临江仙·滚滚长江东逝水', author: '杨慎', dynasty: '明', stage: '初中',
  theme: ['怀古', '咏史'],
  lines: ['滚滚长江东逝水', '浪花淘尽英雄', '是非成败转头空', '青山依旧在', '几度夕阳红', '白发渔樵江渚上', '惯看秋月春风', '一壶浊酒喜相逢', '古今多少事', '都付笑谈中'],
  pinyinLines: ['gǔn gǔn cháng jiāng dōng shì shuǐ', 'làng huā táo jìn yīng xióng', 'shì fēi chéng bài zhuǎn tóu kōng', 'qīng shān yī jiù zài', 'jǐ dù xī yáng hóng', 'bái fà yú qiáo jiāng zhǔ shàng', 'guàn kàn qiū yuè chūn fēng', 'yī hú zhuó jiǔ xǐ xiāng féng', 'gǔ jīn duō shǎo shì', 'dōu fù xiào tán zhōng'],
  variants: [],
  notes: [
    { word: '淘尽', gloss: '冲洗干净、洗尽。' },
    { word: '渔樵', gloss: '渔夫和樵夫，指隐居不问世事的普通人。' },
    { word: '浊酒', gloss: '未经过滤的米酒。' }
  ],
  translation: '滚滚长江向东流去，多少英雄像浪花一样被冲洗干净。是与非、成与败，转头看去都是空。只有青山依旧存在，夕阳一次次染红天际。白发的渔夫樵夫在江边小洲上，早已看惯了秋月春风。难得老友相逢，一壶浊酒足以欢畅。古往今来多少兴亡事，都交付给渔樵的笑谈之中。',
  appreciation: '上片把英雄业绩放进江水、夕阳的永恒背景里，下片由渔樵笑谈收束；此词原为杨慎《廿一史弹词》开场词，后被用作《三国演义》开篇。',
  sources: ['维基文库·廿一史弹词·杨慎（https://zh.wikisource.org/wiki/廿一史彈詞）', '识典古籍·临江仙·滚滚长江东逝水（https://www.shidianguji.com/）']
};
const qs1 = [
  { id: 'xj2_ljyz-next-1', type: 'next', poemId: 'xj2_ljyz', difficulty: 1, prompt: '滚滚长江东逝水，______。', answer: '浪花淘尽英雄', options: ['浪花淘尽英雄', '是非成败转头空', '青山依旧在', '古今多少事'], explain: '出自《临江仙·滚滚长江东逝水》第二句：「浪花淘尽英雄」，以浪花喻英雄淘尽。' },
  { id: 'xj2_ljyz-next-2', type: 'next', poemId: 'xj2_ljyz', difficulty: 1, prompt: '青山依旧在，______。', answer: '几度夕阳红', options: ['几度夕阳红', '惯看秋月春风', '浪花淘尽英雄', '都付笑谈中'], explain: '出自《临江仙·滚滚长江东逝水》第五句：「几度夕阳红」，青山夕阳对照人事皆空。' },
  { id: 'xj2_ljyz-next-3', type: 'next', poemId: 'xj2_ljyz', difficulty: 2, prompt: '一壶浊酒喜相逢，______。', answer: '古今多少事', options: ['古今多少事', '都付笑谈中', '几度夕阳红', '白发渔樵江渚上'], explain: '出自《临江仙·滚滚长江东逝水》第九句：「古今多少事」，转入笑谈收束。' },
  { id: 'xj2_ljyz-fill-1', type: 'fill', poemId: 'xj2_ljyz', difficulty: 2, prompt: '浪花淘尽英□', answer: '雄', options: ['雄', '豪', '杰', '才', '俊', '彦'], explain: '「浪花淘尽英雄」的「雄」字指英雄，被江浪淘尽。' },
  { id: 'xj2_ljyz-fill-2', type: 'fill', poemId: 'xj2_ljyz', difficulty: 2, prompt: '几度夕阳□', answer: '红', options: ['红', '明', '落', '残', '圆', '斜'], explain: '「几度夕阳红」的「红」字写夕阳染红天际，江山依旧。' },
  { id: 'xj2_ljyz-author-1', type: 'author', poemId: 'xj2_ljyz', difficulty: 1, prompt: '《临江仙·滚滚长江东逝水》的作者是？', answer: '杨慎', options: ['杨慎', '陈与义', '李煜', '晏几道'], explain: '《临江仙·滚滚长江东逝水》是明代杨慎《廿一史弹词》的开场词。' },
  { id: 'xj2_ljyz-meaning-1', type: 'meaning', poemId: 'xj2_ljyz', difficulty: 2, prompt: '「惯看秋月春风」的「惯看」是？', answer: '看惯、看惯了', options: ['看惯、看惯了', '习惯性地看一眼', '懒得去看', '偷偷地看'], explain: '「惯看」即看惯了，写渔樵见惯春秋代序、世事变迁。' },
  { id: 'xj2_ljyz-judge-1', type: 'judge', poemId: 'xj2_ljyz', difficulty: 1, prompt: '判断：「都付笑谈中」是《临江仙·滚滚长江东逝水》中的句子。', claimLine: '都付笑谈中', claimOk: true, answer: '对', options: ['对', '错'], explain: '出自《临江仙·滚滚长江东逝水》末句，古今事都付笑谈。' },
  { id: 'xj2_ljyz-judge-2', type: 'judge', poemId: 'xj2_ljyz', difficulty: 1, prompt: '判断：「别时容易见时难」是《临江仙·滚滚长江东逝水》中的句子。', claimLine: '别时容易见时难', claimOk: false, answer: '错', options: ['对', '错'], explain: '「别时容易见时难」出自李煜《浪淘沙令（帘外雨潺潺）》，不在本词中。' },
  { id: 'xj2_ljyz-order-1', type: 'order', poemId: 'xj2_ljyz', difficulty: 2, prompt: '把《临江仙·滚滚长江东逝水》的下面四句按原诗顺序排好', items: ['几度夕阳红', '滚滚长江东逝水', '古今多少事', '浪花淘尽英雄'], answer: [1, 3, 0, 2], options: ['几度夕阳红', '滚滚长江东逝水', '古今多少事', '浪花淘尽英雄'], explain: '原词顺序：滚滚长江东逝水—浪花淘尽英雄—几度夕阳红—古今多少事。' },
  { id: 'xj2_ljyz-trans-1', type: 'trans', poemId: 'xj2_ljyz', difficulty: 2, prompt: '是与非、成与败，转头看去都是一场空。', answer: '是非成败转头空', options: ['是非成败转头空', '青山依旧在', '浪花淘尽英雄', '都付笑谈中'], explain: '「是非成败转头空」意为是非成败转眼成空。' },
  { id: 'xj2_ljyz-scene-1', type: 'scene', poemId: 'xj2_ljyz', difficulty: 2, prompt: '「青山依旧在，几度夕阳红」以青山夕阳对照人事，抒发的是？', answer: '历史兴亡的空幻之感', options: ['历史兴亡的空幻之感', '对自然美景的喜爱', '归隐田园的闲适', '送别友人的不舍'], explain: '青山夕阳永恒而英雄淘尽，抒发的是历史兴亡的空幻之感。' }
];

const poem2 = {
  id: 'xj2_ht', title: '海棠', author: '苏轼', dynasty: '宋', stage: '初中',
  theme: ['咏物', '惜花'],
  lines: ['东风袅袅泛崇光', '香雾空蒙月转廊', '只恐夜深花睡去', '故烧高烛照红妆'],
  pinyinLines: ['dōng fēng niǎo niǎo fàn chóng guāng', 'xiāng wù kōng méng yuè zhuǎn láng', 'zhǐ kǒng yè shēn huā shuì qù', 'gù shāo gāo zhú zhào hóng zhuāng'],
  variants: [],
  notes: [
    { word: '袅袅', gloss: '形容春风轻柔吹拂。' },
    { word: '崇光', gloss: '高洁美丽的光泽。' },
    { word: '红妆', gloss: '指海棠花，以美人喻花。' }
  ],
  translation: '东风轻柔地吹拂，海棠泛着美丽的光泽；花香融在迷蒙的雾气里，月光转过了回廊。只担心夜深花儿会睡去，特意点起高高的蜡烛，照着她红妆般的容颜。',
  appreciation: '「只恐夜深花睡去」把花当成怕睡的美人，「烧高烛」照花的痴态是爱花爱到执拗的名句（暗用唐明皇「海棠睡未足」的典故）。',
  sources: ['维基文库·全宋诗·苏轼（https://zh.wikisource.org/wiki/全宋詩）', '识典古籍·海棠（https://www.shidianguji.com/）']
};
const qs2 = [
  { id: 'xj2_ht-next-1', type: 'next', poemId: 'xj2_ht', difficulty: 1, prompt: '东风袅袅泛崇光，______。', answer: '香雾空蒙月转廊', options: ['香雾空蒙月转廊', '只恐夜深花睡去', '故烧高烛照红妆', '几度夕阳红'], explain: '出自《海棠》第二句：「香雾空蒙月转廊」，写花香雾气与移转的月光。' },
  { id: 'xj2_ht-next-2', type: 'next', poemId: 'xj2_ht', difficulty: 1, prompt: '香雾空蒙月转廊，______。', answer: '只恐夜深花睡去', options: ['只恐夜深花睡去', '故烧高烛照红妆', '东风袅袅泛崇光', '惯看秋月春风'], explain: '出自《海棠》第三句：「只恐夜深花睡去」，写惜花之痴。' },
  { id: 'xj2_ht-next-3', type: 'next', poemId: 'xj2_ht', difficulty: 1, prompt: '只恐夜深花睡去，______。', answer: '故烧高烛照红妆', options: ['故烧高烛照红妆', '香雾空蒙月转廊', '东风袅袅泛崇光', '古今多少事'], explain: '出自《海棠》末句：「故烧高烛照红妆」，点烛照花。' },
  { id: 'xj2_ht-fill-1', type: 'fill', poemId: 'xj2_ht', difficulty: 2, prompt: '东风袅袅泛崇□', answer: '光', options: ['光', '辉', '华', '色', '明', '芒'], explain: '「东风袅袅泛崇光」的「光」字写海棠泛出的高洁光泽。' },
  { id: 'xj2_ht-fill-2', type: 'fill', poemId: 'xj2_ht', difficulty: 2, prompt: '故烧高烛照红□', answer: '妆', options: ['妆', '烛', '花', '颜', '影', '面'], explain: '「故烧高烛照红妆」的「妆」字以美人比花，爱花之情尽出。' },
  { id: 'xj2_ht-author-1', type: 'author', poemId: 'xj2_ht', difficulty: 1, prompt: '《海棠》的作者是？', answer: '苏轼', options: ['苏轼', '陆游', '王安石', '李清照'], explain: '《海棠》是苏轼咏花的七绝名作。' },
  { id: 'xj2_ht-meaning-1', type: 'meaning', poemId: 'xj2_ht', difficulty: 1, prompt: '「只恐夜深花睡去」的「恐」是？', answer: '担心', options: ['担心', '恐惧', '惊恐', '恐怕不是'], explain: '「恐」是担心，担心夜深花睡去无人欣赏。' },
  { id: 'xj2_ht-judge-1', type: 'judge', poemId: 'xj2_ht', difficulty: 1, prompt: '判断：「故烧高烛照红妆」是《海棠》中的句子。', claimLine: '故烧高烛照红妆', claimOk: true, answer: '对', options: ['对', '错'], explain: '出自《海棠》末句，点烛照花的痴态。' },
  { id: 'xj2_ht-judge-2', type: 'judge', poemId: 'xj2_ht', difficulty: 1, prompt: '判断：「为有暗香来」是《海棠》中的句子。', claimLine: '为有暗香来', claimOk: false, answer: '错', options: ['对', '错'], explain: '「为有暗香来」出自王安石《梅花》，不在《海棠》中。' },
  { id: 'xj2_ht-order-1', type: 'order', poemId: 'xj2_ht', difficulty: 2, prompt: '把《海棠》的下面四句按原诗顺序排好', items: ['故烧高烛照红妆', '东风袅袅泛崇光', '只恐夜深花睡去', '香雾空蒙月转廊'], answer: [1, 3, 2, 0], options: ['故烧高烛照红妆', '东风袅袅泛崇光', '只恐夜深花睡去', '香雾空蒙月转廊'], explain: '原诗顺序：东风袅袅泛崇光—香雾空蒙月转廊—只恐夜深花睡去—故烧高烛照红妆。' },
  { id: 'xj2_ht-trans-1', type: 'trans', poemId: 'xj2_ht', difficulty: 2, prompt: '只担心夜深以后，花儿会沉沉睡去。', answer: '只恐夜深花睡去', options: ['只恐夜深花睡去', '故烧高烛照红妆', '香雾空蒙月转廊', '东风袅袅泛崇光'], explain: '「只恐夜深花睡去」意为担心花在夜里睡去，无人可见。' },
  { id: 'xj2_ht-scene-1', type: 'scene', poemId: 'xj2_ht', difficulty: 2, prompt: '「故烧高烛照红妆」中的「红妆」指什么？', answer: '海棠花', options: ['海棠花', '侍女', '红烛', '晚霞'], explain: '「红妆」以美人喻海棠花，照花如照美人。' }
];

const f1 = read('xj2-poems-1.json');
f1.poems = f1.poems.map((p) => (p.id === 'xj2_dff' ? poem1 : p));
f1.questions = f1.questions.filter((q) => q.poemId !== 'xj2_dff').concat(qs1);
f1.skipped = [...(f1.skipped || []), {
  title: '定风波（莫听穿林打叶声）',
  reason: '本批开写后被并发批次 xs2-poems-2.json（高中）先行收录，按「只补未收录的」红线撤下避免跨批重复（统编九下课外诵读篇目，归属可由主会话裁定）'
}];
write('xj2-poems-1.json', f1);

const f2 = read('xj2-poems-2.json');
f2.poems = f2.poems.map((p) => (p.id === 'xj2_spyls' ? poem2 : p));
f2.questions = f2.questions.filter((q) => q.poemId !== 'xj2_spyls').concat(qs2);
f2.skipped = [...(f2.skipped || []), {
  title: '山坡羊·骊山怀古',
  reason: '本批开写后被并发批次 xx-poems-7.json（家长）先行收录，按「只补未收录的」红线撤下避免跨批重复（统编九下课外诵读篇目，归属可由主会话裁定）'
}];
write('xj2-poems-2.json', f2);
console.log('换篇完成：xj2_dff→xj2_ljyz（临江仙·滚滚长江东逝水）、xj2_spyls→xj2_ht（海棠）');
