@echo off
rem ReelRelay one-time install for Windows. Double-click to run.
cd /d "%~dp0.."
where py >nul 2>nul
if errorlevel 1 (
  echo Python is not installed.
  echo Get it from https://www.python.org/downloads/ and tick "Add python.exe to PATH".
  echo Then double-click this file again.
  start "" https://www.python.org/downloads/
  pause
  exit /b 1
)
if not exist .venv (
  echo Creating a private Python environment...
  py -3 -m venv .venv || (pause & exit /b 1)
)
echo Installing ReelRelay (takes a minute)...
.venv\Scripts\python -m pip install --upgrade pip >nul
.venv\Scripts\python -m pip install -e . || (pause & exit /b 1)
echo.
echo Installed. Starting ReelRelay: finish setup in the page that opens.
call "%~dp0start.bat"
