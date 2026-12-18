"""Works out when a new video should be posted to an account, from that account's schedule."""
from __future__ import annotations

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from .config import Account
from .db import Database


def _day_bounds(local: datetime) -> tuple[datetime, datetime]:
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=1)


def _next_slot(after: datetime, times: list[str], tz: ZoneInfo, inclusive: bool) -> datetime:
    """First slot time >= after (or > after if not inclusive), in tz."""
    local = after.astimezone(tz)
    parsed = sorted(time(int(t.split(":")[0]), int(t.split(":")[1])) for t in times)
    for day_offset in range(0, 3):
        day = (local + timedelta(days=day_offset)).date()
        for t in parsed:
            cand = datetime.combine(day, t, tzinfo=tz)
            if cand > local or (inclusive and cand == local):
                return cand
    raise RuntimeError("unreachable: no slot found")


def next_time(account: Account, db: Database, now: datetime, tz: ZoneInfo) -> datetime:
    s = account.schedule
    earliest = now + timedelta(minutes=s.delay_minutes)
    last = db.last_scheduled_for(account.name)

    if s.mode == "immediate":
        cand = earliest
    elif s.mode == "interval":
        cand = max(earliest, last + timedelta(minutes=s.minutes)) if last else earliest
    else:  # slots
        if last and last >= earliest:
            cand = _next_slot(last, s.times, tz, inclusive=False)
        else:
            cand = _next_slot(earliest, s.times, tz, inclusive=True)

    if s.max_per_day > 0:
        for _ in range(366):
            start, end = _day_bounds(cand.astimezone(tz))
            if db.scheduled_between(account.name, start, end) < s.max_per_day:
                break
            # day is full: move to the first allowed moment of the next day
            if s.mode == "slots":
                cand = _next_slot(end, s.times, tz, inclusive=True)
            else:
                cand = end
    return cand
