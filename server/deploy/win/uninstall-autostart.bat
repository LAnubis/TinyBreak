@echo off
rem === Remove autostart and stop ONLY this service (not other node apps) ===
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\TinyBreakUpdate.vbs" 2>nul
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo [OK] Autostart removed and TinyBreak service stopped.
pause
