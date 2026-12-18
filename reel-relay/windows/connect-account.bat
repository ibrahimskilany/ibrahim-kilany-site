@echo off
rem Connect one of the accounts listed in config.yaml, e.g. my_youtube
cd /d "%~dp0.."
set /p ACC=Account name from config.yaml (e.g. my_youtube): 
.venv\Scripts\reelrelay auth %ACC%
pause
