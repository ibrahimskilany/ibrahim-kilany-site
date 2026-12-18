@echo off
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ReelRelay.lnk" 2>nul
echo Autostart removed. (If it is running now, stop it from Task Manager: python / reelrelay.)
pause
