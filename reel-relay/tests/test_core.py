import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import responses

from reelrelay import captions, scheduler
from reelrelay.config import Account, ConfigError, Schedule, parse_config
from reelrelay.db import Database
from reelrelay.publishers import PermanentError, PublishResult
from reelrelay.publishers.instagram import InstagramPublisher
from reelrelay.publishers.tiktok import TikTokPublisher, chunk_plan, chunk_ranges
from reelrelay.relay import Relay
from reelrelay.tokens import TokenStore

TZ = ZoneInfo("Africa/Cairo")


def base_raw(tmp_path, accounts=None):
    return {
        "timezone": "Africa/Cairo",
        "data_dir": str(tmp_path / "data"),
        "telegram": {"api_id": "1", "api_hash": "x", "chats": [-100]},
        "accounts": accounts or [],
    }


def make_cfg(tmp_path, accounts=None):
    cfg = parse_config(base_raw(tmp_path, accounts), tmp_path)
    for d in (cfg.data_dir, cfg.videos_dir, cfg.tokens_dir):
        d.mkdir(parents=True, exist_ok=True)
    return cfg


# ---- config ---------------------------------------------------------------
def test_env_expansion_and_validation(tmp_path, monkeypatch):
    monkeypatch.setenv("MY_ID", "42")
    raw = base_raw(tmp_path)
    raw["telegram"]["api_id"] = "${MY_ID}"
    raw["dashboard"] = {"password": "${NOPE:-}"}
    cfg = parse_config(raw, tmp_path)
    assert cfg.telegram.api_id == 42 and cfg.dashboard_password == ""

    raw["accounts"] = [{"name": "a", "platform": "myspace"}]
    with pytest.raises(ConfigError):
        parse_config(raw, tmp_path)
    raw["accounts"] = [{"name": "a", "platform": "tiktok", "schedule": {"mode": "slots", "times": ["25:00"]}}]
    with pytest.raises(ConfigError):
        parse_config(raw, tmp_path)
    raw["accounts"] = []
    raw["dashboard"] = {"host": "0.0.0.0"}
    with pytest.raises(ConfigError, match="password"):
        parse_config(raw, tmp_path)


# ---- captions -------------------------------------------------------------
def test_caption_cleaning_and_youtube_title():
    src = "Funny cat 😺 join @spamchannel https://t.me/xyz\nmore text"
    cap, title = captions.build(src, "youtube", {"hashtags": ["#cats"]})
    assert "t.me" not in cap and "@spamchannel" not in cap
    assert "#cats" in cap and "#Shorts" in cap
    assert title.startswith("Funny cat") and title.endswith("#Shorts") and len(title) <= 100

    long_title, _ = "x" * 300, None
    _, t = captions.build(long_title, "youtube", {})
    assert len(t) <= 100


def test_instagram_hashtag_cap_and_length():
    src = " ".join(f"#t{i}" for i in range(40))
    cap, title = captions.build(src, "instagram", {})
    assert cap.count("#") == 30 and title == ""
    cap, _ = captions.build("a" * 5000, "tiktok", {})
    assert len(cap) == 2200


# ---- scheduler ------------------------------------------------------------
def acct(mode="immediate", **kw):
    return Account(name="acc", platform="tiktok", schedule=Schedule(mode=mode, **kw))


def test_slots_schedule_fills_successive_slots(tmp_path):
    db = Database(tmp_path / "db.sqlite")
    a = acct("slots", times=["18:00", "09:00"])
    now = datetime(2026, 1, 5, 10, 0, tzinfo=TZ)
    vid = db.add_video(chat_id=1, message_id=1, chat_title="g", file_path="f", sha256="s1", caption="")
    got = []
    for i in range(3):
        t = scheduler.next_time(a, db, now, TZ)
        db.add_post(vid + i if i == 0 else db.add_video(chat_id=1, message_id=10 + i, chat_title="g",
                    file_path="f", sha256=f"s{10+i}", caption=""), "acc", "tiktok", t)
        got.append(t.astimezone(TZ).strftime("%d %H:%M"))
    assert got == ["05 18:00", "06 09:00", "06 18:00"]


