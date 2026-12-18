"""Turns the Telegram message text into a caption/title for each platform."""
from __future__ import annotations

import re
from typing import Any

LIMITS = {
    # platform: (caption max chars, title max chars or None)
    "youtube": (5000, 100),
    "instagram": (2200, None),
    "tiktok": (2200, None),
}
INSTAGRAM_MAX_HASHTAGS = 30

_URL_RE = re.compile(r"(https?://\S+|www\.\S+|t\.me/\S+)", re.I)
_MENTION_RE = re.compile(r"(?<![\w@])@[A-Za-z0-9_]{3,}")
_HASHTAG_RE = re.compile(r"#\w+", re.U)


def clean_text(text: str, *, strip_links: bool = True, strip_mentions: bool = True) -> str:
    if strip_links:
        text = _URL_RE.sub("", text)
    if strip_mentions:
        text = _MENTION_RE.sub("", text)
    lines = [re.sub(r"[ \t]{2,}", " ", ln).strip() for ln in text.splitlines()]
    out = "\n".join(lines)
    return re.sub(r"\n{3,}", "\n\n", out).strip()


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rstrip()
    return cut + "…"


def _limit_hashtags(text: str, max_tags: int) -> str:
    count = 0

    def repl(m: re.Match) -> str:
        nonlocal count
        count += 1
        return m.group(0) if count <= max_tags else ""
    return re.sub(r"[ \t]{2,}", " ", _HASHTAG_RE.sub(repl, text)).strip()


def build(source_text: str, platform: str, settings: dict[str, Any], overrides: dict[str, Any] | None = None
          ) -> tuple[str, str]:
    """Return (caption, title). Title is only meaningful for YouTube."""
    s = {**settings, **(overrides or {})}
    text = clean_text(source_text or "",
                      strip_links=bool(s.get("strip_links", True)),
                      strip_mentions=bool(s.get("strip_mentions", True)))
    if s.get("ignore_source_text"):
        text = ""
    hashtags = list(s.get("hashtags") or [])
    if platform == "youtube" and s.get("add_shorts_tag", True) and "#shorts" not in (
            text + " ".join(hashtags)).lower():
        hashtags.append("#Shorts")
    template = s.get("template") or "{caption}\n\n{hashtags}"
    caption = template.format(caption=text, hashtags=" ".join(hashtags)).strip()
    caption = re.sub(r"\n{3,}", "\n\n", caption)

    if platform == "instagram":
        caption = _limit_hashtags(caption, INSTAGRAM_MAX_HASHTAGS)
    cap_limit, title_limit = LIMITS[platform]
    caption = _truncate(caption, cap_limit)

    title = ""
    if title_limit:
        first_line = next((ln for ln in text.splitlines() if ln.strip()), "")
        title = first_line or str(s.get("default_title") or "New video")
        if platform == "youtube" and "#shorts" not in title.lower() and s.get("add_shorts_tag", True):
            title = _truncate(title, title_limit - len(" #Shorts")) + " #Shorts"
        title = _truncate(title.replace("<", "").replace(">", ""), title_limit)
        caption = caption.replace("<", "").replace(">", "")  # YouTube rejects angle brackets
    return caption, title
