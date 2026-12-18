import asyncio
from types import SimpleNamespace

from telethon.tl import types

from reelrelay.relay import Relay
from reelrelay.telegram_watcher import TelegramWatcher, passes_filters, video_info

from test_core import make_cfg


def fake_msg(mid, *, w=720, h=1280, dur=30, gif=False, text="caption"):
    doc = SimpleNamespace(attributes=[types.DocumentAttributeVideo(duration=dur, w=w, h=h)])
    return SimpleNamespace(id=mid, chat_id=-100, video=doc, gif=gif, video_note=None, sticker=None,
                           message=text)


def test_video_info_and_filters(tmp_path):
    cfg = make_cfg(tmp_path)
    cfg.telegram.max_duration = 60
    cfg.telegram.vertical_only = True
    assert video_info(fake_msg(1, gif=True)) is None
    assert video_info(SimpleNamespace(video=None, gif=None, video_note=None, sticker=None)) is None
    info = video_info(fake_msg(1))
    assert passes_filters(cfg, info) == (True, "")
    assert not passes_filters(cfg, video_info(fake_msg(2, dur=90)))[0]
    assert not passes_filters(cfg, video_info(fake_msg(3, w=1920, h=1080)))[0]


def test_handle_downloads_and_queues_once(tmp_path):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    relay = Relay(cfg)
    watcher = TelegramWatcher(cfg, relay)
    downloads = []

    async def download_media(message, file):
        downloads.append(message.id)
        with open(file, "wb") as f:
            f.write(f"video {message.id}".encode())
        return file

    watcher.client = SimpleNamespace(download_media=download_media)

    async def go():
        await watcher.handle(fake_msg(7, text="Hello https://t.me/x"), "Daily Reels")
        await watcher.handle(fake_msg(7), "Daily Reels")             # same message again
        await watcher.handle(fake_msg(8, gif=True), "Daily Reels")   # not a video post
    asyncio.run(go())

    assert downloads == [7]
    posts = relay.db.list_posts()
    assert len(posts) == 1 and posts[0]["chat_title"] == "Daily Reels"
    assert relay.db.last_message_id(-100) == 8
