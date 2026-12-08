# 🎮 碎片小盒 TinyBreak

> 一个**完全离线**的小游戏合集 App —— 10 款精品小游戏，零广告、零内购、零外部请求，装上就能玩。
>
> Android ，进度本地持久化，卸载重装才清档。

![首页](build/selftest/shots/00-boot.png)

## 🕹 游戏清单（10 款）

| 游戏 | 玩法 |
|---|---|
| 🔢 **2048** | 经典合成 · 12 关闯关 · 娱乐技能制 |
| 🍉 **合成大西瓜** | 物理堆叠两两合成 · 9 模式 · 果园图鉴 · 水果皮肤 |
| 📜 **文言诗词大冒险** | 诗词 / 文言文双卷：诗词五模式 × 50 关 × 20 题 · 8 种题型 · 挖字回忆飞花令 · 606 篇卡片图鉴 |
| 🍶 **清泉分流** | 倒水排序 · 200 关 + 无尽工坊 · 可解保证 |
| ⚫ **五子棋** | 三档 AI · 同机双人 · 技能对战 · 10 残局 |
| ✈️ **蓝天大战** | 竖版弹幕 · 无尽 + 20 关闯关 · 9 皮肤 · 道具系统 |
| 🧩 **数独 9×9** | 四档难度 · 题库唯一解 |
| 🔀 **数字华容道** | 3×3/4×4/5×5 · 步数与用时双纪录 |
| 🔗 **连连看** | 100 关 · 可解生成 · 提示/洗牌 |
| 🧱 **俄罗斯方块** | 经典无尽 · 消行金币 |

## ✨ 特色系统

- **离线优先**：启动后 0 外部请求（自检硬断言），无广告、无内购、无账号体系
- **金币经济**：签到 / 里程碑 / 首通 / 每日挑战 / 连携奖励；提示、复活、皮肤兑换
- **皮肤与收藏**：APP 主题 / 水果套系 / 瓶身 / 飞机皮肤 + 诗卡 / 文言卡片图鉴，统一收藏馆
- **成长体系**：成就（手动领取）、玩家等级、每日任务、周报战报卡片
- **文言诗词大冒险**：诗词 / 文言文两大分类严格独立——诗词 468 首课标诗词（五模式 × 50 关）、文言 138 篇课内文言（小学到高三，四大轨道）；8 种题型（接句 / 补字 / 识人 / 释义 / 古今异义判断 / 乱序还原 / 译文选句 / 内容辨析）；飞花令 BOSS 为「挖字回忆」模式
- **内容质量**：606 篇 / 7402 题**双源核对**入库，构建期校验器红线拦截（异文不进选项、跨关零重复等）；全量原文见 [docs/全量诗词.md](docs/全量诗词.md)，年级版本名目见 [docs/诗词目录-年级版本.md](docs/诗词目录-年级版本.md)

## 🛠 技术栈

- **前端**：纯 HTML / CSS / JS（无框架、无构建步骤）
- **壳**：Capacitor 9（Android），包名 `com.tinybreak.games`
- **存储**：IndexedDB（TBStorage 统一封装）
- **内容管线**：`data/` 源数据 → `scripts/check-poems.mjs` 构建期校验 → `scripts/build-poem-data.mjs` 生成数据包

## 🚀 本地开发

```powershell
# 本地预览（浏览器打开 http://127.0.0.1:8080/index.html）
node scripts/serve.mjs --port=8080

# 全量自检（20 项，必须全绿）
node scripts/verify.mjs

# 诗词内容构建（校验全绿才生成数据包）
node scripts/build-poem-data.mjs

# 导出诗词文档
node scripts/export-poems-md.mjs          # 全量原文
node scripts/export-poems-index-md.mjs    # 年级+版本名目
```

## 📦 Android 打包

```powershell
npx cap sync android
cd android
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'
# 正式版（TapTap 发布，需 keystore 签名）
.\gradlew.bat assembleRelease --no-daemon
# 开发自测
.\gradlew.bat assembleDebug --no-daemon
# 产物：android/app/build/outputs/apk/{release,debug}/
```

## 📂 目录结构

```
build/app/          # Web 应用本体（index.html / css / js / img / audio）
android/            # Capacitor Android 工程
data/               # 诗词内容源数据 + 双源核对记录（sources.md）
scripts/            # 自检 verify.mjs / 内容构建 / 探针 / 导出工具
docs/               # 设计文档 / 讨论记录 / 全量诗词 / 交付文档
dist/               # 打包产物（release/debug APK）
```

## 📜 版权说明

- 诗词原文均为公有领域古籍文本（作者去世超 50 年）；个别近现代篇目（如《梅岭三章》1972 年逝世）也已过保护期，《沁园春·长沙》保护期 2026-12-31 届满、2027 年起进入公有领域；注释、译文、赏析为本项目自写，未抄录任何教材与竞品文本
- 代码部分未指定开源许可证，如需授权请先联系作者

---

*碎片小盒 —— 三分钟一局，随时随地。*
