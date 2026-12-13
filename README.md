# 🎮 碎片小盒 TinyBreak

<p align="center"><img src="design/icons/export/master-1024.png" width="120" alt="碎片小盒 logo"></p>

> 一个**完全离线**的小游戏合集 App —— 12 款精品小游戏，零广告、零内购、零外部请求，装上就能玩。
>
> Android ，进度本地持久化，卸载重装才清档。

## v1.53 更新

- 修复启动时「先闪现首页、再进开屏」的跳变：首页首帧即隐藏，直到开屏接管画面后才显示。
- 成就页新增「一键领取」，一次领取当前可见的全部待领奖励；未成年人保护模式隐藏的游戏成就不会被批量领取。

## v1.52 更新

- 移除开屏「跳过」按钮，动画自然播放至大厅；若查到新版，仍在开屏结束后提示。

## v1.51 更新

- 每次启动播放开屏，默认「星盒苏醒」，可在设置选择样式；跳过按钮改为无底色小字。
- 启动时并行检查更新，新版提示在开屏结束后出现。下载成功后，App 在前台时尝试打开系统安装页，后台下载完成则等返回 App；仍需在系统页确认安装。
- 加入通关结算、诗卡翻面与换肤动效，统一 12 款游戏的返回键；修复金币流水重开后不显示的问题。
- 设置新增「关于我们」，两个数据上报开关移到「隐私说明」。服务端源码新增公开下载首页，新上报仅记录 IPv4。

## v1.48 更新

- 底部「排行」整合本机游戏统计和纪念币统计：按局数或时长查看游戏排行，按收入或支出查看账本；换肤从「设置 → 主题皮肤」进入。
- 周末花房为新安装的默认免费主题，原有五款继续免费；付费皮肤可试用 60 秒，按钮内倒计时，到期自动恢复。
- 学好语文的诗词、文言文选择题会打乱选项顺序，每日一诗和飞花令也适用。
- Android 解锁或回到前台时主动重绘游戏画面，不重新加载对局；锁屏恢复仍待真机验证。

## v1.47 更新

- 单词秘境改为「极光词语列车」：沿北境铁路闯关，答对单词后列车前进，信号灯随进度点亮；保留四档词库、关卡进度、错词本与装备。
- 新增晶格终端、轨道实验室、雨后青瓷、周末花房四款主题，均可免费试用。

## v1.46 更新

- 首页静音，电子木鱼保留动画和功德统计；统一「推荐」角标样式。
- 首页入口更名为「学好语文」和「道法修行」。
- 清泉分流再次进入未完成的关卡时，可选择保留棋盘继续，或重新开始当前关。

## 🕹 游戏清单（12 款）

| 游戏 | 玩法 |
|---|---|
| 🔢 **2048** | 经典合成 · 12 关闯关 · 娱乐技能制 |
| 🍉 **合成大西瓜** | 物理堆叠两两合成 · 9 模式 · 果园图鉴 · 水果皮肤 |
| 📜 **学好语文** | 诗词 / 文言文双卷：诗词五模式 × 50 关 × 20 题 · 8 种题型 · 挖字回忆飞花令 · 606 篇卡片图鉴 |
| 🍶 **清泉分流** | 倒水排序 · 200 关 + 无尽工坊 · 可解保证 |
| ⚫ **五子棋** | 三档 AI · 同机双人 · 技能对战 · 10 残局 |
| ✈️ **蓝天大战** | 竖版弹幕 · 无尽 + 20 关闯关 · 9 皮肤 · 道具系统 |
| 🧩 **数独 9×9** | 四档难度 · 题库唯一解 |
| 🔀 **数字华容道** | 3×3/4×4/5×5 · 步数与用时双纪录 |
| 🎓 **学好数学** | 限时闯关（黑数配对消蓝色目标 · 跨关时间池 · 无尽冲关）+ 二十类题型训练（v1 基础十类 + v2 进阶十类） |
| 📖 **道法修行** | 七上道法 1–10 课全文背诵 · 挖空递进 5 级（熟读→挖空→默写）· 排序 / 快答 / 名句配对 · 每课 Boss 抽考 · 错题本 1-2-7 天间隔复习 |
| 🔤 **单词秘境** | 四档词库（小学/初中/高中/混合）· 30 站极光列车 · **9198 词** · 错词本 / 称号 / 单词卡收集 |
| 🧱 **俄罗斯方块** | 经典无尽 / 马拉松 15 级通关 / 限时挑战 2 分钟 · 消行金币 |

