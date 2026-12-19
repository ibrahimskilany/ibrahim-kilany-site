import re
import urllib.parse
import urllib.request

import pytest

from reelrelay.dashboard import LogBuffer, start_dashboard
from reelrelay.relay import Relay

from test_core import make_cfg


@pytest.fixture
def running(tmp_path):
    cfg = make_cfg(tmp_path, [{"name": "yt", "platform": "youtube"}])
    cfg.dashboard_port = 0  # any free port
    relay = Relay(cfg)
    server = start_dashboard(relay, LogBuffer())
    base = f"http://127.0.0.1:{server.server_address[1]}"
    yield relay, base
    server.shutdown()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def post(url, fields=None, body=None, ctype=None):
    data = body if body is not None else urllib.parse.urlencode(fields or {}).encode()
    req = urllib.request.Request(url, data=data, method="POST")
    if ctype:
        req.add_header("Content-Type", ctype)
    opener = urllib.request.build_opener(NoRedirect)
    try:
        return opener.open(req).status
    except urllib.error.HTTPError as e:
        return e.code


def test_page_pause_upload_and_csrf(running, tmp_path, monkeypatch):
    relay, base = running
    html = urllib.request.urlopen(base + "/").read().decode()
    assert "Step 1 of 3" in html and "Up next" not in html     # setup comes first, alone
    monkeypatch.setattr("reelrelay.wizard.Wizard.complete", lambda self: True)
    html = urllib.request.urlopen(base + "/").read().decode()
    assert "Up next" in html and "Your accounts" in html and "Settings" in html
    csrf = re.search(r'name="csrf" value="([^"]+)"', html).group(1)

    assert post(base + "/pause", {"csrf": "wrong"}) == 403
    assert not relay.paused.is_set()
    assert post(base + "/pause", {"csrf": csrf}) == 303
    assert relay.paused.is_set()

    boundary = "XyZ"
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"csrf\"\r\n\r\n{csrf}\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"caption\"\r\n\r\nHand made\r\n"
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"video\"; filename=\"clip.mp4\"\r\n"
            f"Content-Type: video/mp4\r\n\r\n").encode() + b"\x00\x01binary\r\n\xff" + \
        f"\r\n--{boundary}--\r\n".encode()
    assert post(base + "/upload", body=body, ctype=f"multipart/form-data; boundary={boundary}") == 303
    rows = relay.db.list_posts()
    assert len(rows) == 1 and rows[0]["caption"] == "Hand made"
    files = [p for p in relay.cfg.videos_dir.iterdir()]
    assert len(files) == 1 and files[0].read_bytes() == b"\x00\x01binary\r\n\xff"

    pid = rows[0]["id"]
    assert post(base + "/skip", {"csrf": csrf, "id": pid}) == 303
    assert relay.db.get_post(pid).status == "skipped"
    assert post(base + "/retry", {"csrf": csrf, "id": pid}) == 303
    assert relay.db.get_post(pid).status == "pending"


def test_quit_only_in_desktop_app(running, monkeypatch):
    import reelrelay.dashboard as dash
    relay, base = running
    monkeypatch.setattr("reelrelay.wizard.Wizard.complete", lambda self: True)
    html = urllib.request.urlopen(base + "/").read().decode()
    csrf = re.search(r'name="csrf" value="([^"]+)"', html).group(1)
    assert "Quit ReelRelay" not in html
    assert post(base + "/quit", {"csrf": csrf}) == 404
    quits = []
    monkeypatch.setattr(dash, "QUIT_HOOK", lambda: quits.append(1))
    assert "Quit ReelRelay" in urllib.request.urlopen(base + "/").read().decode()
    assert post(base + "/quit", {"csrf": "bad"}) == 403
    assert post(base + "/quit", {"csrf": csrf}) == 200
    import time
    time.sleep(0.8)
    assert quits == [1]
