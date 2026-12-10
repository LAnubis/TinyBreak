@echo off
rem === TinyBreak Update Service - Windows launcher ===
cd /d "%~dp0"
set PORT=8433
if exist config.env for /f "usebackq eol=# tokens=1,* delims==" %%a in ("config.env") do set "%%a=%%b"
if not exist node_modules call npm install --omit=dev --no-fund --no-audit
node server.js
pause
