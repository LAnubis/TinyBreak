/* 一次性：为 v1.37 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.37',
  target_commitish: 'master',
  name: 'v1.37 正式版（全局 UI 改版 + App Logo + 学好数学无尽三件套）',
  body: [
    '## 碎片小盒 TinyBreak v1.37',
    '',
    '- **全局 UI 改版「纸艺文具铺」**：方格纸底纹 + 白卡描边剪贴投影 + 圆角胶囊按钮，首页/成就/皮肤商店/设置 + 弹层导航全套换新；主题皮肤 9→12 款（新默认纸艺文具铺、糖果玩具盒免费、极光玻璃 25 币），换肤零闪屏（同步镜像防闪烁）',
    '- **App 全局 Logo「百宝小盒」**：打开的糖果小盒弹出数字块/棋子/方块——启动图标（全密度）、应用内品牌位、favicon、README 全部换新',
    '- **学好数学升级为四入口**：限时闯关 / 混合无尽 / 题型无尽训练 / 题型训练，按序排布；新增**无尽三件套**——每题型无尽 + 配对无尽练习 + 混合无尽（二十类随机轮换），3 命制、难度随题数递进、纪录最长连对/最多题数',
    '- 成就 +2 枚（累计 82 枚）；修复刷新时主题黑白闪屏（含切主题后立刻刷新的落库竞态）',
    '- 质量：verify 自检 22 项全绿；学好数学全面测试 20 项深度用例全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.37-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.37-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.37-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
