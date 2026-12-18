"""TikTok via the Content Posting API (Direct Post, FILE_UPLOAD).

Note: until TikTok audits your developer app, every post is forced to private
(SELF_ONLY). After the audit, posts can be public.
"""
from __future__ import annotations

import secrets
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher, raise_for

API = "https://open.tiktokapis.com"
AUTHORIZE = "https://www.tiktok.com/v2/auth/authorize/"
MIN_CHUNK = 5 * 1024 * 1024
CHUNK = 10 * 1024 * 1024


def chunk_plan(size: int, chunk: int = CHUNK) -> tuple[int, int]:
    """(chunk_size, total_chunk_count) per TikTok's media-transfer rules.

    Files under 5 MB go up whole. Otherwise count = floor(size / chunk) and the last
    chunk carries the remainder.
    """
    if size <= 0:
        raise PermanentError("Video file is empty")
    if size < MIN_CHUNK or size <= chunk:
        return size, 1
    count = size // chunk
    if count > 1000:
        chunk = -(-size // 1000)
        count = size // chunk
    return chunk, count


def chunk_ranges(size: int, chunk: int, count: int) -> list[tuple[int, int]]:
    """Inclusive (start, end) byte ranges; the last chunk takes the remainder."""
    ranges = []
    for i in range(count):
        start = i * chunk
        end = size - 1 if i == count - 1 else start + chunk - 1
        ranges.append((start, end))
    return ranges


class TikTokPublisher(Publisher):
    platform = "tiktok"

    # ---- auth ---------------------------------------------------------------
    def _save_token(self, data: dict) -> dict:
        now = datetime.now(timezone.utc)
        stored = {
            "access_token": data["access_token"],
            "refresh_token": data.get("refresh_token"),
            "open_id": data.get("open_id"),
            "scope": data.get("scope"),
            "expires_at": (now + timedelta(seconds=int(data.get("expires_in", 86400)))).isoformat(),
            "refresh_expires_at": (now + timedelta(
                seconds=int(data.get("refresh_expires_in", 31536000)))).isoformat(),
        }
        self.tokens.save(self.account.name, stored)
        return stored

    def _token_request(self, **form) -> dict:
        form.update(client_key=self.opt("client_key", required=True),
                    client_secret=self.opt("client_secret", required=True))
        try:
            r = self.http.post(f"{API}/v2/oauth/token/", data=form, timeout=60,
                               headers={"Content-Type": "application/x-www-form-urlencoded"})
        except Exception as e:
            raise PublishError(f"TikTok token request failed: {e}") from e
        data = raise_for(r, "TikTok token")
        if "access_token" not in data:
            raise NeedsAuth(f"TikTok token request refused: {data}")
        return data

    def _token(self) -> str:
        stored = self.tokens.load(self.account.name)
        if not stored:
            raise NeedsAuth(f"No TikTok token for {self.account.name!r}: run `reelrelay auth {self.account.name}`")
        expires = datetime.fromisoformat(stored["expires_at"])
        if expires - datetime.now(timezone.utc) < timedelta(minutes=10):
            if not stored.get("refresh_token"):
                raise NeedsAuth("TikTok token expired and there is no refresh token: re-run auth")
            stored = self._save_token(self._token_request(
                grant_type="refresh_token", refresh_token=stored["refresh_token"]))
        return stored["access_token"]

    def auth_url(self, state: str) -> str:
        return AUTHORIZE + "?" + urllib.parse.urlencode({
            "client_key": self.opt("client_key", required=True),
            "scope": "user.info.basic,video.publish",
            "response_type": "code",
            "redirect_uri": self.opt("redirect_uri", required=True),
            "state": state,
        })

    def auth_finish(self, pasted: str, state: str) -> None:
        """pasted: the full address TikTok sent the browser to (or just the code)."""
        pasted = pasted.strip()
        query = urllib.parse.parse_qs(urllib.parse.urlparse(pasted).query) if "?" in pasted else {}
        if query.get("error"):
            raise PermanentError(f"TikTok said: {query.get('error_description', query['error'])[0]}")
        code = (query.get("code") or [pasted])[0]
        if not code:
            raise PermanentError("No code found in what was pasted")
        if query.get("state") and query["state"][0] != state:
            raise PermanentError("That link is from an older attempt: start again")
        data = self._token_request(grant_type="authorization_code", code=code,
                                   redirect_uri=self.opt("redirect_uri", required=True))
        self._save_token(data)

    def authorize(self) -> None:
        state = secrets.token_urlsafe(16)
        print("1. Open this link, log in to the TikTok account and approve:\n\n   "
              + self.auth_url(state) + "\n")
        print("2. You'll land on your redirect page. Copy the FULL address from the browser bar.")
        self.auth_finish(input("Paste it here: "), state)

    # ---- API ----------------------------------------------------------------
    def _api(self, path: str, body: dict) -> dict:
        token = self._token()
        try:
            r = self.http.post(f"{API}{path}", json=body, timeout=60, headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json; charset=UTF-8"})
        except Exception as e:
            raise PublishError(f"TikTok network error: {e}") from e
        data = raise_for(r, path)
        err = (data.get("error") or {})
        code = err.get("code", "ok")
        if code != "ok":
            msg = f"TikTok {path}: {code}: {err.get('message')}"
            if code in ("access_token_invalid", "scope_not_authorized"):
                raise NeedsAuth(msg)
            if code in ("rate_limit_exceeded", "spam_risk_too_many_pending_share", "internal_error"):
                raise PublishError(msg)
            raise PermanentError(msg)
        return data.get("data") or {}

    def creator_info(self) -> dict:
        return self._api("/v2/post/publish/creator_info/query/", {})

    def check(self) -> str:
        info = self.creator_info()
        return (f"TikTok: @{info.get('creator_username')} "
                f"(allowed privacy: {', '.join(info.get('privacy_level_options', []))})")

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        info = self.creator_info()
        options = info.get("privacy_level_options") or []
        privacy = str(self.opt("privacy_level", "PUBLIC_TO_EVERYONE"))
        if options and privacy not in options:
            if "SELF_ONLY" in options and self.opt("fallback_to_private", True):
                privacy = "SELF_ONLY"
            else:
                raise PermanentError(f"TikTok does not allow privacy {privacy!r} for this account "
                                     f"(allowed: {options})")
        max_dur = info.get("max_video_post_duration_sec")

        size = video_path.stat().st_size
        chunk, count = chunk_plan(size)
        init = self._api("/v2/post/publish/video/init/", {
            "post_info": {
                "title": caption,
                "privacy_level": privacy,
                "disable_comment": bool(self.opt("disable_comment", False)),
                "disable_duet": bool(self.opt("disable_duet", False)),
                "disable_stitch": bool(self.opt("disable_stitch", False)),
                "brand_content_toggle": False,
                "brand_organic_toggle": False,
                "is_aigc": bool(self.opt("is_aigc", False)),
            },
            "source_info": {"source": "FILE_UPLOAD", "video_size": size,
                            "chunk_size": chunk, "total_chunk_count": count},
        })
        publish_id, upload_url = init["publish_id"], init["upload_url"]

        with video_path.open("rb") as f:
            for start, end in chunk_ranges(size, chunk, count):
                f.seek(start)
                part = f.read(end - start + 1)
                try:
                    r = self.http.put(upload_url, data=part, timeout=600, headers={
                        "Content-Type": "video/mp4",
                        "Content-Length": str(len(part)),
                        "Content-Range": f"bytes {start}-{end}/{size}"})
                except Exception as e:
                    raise PublishError(f"TikTok chunk upload failed: {e}") from e
                if r.status_code not in (200, 201, 206):
                    raise PublishError(f"TikTok chunk upload HTTP {r.status_code}: {r.text[:300]}")

        deadline = time.monotonic() + float(self.opt("processing_timeout", 900))
        while True:
            st = self._api("/v2/post/publish/status/fetch/", {"publish_id": publish_id})
            status = st.get("status")
            if status == "PUBLISH_COMPLETE":
                ids = st.get("publicaly_available_post_id") or st.get("publicly_available_post_id") or []
                post_id = str(ids[0]) if ids else publish_id
                url = f"https://www.tiktok.com/video/{ids[0]}" if ids else None
                note = "posted as private (SELF_ONLY)" if privacy == "SELF_ONLY" else None
                return PublishResult(remote_id=post_id, url=url, note=note)
            if status == "FAILED":
                reason = st.get("fail_reason")
                if max_dur and reason == "duration_check_failed":
                    reason += f" (max {max_dur}s)"
                raise PermanentError(f"TikTok publish failed: {reason}")
            if time.monotonic() > deadline:
                # The upload went through; don't repost. Record it as done-but-unconfirmed.
                return PublishResult(remote_id=publish_id, note="uploaded; TikTok still processing")
            time.sleep(float(self.opt("poll_interval", 8)))
