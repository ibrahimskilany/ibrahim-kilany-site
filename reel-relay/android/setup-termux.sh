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
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/reelrelay.sh <<BOOT
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock
cd "$PWD" && .venv/bin/reelrelay run >> data/console.log 2>&1
BOOT
chmod +x ~/.termux/boot/reelrelay.sh android/*.sh
echo
echo "Installed. Start it with:  bash android/start.sh"
echo "Then finish setup in the page that opens (http://127.0.0.1:8765)."
echo "Optional: install Termux:Boot (F-Droid) and open it once so ReelRelay starts with the phone."
