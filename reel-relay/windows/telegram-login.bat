@echo off
cd /d "%~dp0.."
.venv\Scripts\reelrelay telegram-login
echo.
echo Your groups and channels (copy the IDs into config.yaml, telegram: chats:)
.venv\Scripts\reelrelay list-chats
pause
