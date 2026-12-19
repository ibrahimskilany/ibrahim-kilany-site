from __future__ import annotations

from ..config import Account
from ..tokens import TokenStore
from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher
from .instagram import InstagramPublisher
from .tiktok import TikTokPublisher
from .uploadpost import UploadPostPublisher
from .youtube import YouTubePublisher

REGISTRY: dict[str, type[Publisher]] = {
    "youtube": YouTubePublisher,
    "instagram": InstagramPublisher,
    "tiktok": TikTokPublisher,
}


def make_publisher(account: Account, tokens: TokenStore) -> Publisher:
    if account.options.get("via") == "uploadpost":
        return UploadPostPublisher(account, tokens)
    return REGISTRY[account.platform](account, tokens)


__all__ = ["NeedsAuth", "PermanentError", "PublishError", "PublishResult", "Publisher",
           "make_publisher", "REGISTRY"]
