@echo off
rem Start ReelRelay in the background every time you sign in to Windows.
set TARGET=%~dp0start-hidden.vbs
set LINK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ReelRelay.lnk
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%LINK%');$s.TargetPath='wscript.exe';$s.Arguments='\"%TARGET%\"';$s.WorkingDirectory='%~dp0';$s.Save()"
echo ReelRelay will now start when you sign in. Dashboard: http://127.0.0.1:8765
pause
