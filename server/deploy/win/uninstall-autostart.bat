@echo off
rem ═══ 移除开机自启 + 停止服务 ═══
schtasks /delete /tn "TinyBreakUpdate" /f
taskkill /f /im node.exe >nul 2>&1
echo [OK] 已移除自启并停止 node 进程。
pause
