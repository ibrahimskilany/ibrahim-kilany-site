# ReelRelay for Windows: how the installer is built

`build.sh` makes `build/ReelRelay-Setup-<version>.exe` and `build/ReelRelay-<version>-portable.zip`
from Linux or WSL. It needs python3 with pip, `gcc-mingw-w64-x86-64`, `nsis`, `curl`, `unzip` and `zip`:

```sh
sudo apt-get install gcc-mingw-w64-x86-64 binutils-mingw-w64-x86-64 nsis zip unzip
./build.sh
```

What is inside:

| Part | What it is |
|---|---|
| `runtime\` | the official Windows "embeddable" Python from python.org (no installer, no registry) |
| `app\reelrelay` | the same ReelRelay engine as the Android app and the command line |
| `app\site-packages` | Windows builds of Telethon, requests, google-auth and their dependencies |
| `ReelRelay.exe` | `launcher.c`: starts `runtime\pythonw.exe -m reelrelay.desktop` without a console window |

`reelrelay/desktop.py` keeps one engine running (a second start only opens the window again),
keeps data in `%LOCALAPPDATA%\ReelRelay`, and opens the dashboard in an Edge or Chrome app window.
`--background` starts it without a window (used by the "Start with Windows" shortcut).

The installer (`installer.nsi`) installs per user to `%LOCALAPPDATA%\Programs\ReelRelay`, adds Start
menu, desktop and optional startup shortcuts, and registers an uninstaller. It is not code-signed,
so Windows SmartScreen shows a warning the first time ("More info → Run anyway"). To sign it,
use `osslsigncode` with your own code-signing certificate on `build/ReelRelay.exe` and the setup file.

`reelrelay.ico` is made from `icon.svg` (`render-icon.js` + `make-ico.py`); delete it to make it again.
