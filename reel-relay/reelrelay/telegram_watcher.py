"""Watches your Telegram groups/channels (as your own user account) and downloads new videos."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path
from typing import Any

from telethon import TelegramClient, events, utils
from telethon.tl import types

from .config import Config
from .relay import Relay

log = logging.getLogger("reelrelay.telegram")


class NotLoggedIn(Exception):
    pass


def make_client(cfg: Config) -> TelegramClient:
    return TelegramClient(str(cfg.session_path), cfg.telegram.api_id, cfg.telegram.api_hash,
                          device_model="ReelRelay", app_version="1.0")


def video_info(message: Any) -> dict | None:
    """Return duration/size info if the message is a normal video post, else None."""
    if not message.video or message.gif or message.video_note or message.sticker:
        return None
    attr = next((a for a in message.video.attributes
                 if isinstance(a, types.DocumentAttributeVideo)), None)
    if attr is None:
        return None
    return {"duration": float(attr.duration or 0), "width": int(attr.w or 0), "height": int(attr.h or 0)}


def passes_filters(cfg: Config, info: dict) -> tuple[bool, str]:
    t = cfg.telegram
    d = info["duration"]
    if t.min_duration and d < t.min_duration:
        return False, f"too short ({d:.0f}s)"
    if t.max_duration and d > t.max_duration:
        return False, f"too long ({d:.0f}s)"
    if t.vertical_only and info["width"] and info["height"] and info["width"] >= info["height"]:
        return False, f"not vertical ({info['width']}x{info['height']})"
    return True, ""


class TelegramWatcher:
    def __init__(self, cfg: Config, relay: Relay):
        self.cfg = cfg
        self.relay = relay
        self.client = make_client(cfg)
        self.chat_ids: set[int] = set()
        self._lock = asyncio.Lock()   # download one video at a time

    async def handle(self, message: Any, chat_title: str | None) -> None:
        chat_id = message.chat_id
        try:
            info = video_info(message)
            if info is None or self.relay.db.has_message(chat_id, message.id):
                return
            ok, why = passes_filters(self.cfg, info)
            if not ok:
                log.info("Ignoring video %s in %s: %s", message.id, chat_title, why)
                return
            async with self._lock:
                tmp = self.cfg.videos_dir / f"tg-{abs(chat_id)}-{message.id}.part.mp4"
                log.info("Downloading video %s from %s…", message.id, chat_title)
                path = await self.client.download_media(message, file=str(tmp))
                if not path:
                    log.warning("Download of message %s returned nothing", message.id)
                    return
                thumb = None
                try:  # the preview frame Telegram stores with the video (used by the dashboard)
                    t = await self.client.download_media(
                        message, file=str(tmp.with_suffix(".jpg")), thumb=-1)
                    thumb = Path(t) if t else None
                except Exception:
                    log.debug("No thumbnail for message %s", message.id)
                self.relay.ingest(Path(path), chat_id=chat_id, message_id=message.id,
                                  chat_title=chat_title, caption=message.message or "",
                                  thumb=thumb, **info)
        finally:
            self.relay.db.set_last_message_id(chat_id, message.id)

    async def catch_up(self) -> None:
        """Pick up videos posted while the app was off (or the last N on first run)."""
        for chat in list(self.chat_ids):
            try:
                entity = await self.client.get_entity(chat)
            except Exception as e:
                log.warning("Can't catch up on chat %s: %s", chat, e)
                continue
            title = utils.get_display_name(entity)
            last = self.relay.db.last_message_id(chat)
            if last is None:
                limit = self.cfg.telegram.catch_up_limit
                if limit <= 0:
                    latest = await self.client.get_messages(entity, limit=1)
                    if latest:
                        self.relay.db.set_last_message_id(chat, latest[0].id)
                    continue
                msgs = await self.client.get_messages(entity, limit=limit)
                msgs = list(reversed(msgs))
            else:
                msgs = [m async for m in self.client.iter_messages(entity, min_id=last, reverse=True, limit=500)]
            if msgs:
                log.info("Catching up on %d message(s) in %s", len(msgs), title)
            for m in msgs:
                await self.handle(m, title)

    async def run(self) -> None:
        self.relay.telegram_status = "connecting"
        self.relay.telegram_authorized = None   # unknown until Telegram answers
        await self.client.connect()
        if not await self.client.is_user_authorized():
            self.relay.telegram_authorized = False
            self.relay.telegram_status = "not logged in yet"
            raise NotLoggedIn("Telegram is not logged in yet: use Setup in the dashboard")
        self.relay.telegram_authorized = True
        self.relay.tg_client = self.client
        await self.client.get_dialogs()  # makes numeric chat ids resolvable
        for chat in self.cfg.telegram.chats:
            try:
                entity = await self.client.get_entity(chat)
            except Exception as e:  # left the group, typo, etc.: keep watching the others
                log.warning("Can't open Telegram chat %s (%s); skipping it", chat, e)
                continue
            self.chat_ids.add(utils.get_peer_id(entity))
        if not self.chat_ids:
            self.relay.telegram_status = "connected, no groups picked yet"
            log.info("Telegram connected. Pick the groups to watch in Setup.")
            await self.client.run_until_disconnected()
            return

        @self.client.on(events.NewMessage(chats=list(self.chat_ids)))
        async def on_new(event: events.NewMessage.Event) -> None:
            chat = await event.get_chat()
            await self.handle(event.message, utils.get_display_name(chat))

        self.relay.telegram_status = f"watching {len(self.chat_ids)} chat(s)"
        log.info("Watching %d Telegram chat(s)", len(self.chat_ids))
        await self.catch_up()
        await self.client.run_until_disconnected()
