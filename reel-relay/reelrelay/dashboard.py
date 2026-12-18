"""A small local web page to watch and control the app: http://127.0.0.1:8765

Standard library only, so it runs the same on Windows and on Android (Termux).
"""
from __future__ import annotations

import base64
import hmac
import html
import logging
import secrets
import tempfile
import threading
import urllib.parse
from collections import deque
from datetime import datetime
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .db import utcnow
from .publishers import make_publisher
from .relay import Relay

log = logging.getLogger("reelrelay.dashboard")
MAX_UPLOAD = 1024 * 1024 * 1024  # 1 GB


class LogBuffer(logging.Handler):
    """Keeps the last lines of the log for the page."""

    def __init__(self, size: int = 200):
        super().__init__()
        self.lines: deque[str] = deque(maxlen=size)
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%m-%d %H:%M:%S"))

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


CSS = """
:root{color-scheme:light dark;--b:#8884;--ok:#1a7f37;--bad:#cf222e;--wait:#9a6700}
body{font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0 auto;max-width:1000px;padding:12px}
h1{font-size:20px;margin:4px 0 12px}h2{font-size:16px;margin:22px 0 8px}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.card{border:1px solid var(--b);border-radius:10px;padding:10px 12px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--b);padding:6px 4px;text-align:left;vertical-align:top}
th{font-weight:600;font-size:13px}
.s-done{color:var(--ok)}.s-failed{color:var(--bad)}.s-pending,.s-posting{color:var(--wait)}
button,input[type=submit]{font:inherit;padding:6px 12px;border-radius:8px;border:1px solid var(--b);cursor:pointer}
form{display:inline}small,.muted{opacity:.7}.err{color:var(--bad);font-size:13px;word-break:break-word}
pre{white-space:pre-wrap;font-size:12px;max-height:320px;overflow:auto;border:1px solid var(--b);border-radius:8px;padding:8px}
@media(max-width:640px){.hide-sm{display:none}td,th{font-size:13px}}
"""


