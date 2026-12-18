"""Entry point for the Android app (called from Java through Chaquopy).

The app's foreground service calls start(files_dir) on a background thread; it blocks
for as long as the app runs. The app's screen is a WebView showing the dashboard.
"""
from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

from .cli import _setup_logging, run_app
from .config import load_config

log = logging.getLogger("reelrelay")


def start(files_dir: str) -> bool:
    base = Path(files_dir)
    base.mkdir(parents=True, exist_ok=True)
    os.chdir(base)
    # No config.yaml on the phone: everything is set up in the dashboard (data/settings.json).
    cfg = load_config(base / "config.yaml")
    logs = _setup_logging(cfg.data_dir)
    log.info("ReelRelay starting on Android (Python %s)", sys.version.split()[0])
    return run_app(cfg, dashboard=True, telegram=True, open_browser=False, logs=logs)
