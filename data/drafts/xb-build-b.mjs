/* xb-b 装配脚本（本会话新建）：把 _xb-src/bq-N.json 里的新增题，配上从现有草稿逐字照抄的
 * 诗体记录，生成 data/drafts/xb-poems-13.json ~ xb-poems-22.json（B 部分，每文件 ≤15 首）。
 * 诗体照抄保证「作者+首句」与现有完全一致，供 scripts/build-poem-data.mjs 合并器匹配去重。
 * 用法：node data/drafts/xb-build-b.mjs   （只读现有文件，只写 xb-poems-1[3-9]|2[0-2].json） */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '..', '..');

/* 现有小学 76 首的来源文件（只读） */
const SRC_FILES = [
  path.join(DIR, 'poems-primary-1.json'),
  path.join(DIR, 'poems-primary-2.json'),
  path.join(DIR, 'poems-primary-3.json'),
  path.join(DIR, 'poems-primary-4.json'),
  path.join(DIR, 'poems-primary-5.json'),
  path.join(ROOT, 'data', 'poem-pack.json'),
];
const byId = new Map();
for (const f of SRC_FILES) {
  const d = JSON.parse(readFileSync(f, 'utf8'));
  for (const p of d.poems || []) if (!byId.has(p.id)) byId.set(p.id, p);
}

/* B 部分分组（与出题时的同文件干扰项池一致） */
const GROUPS = [
  ['p_jiangnan', 'p_changgexing', 'p_chilege', 'p_yonge', 'p_feng1', 'p_yongliu', 'p_huixiangoushu', 'p_liangzhouci1'],
  ['p_dengguanque', 'p_chunxiao', 'p_liangzhouci2', 'p_chusai', 'p_furonglou', 'p_luchai', 'p_songyuaner', 'p_jiuyuejiuri'],
  ['p_jingyesi', 'p_gulangyuexing', 'p_wanglushanpu', 'p_zengwanglun', 'p_huanghelou', 'p_baidicheng', 'p_wangtianmenshan', 'p_biedongda'],
  ['p_jueshi1', 'p_chunyexiyu', 'p_jueshi2', 'p_jiangpan', 'p_fengqiao', 'p_chuzhouxijian', 'p_yugezi', 'p_saixiaqu'],
  ['p_youziyin', 'p_zaochun', 'p_wangdongting', 'p_langtaosha', 'p_fudecaoyuan', 'p_chishang', 'p_yijiangnan', 'p_xiaoerchuidiao'],
  ['p_minnong1', 'p_minnong2', 'p_jiangxue', 'p_xunyinzh', 'p_shanxing', 'p_qingming', 'p_jiangnanchun', 'p_feng2'],
  ['p_jiangshang', 'p_yuanri', 'p_bochuanguazhou', 'p_shuhuyin', 'p_wanghulou', 'p_yinhu', 'p_huichong', 'p_tixilinbi'],
  ['p_xiari', 'p_sanqudaozhong', 'p_shier', 'p_qiuyejiangxiao', 'p_sishitianyuan1', 'p_sishitianyuan2', 'p_xiaochi', 'p_xiaochujingci'],
  ['p_chunri', 'p_guanshuyougan', 'p_tilinandi', 'p_youyuan', 'p_xiangcunsiyue', 'p_momei', 'p_shihuiyin', 'p_zhushi'],
  ['p_suojian', 'p_cunju', 'p_jihaizashi', 'yeshusansi'],
];

GROUPS.forEach((ids, gi) => {
  for (const id of ids) if (!byId.has(id)) { console.error(`缺少诗体记录：${id}`); process.exit(1); }
  const bqPath = path.join(DIR, '_xb-src', `bq-${gi + 1}.json`);
  const bq = JSON.parse(readFileSync(bqPath, 'utf8'));
  const out = {
    stage: '小学',
    note: `小学阶段古诗词 B 批补题 · 第 ${gi + 1}/10 文件（现有 ${ids.length} 首 × 新增 5 题）。诗体逐字照抄现有草稿（作者+首句一致，供合并器匹配）；新增题型 judge×2 / order×1 / trans×1 / scene×1，id 前缀 xb_。`,
    poems: ids.map((id) => byId.get(id)),
    questions: bq.questions,
    skipped: [],
  };
  const outPath = path.join(DIR, `xb-poems-${13 + gi}.json`);
  writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8');
  console.log(`${path.basename(outPath)}: 诗 ${ids.length} / 题 ${bq.questions.length}`);
});
