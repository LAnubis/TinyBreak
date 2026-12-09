/* 一次性：为 v1.38 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.38',
  target_commitish: 'master',
  name: 'v1.38 正式版（电子木鱼 + 离线功德）',
  body: [
    '## 碎片小盒 TinyBreak v1.38',
    '',
    '- **新功能「电子木鱼」**：首页敲木鱼组件（敲棒摆动 / 鱼身轻摆 / 功德+1 飘字三重循环动画），点击弹出自动敲击弹窗（每 3 秒自动 +1），点木鱼手动 +1；今日功德 / 总功德统计，纯娱乐与金币独立',
    '- **离线功德**：关掉软件期间木鱼替你敲——每次打开应用按上次关闭时间随机结算（3~8/小时 × 离线小时数，30 分钟起算、12 小时封顶 96），居中礼卡弹出「离线功德 +N」',
    '- 修复：弹窗缺字方块（emoji 兼容）；学好数学两个选题页无法滑动（二十类题型现全部可达）；刷新时主题黑白闪屏',
    '- README 界面预览更新为新主题实机图；自检 23 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.38-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.38-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.38-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
