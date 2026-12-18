"""Command line: reelrelay <command>. Run `reelrelay --help` for the list."""
from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from pathlib import Path

from .config import ConfigError, load_config
from .db import Database, utcnow

log = logging.getLogger("reelrelay")


def _setup_logging(cfg_dir: Path | None = None):
    from .dashboard import LogBuffer
    fmt = logging.Formatter("%(asctime)s %(levelname)-7s %(message)s", "%Y-%m-%d %H:%M:%S")
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(fmt)
    root.addHandler(console)
    if cfg_dir:
        from logging.handlers import RotatingFileHandler
        fh = RotatingFileHandler(cfg_dir / "reelrelay.log", maxBytes=2_000_000, backupCount=3,
                                 encoding="utf-8")
        fh.setFormatter(fmt)
        root.addHandler(fh)
    buf = LogBuffer()
    logging.getLogger("reelrelay").addHandler(buf)
    logging.getLogger("telethon").setLevel(logging.WARNING)
    return buf


def cmd_run(cfg, args) -> None:
    run_app(cfg, dashboard=not args.no_dashboard, telegram=not args.no_telegram, open_browser=args.open)


def run_app(cfg, *, dashboard: bool = True, telegram: bool = True, open_browser: bool = False,
            logs=None) -> bool:
    """Run ReelRelay until stopped. Returns False if another copy is already running."""
    from .dashboard import start_dashboard
    from .relay import Relay
    from .telegram_watcher import NotLoggedIn, TelegramWatcher

    if logs is None:
        logs = _setup_logging(cfg.data_dir)
    relay = Relay(cfg)
    if dashboard:
        url = f"http://127.0.0.1:{cfg.dashboard_port}"
        try:
            start_dashboard(relay, logs)
        except OSError:
            # Port taken: almost always ReelRelay already running. Never run two (double posts).
            print(f"ReelRelay is already running. Opening {url}")
            if open_browser or open_browser is None:
                import webbrowser
                webbrowser.open(url)
            return False
        if open_browser:
            import webbrowser
            webbrowser.open(url)

    async def wait_for_change(seconds: float | None = None) -> None:
        try:
            await asyncio.wait_for(relay.telegram_event.wait(), seconds)
        except asyncio.TimeoutError:
            pass
        relay.telegram_event.clear()

    async def main() -> None:
        worker = asyncio.create_task(relay.worker())
        await asyncio.sleep(0)  # let the worker register the event loop
        if not telegram:
            relay.telegram_status = "off (--no-telegram)"
            await worker
            return
        delay = 10
        while True:
            relay.telegram_event.clear()
            if not relay.cfg.telegram_ready:
                relay.telegram_status = "not set up yet"
                relay.telegram_authorized = False
                log.info("Open the dashboard and follow Setup to connect Telegram.")
                await wait_for_change()
                continue
            watcher = TelegramWatcher(relay.cfg, relay)
            run = asyncio.create_task(watcher.run())
            changed = asyncio.create_task(relay.telegram_event.wait())
            done, _ = await asyncio.wait({run, changed}, return_when=asyncio.FIRST_COMPLETED)
            changed.cancel()
            relay.tg_client = None
            try:
                await watcher.client.disconnect()
            except Exception:
                pass
            if run not in done:          # settings changed: restart right away
                run.cancel()
                log.info("Telegram settings changed; reconnecting")
                continue
            err = run.exception()
            if isinstance(err, NotLoggedIn):
                await wait_for_change()   # until someone logs in from the dashboard
                continue
            if err is None:
                relay.telegram_status = "disconnected, reconnecting"
                delay = 10
            else:
                relay.telegram_status = f"connection problem, retrying in {delay}s"
                log.error("Telegram connection problem: %s (retrying in %ss)", err, delay)
            await wait_for_change(delay)
            delay = min(delay * 2, 300)

    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        log.info("Stopped.")
    return True


def cmd_telegram_login(cfg, args) -> None:
    from .telegram_watcher import make_client

    async def main() -> None:
        client = make_client(cfg)
        await client.start()  # asks for phone number, login code and 2FA password
        me = await client.get_me()
        print(f"Logged in to Telegram as {me.first_name} (@{me.username}). Session saved.")
        await client.disconnect()
    asyncio.run(main())


