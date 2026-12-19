import asyncio
import json
import re
import threading
import urllib.parse
import urllib.request
from types import SimpleNamespace

import pytest
import responses

from reelrelay.config import load_config, read_settings
from reelrelay.dashboard import LogBuffer, start_dashboard
from reelrelay.relay import Relay
from reelrelay.wizard import SetupError, Wizard


@pytest.fixture
def relay(tmp_path):
    cfg = load_config(tmp_path / "config.yaml")   # no config.yaml at all: everything from Setup
    r = Relay(cfg)
    loop = asyncio.new_event_loop()
    t = threading.Thread(target=loop.run_forever, daemon=True)
    t.start()
    r._loop = loop
    yield r
    loop.call_soon_threadsafe(loop.stop)


def test_runs_without_config_file(relay):
    assert not relay.cfg.telegram_ready and relay.cfg.accounts == []
    assert relay.cfg.timezone.key == "UTC"


def test_settings_overlay_beats_config_yaml(tmp_path, monkeypatch):
    monkeypatch.setenv("TG_HASH", "a" * 32)
    (tmp_path / "config.yaml").write_text(
        "timezone: UTC\ntelegram: {api_id: 5, api_hash: '${TG_HASH}', chats: [-1]}\n"
        "accounts:\n  - {name: yt, platform: youtube}\n")
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "settings.json").write_text(json.dumps({
        "timezone": "Africa/Cairo", "telegram": {"chats": [-2, -3]},
        "accounts": [{"name": "tt", "platform": "tiktok", "options": {"client_key": "$NOT_EXPANDED"}}]}))
    cfg = load_config(tmp_path / "config.yaml")
    assert cfg.telegram.api_hash == "a" * 32 and cfg.telegram.chats == [-2, -3]
    assert cfg.timezone.key == "Africa/Cairo"
    assert [(a.name, a.source) for a in cfg.accounts] == [("yt", "config"), ("tt", "app")]
    assert cfg.account("tt").options["client_key"] == "$NOT_EXPANDED"


def test_telegram_keys_validation_and_save(relay):
    w = Wizard(relay)
    with pytest.raises(SetupError):
        w.save_telegram_keys("abc", "x")
    with pytest.raises(SetupError):
        w.save_telegram_keys("123", "tooshort")
    w.save_telegram_keys(" 1234567 ", "0123456789abcdef0123456789ABCDEF", "Africa/Cairo")
    assert relay.cfg.telegram_ready and relay.cfg.telegram.api_id == 1234567
    assert relay.cfg.timezone.key == "Africa/Cairo"
    assert w.steps() == {"keys": True, "login": False, "groups": False, "accounts": False}


def test_telegram_login_with_two_step_password(relay, monkeypatch):
    from telethon.errors import SessionPasswordNeededError
    w = Wizard(relay)
    w.save_telegram_keys("1", "0" * 32)
    calls = []

    class FakeClient:
        def __init__(self):
            self.connected = False

        def is_connected(self):
            return self.connected

        async def connect(self):
            self.connected = True

        async def disconnect(self):
            self.connected = False

        async def send_code_request(self, phone):
            calls.append(("code", phone))
            return SimpleNamespace(phone_code_hash="HASH")

        async def sign_in(self, phone=None, code=None, phone_code_hash=None, password=None):
            calls.append(("sign_in", phone, code, phone_code_hash, password))
            if password is None:
                raise SessionPasswordNeededError(request=None)
            if password != "secret":
                raise ValueError("bad password")

        async def __call__(self, request):
            return SimpleNamespace(hint="pet name")

    fake = FakeClient()
    monkeypatch.setattr("reelrelay.telegram_watcher.make_client", lambda cfg: fake)
    with pytest.raises(SetupError):
        w.send_code("12")
    w.send_code("+20 100 123 4567")
    assert w.tg_stage == "code" and calls[0] == ("code", "+201001234567")
    w.sign_in_code("1 2 3 4 5")
    assert w.tg_stage == "password" and w.tg_hint == "pet name"
    with pytest.raises(SetupError):
        w.sign_in_password("nope")
    w.sign_in_password("secret")
    assert w.tg_stage == "done" and relay.telegram_authorized and not fake.connected