def make_handler(relay: Relay, logs: LogBuffer, csrf: str):
    cfg = relay.cfg
    tz = cfg.timezone
    check_results: dict[str, str] = {}

    def fmt(ts: str | None) -> str:
        if not ts:
            return ""
        return datetime.fromisoformat(ts).astimezone(tz).strftime("%b %d %H:%M")

    def esc(x: object) -> str:
        return html.escape("" if x is None else str(x))

    def button(action: str, label: str, **fields: object) -> str:
        hidden = "".join(f'<input type="hidden" name="{esc(k)}" value="{esc(v)}">' for k, v in fields.items())
        return (f'<form method="post" action="/{action}"><input type="hidden" name="csrf" value="{csrf}">'
                f'{hidden}<button>{esc(label)}</button></form>')

    def page() -> str:
        paused = relay.paused.is_set()
        counts: dict[str, dict[str, int]] = {}
        for r in relay.db.counts():
            counts.setdefault(r["account"], {})[r["status"]] = r["n"]
        acc_rows = []
        for a in cfg.accounts:
            c = counts.get(a.name, {})
            sched = a.schedule.mode
            if a.schedule.mode == "slots":
                sched += " " + ", ".join(a.schedule.times)
            elif a.schedule.mode == "interval":
                sched += f" every {a.schedule.minutes} min"
            if a.schedule.max_per_day:
                sched += f", max {a.schedule.max_per_day}/day"
            acc_rows.append(
                f"<tr><td><b>{esc(a.name)}</b><br><small>{esc(a.platform)}"
                f"{'' if a.enabled else ' (disabled)'}</small></td><td>{esc(sched)}</td>"
                f"<td>{c.get('pending', 0) + c.get('posting', 0)} queued · {c.get('done', 0)} posted · "
                f"{c.get('failed', 0)} failed</td><td>{button('check', 'Test login', account=a.name)}"
                f"<div class='err'>{esc(check_results.get(a.name, ''))}</div></td></tr>")
        post_rows = []
        for p in relay.db.list_posts(limit=60):
            actions = ""
            if p["status"] in ("failed", "skipped"):
                actions = button("retry", "Retry", id=p["id"])
            elif p["status"] == "pending":
                actions = button("postnow", "Post now", id=p["id"]) + " " + button("skip", "Skip", id=p["id"])
            link = f'<a href="{esc(p["url"])}" target="_blank" rel="noopener">open</a>' if p["url"] else esc(p["remote_id"] or "")
            when = fmt(p["posted_at"]) if p["status"] == "done" else fmt(p["scheduled_for"])
            cap = (p["caption"] or "").strip().replace("\n", " ")
            post_rows.append(
                f"<tr><td>{p['id']}</td><td>{esc(p['account'])}</td>"
                f"<td class='s-{esc(p['status'])}'>{esc(p['status'])}"
                f"{'' if not p['note'] else '<br><small>' + esc(p['note']) + '</small>'}</td>"
                f"<td>{when}</td><td class='hide-sm'><small>{esc(p['chat_title'])}</small><br>"
                f"<small class='muted'>{esc(cap[:80])}</small></td>"
                f"<td>{link}<div class='err'>{esc(p['error'] or '')}</div></td><td>{actions}</td></tr>")
        return f"""<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="20">
<title>ReelRelay</title><style>{CSS}</style></head><body>
<h1>ReelRelay</h1>
<div class="bar card"><span>Telegram: <b>{esc(relay.telegram_status)}</b></span>
<span>· Posting: <b>{'paused' if paused else 'on'}</b></span>
{button('resume' if paused else 'pause', 'Resume posting' if paused else 'Pause posting')}</div>
<h2>Accounts</h2><table><tr><th>Account</th><th>Schedule</th><th>Queue</th><th></th></tr>{''.join(acc_rows) or '<tr><td colspan=4>No accounts in config.yaml</td></tr>'}</table>
<h2>Add a video by hand</h2>
<form class="card" method="post" action="/upload" enctype="multipart/form-data" style="display:block">
<input type="hidden" name="csrf" value="{csrf}"><input type="file" name="video" accept="video/*" required>
<input type="text" name="caption" placeholder="Caption (optional)" style="width:min(100%,360px)"> <input type="submit" value="Queue it"></form>
<h2>Recent posts</h2><div class="bar" style="margin-bottom:8px">{button('retryall', 'Retry all failed')}</div><table><tr><th>#</th><th>Account</th><th>Status</th><th>When</th><th class="hide-sm">From</th><th>Result</th><th></th></tr>
{''.join(post_rows) or '<tr><td colspan=7 class=muted>Nothing yet. New videos in your Telegram groups will show up here.</td></tr>'}</table>
<h2>Log</h2><pre>{esc(chr(10).join(reversed(logs.lines)))}</pre>
<p class="muted"><small>Times shown in {esc(tz.key)}. Page refreshes every 20 s.</small></p>
</body></html>"""

    class Handler(BaseHTTPRequestHandler):
        server_version = "ReelRelay"

        def log_message(self, *args) -> None:  # keep the console quiet
            pass

        def _authorized(self) -> bool:
            if not cfg.dashboard_password:
                return True
            header = self.headers.get("Authorization", "")
            if header.startswith("Basic "):
                try:
                    _, _, pw = base64.b64decode(header[6:]).decode().partition(":")
                except Exception:
                    pw = ""
                if hmac.compare_digest(pw, cfg.dashboard_password):
                    return True
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="ReelRelay"')
            self.end_headers()
            return False

        def _send(self, body: str, status: int = 200) -> None:
            data = body.encode()
            self.send_response(status)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(data)

        def _redirect(self) -> None:
            self.send_response(303)
            self.send_header("Location", "/")
            self.end_headers()

        def do_GET(self) -> None:
            if not self._authorized():
                return
            if self.path.split("?")[0] != "/":
                return self._send("Not found", 404)
            self._send(page())

        def _form(self) -> dict[str, object]:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_UPLOAD:
                raise ValueError("Upload too large")
            body = self.rfile.read(length)
            ctype = self.headers.get("Content-Type", "")
            if ctype.startswith("multipart/form-data"):
                msg = BytesParser(policy=HTTP).parsebytes(
                    f"Content-Type: {ctype}\r\n\r\n".encode() + body)
                out: dict[str, object] = {}
                for part in msg.iter_parts():
                    name = part.get_param("name", header="content-disposition")
                    if not name:
                        continue
                    filename = part.get_filename()
                    payload = part.get_payload(decode=True) or b""
                    out[name] = (filename, payload) if filename else payload.decode("utf-8", "replace")
                return out
            return {k: v[0] for k, v in urllib.parse.parse_qs(body.decode()).items()}

        def do_POST(self) -> None:
            if not self._authorized():
                return
            try:
                form = self._form()
            except ValueError as e:
                return self._send(esc(e), 413)
            if not hmac.compare_digest(str(form.get("csrf", "")), csrf):
                return self._send("Expired page: go back and reload.", 403)
            action = self.path.strip("/")
            try:
                if action == "pause":
                    relay.paused.set()
                    log.info("Posting paused from the dashboard")
                elif action == "resume":
                    relay.paused.clear()
                    relay.notify()
                    log.info("Posting resumed from the dashboard")
                elif action in ("retry", "postnow"):
                    pid = int(str(form["id"]))
                    if action == "retry":
                        relay.db.requeue(pid, utcnow())
                    else:
                        relay.db.reschedule(pid, utcnow())
                    relay.notify()
                elif action == "retryall":
                    for row in relay.db.list_posts(status="failed", limit=10_000):
                        relay.db.requeue(row["id"], utcnow())
                    relay.notify()
                elif action == "skip":
                    relay.db.skip(int(str(form["id"])))
                    relay.cleanup_files()
                elif action == "check":
                    name = str(form["account"])
                    try:
                        check_results[name] = "✓ " + make_publisher(cfg.account(name), relay.tokens).check()
                    except Exception as e:
                        check_results[name] = f"✗ {e}"
                elif action == "upload":
                    upload = form.get("video")
                    if not isinstance(upload, tuple) or not upload[1]:
                        return self._send("No file received", 400)
                    filename, data = upload
                    suffix = Path(filename or "video.mp4").suffix or ".mp4"
                    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix, dir=cfg.videos_dir) as f:
                        f.write(data)
                        tmp = Path(f.name)
                    try:
                        vid = relay.ingest_local_file(tmp, str(form.get("caption") or ""))
                    finally:
                        tmp.unlink(missing_ok=True)
                    log.info("Video added by hand%s", "" if vid else " was a duplicate; skipped")
                else:
                    return self._send("Not found", 404)
            except Exception as e:
                log.exception("Dashboard action %s failed", action)
                return self._send(f"Error: {esc(e)} <a href='/'>back</a>", 500)
            self._redirect()

    return Handler


def start_dashboard(relay: Relay, logs: LogBuffer) -> ThreadingHTTPServer:
    cfg = relay.cfg
    server = ThreadingHTTPServer((cfg.dashboard_host, cfg.dashboard_port),
                                 make_handler(relay, logs, secrets.token_urlsafe(24)))
    threading.Thread(target=server.serve_forever, name="dashboard", daemon=True).start()
    log.info("Dashboard: http://%s:%d", "127.0.0.1" if cfg.dashboard_host in ("0.0.0.0", "::") else
             cfg.dashboard_host, cfg.dashboard_port)
    return server
