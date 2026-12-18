@echo off
rem ReelRelay one-time setup for Windows. Double-click to run.
cd /d "%~dp0.."
where py >nul 2>nul
if errorlevel 1 (
  echo Python is not installed. Get it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during install. Then run this again.
  pause
  exit /b 1
)
if not exist .venv (
  echo Creating Python environment...
  py -3 -m venv .venv || (pause & exit /b 1)
)
echo Installing packages...
.venv\Scripts\python -m pip install --upgrade pip >nul
.venv\Scripts\python -m pip install -e . || (pause & exit /b 1)
if not exist .env copy .env.example .env >nul
if not exist config.yaml copy config.example.yaml config.yaml >nul
echo.
echo Done. Next:
echo   1. Fill in .env and config.yaml (they just opened in Notepad).
echo   2. Run windows\telegram-login.bat once.
echo   3. Run windows\start.bat.
start notepad .env
start notepad config.yaml
pause
