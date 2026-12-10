/* 一次性：为 v1.39 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.39',
  target_commitish: 'master',
  name: 'v1.39 正式版（新皮肤三款 + 游戏自带画布）',
  body: [
    '## 碎片小盒 TinyBreak v1.39',
    '',
    '- **新主题皮肤三款**：墨竹书简（竹绿米白）/ 落日熔金（深梅夕阳 · 暗色）/ 敦煌沙金（沙金朱砂）——主题皮肤 15 款可选',
    '- **游戏自带画布**：清泉分流「深潭清泉」、2048「深空棋盘」、数独「墨蓝书房」——游戏画面底色归游戏自己管，浅色主题下数字块/瓶子不再隐身，切换皮肤对局画面恒定',
    '- 数字块/瓶身改固定饱和色阶与深描边玻璃，任意底色清晰；圆角统一审计修复（2048 模式说明条）',
    '- README 界面预览更新（新主题实机图）；自检 23 项全绿',
    '',
    '**安装**：下载 `TinyBreak-v1.39-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.39-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.39-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
