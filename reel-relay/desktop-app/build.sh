#!/usr/bin/env bash
# Builds the Windows desktop app from Linux (or WSL): build/ReelRelay-Setup-<version>.exe
# plus a portable zip. Needs: python3 with pip,
# gcc-mingw-w64-x86-64, nsis, curl, unzip, zip.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=1.2
PY_VERSION=3.13.11
PY=${PYTHON:-python3}
B=build
DIST=$B/dist
CACHE=$B/cache
rm -rf "$DIST" && mkdir -p "$DIST/runtime" "$DIST/app/site-packages" "$CACHE" "$B/icon"

# 1. Windows Python (the official "embeddable" build: no installer, no registry)
EMBED=$CACHE/python-$PY_VERSION-embed-amd64.zip
[ -f "$EMBED" ] || curl -fsSL -o "$EMBED" "https://www.python.org/ftp/python/$PY_VERSION/python-$PY_VERSION-embed-amd64.zip"
unzip -q "$EMBED" -d "$DIST/runtime"
PTH=$(ls "$DIST"/runtime/python3*._pth)
ZIPNAME=$(basename "$(ls "$DIST"/runtime/python3*.zip)")
printf '%s\r\n.\r\n..\\app\r\n..\\app\\site-packages\r\n' "$ZIPNAME" > "$PTH"

# 2. The libraries, as Windows builds
"$PY" -m pip install -q --target "$DIST/app/site-packages" --platform win_amd64 --python-version 3.13 \
  --implementation cp --only-binary=:all: --find-links ../android-app/wheels \
  telethon requests google-auth google-auth-oauthlib tzdata
rm -rf "$DIST"/app/site-packages/bin

# 3. ReelRelay itself
cp -r ../reelrelay "$DIST/app/" && find "$DIST/app/reelrelay" -name __pycache__ -prune -exec rm -rf {} +
"$PY" -m compileall -q -j0 "$DIST/app" >/dev/null || true

# 4. Icon: reelrelay.ico is made from icon.svg (delete it to make it again; needs node + playwright)
if [ ! -f reelrelay.ico ]; then
  node render-icon.js icon.svg "$B/icon"
  "$PY" make-ico.py reelrelay.ico "$B"/icon/*.png
fi
cp reelrelay.ico "$B/reelrelay.ico"

# 5. ReelRelay.exe (a tiny launcher with no console window)
x86_64-w64-mingw32-windres launcher.rc -O coff -o "$B/launcher.res"
x86_64-w64-mingw32-gcc -O2 -s -municode -mwindows launcher.c "$B/launcher.res" -o "$B/ReelRelay.exe"

# 6. Installer and portable zip
makensis -V2 installer.nsi
rm -f "$B/ReelRelay-$VERSION-portable.zip"
mkdir -p "$B/portable/ReelRelay"
rm -rf "$B/portable/ReelRelay/"*
cp -r "$B/ReelRelay.exe" "$DIST/runtime" "$DIST/app" "$B/portable/ReelRelay/"
(cd "$B/portable" && zip -qr "../ReelRelay-$VERSION-portable.zip" ReelRelay)
ls -l "$B"/ReelRelay-Setup-$VERSION.exe "$B"/ReelRelay-$VERSION-portable.zip
