@echo off
rem === Reset admin password to the value in config.env ===
cd /d "%~dp0"
node reset-password.mjs
pause