def test_accounts_schedule_and_remove(relay):
    w = Wizard(relay)
    with pytest.raises(SetupError, match="client_secret"):
        w.add_account("youtube", {"name": "YouTube", "mode": "immediate"})
    secret = (None, json.dumps({"installed": {"client_id": "x", "client_secret": "y"}}).encode())
    name = w.add_account("youtube", {"name": "My Channel!", "client_secret": ("c.json", secret[1]),
                                     "mode": "slots", "times": "9:00, 18.30 and 21:05", "privacy": "unlisted"})
    assert name == "My_Channel"
    acc = relay.cfg.account(name)
    assert acc.schedule.times == ["09:00", "18:30", "21:05"] and acc.options["privacy"] == "unlisted"
    assert (relay.cfg.data_dir / "secrets" / "My_Channel_client_secret.json").is_file()
    assert w.add_account("youtube", {"name": "My Channel", "client_secret": ("c.json", secret[1])}) == "My_Channel_2"

    with pytest.raises(SetupError, match="https"):
        w.add_account("tiktok", {"client_key": "k", "client_secret": "s", "redirect_uri": "http://x"})
    with pytest.raises(SetupError, match="at least one time"):
        w.add_account("tiktok", {"client_key": "k", "client_secret": "s", "redirect_uri": "https://x",
                                 "mode": "slots", "times": ""})
    tt = w.add_account("tiktok", {"client_key": "k", "client_secret": "s", "redirect_uri": "https://me.dev/cb",
                                  "mode": "interval", "hours": "1.5", "max_per_day": "4"})
    s = relay.cfg.account(tt).schedule
    assert (s.mode, s.minutes, s.max_per_day) == ("interval", 90, 4)
    w.update_schedule(tt, {"mode": "immediate"})
    assert relay.cfg.account(tt).schedule.mode == "immediate"
    url = w.tiktok_start(tt)
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    assert q["client_key"] == ["k"] and q["redirect_uri"] == ["https://me.dev/cb"]

    w.remove_account(name)
    assert name not in [a.name for a in relay.cfg.accounts]
    assert len(read_settings(relay.cfg.data_dir)["accounts"]) == 2


@responses.activate
def test_instagram_token_picks_single_account(relay):
    w = Wizard(relay)
    g = "https://graph.facebook.com/v23.0"
    responses.get(f"{g}/oauth/access_token", json={"access_token": "LONG", "expires_in": 5184000})
    responses.get(f"{g}/me/accounts", json={"data": [
        {"name": "Page", "instagram_business_account": {"id": "1784", "username": "me.reels"}},
        {"name": "Other page"}]})
    name = w.add_account("instagram", {"app_id": "1", "app_secret": "2", "token": "SHORT", "mode": "immediate"})
    assert relay.cfg.account(name).options["ig_user_id"] == "1784"
    assert relay.tokens.load(name)["access_token"] == "LONG"
    assert w.connected(name) and w.take(name)[1].endswith("@me.reels")


def test_captions_and_chats(relay):
    w = Wizard(relay)
    w.save_captions({"hashtags": "#reels viral, #fun", "strip_links": "on"})
    assert relay.cfg.captions["hashtags"] == ["#reels", "#viral", "#fun"]
    assert relay.cfg.captions["strip_links"] and not relay.cfg.captions["strip_mentions"]
    w.save_chats(["-1001", "-1002", "junk"])
    assert relay.cfg.telegram.chats == [-1001, -1002]


def test_setup_screens_over_http(relay):
    relay.cfg.dashboard_port = 0
    server = start_dashboard(relay, LogBuffer())
    base = f"http://127.0.0.1:{server.server_address[1]}"
    try:
        page = urllib.request.urlopen(base + "/").read().decode()
        assert 'id="setup"' in page and "Step 1 of 3" in page and "Send me a code" in page
        assert 'class="tabbar"' not in page and "Up next" not in page   # nothing else while setting up
        csrf = re.search(r'name="csrf" value="([^"]+)"', page).group(1)
        data = urllib.parse.urlencode({"csrf": csrf, "api_id": "42", "api_hash": "f" * 32,
                                       "tz": "Africa/Cairo"}).encode()
        urllib.request.urlopen(urllib.request.Request(base + "/tg_keys", data=data))
        assert relay.cfg.telegram.api_id == 42
        data = urllib.parse.urlencode({"csrf": csrf, "api_id": "x", "api_hash": "y"}).encode()
        urllib.request.urlopen(urllib.request.Request(base + "/tg_keys", data=data))
        page = urllib.request.urlopen(base + "/?partial=1").read().decode()
        assert "Step 1 of 3" in page and "api_hash is 32 letters" not in page  # keys already saved: login step
        assert "I already have an api_id" not in page
        # connect link for an unknown account fails softly back to the page
        req = urllib.request.urlopen(base + "/connect/youtube?account=nope")
        assert req.status == 200
    finally:
        server.shutdown()


