"""The engine: takes in videos, queues a post per account, and publishes them when due."""
from __future__ import annotations

import asyncio
import hashlib
import logging
import shutil
import threading
from datetime import timedelta
from pathlib import Path

from . import captions, scheduler
from .config import Account, Config, load_config
from .db import Database, Video, utcnow
from .publishers import NeedsAuth, PermanentError, PublishError, make_publisher
from .tokens import TokenStore

log = logging.getLogger("reelrelay")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


class Relay:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.db = Database(cfg.db_path)
        self.tokens = TokenStore(cfg.tokens_dir)
        self.paused = threading.Event()   # set = posting paused (downloading continues)
        self.wake = asyncio.Event()
        self._loop: asyncio.AbstractEventLoop | None = None
        self.telegram_event = asyncio.Event()   # set when Telegram settings or login change
        self.telegram_authorized: bool | None = None
        self.tg_client = None                   # the watcher's connected client, when running
        self.telegram_status = "not started"

    def reload(self) -> None:
        """Re-read config.yaml + settings.json (after changes made in the dashboard)."""
        if self.cfg.config_path is not None:
            self.cfg = load_config(self.cfg.config_path)

    def telegram_changed(self) -> None:
        """Ask the Telegram watcher to restart with the new settings; safe from any thread."""
        if self._loop is not None:
            self._loop.call_soon_threadsafe(self.telegram_event.set)

    def run_async(self, coro, timeout: float):
        """Run a coroutine on the app's event loop from another thread and wait for it."""
        if self._loop is None:
            coro.close()
            raise RuntimeError("The app is still starting; try again in a moment")
        return asyncio.run_coroutine_threadsafe(coro, self._loop).result(timeout)

    # ---- intake -------------------------------------------------------------
    def ingest(self, path: Path, *, chat_id: int, message_id: int, chat_title: str | None,
               caption: str, duration: float | None = None, width: int | None = None,
               height: int | None = None, thumb: Path | None = None) -> int | None:
        """Register a downloaded video and queue it for every enabled account.

        Returns the video id, or None if the same video was already seen (the file is removed).
        """
        digest = sha256_file(path)
        if self.db.has_sha(digest) or self.db.has_message(chat_id, message_id):
            log.info("Skipping duplicate video from %s (message %s)", chat_title or chat_id, message_id)
            path.unlink(missing_ok=True)
            if thumb:
                thumb.unlink(missing_ok=True)
            return None
        final = self.cfg.videos_dir / f"{digest[:16]}{path.suffix.lower() or '.mp4'}"
        if path.resolve() != final.resolve():
            shutil.move(str(path), final)
        thumb_path = None
        if thumb and thumb.is_file():
            thumbs = self.cfg.videos_dir / "thumbs"
            thumbs.mkdir(exist_ok=True)
            thumb_final = thumbs / f"{digest[:16]}.jpg"
            shutil.move(str(thumb), thumb_final)
            thumb_path = str(thumb_final)
        vid = self.db.add_video(chat_id=chat_id, message_id=message_id, chat_title=chat_title,
                                file_path=str(final), sha256=digest, caption=caption or "",
                                duration=duration, width=width, height=height,
                                thumb_path=thumb_path)
        now = utcnow()
        for acc in self.cfg.enabled_accounts:
            when = scheduler.next_time(acc, self.db, now, self.cfg.timezone)
            self.db.add_post(vid, acc.name, acc.platform, when)
            log.info("Queued video %s for %s at %s", vid, acc.name,
                     when.astimezone(self.cfg.timezone).strftime("%Y-%m-%d %H:%M"))
        self.notify()
        return vid

    def notify(self) -> None:
        """Wake the worker; safe to call from any thread."""
        if self._loop is not None:
            self._loop.call_soon_threadsafe(self.wake.set)

    def ingest_local_file(self, src: Path, caption: str = "", thumb_jpeg: bytes | None = None
                          ) -> int | None:
        """Queue a video file from this device (used by the dashboard upload and `add-file`)."""
        tmp = self.cfg.videos_dir / f"incoming-{src.name}"
        shutil.copy2(src, tmp)
        # local files get a synthetic chat id 0 and a unique negative message id
        msg_id = -int(utcnow().timestamp() * 1000)
        thumb = None
        if thumb_jpeg and thumb_jpeg[:3] == b"\xff\xd8\xff":  # only accept real JPEG data
            thumb = self.cfg.videos_dir / f"incoming-{msg_id}.jpg"
            thumb.write_bytes(thumb_jpeg)
        return self.ingest(tmp, chat_id=0, message_id=msg_id, chat_title="Added by hand",
                           caption=caption, thumb=thumb)

    # ---- posting ------------------------------------------------------------
    def recover_interrupted(self) -> None:
        """Posts left 'posting' by a crash may or may not have gone out: don't risk a double post."""
        for p in self.db.interrupted_posts():
            self.db.mark_failed(p.id, "The app stopped while this was posting. Check the account, "
                                      "then press Retry if it did not go out.", count_attempt=False)
            log.warning("Post %s (%s) was interrupted; marked failed for you to check", p.id, p.account)

    def _publish_one(self, account: Account, video: Video) -> tuple[str | None, str | None, str | None]:
        settings = {**self.cfg.captions}
        caption, title = captions.build(video.caption, account.platform, settings, account.caption)
        pub = make_publisher(account, self.tokens)
        res = pub.publish(Path(video.file_path), caption, title)
        return res.remote_id, res.url, res.note

    async def post_due_once(self) -> bool:
        """Publish one due post if there is one. Returns True if something was attempted."""
        if self.paused.is_set():
            return False
        post = self.db.claim_due(utcnow(), self.cfg.max_attempts)
        if post is None:
            return False
        try:
            account = self.cfg.account(post.account)
        except Exception:
            self.db.mark_failed(post.id, f"Account {post.account!r} is no longer in the config")
            return True
        video = self.db.get_video(post.video_id)
        if not Path(video.file_path).is_file():
            self.db.mark_failed(post.id, "Video file is missing from the data folder")
            return True
        log.info("Posting video %s to %s (%s)…", video.id, account.name, account.platform)
        try:
            remote_id, url, note = await asyncio.to_thread(self._publish_one, account, video)
        except (NeedsAuth, PermanentError) as e:
            self.db.mark_failed(post.id, str(e))
            log.error("Post %s to %s failed: %s", post.id, account.name, e)
        except Exception as e:  # PublishError and anything unexpected: retry with backoff
            attempts = post.attempts + 1
            if attempts >= self.cfg.max_attempts:
                self.db.mark_failed(post.id, f"Gave up after {attempts} tries: {e}")
                log.error("Post %s to %s failed for good: %s", post.id, account.name, e)
            else:
                retry_at = utcnow() + timedelta(minutes=5 * 2 ** (attempts - 1))
                self.db.mark_retry(post.id, str(e), retry_at)
                kind = "temporary error" if isinstance(e, PublishError) else "error"
                log.warning("Post %s to %s hit a %s (%s); retrying at %s", post.id, account.name,
                            kind, e, retry_at.astimezone(self.cfg.timezone).strftime("%H:%M"))
        else:
            self.db.mark_done(post.id, remote_id, url, note)
            log.info("Posted to %s: %s%s", account.name, url or remote_id, f" ({note})" if note else "")
        self.cleanup_files()
        return True

    def cleanup_files(self) -> None:
        if self.cfg.keep_files:
            return
        for v in self.db.videos_ready_for_cleanup():
            Path(v.file_path).unlink(missing_ok=True)
            self.db.mark_files_removed(v.id)

    async def worker(self) -> None:
        self._loop = asyncio.get_running_loop()
        self.recover_interrupted()
        while True:
            try:
                while await self.post_due_once():
                    pass
            except Exception:
                log.exception("Worker error")
            self.wake.clear()
            try:
                await asyncio.wait_for(self.wake.wait(), timeout=self.cfg.poll_seconds)
            except asyncio.TimeoutError:
                pass