## 🖼 界面预览

### v1.51 实拍

| 星盒苏醒 | 隐私说明 | 关于我们 |
|---|---|---|
| <img src="docs/screenshots/v1.51/intro-space-startup.png" width="260" alt="默认星空开屏"> | <img src="docs/screenshots/v1.51/privacy-settings.png" width="260" alt="隐私说明中的上报开关"> | <img src="docs/screenshots/v1.51/settings-about.png" width="260" alt="关于我们和项目链接"> |

### v1.48 实拍

| 排行 · 游戏统计 | 排行 · 纪念币统计 | 设置 · 主题皮肤入口 |
|---|---|---|
| <img src="docs/screenshots/v1.48/ranking-games.png" width="260" alt="本机游戏排行，可按局数或时长排序"> | <img src="docs/screenshots/v1.48/ranking-coins.png" width="260" alt="纪念币统计：余额、收入和支出"> | <img src="docs/screenshots/v1.48/settings.png" width="260" alt="设置中的主题皮肤入口"> |

[查看皮肤试用倒计时实拍](docs/screenshots/v1.48/skin-trial-countdown.png)

### v1.47 实拍

| 单词秘境 · 铁路地图 | 单词秘境 · 隧道答题 |
|---|---|
| <img src="docs/screenshots/v1.47/word-train-map.png" width="280" alt="极光词语列车地图"> | <img src="docs/screenshots/v1.47/word-train-in-run.png" width="280" alt="极光词语列车答题"> |

| 晶格终端 | 轨道实验室 | 雨后青瓷 | 周末花房 |
|---|---|---|---|
| <img src="docs/screenshots/v1.47/skin-tech.png" width="195" alt="晶格终端"> | <img src="docs/screenshots/v1.47/skin-orbit.png" width="195" alt="轨道实验室"> | <img src="docs/screenshots/v1.47/skin-ceramic.png" width="195" alt="雨后青瓷"> | <img src="docs/screenshots/v1.47/skin-garden.png" width="195" alt="周末花房"> |

### 其他界面实拍

| 新版首页 | 清泉分流 · 继续或重开 | 电子木鱼 |
|---|---|---|
| <img src="docs/screenshots/v1.46/home.png" width="280" alt="新版首页：全部、学习、游戏分类"> | <img src="docs/screenshots/v1.46/wsort-continue.png" width="280" alt="清泉分流：继续第 3 关、重新开始或取消"> | <img src="docs/screenshots/v1.46/muyu.png" width="280" alt="电子木鱼弹窗"> |

| 2048 | 合成大西瓜 | 学好语文 · 诗词答题 |
|---|---|---|
| <img src="docs/screenshots/v1.46/2048.png" width="280" alt="2048 对局"> | <img src="docs/screenshots/v1.46/suika.png" width="280" alt="合成大西瓜对局"> | <img src="docs/screenshots/v1.46/chinese-quiz.png" width="280" alt="学好语文诗词答题"> |

| 清泉分流 · 对局 | 五子棋 | 蓝天大战 |
|---|---|---|
| <img src="build/selftest/shots/31-wsort-pour-anim.png" width="280" alt="清泉分流倒水"> | <img src="docs/screenshots/v1.46/gomoku.png" width="280" alt="五子棋对局"> | <img src="docs/screenshots/v1.46/airfight.png" width="280" alt="蓝天大战对局"> |

| 数独 9×9 | 数字华容道 | 学好数学 |
|---|---|---|
| <img src="build/selftest/shots/readme-sudoku.png" width="280"> | <img src="build/selftest/shots/readme-huarong.png" width="280"> | <img src="build/selftest/shots/math-game.png" width="280"> |

| 俄罗斯方块 | 学好数学 · 题型训练 |
|---|---|
| <img src="build/selftest/shots/readme-tetris.png" width="280"> | <img src="build/selftest/shots/math-types.png" width="280"> |

