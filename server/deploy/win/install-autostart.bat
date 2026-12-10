@echo off
rem ═══ 注册开机自启（登录时启动，Task Scheduler） ═══
schtasks /create /tn "TinyBreakUpdate" /tr "cmd /c \"cd /d %~dp0 && start.bat\"" /sc onlogon /rl highest /f
if %errorlevel%==0 (echo [OK] 已注册开机自启（任务名 TinyBreakUpdate）。) else (echo [X] 注册失败，请右键“以管理员身份运行”。)
pause
