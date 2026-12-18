"""YouTube Shorts via the YouTube Data API v3 (videos.insert)."""
from __future__ import annotations

import json
from pathlib import Path

from .base import NeedsAuth, PermanentError, PublishError, PublishResult, Publisher

SCOPES = ["https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.readonly"]


class YouTubePublisher(Publisher):
    platform = "youtube"

    def _credentials(self):
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials

        data = self.tokens.load(self.account.name)
        if not data:
            raise NeedsAuth(f"No YouTube token for {self.account.name!r}: run `reelrelay auth {self.account.name}`")
        creds = Credentials.from_authorized_user_info(data, SCOPES)
        if not creds.valid:
            if creds.expired and creds.refresh_token:
                try:
                    creds.refresh(Request())
                except Exception as e:  # google.auth.exceptions.RefreshError and network errors
                    if "invalid_grant" in str(e):
                        raise NeedsAuth(f"YouTube token revoked/expired: {e}") from e
                    raise PublishError(f"YouTube token refresh failed: {e}") from e
                self.tokens.save(self.account.name, json.loads(creds.to_json()))
            else:
                raise NeedsAuth(f"YouTube token for {self.account.name!r} is invalid: re-run auth")
        return creds

    def _service(self):
        from googleapiclient.discovery import build
        return build("youtube", "v3", credentials=self._credentials(), cache_discovery=False)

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

    def check(self) -> str:
        resp = self._service().channels().list(part="snippet", mine=True).execute()
        items = resp.get("items") or []
        if not items:
            raise PermanentError("Token works but this Google account has no YouTube channel")
        return f"YouTube channel: {items[0]['snippet']['title']}"

    def publish(self, video_path: Path, caption: str, title: str) -> PublishResult:
        from googleapiclient.errors import HttpError
        from googleapiclient.http import MediaFileUpload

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
        media = MediaFileUpload(str(video_path), mimetype="video/*", chunksize=8 * 1024 * 1024,
                                resumable=True)
        try:
            request = self._service().videos().insert(part="snippet,status", body=body, media_body=media)
            response = None
            while response is None:
                _, response = request.next_chunk(num_retries=3)
        except HttpError as e:
            status = getattr(e.resp, "status", 0)
            msg = f"YouTube upload failed: HTTP {status}: {e}"
            if status in (401,):
                raise NeedsAuth(msg) from e
            if status == 403 and "quotaExceeded" in str(e):
                raise PublishError(msg + " (daily quota used up; will retry later)") from e
            if status >= 500 or status == 429:
                raise PublishError(msg) from e
            raise PermanentError(msg) from e
        except (OSError, TimeoutError) as e:
            raise PublishError(f"YouTube upload network error: {e}") from e
        vid = response["id"]
        return PublishResult(remote_id=vid, url=f"https://youtube.com/shorts/{vid}")
