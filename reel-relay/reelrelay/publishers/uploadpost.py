"""Post through Upload-Post (upload-post.com): one API key instead of a developer app per platform.

The person makes an Upload-Post account, pastes its API key into ReelRelay, and signs in to
YouTube / Instagram / TikTok on Upload-Post's own page. ReelRelay then sends each video with
one call and waits for the result.
"""
from __future__ import annotations

import time
from pathlib import Path
from typing import Any

import requests

from ..tokens import TokenStore
from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher

API = "https://api.upload-post.com/api"
STORE = "_uploadpost"            # data/tokens/_uploadpost.json: {"api_key": ..., "user": ...}
PROFILE = "reelrelay"            # the Upload-Post profile that holds the connected accounts
SIGNUP = "https://app.upload-post.com/"
KEYS_PAGE = "https://app.upload-post.com/api-keys"


def _msg(data: Any) -> str:
    if isinstance(data, dict):
        return str(data.get("message") or data.get("error") or data.get("raw") or data)[:300]
    return str(data)[:300]


class UploadPost:
    """The few Upload-Post calls ReelRelay needs."""

    def __init__(self, api_key: str, session: requests.Session | None = None):
        self.key = api_key.strip()
        self.http = session or requests.Session()

    def call(self, method: str, path: str, what: str, timeout: float = 60, **kw) -> dict[str, Any]:
        try:
            r = self.http.request(method, API + path, timeout=timeout,
                                  headers={"Authorization": f"Apikey {self.key}"}, **kw)
        except requests.RequestException as e:
            raise PublishError(f"{what}: can't reach Upload-Post ({e.__class__.__name__})") from None
        try:
            data = r.json()
        except ValueError:
            data = {"raw": r.text[:300]}
        if r.status_code == 401:
            raise NeedsAuth(f"Upload-Post didn't accept the API key: {_msg(data)}")
        if r.status_code == 429:
            raise PermanentError(f"{what}: Upload-Post limit reached: {_msg(data)}")
        if r.status_code >= 500:
            raise PublishError(f"{what}: Upload-Post had a problem (HTTP {r.status_code}): {_msg(data)}")
        if r.status_code >= 400:
            raise PermanentError(f"{what}: {_msg(data)}")
        return data

    def me(self) -> dict[str, Any]:
        return self.call("GET", "/uploadposts/me", "Checking the API key")

    def ensure_profile(self, user: str = PROFILE) -> str:
        try:
            self.call("GET", f"/uploadposts/users/{user}", "Looking up the profile")
        except PermanentError as e:
            if isinstance(e, NeedsAuth):
                raise
            self.call("POST", "/uploadposts/users", "Creating the profile", json={"username": user})
        return user

    def profile(self, user: str = PROFILE) -> dict[str, Any]:
        return self.call("GET", f"/uploadposts/users/{user}", "Reading the profile").get("profile") or {}

    def connect_url(self, user: str, redirect_url: str, platforms: list[str]) -> str:
        data = self.call("POST", "/uploadposts/users/generate-jwt", "Making the sign-in link", json={
            "username": user, "redirect_url": redirect_url, "platforms": platforms,
            "connect_title": "Connect your accounts to ReelRelay",
            "connect_description": "Sign in to the accounts where your videos should be posted.",
            "redirect_button_text": "Back to ReelRelay"})
        url = data.get("access_url")
        if not url:
            raise PermanentError(f"Upload-Post didn't return a sign-in link: {_msg(data)}")
        return url