def cmd_list_chats(cfg, args) -> None:
    from telethon import utils
    from .telegram_watcher import make_client

    async def main() -> None:
        client = make_client(cfg)
        await client.connect()
        if not await client.is_user_authorized():
            sys.exit("Not logged in. Run: reelrelay telegram-login")
        print("ID                 TYPE      NAME")
        async for d in client.iter_dialogs():
            if d.is_user:
                continue
            kind = "channel" if d.is_channel and not d.is_group else "group"
            print(f"{utils.get_peer_id(d.entity):<18} {kind:<9} {d.name}")
        print("\nPut the IDs (or @usernames) of the groups to watch under telegram.chats in config.yaml")
        await client.disconnect()
    asyncio.run(main())


def cmd_auth(cfg, args) -> None:
    from .publishers import make_publisher
    from .tokens import TokenStore
    account = cfg.account(args.account)
    pub = make_publisher(account, TokenStore(cfg.tokens_dir))
    pub.authorize()
    print(f"Saved login for {account.name}. Checking it…")
    print(pub.check())


def cmd_check(cfg, args) -> None:
    from .publishers import make_publisher
    from .tokens import TokenStore
    ok = True
    print(f"Config OK. Data folder: {cfg.data_dir}")
    print(f"Telegram chats to watch: {cfg.telegram.chats or '(none yet)'}")
    for a in cfg.accounts:
        if not a.enabled:
            print(f"  - {a.name}: disabled")
            continue
        try:
            print(f"  ✓ {a.name}: {make_publisher(a, TokenStore(cfg.tokens_dir)).check()}")
        except Exception as e:
            ok = False
            print(f"  ✗ {a.name}: {e}")
    sys.exit(0 if ok else 1)


def cmd_status(cfg, args) -> None:
    db = Database(cfg.db_path)
    rows = db.list_posts(status=args.status, limit=args.limit)
    if not rows:
        print("No posts yet.")
    for p in rows:
        when = p["posted_at"] or p["scheduled_for"]
        print(f"#{p['id']:<5} {p['account']:<16} {p['status']:<8} {when}  "
              f"{p['url'] or p['remote_id'] or ''} {p['error'] or ''}".rstrip())


def cmd_retry(cfg, args) -> None:
    db = Database(cfg.db_path)
    ids = [r["id"] for r in db.list_posts(status="failed", limit=10_000)] if args.all_failed else args.ids
    for pid in ids:
        db.requeue(int(pid), utcnow())
    print(f"Re-queued {len(ids)} post(s). They go out next time the app is running.")


def cmd_add_file(cfg, args) -> None:
    from .relay import Relay
    _setup_logging()
    vid = Relay(cfg).ingest_local_file(Path(args.path), args.caption or "")
    print("Queued." if vid else "That video was already queued before; skipped.")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="reelrelay", description="Repost Telegram videos to YouTube Shorts, "
                                 "Instagram Reels and TikTok on a schedule.")
    ap.add_argument("-c", "--config", default="config.yaml", help="path to config.yaml")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("run", help="watch Telegram and post videos (keeps running)")
    p.add_argument("--no-dashboard", action="store_true")
    p.add_argument("--no-telegram", action="store_true", help="only post what is already queued")
    p.add_argument("--open", action="store_true", help="open the dashboard in the browser")
    p.set_defaults(fn=cmd_run)
    sub.add_parser("telegram-login", help="log in to Telegram once").set_defaults(fn=cmd_telegram_login)
    sub.add_parser("list-chats", help="show your groups/channels and their IDs").set_defaults(fn=cmd_list_chats)
    p = sub.add_parser("auth", help="connect a YouTube/TikTok/Instagram account from config.yaml")
    p.add_argument("account")
    p.set_defaults(fn=cmd_auth)
    sub.add_parser("check", help="test the config and every account login").set_defaults(fn=cmd_check)
    p = sub.add_parser("status", help="list recent posts")
    p.add_argument("--status", choices=["pending", "posting", "done", "failed", "skipped"])
    p.add_argument("--limit", type=int, default=30)
    p.set_defaults(fn=cmd_status)
    p = sub.add_parser("retry", help="re-queue failed posts")
    p.add_argument("ids", nargs="*", type=int)
    p.add_argument("--all-failed", action="store_true")
    p.set_defaults(fn=cmd_retry)
    p = sub.add_parser("add-file", help="queue a video file from this device")
    p.add_argument("path")
    p.add_argument("--caption", default="")
    p.set_defaults(fn=cmd_add_file)

    args = ap.parse_args(argv)
    try:
        cfg = load_config(args.config)
    except ConfigError as e:
        sys.exit(f"Config problem: {e}")
    args.fn(cfg, args)


if __name__ == "__main__":
    main()
