/* 一次性：为 v1.35 创建 GitHub Release 并上传 APK。token 走环境变量 GH_TOKEN。 */
const TOKEN = process.env.GH_TOKEN;
if (!TOKEN) { console.error('缺 GH_TOKEN'); process.exit(1); }
const H = { Authorization: `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`, 'User-Agent': 'TinyBreak-Build', Accept: 'application/vnd.github+json' };
const body = {
  tag_name: 'v1.35',
  target_commitish: 'master',
  name: 'v1.35 正式版（单词秘境 + 未成年人保护模式）',
  body: [
    '## 碎片小盒 TinyBreak v1.35',
    '',
    '- **新游戏《单词秘境》**（英语分类首款）：9198 词四档词库（小学/初中/高中/混合，详解词条含音标/用法/例句）；每层 20 题 · 5 次答错判负 · 4 题型；错词本强制重现、掌握度间隔回炉、预习密室先学后测；竖版战斗 + 三 BOSS（龙骷领主/熔岩巨像/巫妖龙王）；学习记录 + 七级称号阶梯；单词卡收集（22 张主题插画卡面）+ 装备图鉴',
    '- **首页分类改版**：语文 / 数学 / 英语 / 游戏 四分类',
    '- **未成年人保护模式**：数字密码（两遍校验）→ 10 款游戏逐个开关（保存生效）→ 关闭的游戏全 App 零信息；退出需密码、关闭即清密',
    '- **俄罗斯方块新增模式**：马拉松（15 级通关）+ 限时挑战（2 分钟冲分），各带独立纪录',
    '- QA 整改：诗卡筛选条修复、题库 7402→7417、弹窗居中化、地图/装备 UI 重做',
    '- 调整：连连看下架、瓶身皮肤移除',
    '',
    '**安装**：下载 `TinyBreak-v1.35-release.apk` 直接安装（Android 8.0+）。完全离线、零广告、零内购。',
  ].join('\n'),
};
const rel = await (await fetch('https://api.github.com/repos/LAnubis/TinyBreak/releases', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
if (!rel.id) { console.error('release 失败', JSON.stringify(rel).slice(0, 300)); process.exit(1); }
console.log('release:', rel.id, rel.html_url);
const fs = await import('node:fs');
const apk = fs.readFileSync('dist/TinyBreak-v1.35-release.apk');
const up = await (await fetch(`https://uploads.github.com/repos/LAnubis/TinyBreak/releases/${rel.id}/assets?name=TinyBreak-v1.35-release.apk`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/vnd.android.package-archive' }, body: apk })).json();
console.log('asset:', up.name, up.size, up.state, up.browser_download_url);
