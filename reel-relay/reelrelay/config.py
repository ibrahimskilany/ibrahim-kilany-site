"""Loads settings.

Two sources, both optional:
  * config.yaml (hand-edited, ${ENV_VAR} references filled from the environment / .env)
  * data/settings.json (written by the dashboard's Setup screen; wins over config.yaml)
"""
from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo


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
    source: str = "config"   # "config" (config.yaml) or "app" (added in the dashboard)


@dataclass
class TelegramConfig:
    api_id: int = 0
    api_hash: str = ""
    chats: list[Any] = field(default_factory=list)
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
    config_path: Path | None = None

    @property
    def telegram_ready(self) -> bool:
        return bool(self.telegram.api_id and self.telegram.api_hash)

    @property
    def settings_path(self) -> Path:
        return self.data_dir / "settings.json"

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
    return _build(raw, base_dir)


def _build(raw: dict[str, Any], base_dir: Path) -> Config:
    tg = raw.get("telegram") or {}
    try:
        telegram = TelegramConfig(
            api_id=int(tg.get("api_id") or 0),
            api_hash=str(tg.get("api_hash") or ""),
            chats=list(tg.get("chats") or []),
            session=str(tg.get("session", "reelrelay")),
            min_duration=int(tg.get("min_duration", 0)),
            max_duration=int(tg.get("max_duration", 0)),
            vertical_only=bool(tg.get("vertical_only", False)),
            catch_up_limit=int(tg.get("catch_up_limit", 0)),
        )
    except (TypeError, ValueError) as e:
        raise ConfigError(f"telegram settings are invalid: {e}") from None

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
            source=str(a.get("source", "config")),
        ))

    data_dir = resolve_data_dir(raw, base_dir)
    try:
        tz = ZoneInfo(str(raw.get("timezone") or "UTC"))
    except Exception:
        raise ConfigError(f"Unknown timezone {raw.get('timezone')!r}") from None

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
        timezone=tz,
        telegram=telegram,
        accounts=accounts,
        captions=dict(raw.get("captions") or {}),
        keep_files=bool(raw.get("keep_files", False)),
        max_attempts=int(raw.get("max_attempts", 4)),
        poll_seconds=int(raw.get("poll_seconds", 20)),
    )


def resolve_data_dir(raw: dict[str, Any], base_dir: Path) -> Path:
    data_dir = Path(str(raw.get("data_dir") or "./data"))
    if not data_dir.is_absolute():
        data_dir = (base_dir / data_dir).resolve()
    return data_dir


def read_settings(data_dir: Path) -> dict[str, Any]:
    p = data_dir / "settings.json"
    if not p.is_file():
        return {}
    try:
        return json.loads(p.read_text(encoding="utf-8")) or {}
    except ValueError as e:
        raise ConfigError(f"{p} is damaged: {e}") from None


def write_settings(data_dir: Path, settings: dict[str, Any]) -> None:
    data_dir.mkdir(parents=True, exist_ok=True)
    p = data_dir / "settings.json"
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(settings, indent=2, ensure_ascii=False), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)


def merge_settings(raw: dict[str, Any], settings: dict[str, Any]) -> dict[str, Any]:
    """Overlay the dashboard's settings on top of config.yaml (values are taken literally)."""
    out = dict(raw)
    if settings.get("timezone"):
        out["timezone"] = settings["timezone"]
    tg = dict(out.get("telegram") or {})
    tg.update({k: v for k, v in (settings.get("telegram") or {}).items() if v not in (None, "")})
    out["telegram"] = tg
    caps = dict(out.get("captions") or {})
    caps.update(settings.get("captions") or {})
    out["captions"] = caps
    accounts = {a.get("name"): a for a in (out.get("accounts") or [])}
    for a in settings.get("accounts") or []:
        accounts[a.get("name")] = {**a, "source": "app"}
    out["accounts"] = list(accounts.values())
    return out


def load_config(path: str | Path) -> Config:
    """config.yaml is optional: without it everything comes from the dashboard's Setup screen."""
    path = Path(path).resolve()
    load_dotenv(path.parent / ".env")
    raw: dict[str, Any] = {}
    if path.is_file():
        import yaml  # only needed when a config.yaml exists (the Android app has none)
        with path.open(encoding="utf-8") as f:
            raw = _expand(yaml.safe_load(f) or {})
    data_dir = resolve_data_dir(raw, path.parent)
    cfg = _build(merge_settings(raw, read_settings(data_dir)), path.parent)
    cfg.config_path = path
    for d in (cfg.data_dir, cfg.videos_dir, cfg.tokens_dir):
        d.mkdir(parents=True, exist_ok=True)
    return cfg
