/* 一次性：为 v1.43 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.43',
  target_commitish: 'master',
  name: 'v1.43 正式版（更新体验优化）',
  body: [
    '## 碎片小盒 TinyBreak v1.43',
    '',
    '- **应用列表采集默认开启**（可随时在设置关闭，关闭后上报零应用信息）；首次启动弹告知页说明用途',
    '- **更新受阻不再擅自跳浏览器**：应用内更新被阻止/失败时弹询问页「是否改用浏览器下载更新？」，由你决定',
    '- 自检 24 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.43-release.apk` 覆盖安装。',
    '',
    '⚠️ 自建服务管理者：本版真实 **versionCode = 18**，后台发布时务必一致。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.43-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.43-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
