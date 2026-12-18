"""YouTube Shorts via the YouTube Data API v3 (resumable videos.insert), using plain HTTP.

No google-api-python-client: it adds tens of megabytes, which matters inside the Android app.
"""
from __future__ import annotations

import json
from pathlib import Path

from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher

SCOPES = ["https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.readonly"]
API = "https://www.googleapis.com/youtube/v3"
UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos"
CHUNK = 8 * 1024 * 1024  # must be a multiple of 256 KiB
RETRY_LATER = {"quotaExceeded", "rateLimitExceeded", "userRateLimitExceeded", "uploadLimitExceeded",
               "backendError", "internalError"}


def _error(resp, what: str) -> PublishError:
    try:
        err = resp.json().get("error", {})
    except ValueError:
        err = {"message": resp.text[:300]}
    reasons = {e.get("reason") for e in err.get("errors", []) if isinstance(e, dict)}
    msg = f"YouTube {what}: HTTP {resp.status_code}: {err.get('message', '')}".strip()
    if reasons & {"quotaExceeded", "uploadLimitExceeded"}:
        return PublishError(msg + " (daily limit reached; will retry later)")
    if resp.status_code >= 500 or resp.status_code == 429 or reasons & RETRY_LATER:
        return PublishError(msg)
    if resp.status_code == 401:
        return NeedsAuth(msg)
    return PermanentError(msg)


class YouTubePublisher(Publisher):
    platform = "youtube"

    def _credentials(self):
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials

        data = self.tokens.load(self.account.name)
        if not data:
            raise NeedsAuth(f"No YouTube login for {self.account.name!r}: press Connect on its card")
        creds = Credentials.from_authorized_user_info(data, SCOPES)
        if not creds.valid:
            if creds.refresh_token:
                try:
                    creds.refresh(Request())
                except Exception as e:  # RefreshError and network errors
                    if "invalid_grant" in str(e):
                        raise NeedsAuth(f"YouTube login expired or was revoked: connect again ({e})") from e
                    raise PublishError(f"YouTube login refresh failed: {e}") from e
                self.tokens.save(self.account.name, json.loads(creds.to_json()))
            else:
                raise NeedsAuth(f"YouTube login for {self.account.name!r} is invalid: connect again")
        return creds

    def _auth(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._credentials().token}"}

    # ---- sign-in ----------------------------------------------------------------
    def web_auth_start(self, redirect_uri: str):
        """Begin sign-in from the dashboard. Returns (google_url, state, flow)."""
        from google_auth_oauthlib.flow import Flow
        secrets = self.opt("client_secrets_file", required=True)
        flow = Flow.from_client_secrets_file(secrets, SCOPES, redirect_uri=redirect_uri)
        url, state = flow.authorization_url(access_type="offline", prompt="consent",
                                            include_granted_scopes="true")
        return url, state, flow

    def web_auth_finish(self, flow, code: str) -> None:
        flow.fetch_token(code=code)
        self.tokens.save(self.account.name, json.loads(flow.credentials.to_json()))

    def authorize(self) -> None:
        from google_auth_oauthlib.flow import InstalledAppFlow
        secrets = self.opt("client_secrets_file", required=True)
        flow = InstalledAppFlow.from_client_secrets_file(secrets, SCOPES)
        creds = flow.run_local_server(port=int(self.opt("oauth_port", 8090)), open_browser=True,
                                      prompt="consent", access_type="offline")
        self.tokens.save(self.account.name, json.loads(creds.to_json()))

    # ---- API ----------------------------------------------------------------------
    def check(self) -> str:
        auth = self._auth()
        try:
            r = self.http.get(f"{API}/channels", params={"part": "snippet", "mine": "true"},
                              headers=auth, timeout=60)
        except Exception as e:
            raise PublishError(f"YouTube network error: {e}") from e
        if r.status_code != 200:
            raise _error(r, "channel check")
        items = r.json().get("items") or []
        if not items:
            raise PermanentError("Signed in, but this Google account has no YouTube channel")
        return f"YouTube channel: {items[0]['snippet']['title']}"

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        size = video_path.stat().st_size
        body = {
            "snippet": {
                "title": title,
                "description": caption,
                "categoryId": str(self.opt("category_id", "22")),
                "tags": list(self.opt("tags", []) or []),
            },
            "status": {
                "privacyStatus": self.opt("privacy", "public"),
                "selfDeclaredMadeForKids": bool(self.opt("made_for_kids", False)),
            },
        }
        auth = self._auth()
        try:
            r = self.http.post(UPLOAD, params={"uploadType": "resumable", "part": "snippet,status"},
                               json=body, timeout=60, headers={
                                   **auth, "X-Upload-Content-Type": "video/*",
                                   "X-Upload-Content-Length": str(size)})
        except Exception as e:
            raise PublishError(f"YouTube network error: {e}") from e
        if r.status_code != 200 or not r.headers.get("Location"):
            raise _error(r, "upload start")
        session = r.headers["Location"]

        offset = 0
        with video_path.open("rb") as f:
            while True:
                f.seek(offset)
                chunk = f.read(CHUNK)
                end = offset + len(chunk) - 1
                try:
                    r = self.http.put(session, data=chunk, timeout=600, headers={
                        **auth, "Content-Length": str(len(chunk)),
                        "Content-Range": f"bytes {offset}-{end}/{size}"})
                except Exception as e:
                    raise PublishError(f"YouTube upload interrupted: {e}") from e
                if r.status_code in (200, 201):
                    vid = r.json()["id"]
                    return PublishResult(remote_id=vid, url=f"https://youtube.com/shorts/{vid}")
                if r.status_code == 308:  # more to send; Range says what arrived
                    got = r.headers.get("Range")
                    offset = int(got.rsplit("-", 1)[1]) + 1 if got else 0
                    continue
                raise _error(r, "upload")