def linked(profile: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """{platform: account info} for the accounts connected on an Upload-Post profile."""
    out = {}
    for platform, info in (profile.get("social_accounts") or {}).items():
        if not info:
            continue
        out[platform] = info if isinstance(info, dict) else {"handle": str(info)}
    return out


class UploadPostPublisher(Publisher):
    """Posts one video to one platform (the account's) through Upload-Post."""
    poll_every = 10.0
    poll_for = 20 * 60.0

    def __init__(self, account, tokens: TokenStore, session: requests.Session | None = None):
        super().__init__(account, tokens, session)
        self.platform = account.platform

    def _client(self) -> tuple[UploadPost, str]:
        saved = self.tokens.load(STORE) or {}
        if not saved.get("api_key"):
            raise NeedsAuth("Upload-Post isn't connected: paste your API key in ReelRelay again.")
        return UploadPost(saved["api_key"], self.http), saved.get("user") or PROFILE

    def check(self) -> str:
        up, user = self._client()
        info = linked(up.profile(user)).get(self.platform)
        if not info:
            raise NeedsAuth(f"{self.platform.title()} isn't connected on Upload-Post anymore. Connect it again.")
        if info.get("reauth_required"):
            raise NeedsAuth(f"Upload-Post needs you to sign in to {self.platform.title()} again.")
        who = info.get("handle") or info.get("display_name") or info.get("username") or ""
        return f"Connected through Upload-Post{': ' + who if who else ''}"

    def _fields(self, caption: str, title: str) -> list[tuple[str, str]]:
        f = [("platform[]", self.platform), ("title", title or caption[:100] or "Video")]
        if self.platform == "youtube":
            f += [("youtube_title", title or caption[:100] or "Video"), ("youtube_description", caption),
                  ("privacyStatus", str(self.opt("privacy", "public"))),
                  ("selfDeclaredMadeForKids", "false")]
        elif self.platform == "instagram":
            f += [("instagram_description", caption), ("media_type", "REELS"), ("share_to_feed", "true")]
        elif self.platform == "tiktok":
            f += [("tiktok_title", caption), ("privacy_level", str(self.opt("privacy_level", "PUBLIC_TO_EVERYONE"))),
                  ("post_mode", "DIRECT_POST")]
        return f

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        up, user = self._client()
        fields = [("user", user), ("async_upload", "true")] + self._fields(caption, title)
        with open(video_path, "rb") as fh:
            data = up.call("POST", "/upload", "Sending the video", timeout=900,
                           data=fields, files={"video": (video_path.name, fh, "video/mp4")})
        result = self._result_from(data)
        if result is not None:
            return result
        request_id = data.get("request_id")
        if not request_id:
            raise PublishError(f"Upload-Post gave no result: {_msg(data)}")
        deadline = time.monotonic() + self.poll_for
        while time.monotonic() < deadline:
            time.sleep(self.poll_every)
            try:
                status = up.call("GET", "/uploadposts/status", "Checking the post",
                                 params={"request_id": request_id})
            except PublishError as e:
                if isinstance(e, PermanentError):
                    raise
                continue                      # a hiccup while waiting: keep waiting
            if status.get("status") == "completed":
                return self._result_from({"results": status.get("results") or []}, request_id) or \
                    PublishResult(request_id, None, "sent through Upload-Post")
        # Sent, but not finished yet: don't send it again (that would post it twice).
        return PublishResult(request_id, None, "still processing at Upload-Post")

    def _result_from(self, data: dict[str, Any], request_id: str | None = None) -> PublishResult | None:
        results = data.get("results")
        if isinstance(results, dict):                     # sync answer: {platform: {...}}
            results = [{"platform": k, **v} for k, v in results.items()]
        if not results:
            return None
        mine = next((r for r in results if r.get("platform") == self.platform), results[0])
        if mine.get("success"):
            url = mine.get("post_url") or mine.get("url")
            post_id = mine.get("platform_post_id") or mine.get("post_id") or mine.get("publish_id") or request_id
            return PublishResult(post_id, url, None if url else "posted through Upload-Post")
        reason = str(mine.get("message") or mine.get("error") or mine.get("error_message") or "failed")
        low = reason.lower()
        if any(w in low for w in ("reauth", "re-auth", "token", "unauthorized", "not connected", "expired")):
            raise NeedsAuth(f"{self.platform.title()} through Upload-Post: {reason}. Connect it again.")
        raise PublishError(f"{self.platform.title()} through Upload-Post: {reason}")
