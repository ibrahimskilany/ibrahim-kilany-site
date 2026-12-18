"""Stores each account's OAuth tokens as JSON in data/tokens/<account>.json."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any


class TokenStore:
    def __init__(self, directory: Path):
        self.dir = directory
        self.dir.mkdir(parents=True, exist_ok=True)

    def path(self, account: str) -> Path:
        return self.dir / f"{account}.json"

    def load(self, account: str) -> dict[str, Any] | None:
        p = self.path(account)
        if not p.is_file():
            return None
        return json.loads(p.read_text(encoding="utf-8"))

    def save(self, account: str, data: dict[str, Any]) -> None:
        p = self.path(account)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
        os.replace(tmp, p)
