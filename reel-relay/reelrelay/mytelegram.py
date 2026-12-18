"""Get a Telegram account's own api_id and api_hash from my.telegram.org, so nobody has to do it by hand.

This does exactly what a person does in the browser: log in to my.telegram.org with the phone
number and the code Telegram sends, then read (or create) the account's API app. The site's
pages change now and then, so the reading is deliberately loose; if it ever fails, the person
can still type the keys in by hand.
"""
from __future__ import annotations

import html
import json
import re
import secrets
from html.parser import HTMLParser

import requests

BASE = "https://my.telegram.org"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; ReelRelay setup)", "X-Requested-With": "fetch"}
NET = "Can't reach my.telegram.org ({}). Check the internet connection and try again."


class MyTelegramError(Exception):
    """Shown to the person as is."""


def _message(r: requests.Response) -> str:
    try:
        data = json.loads(r.text)
        if isinstance(data, dict) and data.get("text"):
            return str(data["text"])
    except ValueError:
        pass
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", r.text or "")).strip()
    return text[:160] or f"HTTP {r.status_code}"


def parse_keys(page: str) -> tuple[int, str] | None:
    """api_id and api_hash from the apps page, old layout or new."""
    m_id = re.search(r"api_id.{0,600}?(?:<strong>|data-(?:copy|value)=[\"']|>)\s*(\d{3,12})\s*(?:<|[\"'])",
                     page, re.S | re.I)
    m_hash = re.search(r"api_hash.{0,1200}?(?:data-(?:copy|value)=[\"']|>)\s*([0-9a-f]{32})\s*(?:<|[\"'])",
                       page, re.S | re.I)
    if m_id and m_hash:
        return int(m_id.group(1)), m_hash.group(1)
    return None


class _Forms(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.forms: list[dict] = []
        self._cur: dict | None = None
        self._textarea: str | None = None

    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag == "form":
            self._cur = {"action": a.get("action", ""), "fields": {}, "options": {}}
            self.forms.append(self._cur)
            return
        f = self._cur if self._cur is not None else None
        name = a.get("name")
        if f is None or not name:
            return
        if tag == "input":
            kind = a.get("type", "text").lower()
            if kind in ("radio", "checkbox"):
                f["options"].setdefault(name, []).append(a.get("value", "on"))
                if "checked" in a:
                    f["fields"][name] = a.get("value", "on")
            elif kind not in ("submit", "button", "file"):
                f["fields"][name] = a.get("value", "")
        elif tag == "textarea":
            f["fields"][name] = ""
        elif tag == "select":
            f["fields"].setdefault(name, "")
            self._select = name
        elif tag == "option" and getattr(self, "_select", None):
            f["options"].setdefault(self._select, []).append(a.get("value", ""))
            if "selected" in a or not f["fields"].get(self._select):
                f["fields"][self._select] = a.get("value", "")

    def handle_endtag(self, tag):
        if tag == "form":
            self._cur = None
        elif tag == "select":
            self._select = None


def parse_create_form(page: str) -> dict | None:
    """The fields of the 'create application' form (with its hidden hash), or None."""
    p = _Forms()
    p.feed(page)
    for f in p.forms:
        if "hash" in f["fields"] and ("app_shortname" in f["fields"] or "app_title" in f["fields"]
                                      or "create" in f["action"]):
            return f
    return None


def parse_create_hash(page: str) -> str | None:
    f = parse_create_form(page)
    if f:
        return html.unescape(f["fields"]["hash"])
    return None


class MyTelegram:
    def __init__(self) -> None:
        self.s = requests.Session()
        self.s.headers.update(HEADERS)
        self.random_hash = ""

    def _post(self, path: str, data: dict) -> requests.Response:
        try:
            return self.s.post(BASE + path, data=data, timeout=30)
        except requests.RequestException as e:
            raise MyTelegramError(NET.format(e.__class__.__name__)) from None

    def _get(self, path: str) -> str:
        try:
            return self.s.get(BASE + path, timeout=30).text
        except requests.RequestException as e:
            raise MyTelegramError(NET.format(e.__class__.__name__)) from None

    def send_code(self, phone: str) -> None:
        r = self._post("/auth/send_password", {"phone": phone})
        try:
            self.random_hash = str(r.json()["random_hash"])
        except (ValueError, KeyError, TypeError):
            raise MyTelegramError(f"Telegram said: {_message(r)}") from None

    def login(self, phone: str, code: str) -> None:
        r = self._post("/auth/login", {"phone": phone, "random_hash": self.random_hash,
                                       "password": code.strip()})
        body = (r.text or "").strip()
        if not r.ok or re.search(r"invalid|error|wrong|expired|too many|incorrect", body, re.I):
            raise MyTelegramError(f"That code didn't work ({_message(r)}).")

    def keys(self) -> tuple[int, str]:
        """The account's api_id and api_hash, creating the app first if it has none."""
        page = self._get("/apps")
        found = parse_keys(page)
        if found:
            return found
        form = parse_create_form(page) or parse_create_form(self._get("/apps/new"))
        if not form:
            raise MyTelegramError("my.telegram.org showed a page ReelRelay doesn't recognise.")
        data = dict(form["fields"])
        data.update(app_title="ReelRelay app", app_shortname=f"reelrelay{secrets.randbelow(10**6):06d}",
                    app_url="", app_desc="")
        platforms = form["options"].get("app_platform") or []
        data["app_platform"] = next((p for p in platforms if "desktop" in p.lower()),
                                    data.get("app_platform") or (platforms[0] if platforms else "desktop"))
        r = self._post("/apps/create", data)
        found = parse_keys(self._get("/apps"))
        if not found:
            raise MyTelegramError(f"Telegram didn't create the keys ({_message(r)}).")
        return found
