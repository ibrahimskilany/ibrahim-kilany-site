from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import requests

from ..config import Account
from ..tokens import TokenStore


class PublishError(Exception):
    """A failure worth retrying later (network trouble, rate limit, server error)."""


class PermanentError(PublishError):
    """A failure that retrying will not fix (bad token, rejected video, missing setting)."""


class NeedsAuth(PermanentError):
    """The account has no usable token: run `reelrelay auth <account>`."""


@dataclass
class PublishResult:
    remote_id: str | None
    url: str | None = None
    note: str | None = None   # shown in the dashboard, e.g. "posted as private"


class Publisher:
    platform = ""

    def __init__(self, account: Account, tokens: TokenStore, session: requests.Session | None = None):
        self.account = account
        self.tokens = tokens
        self.http = session or requests.Session()

    def opt(self, key: str, default: Any = None, required: bool = False) -> Any:
        val = self.account.options.get(key, default)
        if required and (val is None or val == ""):
            raise PermanentError(f"Account {self.account.name!r}: options.{key} is required")
        return val

    def check(self) -> str:
        """Verify credentials; return a short human description. Raise on problems."""
        raise NotImplementedError

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        raise NotImplementedError


def raise_for(resp: requests.Response, what: str) -> dict[str, Any]:
    """Decode JSON and turn HTTP errors into retryable / permanent errors."""
    try:
        data = resp.json()
    except ValueError:
        data = {"raw": resp.text[:500]}
    if resp.status_code >= 500 or resp.status_code == 429:
        raise PublishError(f"{what}: HTTP {resp.status_code}: {data}")
    if resp.status_code >= 400:
        if resp.status_code in (401, 403):
            raise NeedsAuth(f"{what}: HTTP {resp.status_code} (token rejected?): {data}")
        raise PermanentError(f"{what}: HTTP {resp.status_code}: {data}")
    return data
