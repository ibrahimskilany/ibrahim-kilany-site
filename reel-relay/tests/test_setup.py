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
        assert 'id="setup"' in page and "0 of 4 done" in page and "my.telegram.org" in page
        csrf = re.search(r'name="csrf" value="([^"]+)"', page).group(1)
        data = urllib.parse.urlencode({"csrf": csrf, "api_id": "42", "api_hash": "f" * 32,
                                       "tz": "Africa/Cairo"}).encode()
        urllib.request.urlopen(urllib.request.Request(base + "/tg_keys", data=data))
        assert relay.cfg.telegram.api_id == 42
        data = urllib.parse.urlencode({"csrf": csrf, "api_id": "x", "api_hash": "y"}).encode()
        urllib.request.urlopen(urllib.request.Request(base + "/tg_keys", data=data))
        page = urllib.request.urlopen(base + "/?partial=1").read().decode()
        assert "1 of 4 done" in page and "api_hash is 32 letters" not in page  # keys already saved: login step
        # connect link for an unknown account fails softly back to the page
        req = urllib.request.urlopen(base + "/connect/youtube?account=nope")
        assert req.status == 200
    finally:
        server.shutdown()
