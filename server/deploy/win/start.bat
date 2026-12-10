@echo off
rem ═══ 碎片小盒 更新服务 · Windows 启动脚本 ═══
rem 端口/密码等配置写在同目录 config.env（参考 config.env.example）
cd /d "%~dp0"
set PORT=8433
if exist config.env (
  for /f "usebackq tokens=1,* delims==" %%a in ("config.env") do (
    setlocal enabledelayedexpansion
    set "%%a=%%b"
    endlocal & set "%%a=%%b"
  )
)
if not exist node_modules call npm install --omit=dev --no-fund --no-audit
node server.js
pause
