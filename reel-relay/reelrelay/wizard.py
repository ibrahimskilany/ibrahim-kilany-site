"""Setup from the dashboard: Telegram keys and login, group picking, adding and connecting accounts.

Everything is saved to data/settings.json, so nobody has to edit files or use a terminal.
"""
from __future__ import annotations

import logging
import re
import secrets
import time
from typing import Any
from zoneinfo import ZoneInfo

from .config import PLATFORMS, ConfigError, _parse_schedule, read_settings, write_settings
from .publishers import make_publisher
from .relay import Relay

log = logging.getLogger("reelrelay.setup")

PLATFORM_NAMES = {"youtube": "YouTube", "instagram": "Instagram", "tiktok": "TikTok"}


class SetupError(Exception):
    """Something the person can fix: shown on the page as is."""


class Wizard:
    def __init__(self, relay: Relay):
        self.relay = relay
        self.tg_stage = "phone"          # phone -> (web_code) -> code -> password
        self._web = None                 # my.telegram.org login, while getting the keys
        self.tg_phone = ""
        self.tg_hash = ""
        self.tg_hint = ""
        self._login_client = None
        self._dialogs: tuple[float, list[dict]] = (0.0, [])
        self.youtube_flows: dict[str, tuple[str, Any]] = {}   # oauth state -> (account, flow)
        self.tiktok_states: dict[str, str] = {}               # account -> state
        self.ig_choices: dict[str, list[dict]] = {}           # account -> instagram accounts to pick from
        self.messages: dict[str, tuple[bool, str]] = {}       # key -> (ok, text) shown once

    # ---- settings file -------------------------------------------------------
    @property
    def cfg(self):
        return self.relay.cfg

    def _settings(self) -> dict[str, Any]:
        return read_settings(self.cfg.data_dir)

    def _save(self, settings: dict[str, Any], telegram_changed: bool = False) -> None:
        old = self._settings()
        write_settings(self.cfg.data_dir, settings)
        try:
            self.relay.reload()
        except ConfigError as e:
            write_settings(self.cfg.data_dir, old)
            self.relay.reload()
            raise SetupError(str(e)) from None
        if telegram_changed:
            self.relay.telegram_changed()

    def flash(self, key: str, ok: bool, text: str) -> None:
        self.messages[key] = (ok, text)

    def take(self, key: str) -> tuple[bool, str] | None:
        return self.messages.pop(key, None)

    # ---- overall progress ------------------------------------------------------
    def steps(self) -> dict[str, bool]:
        connected = [a for a in self.cfg.accounts if a.enabled and self.connected(a.name)]
        return {
            "keys": self.cfg.telegram_ready,
            "login": bool(self.relay.telegram_authorized),
            "groups": bool(self.cfg.telegram.chats),
            "accounts": bool(connected),
        }

    def complete(self) -> bool:
        return all(self.steps().values())

    # ---- Telegram ----------------------------------------------------------------
    def save_telegram_keys(self, api_id: str, api_hash: str, timezone: str = "") -> None:
        api_id, api_hash = api_id.strip(), api_hash.strip()
        if not api_id.isdigit():
            raise SetupError("api_id is a number, like 1234567.")
        if not re.fullmatch(r"[0-9a-fA-F]{32}", api_hash):
            raise SetupError("api_hash is 32 letters and numbers, like 0123456789abcdef0123456789abcdef.")
        s = self._settings()
        s.setdefault("telegram", {}).update(api_id=int(api_id), api_hash=api_hash)
        if timezone and "timezone" not in s:
            try:
                ZoneInfo(timezone)
                s["timezone"] = timezone
            except Exception:
                pass
        self._save(s, telegram_changed=True)
        self.tg_stage = "phone"

    def forget_telegram_keys(self) -> None:
        s = self._settings()
        s.pop("telegram", None)
        self._save(s, telegram_changed=True)
        self.tg_stage = "phone"

    async def _client(self):
        from .telegram_watcher import make_client
        if self._login_client is None:
            self._login_client = make_client(self.cfg)
        if not self._login_client.is_connected():
            await self._login_client.connect()
        return self._login_client

    def send_code(self, phone: str) -> None:
        phone = re.sub(r"[^\d+]", "", phone)
        if phone.startswith("00"):
            phone = "+" + phone[2:]
        if not re.fullmatch(r"\+\d{7,15}", phone):
            raise SetupError("Type the number with the country code, like +20 100 123 4567.")
        if not self.cfg.telegram_ready:
            # No keys yet: get them from my.telegram.org first (Telegram sends a code for that).
            from .mytelegram import MyTelegram, MyTelegramError
            self._web = MyTelegram()
            try:
                self._web.send_code(phone)
            except MyTelegramError as e:
                self._web = None
                raise SetupError(str(e)) from None
            self.tg_phone, self.tg_stage = phone, "web_code"
            return

        async def go():
            client = await self._client()
            sent = await client.send_code_request(phone)
            return sent.phone_code_hash
        try:
            self.tg_hash = self.relay.run_async(go(), 60)
        except Exception as e:
            raise SetupError(f"Telegram didn't accept that: {e}") from None
        self.tg_phone, self.tg_stage = phone, "code"

    def web_code(self, code: str, timezone: str = "") -> None:
        """First code: log in to my.telegram.org, take the keys, then ask Telegram for the login code."""
        from .mytelegram import MyTelegramError
        if self._web is None:
            self.restart_login()
            raise SetupError("That took too long. Type your number again.")
        try:
            self._web.login(self.tg_phone, code)
            api_id, api_hash = self._web.keys()
        except MyTelegramError as e:
            raise SetupError(str(e)) from None
        self._web = None
        phone = self.tg_phone
        self.save_telegram_keys(str(api_id), api_hash, timezone)
        log.info("Got Telegram API keys from my.telegram.org")
        self.send_code(phone)

    def sign_in_code(self, code: str) -> None:
        from telethon.errors import SessionPasswordNeededError
        from telethon.tl.functions.account import GetPasswordRequest
        code = re.sub(r"\D", "", code)

        async def go():
            client = await self._client()
            try:
                await client.sign_in(self.tg_phone, code, phone_code_hash=self.tg_hash)
            except SessionPasswordNeededError:
                pwd = await client(GetPasswordRequest())
                return pwd.hint or ""
            return None
        try:
            hint = self.relay.run_async(go(), 60)
        except Exception as e:
            raise SetupError(f"That code didn't work: {e}") from None
        if hint is not None:
            self.tg_stage, self.tg_hint = "password", hint
            return
        self._logged_in()

    def sign_in_password(self, password: str) -> None:
        async def go():
            client = await self._client()
            await client.sign_in(password=password)
        try:
            self.relay.run_async(go(), 60)
        except Exception as e:
            raise SetupError(f"Wrong password: {e}") from None
        self._logged_in()

    def restart_login(self) -> None:
        self.tg_stage, self.tg_phone, self.tg_hash, self._web = "phone", "", "", None

    def _logged_in(self) -> None:
        async def close():
            if self._login_client is not None:
                await self._login_client.disconnect()
        try:
            self.relay.run_async(close(), 20)
        finally:
            self._login_client = None
        self.tg_stage = "done"
        self.relay.telegram_authorized = True
        self._dialogs = (0.0, [])
        self.relay.telegram_changed()
        log.info("Logged in to Telegram from the dashboard")

    def dialogs(self) -> list[dict]:
        """Your groups and channels, the ones with the most videos first:
        [{id, name, kind, videos}] (cached for a few minutes)."""
        if time.monotonic() - self._dialogs[0] < 300 and self._dialogs[1]:
            return self._dialogs[1]
        import asyncio

        from telethon import utils
        from telethon.tl.types import InputMessagesFilterVideo

        async def collect(client) -> list[dict]:
            found = []
            async for d in client.iter_dialogs(limit=300):
                if not d.is_user:
                    found.append(d)
            gate = asyncio.Semaphore(4)

            async def videos(d) -> int:
                async with gate:
                    try:
                        return (await client.get_messages(d.entity, limit=0, filter=InputMessagesFilterVideo)).total
                    except Exception:
                        return 0
            counts = await asyncio.gather(*(videos(d) for d in found[:60]))
            out = [{"id": utils.get_peer_id(d.entity), "name": d.name or "(no name)",
                    "kind": "Channel" if d.is_channel and not d.is_group else "Group",
                    "videos": counts[i] if i < len(counts) else 0} for i, d in enumerate(found)]
            out.sort(key=lambda x: -x["videos"])  # stable: newest first among equals
            return out

        async def go():
            if self.relay.tg_client is not None and self.relay.tg_client.is_connected():
                return await collect(self.relay.tg_client)
            from .telegram_watcher import make_client
            client = make_client(self.cfg)
            await client.connect()
            try:
                if not await client.is_user_authorized():
                    return []
                return await collect(client)
            finally:
                await client.disconnect()
        try:
            found = self.relay.run_async(go(), 120)
        except Exception as e:
            log.warning("Could not list Telegram chats: %s", e)
            return self._dialogs[1]
        self._dialogs = (time.monotonic(), found)
        return found

    def save_chats(self, ids: list[str]) -> None:
        chats = [int(i) for i in ids if re.fullmatch(r"-?\d+", i)]
        s = self._settings()
        s.setdefault("telegram", {})["chats"] = chats
        self._save(s, telegram_changed=True)

    # ---- accounts -------------------------------------------------------------------
    def _unique_name(self, platform: str, wanted: str) -> str:
        base = re.sub(r"[^\w\-]+", "_", wanted.strip()).strip("_") or PLATFORM_NAMES[platform]
        taken = {a.name for a in self.cfg.accounts}
        name, n = base, 2
        while name in taken:
            name, n = f"{base}_{n}", n + 1
        return name

    @staticmethod
    def schedule_from_form(form: dict[str, Any]) -> dict[str, Any]:
        mode = str(form.get("mode") or "immediate")
        sched: dict[str, Any] = {"mode": mode}
        if mode == "slots":
            times = re.findall(r"\b([01]?\d|2[0-3])[:.]([0-5]\d)\b", str(form.get("times") or ""))
            sched["times"] = sorted({f"{int(h):02d}:{m}" for h, m in times})
        if mode == "interval":
            sched["minutes"] = int(float(str(form.get("hours") or 0)) * 60)
        if str(form.get("max_per_day") or "").strip():
            sched["max_per_day"] = int(str(form["max_per_day"]))
        try:
            _parse_schedule(sched, "schedule")
        except ConfigError as e:
            msg = str(e).split(": ", 1)[-1]
            raise SetupError({"schedule.times is required for mode 'slots'":
                              "Add at least one time, like 09:00, 18:00.",
                              "schedule.minutes must be > 0 for mode 'interval'":
                              "Set how many hours to wait between posts."}.get(msg, msg)) from None
        return sched

    def add_account(self, platform: str, form: dict[str, Any]) -> str:
        if platform not in PLATFORMS:
            raise SetupError("Unknown platform")
        name = self._unique_name(platform, str(form.get("name") or PLATFORM_NAMES[platform]))
        options: dict[str, Any] = {}
        if platform == "youtube":
            upload = form.get("client_secret")
            if not isinstance(upload, tuple) or not upload[1]:
                raise SetupError("Choose the client_secret JSON file you downloaded from Google Cloud.")
            if b'"client_id"' not in upload[1]:
                raise SetupError("That file isn't a Google OAuth client file (client_secret_….json).")
            secrets_dir = self.cfg.data_dir / "secrets"
            secrets_dir.mkdir(exist_ok=True)
            path = secrets_dir / f"{name}_client_secret.json"
            path.write_bytes(upload[1])
            options.update(client_secrets_file=str(path),
                           privacy=str(form.get("privacy") or "public"), made_for_kids=False)
        elif platform == "tiktok":
            for key in ("client_key", "client_secret", "redirect_uri"):
                if not str(form.get(key) or "").strip():
                    raise SetupError(f"Fill in {key.replace('_', ' ')}.")
                options[key] = str(form[key]).strip()
            if not options["redirect_uri"].startswith("https://"):
                raise SetupError("The redirect URI must start with https:// (same as in your TikTok app).")
            options.update(privacy_level="PUBLIC_TO_EVERYONE", fallback_to_private=True)
        elif platform == "instagram":
            for key in ("app_id", "app_secret"):
                if not str(form.get(key) or "").strip():
                    raise SetupError(f"Fill in {key.replace('_', ' ')}.")
                options[key] = str(form[key]).strip()
            options["share_to_feed"] = True
        account = {"name": name, "platform": platform, "schedule": self.schedule_from_form(form),
                   "options": options}
        s = self._settings()
        s.setdefault("accounts", []).append(account)
        self._save(s)
        log.info("Added %s account %s from the dashboard", platform, name)
        if platform == "instagram" and str(form.get("token") or "").strip():
            self.instagram_token(name, str(form["token"]))
        return name

    def update_schedule(self, name: str, form: dict[str, Any]) -> None:
        s = self._settings()
        for a in s.get("accounts", []):
            if a["name"] == name:
                a["schedule"] = self.schedule_from_form(form)
                self._save(s)
                return
        raise SetupError("Only accounts added here can be changed here (this one is in config.yaml).")

    def remove_account(self, name: str) -> None:
        s = self._settings()
        before = len(s.get("accounts", []))
        s["accounts"] = [a for a in s.get("accounts", []) if a["name"] != name]
        if len(s["accounts"]) == before:
            raise SetupError("Only accounts added here can be removed here (this one is in config.yaml).")
        self._save(s)
        self.relay.tokens.path(name).unlink(missing_ok=True)
        log.info("Removed account %s", name)

    def _set_option(self, name: str, key: str, value: Any) -> None:
        s = self._settings()
        for a in s.get("accounts", []):
            if a["name"] == name:
                a.setdefault("options", {})[key] = value
                self._save(s)
                return
        raise SetupError(f"No account {name!r} added in the dashboard")

    # YouTube: browser sign-in that comes back to the dashboard
    def youtube_start(self, name: str, redirect_uri: str) -> str:
        pub = make_publisher(self.cfg.account(name), self.relay.tokens)
        url, state, flow = pub.web_auth_start(redirect_uri)
        self.youtube_flows[state] = (name, flow)
        return url

    def youtube_finish(self, state: str, code: str) -> str:
        if state not in self.youtube_flows:
            raise SetupError("This sign-in link expired. Press Connect again.")
        name, flow = self.youtube_flows.pop(state)
        pub = make_publisher(self.cfg.account(name), self.relay.tokens)
        try:
            pub.web_auth_finish(flow, code)
            who = pub.check()
        except Exception as e:
            raise SetupError(f"Google sign-in didn't finish: {e}") from None
        self.flash(name, True, f"Connected · {who}")
        return name

    # TikTok: approve on TikTok, then paste the address you land on
    def tiktok_start(self, name: str) -> str:
        state = secrets.token_urlsafe(16)
        self.tiktok_states[name] = state
        return make_publisher(self.cfg.account(name), self.relay.tokens).auth_url(state)

    def tiktok_finish(self, name: str, pasted: str) -> None:
        state = self.tiktok_states.get(name)
        if not state:
            raise SetupError("Press Connect first, approve on TikTok, then paste the address.")
        pub = make_publisher(self.cfg.account(name), self.relay.tokens)
        try:
            pub.auth_finish(pasted, state)
            who = pub.check()
        except Exception as e:
            raise SetupError(f"TikTok sign-in didn't finish: {e}") from None
        self.tiktok_states.pop(name, None)
        self.flash(name, True, f"Connected · {who}")

    # Instagram: paste a token from Graph API Explorer, pick the account
    def instagram_token(self, name: str, token: str) -> None:
        pub = make_publisher(self.cfg.account(name), self.relay.tokens)
        try:
            pub.exchange_token(token)
            found = pub.instagram_accounts()
        except Exception as e:
            raise SetupError(f"Facebook didn't accept that token: {e}") from None
        if not found:
            raise SetupError("No Instagram professional account is linked to a Page this token can "
                             "see. Check the Page link and the token's permissions.")
        if len(found) == 1:
            self.instagram_pick(name, found[0]["id"], found[0]["username"])
        else:
            self.ig_choices[name] = found

    def instagram_pick(self, name: str, ig_id: str, username: str | None = None) -> None:
        self._set_option(name, "ig_user_id", str(ig_id))
        self.ig_choices.pop(name, None)
        self.flash(name, True, f"Connected · Instagram: @{username}" if username else "Connected")

    def connected(self, name: str) -> bool:
        acc = self.cfg.account(name)
        if acc.options.get("via") == "uploadpost":
            return self.uploadpost_ready()
        has_token = bool(self.relay.tokens.load(name) or acc.options.get("access_token"))
        if acc.platform == "instagram":
            return has_token and bool(acc.options.get("ig_user_id"))
        return has_token

    # ---- Upload-Post: one key instead of a developer app per platform -------------------
    def uploadpost_ready(self) -> bool:
        from .publishers.uploadpost import STORE
        return bool((self.relay.tokens.load(STORE) or {}).get("api_key"))

    def uploadpost_key(self, key: str) -> None:
        from .publishers.base import PublishError
        from .publishers.uploadpost import STORE, UploadPost
        key = key.strip()
        if len(key) < 10:
            raise SetupError("Paste the whole API key from Upload-Post (API Keys page).")
        up = UploadPost(key)
        try:
            me = up.me()
            user = up.ensure_profile()
        except PublishError as e:
            raise SetupError(str(e)) from None
        self.relay.tokens.save(STORE, {"api_key": key, "user": user, "plan": me.get("plan") or ""})
        log.info("Upload-Post connected (plan: %s)", me.get("plan") or "unknown")

    def uploadpost_connect_url(self, redirect_url: str) -> str:
        from .publishers.base import PublishError
        from .publishers.uploadpost import STORE, UploadPost
        saved = self.relay.tokens.load(STORE) or {}
        if not saved.get("api_key"):
            raise SetupError("Paste your Upload-Post API key first.")
        try:
            return UploadPost(saved["api_key"]).connect_url(saved.get("user") or "reelrelay", redirect_url,
                                                            list(PLATFORMS))
        except PublishError as e:
            raise SetupError(str(e)) from None

    def uploadpost_sync(self) -> list[str]:
        """Add a ReelRelay account for each platform connected on Upload-Post. Returns the new names."""
        from .publishers.base import PublishError
        from .publishers.uploadpost import STORE, UploadPost, linked
        saved = self.relay.tokens.load(STORE) or {}
        if not saved.get("api_key"):
            raise SetupError("Paste your Upload-Post API key first.")
        try:
            found = linked(UploadPost(saved["api_key"]).profile(saved.get("user") or "reelrelay"))
        except PublishError as e:
            raise SetupError(str(e)) from None
        have = {a.platform for a in self.cfg.accounts if a.options.get("via") == "uploadpost"}
        s = self._settings()
        added = []
        for platform in PLATFORMS:
            if platform in found and platform not in have:
                info = found[platform]
                name = self._unique_name(platform, PLATFORM_NAMES[platform])
                s.setdefault("accounts", []).append({
                    "name": name, "platform": platform, "schedule": {"mode": "immediate"},
                    "options": {"via": "uploadpost",
                                "handle": str(info.get("handle") or info.get("display_name") or "")}})
                added.append(name)
        if added:
            self._save(s)
            log.info("Added through Upload-Post: %s", ", ".join(added))
        return added

    def uploadpost_forget(self) -> None:
        from .publishers.uploadpost import STORE
        s = self._settings()
        s["accounts"] = [a for a in s.get("accounts", []) if (a.get("options") or {}).get("via") != "uploadpost"]
        self._save(s)
        self.relay.tokens.path(STORE).unlink(missing_ok=True)

    # ---- captions ----------------------------------------------------------------------
    def save_captions(self, form: dict[str, Any]) -> None:
        tags = re.findall(r"#?([\w]+)", str(form.get("hashtags") or ""), re.U)
        s = self._settings()
        s["captions"] = {
            **(s.get("captions") or {}),
            "hashtags": [f"#{t}" for t in tags][:30],
            "strip_links": "strip_links" in form,
            "strip_mentions": "strip_mentions" in form,
            "ignore_source_text": "ignore_source_text" in form,
        }
        self._save(s)
