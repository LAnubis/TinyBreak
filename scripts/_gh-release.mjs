/* 一次性：为 v1.40 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.40',
  target_commitish: 'master',
  name: 'v1.40 正式版（自建更新服务 + 敲木鱼静音）',
  body: [
    '## 碎片小盒 TinyBreak v1.40',
    '',
    '- **自建更新服务**：App 启动后静默上报设备信息（每次打开一条记录）；有新版弹窗提醒「立即更新 / 暂不」（暂不=同版本每天最多提醒一次）；设置新增「更新与诊断」——更新检查开关（关闭即零网络请求）/ 立即检查 / 服务端地址可改（官方或自建）/ 上报内容说明',
    '- **敲木鱼静音**：关闭 WebView 系统按键音，点击木鱼/按钮不再有系统触摸音（游戏内音效不受影响）',
    '- 管理台 https://cloud.fableshub.com/admin（传 APK 发版 / 设备台账 / 上报时间线 / 修改密码）',
    '- 自检 24 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.40-release.apk` 直接安装（Android 8.0+）。从本版起支持应用内更新提醒。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.40-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.40-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
