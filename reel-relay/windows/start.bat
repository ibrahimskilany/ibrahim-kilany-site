@echo off
title ReelRelay (keep this window open)
cd /d "%~dp0.."
if not exist .venv\Scripts\reelrelay.exe (
  echo ReelRelay is not installed yet. Double-click windows\setup.bat first.
  pause
  exit /b 1
)
echo ReelRelay is running. Dashboard: http://127.0.0.1:8765
echo Close this window to stop it.
.venv\Scripts\reelrelay run --open
pause