APPS_EMPTY = """<form id="app_create_form" action="/apps/create"><input type="hidden" name="hash" value="abc&amp;123"/>
<input name="app_title"><input name="app_shortname"><input name="app_url">
<input type="radio" name="app_platform" value="android"><input type="radio" name="app_platform" value="desktop">
<textarea name="app_desc"></textarea><button type="submit">Create</button></form>"""
APPS_NEW_LAYOUT = """<div class="row"><div class="k">api_id</div><div class="v"><span>31415926</span>
<button data-copy="31415926">Copy</button></div></div><div class="row"><div class="k">api_hash</div>
<div class="v"><span class="spoiler" id="h" data-value="abcdefabcdefabcdefabcdefabcdef12"></span>
<button data-reveal="#h">Show</button></div></div>"""
APPS_DONE = """<div class="form-group"><label for="app_id">App api_id:</label>
<div class="col-md-7"><span class="form-control input-xlarge uneditable-input" onclick="this.select();"><strong>7654321</strong></span></div></div>
<div class="form-group"><label for="app_hash">App api_hash:</label>
<div class="col-md-7"><span class="form-control input-xlarge uneditable-input" onclick="this.select();">0123456789abcdef0123456789abcdef</span></div></div>"""


@responses.activate
def test_keys_come_from_my_telegram_org(relay, monkeypatch):
    from reelrelay.mytelegram import parse_create_hash, parse_keys
    assert parse_keys(APPS_DONE) == (7654321, "0123456789abcdef0123456789abcdef")
    assert parse_keys(APPS_EMPTY) is None and parse_create_hash(APPS_EMPTY) == "abc&123"
    assert parse_keys(APPS_NEW_LAYOUT) == (31415926, "abcdefabcdefabcdefabcdefabcdef12")

    base = "https://my.telegram.org"
    responses.post(f"{base}/auth/send_password", json={"random_hash": "RH"})
    responses.post(f"{base}/auth/login", body="Invalid confirmation code!")
    responses.post(f"{base}/auth/login", body="true")
    responses.get(f"{base}/apps", body=APPS_EMPTY)
    responses.post(f"{base}/apps/create", body="")
    responses.get(f"{base}/apps", body=APPS_DONE)
    sent = []

    def fake_send(self, phone):
        sent.append((phone, self.cfg.telegram.api_id))
        self.tg_phone, self.tg_stage = phone, "code"
    w = Wizard(relay)
    w.send_code("0020 100 123 4567")
    assert w.tg_stage == "web_code" and w.tg_phone == "+201001234567"
    assert "phone=%2B201001234567" in responses.calls[0].request.body
    with pytest.raises(SetupError, match="code didn't work"):
        w.web_code("wrong")
    monkeypatch.setattr(Wizard, "send_code", fake_send)
    w.web_code("aBcD3fGh1jK", "Africa/Cairo")
    assert relay.cfg.telegram.api_id == 7654321
    assert relay.cfg.telegram.api_hash == "0123456789abcdef0123456789abcdef"
    assert sent == [("+201001234567", 7654321)] and w.tg_stage == "code"
    create = [c for c in responses.calls if c.request.url.endswith("/apps/create")][0]
    body = urllib.parse.parse_qs(create.request.body)
    assert body["hash"] == ["abc&123"] and body["app_platform"] == ["desktop"]
    assert "telegram" not in body["app_title"][0].lower() and len(body["app_title"][0]) >= 5
    assert re.fullmatch(r"reelrelay\d{6}", body["app_shortname"][0])


