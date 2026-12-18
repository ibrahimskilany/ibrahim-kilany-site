"""SQLite storage: downloaded videos, the per-account post queue, and Telegram read positions."""
from __future__ import annotations

import sqlite3
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS videos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id     INTEGER NOT NULL,
    message_id  INTEGER NOT NULL,
    chat_title  TEXT,
    file_path   TEXT NOT NULL,
    sha256      TEXT NOT NULL UNIQUE,
    caption     TEXT NOT NULL DEFAULT '',
    duration    REAL,
    width       INTEGER,
    height      INTEGER,
    created_at  TEXT NOT NULL,
    files_removed INTEGER NOT NULL DEFAULT 0,
    thumb_path  TEXT,
    UNIQUE (chat_id, message_id)
);
CREATE TABLE IF NOT EXISTS posts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id      INTEGER NOT NULL REFERENCES videos(id),
    account       TEXT NOT NULL,
    platform      TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',  -- pending | posting | done | failed | skipped
    scheduled_for TEXT NOT NULL,
    attempts      INTEGER NOT NULL DEFAULT 0,
    remote_id     TEXT,
    url           TEXT,
    error         TEXT,
    note          TEXT,
    posted_at     TEXT,
    UNIQUE (video_id, account)
);
CREATE INDEX IF NOT EXISTS posts_due ON posts (status, scheduled_for);
CREATE TABLE IF NOT EXISTS chat_state (
    chat_id          INTEGER PRIMARY KEY,
    last_message_id  INTEGER NOT NULL
);
"""


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def to_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def from_iso(s: str) -> datetime:
    return datetime.fromisoformat(s)


@dataclass
class Video:
    id: int
    chat_id: int
    message_id: int
    chat_title: str | None
    file_path: str
    sha256: str
    caption: str
    duration: float | None
    width: int | None
    height: int | None
    created_at: str
    files_removed: int
    thumb_path: str | None = None


@dataclass
class Post:
    id: int
    video_id: int
    account: str
    platform: str
    status: str
    scheduled_for: str
    attempts: int
    remote_id: str | None
    url: str | None
    error: str | None
    note: str | None
    posted_at: str | None


class Database:
    def __init__(self, path: Path | str):
        self._conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._conn.execute("PRAGMA foreign_keys=ON")
        self._conn.executescript(SCHEMA)
        cols = {r[1] for r in self._conn.execute("PRAGMA table_info(videos)")}
        if "thumb_path" not in cols:  # databases made before thumbnails existed
            self._conn.execute("ALTER TABLE videos ADD COLUMN thumb_path TEXT")
        self._lock = threading.RLock()

    def close(self) -> None:
        self._conn.close()

    def _q(self, sql: str, params: tuple = ()) -> sqlite3.Cursor:
        with self._lock:
            return self._conn.execute(sql, params)

    # ---- videos -----------------------------------------------------------
    def has_message(self, chat_id: int, message_id: int) -> bool:
        return self._q("SELECT 1 FROM videos WHERE chat_id=? AND message_id=?",
                       (chat_id, message_id)).fetchone() is not None

    def has_sha(self, sha256: str) -> bool:
        return self._q("SELECT 1 FROM videos WHERE sha256=?", (sha256,)).fetchone() is not None

    def add_video(self, *, chat_id: int, message_id: int, chat_title: str | None, file_path: str,
                  sha256: str, caption: str, duration: float | None = None,
                  width: int | None = None, height: int | None = None,
                  thumb_path: str | None = None) -> int:
        cur = self._q(
            "INSERT INTO videos (chat_id, message_id, chat_title, file_path, sha256, caption,"
            " duration, width, height, created_at, thumb_path) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (chat_id, message_id, chat_title, file_path, sha256, caption, duration, width, height,
             to_iso(utcnow()), thumb_path))
        return int(cur.lastrowid)

    def get_video(self, video_id: int) -> Video:
        row = self._q("SELECT * FROM videos WHERE id=?", (video_id,)).fetchone()
        if row is None:
            raise KeyError(video_id)
        return Video(**dict(row))

    def videos_ready_for_cleanup(self) -> list[Video]:
        rows = self._q(
            "SELECT v.* FROM videos v WHERE v.files_removed=0 AND NOT EXISTS ("
            " SELECT 1 FROM posts p WHERE p.video_id=v.id AND p.status IN ('pending','posting','failed'))"
        ).fetchall()
        return [Video(**dict(r)) for r in rows]

    def mark_files_removed(self, video_id: int) -> None:
        self._q("UPDATE videos SET files_removed=1 WHERE id=?", (video_id,))

    # ---- posts ------------------------------------------------------------
    def add_post(self, video_id: int, account: str, platform: str, scheduled_for: datetime) -> int:
        cur = self._q(
            "INSERT OR IGNORE INTO posts (video_id, account, platform, scheduled_for)"
            " VALUES (?,?,?,?)", (video_id, account, platform, to_iso(scheduled_for)))
        return int(cur.lastrowid or 0)

    def get_post(self, post_id: int) -> Post:
        row = self._q("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
        if row is None:
            raise KeyError(post_id)
        return Post(**dict(row))

    def last_scheduled_for(self, account: str) -> datetime | None:
        """Latest slot taken by a post of this account that is queued or already published."""
        row = self._q(
            "SELECT MAX(scheduled_for) AS m FROM posts WHERE account=? AND status IN"
            " ('pending','posting','done')", (account,)).fetchone()
        return from_iso(row["m"]) if row and row["m"] else None

    def scheduled_between(self, account: str, start: datetime, end: datetime) -> int:
        row = self._q(
            "SELECT COUNT(*) AS n FROM posts WHERE account=? AND status IN ('pending','posting','done')"
            " AND scheduled_for >= ? AND scheduled_for < ?",
            (account, to_iso(start), to_iso(end))).fetchone()
        return int(row["n"])

    def claim_due(self, now: datetime, max_attempts: int) -> Post | None:
        """Atomically move the oldest due post from pending to posting."""
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM posts WHERE status='pending' AND scheduled_for <= ? AND attempts < ?"
                " ORDER BY scheduled_for, id LIMIT 1", (to_iso(now), max_attempts)).fetchone()
            if row is None:
                return None
            self._conn.execute("UPDATE posts SET status='posting' WHERE id=?", (row["id"],))
            return Post(**{**dict(row), "status": "posting"})

    def mark_done(self, post_id: int, remote_id: str | None, url: str | None,
                  note: str | None = None) -> None:
        self._q("UPDATE posts SET status='done', remote_id=?, url=?, note=?, error=NULL, posted_at=?,"
                " attempts=attempts+1 WHERE id=?", (remote_id, url, note, to_iso(utcnow()), post_id))

    def skip(self, post_id: int) -> None:
        self._q("UPDATE posts SET status='skipped' WHERE id=? AND status IN ('pending','failed')",
                (post_id,))

    def mark_retry(self, post_id: int, error: str, retry_at: datetime) -> None:
        self._q("UPDATE posts SET status='pending', error=?, attempts=attempts+1, scheduled_for=?"
                " WHERE id=?", (error[:2000], to_iso(retry_at), post_id))

    def mark_failed(self, post_id: int, error: str, count_attempt: bool = True) -> None:
        self._q("UPDATE posts SET status='failed', error=?, attempts=attempts+? WHERE id=?",
                (error[:2000], 1 if count_attempt else 0, post_id))

    def requeue(self, post_id: int, when: datetime) -> None:
        self._q("UPDATE posts SET status='pending', attempts=0, error=NULL, scheduled_for=?"
                " WHERE id=? AND status IN ('failed','skipped')", (to_iso(when), post_id))

    def posts_for_video(self, video_id: int) -> list[Post]:
        rows = self._q("SELECT * FROM posts WHERE video_id=? ORDER BY id", (video_id,)).fetchall()
        return [Post(**dict(r)) for r in rows]

    def reschedule(self, post_id: int, when: datetime) -> None:
        self._q("UPDATE posts SET scheduled_for=? WHERE id=? AND status='pending'",
                (to_iso(when), post_id))

    def interrupted_posts(self) -> list[Post]:
        rows = self._q("SELECT * FROM posts WHERE status='posting'").fetchall()
        return [Post(**dict(r)) for r in rows]

    def list_posts(self, status: str | None = None, limit: int = 50,
                   order: str = "DESC") -> list[sqlite3.Row]:
        sql = ("SELECT p.*, v.chat_title, v.message_id, v.caption, v.thumb_path, v.duration"
               " FROM posts p"
               " JOIN videos v ON v.id = p.video_id")
        params: tuple = ()
        if status:
            sql += " WHERE p.status=?"
            params = (status,)
        direction = "ASC" if order.upper() == "ASC" else "DESC"
        sql += f" ORDER BY p.scheduled_for {direction}, p.id {direction} LIMIT ?"
        return self._q(sql, params + (limit,)).fetchall()

    def counts(self) -> Iterator[sqlite3.Row]:
        return iter(self._q("SELECT account, status, COUNT(*) AS n FROM posts"
                            " GROUP BY account, status ORDER BY account, status").fetchall())

    # ---- telegram read position ------------------------------------------
    def last_message_id(self, chat_id: int) -> int | None:
        row = self._q("SELECT last_message_id FROM chat_state WHERE chat_id=?", (chat_id,)).fetchone()
        return int(row[0]) if row else None

    def set_last_message_id(self, chat_id: int, message_id: int) -> None:
        self._q("INSERT INTO chat_state (chat_id, last_message_id) VALUES (?,?)"
                " ON CONFLICT(chat_id) DO UPDATE SET last_message_id=MAX(last_message_id, excluded.last_message_id)",
                (chat_id, message_id))
