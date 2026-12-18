#!/data/data/com.termux/files/usr/bin/bash
# Keeps the phone from putting ReelRelay to sleep, opens the dashboard and runs.
cd "$(dirname "$0")/.."
command -v termux-wake-lock >/dev/null && termux-wake-lock
(sleep 4; command -v termux-open-url >/dev/null && termux-open-url http://127.0.0.1:8765) &
exec .venv/bin/reelrelay run
