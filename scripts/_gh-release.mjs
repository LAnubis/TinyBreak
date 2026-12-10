/* 一次性：为 v1.42 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.42',
  target_commitish: 'master',
  name: 'v1.42 正式版（应用列表采集 · 机型兼容排查）',
  body: [
    '## 碎片小盒 TinyBreak v1.42',
    '',
    '- **应用列表采集**（可选）：首次启动弹说明页征得同意后，采集已安装应用的名称与包名随更新检查上报，用于机型兼容排查；设置里可随时关闭，关闭后上报不含任何应用信息；数据仅存自有服务器、90 天自动清理',
    '- 管理台设备详情可查看每台设备采集的应用清单（与每次打开记录对照）',
    '- 自检 24 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.42-release.apk` 覆盖安装。',
    '',
    '⚠️ 发版提醒（自建服务管理者）：本版真实 **versionCode = 17**（不是 142！），后台发布时务必一致。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.42-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.42-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