def test_interval_and_max_per_day(tmp_path):
    db = Database(tmp_path / "db.sqlite")
    a = acct("interval", minutes=60, max_per_day=2)
    now = datetime(2026, 1, 5, 22, 0, tzinfo=TZ)
    times = []
    for i in range(3):
        v = db.add_video(chat_id=1, message_id=i, chat_title="g", file_path="f", sha256=f"h{i}", caption="")
        t = scheduler.next_time(a, db, now, TZ)
        db.add_post(v, "acc", "tiktok", t)
        times.append(t.astimezone(TZ).strftime("%d %H:%M"))
    # 22:00 and 23:00 fill Jan 5; the third rolls to the start of Jan 6
    assert times == ["05 22:00", "05 23:00", "06 00:00"]


def test_immediate_with_delay(tmp_path):
    db = Database(tmp_path / "db.sqlite")
    now = datetime(2026, 1, 5, 12, 0, tzinfo=timezone.utc)
    assert scheduler.next_time(acct(delay_minutes=15), db, now, TZ) == now + timedelta(minutes=15)


# ---- TikTok chunking --------------------------------------------------------
@pytest.mark.parametrize("size", [1, 4 * 2**20, 5 * 2**20, 10 * 2**20, 10 * 2**20 + 1, 57_000_123, 700 * 2**20])
def test_chunk_plan_covers_file(size):
    chunk, count = chunk_plan(size)
    assert count == max(1, size // chunk) or size <= chunk
    rng = chunk_ranges(size, chunk, count)
    assert rng[0][0] == 0 and rng[-1][1] == size - 1
    assert sum(e - s + 1 for s, e in rng) == size
    if size >= 5 * 2**20 and count > 1:
        assert all(e - s + 1 >= 5 * 2**20 for s, e in rng)
        assert rng[-1][1] - rng[-1][0] + 1 < 2 * chunk


# ---- relay: ingest, dedupe, posting, retries ----------------------------------
def video_file(tmp_path, name="a.mp4", data=b"video-bytes"):
    p = tmp_path / name
    p.write_bytes(data)
    return p


def test_ingest_dedupes_and_queues_every_account(tmp_path):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"},
                              {"name": "tt", "platform": "tiktok", "enabled": False}])
    relay = Relay(cfg)
    vid = relay.ingest(video_file(tmp_path), chat_id=-100, message_id=5, chat_title="G", caption="hi")
    assert vid
    assert [p["account"] for p in relay.db.list_posts()] == ["yt"]
    again = relay.ingest(video_file(tmp_path, "b.mp4"), chat_id=-100, message_id=6, chat_title="G", caption="")
    assert again is None and not (tmp_path / "b.mp4").exists()


def test_post_success_failure_and_retry(tmp_path, monkeypatch):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    relay = Relay(cfg)
    relay.ingest(video_file(tmp_path), chat_id=-100, message_id=1, chat_title="G", caption="hello")

    calls = []

    class Flaky:
        def __init__(self, *a):
            pass

        def publish(self, path, caption, title):
            calls.append((path, caption, title))
            if len(calls) == 1:
                raise ConnectionError("network down")
            return PublishResult("abc", "https://youtube.com/shorts/abc")

    monkeypatch.setattr("reelrelay.relay.make_publisher", lambda a, t: Flaky())
    assert asyncio.run(relay.post_due_once())
    post = relay.db.list_posts()[0]
    assert post["status"] == "pending" and post["attempts"] == 1 and "network down" in post["error"]
    assert not asyncio.run(relay.post_due_once())  # not due yet (backoff)

    relay.db.reschedule(post["id"], datetime.now(timezone.utc))
    assert asyncio.run(relay.post_due_once())
    post = relay.db.list_posts()[0]
    assert post["status"] == "done" and post["url"].endswith("abc")
    assert "hello" in calls[-1][1] and "#Shorts" in calls[-1][2]
    # every account posted: the file is cleaned up
    assert not any(cfg.videos_dir.iterdir())


