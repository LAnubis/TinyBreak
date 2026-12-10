/* 一次性：发布「更新服务 v1」Release（非 App 版本），资产为脱敏 Windows 部署包 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'update-service-v1',
  target_commitish: 'master',
  name: '更新服务 v1 · 自建更新分发（Windows 部署包）',
  body: [
    '## 碎片小盒 · 自建更新服务 v1',
    '',
    'App 内更新的自托管服务端：管理台发 APK → 所有已装 App 自动收到更新提醒 → 应用内后台下载自动安装。',
    '',
    '**功能**：管理台（发版/编辑/删除版本、设备台账、每次打开上报时间线、改密码）· 分片上传（进度条/断线重试）· 安装包 SHA256 校验 · 90 天流水自动清理 · API CORS（真机可用）',
    '',
    '**部署**：Windows 双击即用（Node 自动 HTTPS，无需 IIS/nginx）——完整步骤见包内 `README-家庭部署.md`；也可跑在云服务器（Nginx 反代，`server/deploy/` 有配置样例）。',
    '',
    '**⚠️ 安全说明**：本资产**不含**证书与运行数据——请自行申请域名证书放入 `certs\\`（改名 cert.pem / key.pem），密码写入 `config.env`（复制 config.env.example）。**versionCode 提醒：v1.41 的真实 code 是 16，不是 141**——填错会导致已装用户被反复要求更新。',
    '',
    '**依赖**：Node.js 20+（nodejs.org 安装包一路下一步）。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const zip = fs.readFileSync('dist/TinyBreak-UpdateService-win.zip');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-UpdateService-win.zip`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/zip' }, body: zip })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
