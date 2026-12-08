/* xb-batch 校验器（本会话新建，仅读 data/drafts/xb-*.json，不改任何现有文件）
 * 用法：node data/drafts/xb-check.mjs
 * 逐文件跑 scripts/check-poems.mjs 的 checkPack（文件内自洽），再做跨文件题干查重。 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPack } from '../../scripts/check-poems.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(DIR).filter((f) => /^xb-poems-.*\.json$/.test(f)).sort();
let totalPoems = 0, totalQ = 0, bad = 0;
const stems = new Map();      // 题型+题干 → 文件
const ids = new Set();
for (const f of files) {
  const pack = JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
  const { errors, warnings, stats } = checkPack(pack);
  totalPoems += pack.poems.length;
  totalQ += pack.questions.length;
  const localErr = [...errors];
  for (const q of pack.questions) {
    if (ids.has(q.id)) localErr.push(`题 id 全局重复：${q.id}`);
    ids.add(q.id);
    if (q.type === 'order') continue;   // 排序题按「诗+题型+题干(items)」判重，题干为规范固定文案
    const key = `${q.type}|${String(q.prompt || '').replace(/\s/g, '')}`;
    if (stems.has(key) && stems.get(key) !== f) localErr.push(`题干跨文件重复：${key}（${stems.get(key)} 与 ${f}）`);
    stems.set(key, f);
  }
  console.log(`${f}: 诗 ${pack.poems.length} / 题 ${pack.questions.length} / 错误 ${localErr.length} / 警告 ${warnings.length}`);
  for (const e of localErr.slice(0, 20)) console.log('   [错误]', e);
  if (localErr.length) bad++;
}
console.log(`---- 合计 诗 ${totalPoems} 首 / 题 ${totalQ} 道 / 文件 ${files.length} / 出错文件 ${bad} ----`);
process.exit(bad ? 1 : 0);