def test_permanent_error_fails_and_keeps_file(tmp_path, monkeypatch):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    relay = Relay(cfg)
    relay.ingest(video_file(tmp_path), chat_id=-100, message_id=1, chat_title="G", caption="")

    class Bad:
        def publish(self, *a):
            raise PermanentError("video rejected")

    monkeypatch.setattr("reelrelay.relay.make_publisher", lambda a, t: Bad())
    asyncio.run(relay.post_due_once())
    post = relay.db.list_posts()[0]
    assert post["status"] == "failed"
    assert any(cfg.videos_dir.iterdir())  # kept so Retry can work


def test_interrupted_post_is_not_reposted(tmp_path):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    relay = Relay(cfg)
    relay.ingest(video_file(tmp_path), chat_id=-100, message_id=1, chat_title="G", caption="")
    relay.db.claim_due(datetime.now(timezone.utc), 4)
    relay.recover_interrupted()
    assert relay.db.list_posts()[0]["status"] == "failed"


def test_paused_blocks_posting(tmp_path):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    relay = Relay(cfg)
    relay.ingest(video_file(tmp_path), chat_id=-100, message_id=1, chat_title="G", caption="")
    relay.paused.set()
    assert not asyncio.run(relay.post_due_once())


# ---- publishers over HTTP (mocked) ---------------------------------------------
@responses.activate
def test_instagram_flow(tmp_path, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    acc = Account(name="ig", platform="instagram",
                  options={"ig_user_id": "17841", "access_token": "TOKEN", "api_version": "v23.0"})
    pub = InstagramPublisher(acc, TokenStore(tmp_path))
    g = "https://graph.facebook.com/v23.0"
    responses.post(f"{g}/17841/media", json={"id": "C1", "uri": "https://rupload.facebook.com/ig-api-upload/v23.0/C1"})
    responses.post("https://rupload.facebook.com/ig-api-upload/v23.0/C1", json={"success": True})
    responses.get(f"{g}/C1", json={"status_code": "IN_PROGRESS"})
    responses.get(f"{g}/C1", json={"status_code": "FINISHED"})
    responses.post(f"{g}/17841/media_publish", json={"id": "M9"})
    responses.get(f"{g}/M9", json={"permalink": "https://instagram.com/reel/xyz"})

    res = pub.publish(video_file(tmp_path), "cap", "")
    assert res.remote_id == "M9" and res.url.endswith("xyz")
    create = responses.calls[0].request
    assert "media_type=REELS" in create.body and "upload_type=resumable" in create.body
    up = responses.calls[1].request
    assert up.headers["Authorization"] == "OAuth TOKEN" and up.headers["file_size"] == "11"


@responses.activate
def test_tiktok_flow_refreshes_token_and_falls_back_to_private(tmp_path, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    store = TokenStore(tmp_path)
    store.save("tt", {"access_token": "old", "refresh_token": "R",
                      "expires_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()})
    acc = Account(name="tt", platform="tiktok", options={"client_key": "k", "client_secret": "s"})
    pub = TikTokPublisher(acc, store)
    api = "https://open.tiktokapis.com"
    ok = {"error": {"code": "ok"}}
    responses.post(f"{api}/v2/oauth/token/", json={"access_token": "new", "refresh_token": "R2",
                                                   "expires_in": 86400, "open_id": "o"})
    responses.post(f"{api}/v2/post/publish/creator_info/query/",
                   json={**ok, "data": {"privacy_level_options": ["SELF_ONLY"], "creator_username": "me"}})
    responses.post(f"{api}/v2/post/publish/video/init/",
                   json={**ok, "data": {"publish_id": "P1", "upload_url": "https://up.tiktok/x"}})
    responses.put("https://up.tiktok/x", status=201)
    responses.post(f"{api}/v2/post/publish/status/fetch/", json={**ok, "data": {"status": "PROCESSING_UPLOAD"}})
    responses.post(f"{api}/v2/post/publish/status/fetch/",
                   json={**ok, "data": {"status": "PUBLISH_COMPLETE", "publicaly_available_post_id": [777]}})

    res = pub.publish(video_file(tmp_path), "caption #x", "")
    assert res.remote_id == "777" and "private" in res.note
    init = json.loads(responses.calls[2].request.body)
    assert init["post_info"]["privacy_level"] == "SELF_ONLY"
    assert init["source_info"] == {"source": "FILE_UPLOAD", "video_size": 11, "chunk_size": 11,
                                   "total_chunk_count": 1}
    assert responses.calls[2].request.headers["Authorization"] == "Bearer new"
    assert store.load("tt")["refresh_token"] == "R2"
    assert responses.calls[3].request.headers["Content-Range"] == "bytes 0-10/11"


@responses.activate
def test_tiktok_api_error_is_permanent(tmp_path):
    store = TokenStore(tmp_path)
    store.save("tt", {"access_token": "a", "expires_at": (datetime.now(timezone.utc) + timedelta(hours=5)).isoformat()})
    pub = TikTokPublisher(Account(name="tt", platform="tiktok"), store)
    responses.post("https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
                   json={"error": {"code": "unaudited_client_can_only_post_to_private_accounts", "message": "m"}})
    with pytest.raises(PermanentError):
        pub.publish(video_file(tmp_path), "c", "")


@responses.activate
def test_youtube_resumable_upload(tmp_path, monkeypatch):
    from reelrelay.publishers import youtube as yt
    monkeypatch.setattr(yt, "CHUNK", 4)
    store = TokenStore(tmp_path)
    store.save("yt", {"token": "AT", "refresh_token": "R", "client_id": "c", "client_secret": "s",
                      "expiry": (datetime.now(timezone.utc) + timedelta(hours=1)).replace(tzinfo=None).isoformat()})
    pub = yt.YouTubePublisher(Account(name="yt", platform="youtube"), store)
    responses.post(yt.UPLOAD, status=200, headers={"Location": "https://up.example/session"})
    responses.put("https://up.example/session", status=308, headers={"Range": "bytes=0-3"})
    responses.put("https://up.example/session", status=308, headers={"Range": "bytes=0-7"})
    responses.put("https://up.example/session", status=200, json={"id": "VID123"})
    res = pub.publish(video_file(tmp_path), "desc", "Title #Shorts")   # 11 bytes in 4-byte chunks
    assert res.url == "https://youtube.com/shorts/VID123"
    start = responses.calls[0].request
    assert start.headers["Authorization"] == "Bearer AT" and start.headers["X-Upload-Content-Length"] == "11"
    assert json.loads(start.body)["snippet"]["title"] == "Title #Shorts"
    assert [c.request.headers["Content-Range"] for c in responses.calls[1:]] == \
        ["bytes 0-3/11", "bytes 4-7/11", "bytes 8-10/11"]


@responses.activate
def test_youtube_quota_is_retried_later_and_bad_request_is_permanent(tmp_path):
    from reelrelay.publishers import youtube as yt
    from reelrelay.publishers import PublishError
    store = TokenStore(tmp_path)
    store.save("yt", {"token": "AT", "refresh_token": "R", "client_id": "c", "client_secret": "s",
                      "expiry": (datetime.now(timezone.utc) + timedelta(hours=1)).replace(tzinfo=None).isoformat()})
    pub = yt.YouTubePublisher(Account(name="yt", platform="youtube"), store)
    responses.post(yt.UPLOAD, status=403, json={"error": {"message": "quota", "errors": [{"reason": "quotaExceeded"}]}})
    with pytest.raises(PublishError) as e:
        pub.publish(video_file(tmp_path), "d", "t")
    assert not isinstance(e.value, PermanentError)
    responses.replace(responses.POST, yt.UPLOAD, status=400,
                      json={"error": {"message": "bad title", "errors": [{"reason": "invalidTitle"}]}})
    with pytest.raises(PermanentError):
        pub.publish(video_file(tmp_path), "d", "t")
