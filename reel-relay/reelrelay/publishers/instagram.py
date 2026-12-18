"""Instagram Reels via the Instagram Graph API (Facebook Login for Business).

Flow: create a REELS container with upload_type=resumable, send the file bytes to
rupload.facebook.com, wait until the container is FINISHED, then media_publish.
No public web server is needed: the video goes straight from this computer/phone.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone
from pathlib import Path

from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher, raise_for

GRAPH = "https://graph.facebook.com"
RUPLOAD = "https://rupload.facebook.com/ig-api-upload"


class InstagramPublisher(Publisher):
    platform = "instagram"

    @property
    def version(self) -> str:
        return str(self.opt("api_version", "v23.0"))

    def _token(self) -> str:
        stored = self.tokens.load(self.account.name) or {}
        token = stored.get("access_token") or self.opt("access_token")
        if not token:
            raise NeedsAuth(f"No Instagram token for {self.account.name!r}: set options.access_token "
                            f"or run `reelrelay auth {self.account.name}`")
        return str(token)

    def _url(self, path: str) -> str:
        return f"{GRAPH}/{self.version}/{path.lstrip('/')}"

    def _get(self, path: str, **params) -> dict:
        params["access_token"] = self._token()
        try:
            r = self.http.get(self._url(path), params=params, timeout=60)
        except Exception as e:
            raise PublishError(f"Instagram network error: {e}") from e
        return raise_for(r, f"GET {path}")

    def _post(self, path: str, **params) -> dict:
        params["access_token"] = self._token()
        try:
            r = self.http.post(self._url(path), data=params, timeout=60)
        except Exception as e:
            raise PublishError(f"Instagram network error: {e}") from e
        return raise_for(r, f"POST {path}")

    def exchange_token(self, short: str) -> None:
        """Swap a short-lived user token (from Graph API Explorer) for a ~60 day one and store it."""
        r = self.http.get(f"{GRAPH}/{self.version}/oauth/access_token", params={
            "grant_type": "fb_exchange_token", "client_id": self.opt("app_id", required=True),
            "client_secret": self.opt("app_secret", required=True),
            "fb_exchange_token": short.strip()}, timeout=60)
        data = raise_for(r, "token exchange")
        self.tokens.save(self.account.name, {
            "access_token": data["access_token"],
            "obtained_at": datetime.now(timezone.utc).isoformat(),
            "expires_in": data.get("expires_in"),
        })

    def instagram_accounts(self) -> list[dict]:
        """Instagram professional accounts this token can post to: [{id, username, page}]."""
        pages = self._get("me/accounts", fields="name,instagram_business_account{id,username}")
        out = []
        for p in pages.get("data", []):
            ig = p.get("instagram_business_account")
            if ig:
                out.append({"id": ig["id"], "username": ig.get("username"), "page": p.get("name")})
        return out

    def authorize(self) -> None:
        self.exchange_token(input("Paste a user access token with instagram_basic, "
                                  "instagram_content_publish,\npages_show_list and business_management "
                                  "permissions: "))
        if not self.opt("ig_user_id"):
            print("Instagram accounts reachable with this token (put the id in options.ig_user_id):")
            for a in self.instagram_accounts():
                print(f"  {a['id']}  @{a['username']}  (page: {a['page']})")

    def check(self) -> str:
        uid = self.opt("ig_user_id", required=True)
        me = self._get(str(uid), fields="username")
        return f"Instagram: @{me.get('username')}"

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        uid = self.opt("ig_user_id", required=True)
        token = self._token()
        params = {"media_type": "REELS", "upload_type": "resumable", "caption": caption,
                  "share_to_feed": "true" if self.opt("share_to_feed", True) else "false"}
        if self.opt("thumb_offset_ms") is not None:
            params["thumb_offset"] = str(int(self.opt("thumb_offset_ms")))
        container = self._post(f"{uid}/media", **params)
        cid = container["id"]
        upload_uri = container.get("uri") or f"{RUPLOAD}/{self.version}/{cid}"

        size = video_path.stat().st_size
        try:
            with video_path.open("rb") as f:
                r = self.http.post(upload_uri, data=f, timeout=900, headers={
                    "Authorization": f"OAuth {token}", "offset": "0", "file_size": str(size)})
        except Exception as e:
            raise PublishError(f"Instagram upload network error: {e}") from e
        raise_for(r, "upload video")

        deadline = time.monotonic() + float(self.opt("processing_timeout", 900))
        while True:
            st = self._get(cid, fields="status_code,status")
            code = st.get("status_code")
            if code == "FINISHED":
                break
            if code in ("ERROR", "EXPIRED"):
                raise PermanentError(f"Instagram rejected the video: {st.get('status') or code}")
            if time.monotonic() > deadline:
                raise PublishError("Instagram is still processing the video; will retry")
            time.sleep(float(self.opt("poll_interval", 10)))

        published = self._post(f"{uid}/media_publish", creation_id=cid)
        media_id = published["id"]
        url = None
        try:
            url = self._get(media_id, fields="permalink").get("permalink")
        except PublishError:
            pass
        return PublishResult(remote_id=media_id, url=url)
