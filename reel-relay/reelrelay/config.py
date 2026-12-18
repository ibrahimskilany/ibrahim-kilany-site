"""Loads config.yaml, expanding ${ENV_VAR} references from the environment / .env file."""
from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import yaml

PLATFORMS = ("youtube", "instagram", "tiktok")
_ENV_RE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}")


class ConfigError(ValueError):
    pass


def load_dotenv(path: Path) -> None:
    """Minimal .env loader: KEY=VALUE lines; real environment variables win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip().removeprefix("export ").strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def _expand(value: Any) -> Any:
    if isinstance(value, str):
        def repl(m: re.Match) -> str:
            name, default = m.group(1), m.group(2)
            if name in os.environ:
                return os.environ[name]
            if default is not None:
                return default
            raise ConfigError(f"Environment variable {name} is not set (referenced in config)")
        return _ENV_RE.sub(repl, value)
    if isinstance(value, dict):
        return {k: _expand(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_expand(v) for v in value]
    return value


@dataclass
class Schedule:
    mode: str = "immediate"          # immediate | slots | interval
    times: list[str] = field(default_factory=list)   # for slots: ["09:00", "18:30"]
    minutes: int = 0                 # for interval: minimum gap between posts
    max_per_day: int = 0             # 0 = unlimited
    delay_minutes: int = 0           # wait this long after a video arrives before it can post


@dataclass
class Account:
    name: str
    platform: str
    enabled: bool = True
    schedule: Schedule = field(default_factory=Schedule)
    caption: dict[str, Any] = field(default_factory=dict)  # per-account caption overrides
    options: dict[str, Any] = field(default_factory=dict)


@dataclass
class TelegramConfig:
    api_id: int
    api_hash: str
    chats: list[Any]
    session: str = "reelrelay"
    min_duration: int = 0
    max_duration: int = 0            # 0 = no limit
    vertical_only: bool = False
    catch_up_limit: int = 0          # on first start, how many recent messages per chat to import


@dataclass
class Config:
    data_dir: Path
    timezone: ZoneInfo
    telegram: TelegramConfig
    accounts: list[Account]
    captions: dict[str, Any]
    keep_files: bool = False
    max_attempts: int = 4
    poll_seconds: int = 20
    dashboard_host: str = "127.0.0.1"
    dashboard_port: int = 8765
    dashboard_password: str = ""

    def account(self, name: str) -> Account:
        for a in self.accounts:
            if a.name == name:
                return a
        raise ConfigError(f"No account named {name!r} in config")

    @property
    def enabled_accounts(self) -> list[Account]:
        return [a for a in self.accounts if a.enabled]

    @property
    def videos_dir(self) -> Path:
        return self.data_dir / "videos"

    @property
    def tokens_dir(self) -> Path:
        return self.data_dir / "tokens"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "reelrelay.db"

    @property
    def session_path(self) -> Path:
        return self.data_dir / self.telegram.session


def _parse_schedule(raw: dict[str, Any] | None, where: str) -> Schedule:
    raw = raw or {}
    s = Schedule(
        mode=str(raw.get("mode", "immediate")),
        times=[str(t) for t in raw.get("times", [])],
        minutes=int(raw.get("minutes", 0)),
        max_per_day=int(raw.get("max_per_day", 0)),
        delay_minutes=int(raw.get("delay_minutes", 0)),
    )
    if s.mode not in ("immediate", "slots", "interval"):
        raise ConfigError(f"{where}: schedule.mode must be immediate, slots or interval")
    if s.mode == "slots":
        if not s.times:
            raise ConfigError(f"{where}: schedule.times is required for mode 'slots'")
        for t in s.times:
            if not re.fullmatch(r"([01]?\d|2[0-3]):[0-5]\d", t):
                raise ConfigError(f"{where}: bad time {t!r}, use HH:MM")
    if s.mode == "interval" and s.minutes <= 0:
        raise ConfigError(f"{where}: schedule.minutes must be > 0 for mode 'interval'")
    return s


def parse_config(raw: dict[str, Any], base_dir: Path) -> Config:
    raw = _expand(raw or {})
    tg = raw.get("telegram") or {}
    try:
        telegram = TelegramConfig(
            api_id=int(tg["api_id"]),
            api_hash=str(tg["api_hash"]),
            chats=list(tg.get("chats") or []),
            session=str(tg.get("session", "reelrelay")),
            min_duration=int(tg.get("min_duration", 0)),
            max_duration=int(tg.get("max_duration", 0)),
            vertical_only=bool(tg.get("vertical_only", False)),
            catch_up_limit=int(tg.get("catch_up_limit", 0)),
        )
    except KeyError as e:
        raise ConfigError(f"telegram.{e.args[0]} is required") from None

    accounts: list[Account] = []
    seen: set[str] = set()
    for i, a in enumerate(raw.get("accounts") or []):
        where = f"accounts[{i}]"
        name = str(a.get("name") or "")
        platform = str(a.get("platform") or "")
        if not name:
            raise ConfigError(f"{where}: name is required")
        if name in seen:
            raise ConfigError(f"{where}: duplicate account name {name!r}")
        if platform not in PLATFORMS:
            raise ConfigError(f"{where}: platform must be one of {', '.join(PLATFORMS)}")
        seen.add(name)
        accounts.append(Account(
            name=name,
            platform=platform,
            enabled=bool(a.get("enabled", True)),
            schedule=_parse_schedule(a.get("schedule"), where),
            caption=dict(a.get("caption") or {}),
            options=dict(a.get("options") or {}),
        ))

    data_dir = Path(raw.get("data_dir", "./data"))
    if not data_dir.is_absolute():
        data_dir = (base_dir / data_dir).resolve()

    dash = dict(raw.get("dashboard") or {})
    host = str(dash.get("host", "127.0.0.1"))
    password = str(dash.get("password", "") or "")
    if host not in ("127.0.0.1", "localhost", "::1") and not password:
        raise ConfigError("dashboard.password is required when dashboard.host is not 127.0.0.1")

    return Config(
        dashboard_host=host,
        dashboard_port=int(dash.get("port", 8765)),
        dashboard_password=password,
        data_dir=data_dir,
        timezone=ZoneInfo(str(raw.get("timezone", "UTC"))),
        telegram=telegram,
        accounts=accounts,
        captions=dict(raw.get("captions") or {}),
        keep_files=bool(raw.get("keep_files", False)),
        max_attempts=int(raw.get("max_attempts", 4)),
        poll_seconds=int(raw.get("poll_seconds", 20)),
    )


def load_config(path: str | Path) -> Config:
    path = Path(path).resolve()
    if not path.is_file():
        raise ConfigError(f"Config file not found: {path} (copy config.example.yaml to start)")
    load_dotenv(path.parent / ".env")
    with path.open(encoding="utf-8") as f:
        raw = yaml.safe_load(f)
    cfg = parse_config(raw, path.parent)
    for d in (cfg.data_dir, cfg.videos_dir, cfg.tokens_dir):
        d.mkdir(parents=True, exist_ok=True)
    return cfg
