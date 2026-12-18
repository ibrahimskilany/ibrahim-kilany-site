#!/data/data/com.termux/files/usr/bin/bash
# ReelRelay one-time setup on Android, inside the Termux app (install Termux from F-Droid).
#   cd ~/reel-relay && bash android/setup-termux.sh
set -e
cd "$(dirname "$0")/.."
pkg update -y
pkg install -y python termux-api
python -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -e .
[ -f .env ] || cp .env.example .env
[ -f config.yaml ] || cp config.example.yaml config.yaml
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/reelrelay.sh <<BOOT
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock
cd "$PWD" && .venv/bin/reelrelay run >> data/console.log 2>&1
BOOT
chmod +x ~/.termux/boot/reelrelay.sh android/*.sh
echo
echo "Done. Next:"
echo "  1. Edit .env and config.yaml:   nano .env    nano config.yaml"
echo "  2. Log in to Telegram once:     .venv/bin/reelrelay telegram-login"
echo "     then list your groups:       .venv/bin/reelrelay list-chats"
echo "  3. Connect accounts:            .venv/bin/reelrelay auth my_youtube   (etc.)"
echo "  4. Start:                       bash android/start.sh"
echo "Optional: install the Termux:Boot app (F-Droid) and open it once to start ReelRelay when the phone boots."
