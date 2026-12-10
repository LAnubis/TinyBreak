@echo off
rem === Register autostart (Startup folder, no admin needed) ===
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%STARTUP%\TinyBreakUpdate.vbs" (
  echo Set sh = CreateObject("Wscript.Shell"^)
  echo sh.CurrentDirectory = "%~dp0"
  echo sh.Run "cmd /c start.bat", 0, False
)
echo [OK] Autostart registered: %STARTUP%\TinyBreakUpdate.vbs
pause
