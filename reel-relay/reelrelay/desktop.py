"""Entry point for the installed desktop app (ReelRelay.exe runs: pythonw -m reelrelay.desktop).

Double-clicking the app opens the dashboard in its own window (Edge or Chrome "app" mode, else
the default browser). The engine keeps running in the background after the window is closed,
so new videos still get posted; "Quit ReelRelay" in Settings stops it. A second start only
opens the window again: two copies never run at once.

    ReelRelay.exe               start (if needed) and open the window
    ReelRelay.exe --background  start without a window (used by "Start with Windows")
"""
from __future__ import annotations

import logging
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

log = logging.getLogger("reelrelay")
PORT = 8765


def home() -> Path:
    """Where settings, logins and videos live: %LOCALAPPDATA%\\ReelRelay (or ~/.reelrelay)."""
    base = os.environ.get("LOCALAPPDATA")
    path = Path(base) / "ReelRelay" if base else Path.home() / ".reelrelay"
    path.mkdir(parents=True, exist_ok=True)
    return path


def running(port: int = PORT) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True
    except OSError:
        return False


def _browsers() -> list[str]:
    found = []
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        root = os.environ.get(env)
        if not root:
            continue
        for rel in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
            p = Path(root) / rel
            if p.is_file():
                found.append(str(p))
    for name in ("msedge", "google-chrome", "chromium", "chrome"):
        p = shutil.which(name)
        if p:
            found.append(p)
    return found


def open_window(url: str) -> None:
    """The dashboard in a window of its own (no tabs or address bar) when Edge or Chrome is there."""
    for exe in _browsers():
        try:
            subprocess.Popen([exe, f"--app={url}", "--window-size=1120,900"],
                             creationflags=getattr(subprocess, "DETACHED_PROCESS", 0))
            return
        except OSError:
            continue
    webbrowser.open(url)


def _quiet_streams() -> None:
    # pythonw has no console: give print() and logging somewhere harmless to write.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")


def quit_app() -> None:
    log.info("Quit from the dashboard")
    logging.shutdown()
    os._exit(0)


def start(argv: list[str] | None = None) -> bool:
    argv = sys.argv[1:] if argv is None else argv
    background = "--background" in argv
    _quiet_streams()
    url = f"http://127.0.0.1:{PORT}"
    if running():
        if not background:
            open_window(url)
        return False

    from .cli import _setup_logging, run_app
    from .config import load_config
    base = home()
    os.chdir(base)
    cfg = load_config(base / "config.yaml")   # optional; everything is set up in the window
    cfg.dashboard_port = PORT
    from . import dashboard
    dashboard.QUIT_HOOK = quit_app            # shows "Quit ReelRelay" in Settings
    logs = _setup_logging(cfg.data_dir)
    log.info("ReelRelay desktop starting (Python %s, data in %s)", sys.version.split()[0], base)

    if not background:
        def show() -> None:
            for _ in range(100):              # wait for the dashboard, then open the window
                if running():
                    open_window(url)
                    return
                time.sleep(0.1)
        threading.Thread(target=show, daemon=True).start()
    return run_app(cfg, dashboard=True, telegram=True, open_browser=False, logs=logs)


if __name__ == "__main__":
    start()
