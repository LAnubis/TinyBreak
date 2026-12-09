/* 一次性：为 v1.36 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.36',
  target_commitish: 'master',
  name: 'v1.36 正式版（新游《学好数学》+ 首页排序改版）',
  body: [
    '## 碎片小盒 TinyBreak v1.36',
    '',
    '- **新游戏《学好数学》**（数学分类）：双模式——① 限时闯关：黑数两两配对、四则运算消蓝色目标，跨关时间池 +30s、无尽冲关（生成器保证每关必可解，撤销免费 / 提示 3 金币 / 重排 5 金币，除法只算整除）；② 题型训练：二十类数学思维题型（配对消除/等值归组/序列排序/图形割补/约束填空/天平平衡/消去排除/异构连线/图形变换/规则归纳 + 时限调度/路径追踪/约束格/区间估计/反例构造/分类归属/结构补全/方案择优/不变量识别/证明链），每组 10 题由易到难、即时讲解、按题型记最佳分；晨光课桌主题',
    '- **首页排序改版**：文言诗词大冒险 / 学好数学 / 单词秘境（推荐）→ 2048 → 合成大西瓜（最热）→ 其余六款',
    '- 成就 +7 枚（累计 80 枚）；未成年人保护模式覆盖全部 11 款游戏',
    '- 质量：全面测试 20 项深度用例全绿（引擎 300 关全可解 / 二十类 600 题判定正反例 / 状态机边界 / UI 真实点击 / 刷新恢复 / 性能），自检 verify 22 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.36-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.36-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.36-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
