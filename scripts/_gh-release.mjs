/* 一次性：为 v1.33 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.33',
  target_commitish: 'master',
  name: 'v1.33 正式版（TapTap 测试版）',
  body: [
    '## 碎片小盒 TinyBreak v1.33',
    '',
    '- **文言诗词大冒险**：诗词 / 文言文双卷上线（诗词五模式 × 50 关 + 文言四轨道，8 种题型，挖字回忆飞花令，606 篇 / 7402 题）',
    '- 入口分类选择层：诗词 / 文言文两大分类严格独立',
    '- UI 全面换装：卷轴水墨风（题字横幅 / 竖排红签 / 竹简插画）',
    '- 修复华容道 / 清泉分流 / 数独 / 五子棋结算用时为 0 的问题',
    '- 首页卡片改版 + 「推荐」标；题目上下居中',
    '',
    '**安装**：下载 `TinyBreak-v1.33-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.33-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.33-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