@responses.activate
def test_uploadpost_easy_way(relay, tmp_path):
    from reelrelay.publishers import make_publisher
    from reelrelay.publishers.base import NeedsAuth, PublishError
    from reelrelay.publishers.uploadpost import API, UploadPostPublisher

    w = Wizard(relay)
    responses.get(f"{API}/uploadposts/me", json={"success": True, "plan": "Basic"})
    responses.get(f"{API}/uploadposts/users/reelrelay", status=404, json={"success": False, "message": "Not found"})
    responses.post(f"{API}/uploadposts/users", status=201, json={"success": True})
    with pytest.raises(SetupError):
        w.uploadpost_key("short")
    w.uploadpost_key("  up_key_1234567890  ")
    assert w.uploadpost_ready()
    assert responses.calls[0].request.headers["Authorization"] == "Apikey up_key_1234567890"
    assert json.loads(responses.calls[2].request.body) == {"username": "reelrelay"}

    responses.post(f"{API}/uploadposts/users/generate-jwt", json={"success": True, "access_url": "https://connect.example/x"})
    assert w.uploadpost_connect_url("http://127.0.0.1:8765/uploadpost/done") == "https://connect.example/x"
    sent = json.loads(responses.calls[-1].request.body)
    assert sent["platforms"] == ["youtube", "instagram", "tiktok"] and sent["redirect_url"].endswith("/uploadpost/done")

    responses.get(f"{API}/uploadposts/users/reelrelay", json={"success": True, "profile": {
        "username": "reelrelay", "social_accounts": {"youtube": {"handle": "@mychan"}, "tiktok": {"handle": "me"},
                                                     "instagram": None}}})
    assert w.uploadpost_sync() == ["YouTube", "TikTok"]
    assert w.uploadpost_sync() == []                       # nothing twice
    acc = relay.cfg.account("TikTok")
    assert acc.options["via"] == "uploadpost" and acc.schedule.mode == "immediate"
    assert w.steps()["accounts"] and w.connected("YouTube")

    pub = make_publisher(acc, relay.tokens)
    assert isinstance(pub, UploadPostPublisher)
    pub.poll_every = 0
    assert pub.check() == "Connected through Upload-Post: me"
    video = tmp_path / "v.mp4"
    video.write_bytes(b"video-bytes")
    responses.post(f"{API}/upload", json={"success": True, "request_id": "R1"})
    responses.get(f"{API}/uploadposts/status", json={"status": "in_progress", "results": []})
    responses.get(f"{API}/uploadposts/status", json={"status": "completed", "results": [
        {"platform": "tiktok", "success": True, "post_url": "https://tiktok.com/@me/video/1", "platform_post_id": "1"}]})
    res = pub.publish(video, "Nice clip #fun", "Nice clip")
    assert res.url == "https://tiktok.com/@me/video/1" and res.remote_id == "1"
    up = next(c for c in responses.calls if c.request.url == f"{API}/upload")
    body = up.request.body
    for part in (b'name="user"', b"reelrelay", b'name="platform[]"', b"tiktok", b"video-bytes",
                 b'name="tiktok_title"', b"Nice clip #fun", b"PUBLIC_TO_EVERYONE", b'name="async_upload"'):
        assert part in body

    responses.replace(responses.POST, f"{API}/upload", json={"success": True, "results": {
        "tiktok": {"success": False, "error": "Video too short"}}})
    with pytest.raises(PublishError, match="too short"):
        pub.publish(video, "x", "x")
    responses.replace(responses.POST, f"{API}/upload", json={"success": True, "results": {
        "tiktok": {"success": False, "error": "TikTok token expired, reauth required"}}})
    with pytest.raises(NeedsAuth):
        pub.publish(video, "x", "x")
    responses.replace(responses.POST, f"{API}/upload", status=401, json={"message": "Invalid or expired token"})
    with pytest.raises(NeedsAuth):
        pub.publish(video, "x", "x")

    w.uploadpost_forget()
    assert not w.uploadpost_ready() and not [a for a in relay.cfg.accounts if a.options.get("via")]


def test_step_three_offers_the_easy_way(relay, monkeypatch):
    relay.cfg.dashboard_port = 0
    w = Wizard(relay)
    w.save_telegram_keys("1", "0" * 32)
    w.save_chats(["-1001"])
    relay.telegram_authorized = True
    server = start_dashboard(relay, LogBuffer())
    base = f"http://127.0.0.1:{server.server_address[1]}"
    try:
        page = urllib.request.urlopen(base + "/").read().decode()
        assert "Step 3 of 3" in page and "Upload-Post API key" in page and "your own developer apps" in page
    finally:
        server.shutdown()
