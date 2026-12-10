/* 一次性：为 v1.41 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.41',
  target_commitish: 'master',
  name: 'v1.41 正式版（应用内自动更新 · 一键装新版）',
  body: [
    '## 碎片小盒 TinyBreak v1.41',
    '',
    '- **更新流程全自动化**：弹窗点「立即更新」→ 应用内后台下载（进度实时显示、关弹窗/切后台继续、通知栏可见）→ 下载完成**自动弹出安装界面**；首次会提示允许"安装未知应用"，授权一次终身自动',
    '- 更新服务迁家庭部署（DDNS）：默认服务端地址更新，新装用户免配置；设置里仍可改地址',
    '- 修复：首页敲木鱼「今日/总」文字超出边框（改为鱼上字下）；敲木鱼/按钮不再有系统按键音',
    '- 自检 24 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.41-release.apk` 覆盖安装。从本版起更新全自动。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.41-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.41-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
