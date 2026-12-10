# 碎片小盒 更新服务 · 家庭部署（Windows + DDNS）

> 目标：服务跑在家里台式机（端口 8433），路由器外网 9444 → 8433，
> `cloud.fableshub.com`（DDNS）指回家宽 IP。App 服务端地址填 `https://cloud.fableshub.com:9444`。

## 一、准备（一次性）

1. **装 Node.js LTS**（20 或 24 都行）：<https://nodejs.org/> 下载 Windows 安装包，一路下一步
2. **证书**：把两个文件放进本目录 `certs\`，并改名——
   - `cloud.fableshub.com_bundle.crt` → `certs\cert.pem`
   - `cloud.fableshub.com.key` → `certs\key.pem`
   （Node 检测到 `certs\` 有证书就自动走 HTTPS；没有就走纯 HTTP）
3. **配置**：复制 `config.env.example` 为 `config.env`，把管理密码改掉
4. **防火墙**：Windows 防火墙放行 **8433** 入站（或运行：
   `netsh advfirewall firewall add rule name=TinyBreakUpdate dir=in action=allow protocol=TCP localport=8433`）

## 二、首次启动

```
双击 start.bat
```

看到 `TinyBreak 更新服务已启动 :8433（HTTPS · 管理后台 /admin）` 即成功。
（首次会自动 npm install，几十秒）

**验证**：
- 局域网：<https://电脑IP:8433/admin> 能开管理台 = 本机 OK
- 外网（手机走流量）：<https://cloud.fableshub.com:9444/admin> 能开 = 全链路 OK

## 三、开机自启

右键 `install-autostart.bat` → **以管理员身份运行**（登录时自动启动）。
不想要了：`uninstall-autostart.bat`。

## 四、数据迁移（从腾讯云搬回历史数据）

`data\` 目录已包含迁移好的数据库与安装包（设备台账/上报流水/发布记录全保留）。
若要重新迁移：把腾讯云 `/opt/tinybreak-update/data/` 整个下载覆盖本机 `data\` 即可。

## 五、日常发版

浏览器开 <https://cloud.fableshub.com:9444/admin> → 填版本号/更新日志 → 拖入 APK → 发布。
（分片上传 + 进度条 + 断线重试；版本可编辑/删除）

## 六、注意事项

| 项 | 说明 |
|---|---|
| **证书有效期** | 腾讯免费证书约 3 个月一换——到期前重新申请，替换 `certs\` 两个文件并重启 `start.bat`；想一劳永逸可换 Let's Encrypt（win-acme 自动续期，需要时说一声我配） |
| **DDNS** | 路由器里的 DDNS 要保持登录；重拨号换 IP 后 DNS 几分钟内跟上 |
| **带宽** | 家宽上行是所有用户下载更新包的总闸；用户多了再上 CDN |
| **断电断网** | 服务不可用期间 App 照常离线玩，只是收不到更新提醒（设计如此） |
| **安全** | 管理密码别用弱口令；`config.env` 和 `certs\` 不要外传 |