| 未成年人保护模式 | 成就殿堂 | 学好数学 · 题型宫格 |
|---|---|---|
| <img src="build/selftest/shots/guardian-manage.png" width="280"> | <img src="build/selftest/shots/ui2-ach.png" width="280"> | <img src="build/selftest/shots/mathtypes-bottom.png" width="280"> |

| 主题 · 墨竹书简 | 主题 · 落日熔金 | 主题 · 敦煌沙金 |
|---|---|---|
| <img src="build/selftest/shots/skin-l-bamboo.png" width="280"> | <img src="build/selftest/shots/skin-m-sunset.png" width="280"> | <img src="build/selftest/shots/skin-n-dunhuang.png" width="280"> |

## ✨ 特色系统

- **离线优先**：离线可玩；联网仅用于**可关闭**的更新检查与设备诊断（关闭即真·零外部请求，自检硬断言）
- **自建更新服务**（2026-12-10）：App 静默上报设备信息（每次打开一条流水）+ 检测新版弹窗；**点「立即更新」应用内后台下载（进度实时、关弹窗继续）→ 下载完成自动弹安装**；服务端管理台传 APK 发版（分片上传·进度条·可改可删）、设备台账与上报时间线；服务端地址可改（官方 / 自建）；「暂不」同版本每天最多提醒一次
- **电子木鱼**（2026-12-09）：首页敲木鱼组件（敲棒摆动/鱼身轻摆/功德+1 飘字三重动画）；点开弹窗自动敲击（每 3 秒 +1）+ 点鱼手动 +1；**离线功德**——关掉软件期间木鱼替你敲，每次打开按离线时长随机结算（3~8/小时，30 分钟起算、12 小时封顶）居中礼卡弹出；今日/总功德统计，纯娱乐与金币独立
- **游戏自带画布**（2026-12-09）：清泉分流「深潭清泉」、2048「深空棋盘」、数独「墨蓝书房」——游戏画面底色归游戏自己管，浅色主题下数字块/瓶子不再隐身，切换皮肤对局画面恒定
- **金币经济**：签到 / 里程碑 / 首通 / 每日挑战 / 连携奖励；提示、复活、皮肤兑换
- **皮肤与收藏**：APP 主题 **19 款**（含晶格终端/轨道实验室/雨后青瓷/周末花房）/ 水果套系 / 飞机皮肤 + 诗卡 / 文言卡片 / 单词卡图鉴，统一收藏馆
- **成长体系**：成就（手动领取）、玩家等级、每日任务、周报战报卡片
- **单词秘境**：**9198 词**四档词库（详解词条含音标/用法/例句）；每站 20 题 · 基础 5 次容错 · 4 题型（词义/补全/拼写/快问快答）；错词本强制重现、掌握度间隔回炉、发车前预习；学习记录 + 七级称号阶梯（见习学员→单词大师）+ 单词卡收集（主题插画卡面）+ 装备图鉴；第 10／20／30 站重点路段
- **未成年人保护模式**：数字密码（两遍校验）→ 12 款游戏逐个开关（保存生效）→ 关闭的游戏全 App 零信息（首页/成就/皮肤/统计/周报/每日挑战）；退出需密码、关闭即清密
- **学好数学**（2026-12-09 新游）：菜单四入口——① 限时闯关：2M 个黑数两两配对、四则运算消蓝色目标，跨关时间池 +30s、无尽冲关（GROUNDED 生成器保证每关必可解，撤销免费 / 提示 3 币 / 重排 5 币，除法只算整除）；② 混合无尽：二十类随机轮换、3 命制冲最长连对；③ 题型无尽训练：任选一类无尽刷题，3 命扣命跳题、难度随题数递进；④ 题型训练：**二十类**数学思维题型每组 10 题由易到难、即时讲解——v1 基础十类（配对消除 / 等值归组 / 序列排序 / 图形割补 / 约束填空 / 天平平衡 / 消去排除 / 异构连线 / 图形变换 / 规则归纳）+ v2 进阶十类（时限调度 / 路径追踪 / 约束格 / 区间估计 / 反例构造 / 分类归属 / 结构补全 / 方案择优 / 不变量识别 / 证明链）
- **文言诗词大冒险**：诗词 / 文言文两大分类严格独立——诗词 468 首课标诗词（五模式 × 50 关）、文言 138 篇课内文言（小学到高三，四大轨道）；8 种题型（接句 / 补字 / 识人 / 释义 / 古今异义判断 / 乱序还原 / 译文选句 / 内容辨析）；飞花令 BOSS 为「挖字回忆」模式
- **道法背诵闯关**（2026-12-10 新游）：国风水墨主题，统编《道德与法治》七上 1–10 课（3 单元 / 20 框 / 46 道主问题 / 22 组名句）全文背诵——核心「挖空递进 5 级」（熟读 → 挖 30% → 挖 60% → 骨架回忆 → 默写自评），答对逐级推进、集齐碎片入「知识盒」；辅以排序合成（数字桩条目归位）、快问快答（限时四选一连击）、名句配对（22 组名句 ↔ 考点连线）、每课 Boss 抽考（挖空/排序/快答混合 3 题、按星发币）；错题本 + **1-2-7 天间隔复习**（答错 1 天后重现、复习答对拉长间隔）；数据驱动——后续内容只需补清单 md 跑 `scripts/import-daofa-md.mjs` 即自动出新单元
- **内容质量**：606 篇 / 7417 题**双源核对**入库，构建期校验器红线拦截（异文不进选项、跨关零重复等）；全量原文见 [docs/全量诗词.md](docs/全量诗词.md)，年级版本名目见 [docs/诗词目录-年级版本.md](docs/诗词目录-年级版本.md)

## 🛠 技术栈

- **前端**：纯 HTML / CSS / JS（无框架、无构建步骤）
- **壳**：Capacitor 9（Android），包名 `com.tinybreak.games`
- **存储**：IndexedDB（TBStorage 统一封装）
- **内容管线**：`data/` 源数据 → `scripts/check-poems.mjs` 构建期校验 → `scripts/build-poem-data.mjs` 生成诗词数据包；`scripts/build-word-data.mjs` 生成词库数据包（详解版 + 词表版双源合并去重）；道法知识清单 `data/daofa-src/*.md` → `scripts/import-daofa-md.mjs` 解析入库 → `scripts/build-daofa-data.mjs` 生成道法数据包

## ☁️ 自建更新服务（App 内更新 + 管理台）

App 支持**完全自控的更新分发**：服务端跑在自己的机器上（腾讯云 / 家里台式机均可），管理台发 APK，所有已装 App 下次打开自动收到更新提醒。

| 项 | 说明 |
|---|---|
| **管理台** | `https://<你的服务域名>[:端口]/admin`（密码登录；发版/编辑/删除、设备台账、上报时间线、改密码） |
| **发版** | 拖入 APK + 填版本号/更新日志 → 分片上传（进度条·断线重试）→ 发布即生效 |
| ⚠️ **versionCode** | 更新判断**只认整数 versionCode**：`v1.41 = 16`（不是 141！），必须与 APK 真实版本一致 |
| **App 端** | 静默上报设备信息（每次打开一条）；弹窗「立即更新」应用内后台下载 → 自动弹安装；「暂不」每天最多提醒一次；设置可关（关 = 零网络请求）、可改服务端地址 |
| **服务端** | Node.js + SQLite（零原生依赖）；`server/` 目录；家庭部署包（含开机自启/密码重置/迁移数据）见 `server/deploy/win/README-家庭部署.md` |
| **隐私** | 更新检查随请求上报基本设备信息；服务端新版仅保存 IPv4。应用列表采集默认关闭（保留已有选择），与游戏数据上报分别在「设置 → 隐私说明」控制。 |
| **公开下载** | 部署包含 `public/download.html` 的新版服务端后，根地址展示最新版 APK；`/admin/` 仍是管理后台。 |

## 🚀 本地开发

```powershell
# 本地预览（浏览器打开 http://127.0.0.1:8080/index.html）
node scripts/serve.mjs --port=8080

# 全量自检（27 项，必须全绿）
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
- 英语词库：详解词条由用户提供、词表扩充整理自 qwerty-learner 开源词库（主流教材与考纲词表合并去重），授权可用
- 代码部分未指定开源许可证，如需授权请先联系作者

---

*碎片小盒 —— 三分钟一局，随时随地。*
