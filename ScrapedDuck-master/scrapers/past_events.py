"""Keeps the events that already ended (LeekDuck drops them from its list), so the monthly calendar isn't empty.

files/events_past.json: events that ended in the last KEEP_DAYS days, only with what the calendar needs.
"""
import datetime
import json
import os

KEEP_DAYS = 70
FIELDS = ("eventID", "title", "image", "link", "start", "end", "eventType", "category", "bonus")
DETAILS = ("spawns", "features", "raids")
ROOT = os.path.join(os.path.dirname(__file__), "..")


def _load(*paths):
    for p in paths:
        try:
            with open(p, encoding="utf-8") as f:
                data = json.load(f)
            if data:
                return data
        except (OSError, ValueError):
            continue
    return []


def _when(value):
    """Event time as an aware datetime; local times ("2026-12-23T18:00:00.000") count as UTC."""
    try:
        d = datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00").replace(".000", ""))
    except ValueError:
        try:
            d = datetime.datetime.strptime(str(value).replace(".000", ""), "%Y-%m-%dT%H:%M:%S%z")
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=datetime.timezone.utc)


def slim(ev):
    out = {k: ev[k] for k in FIELDS if ev.get(k)}
    details = {k: v for k, v in (ev.get("extraData") or {}).items() if k in DETAILS and v}
    if details:
        out["extraData"] = details
    return out


def _placeholder(ev, events):
    """ "Raid Day" / "Unannounced Event": an early listing LeekDuck later replaced with the real event."""
    title = ev.get("title", "").lower()
    if title.startswith(("unannounced", "[canceled]", "[cancelled]")):
        return True
    return any(o is not ev and o["start"][:10] == ev["start"][:10] and len(o.get("title", "")) > len(title)
               and title in o["title"].lower() for o in events)


def merge_past(sources, now=None):
    """Lists of events, oldest first -> the ones that ended in the last KEEP_DAYS days (the newest copy wins)."""
    now = now or datetime.datetime.now(datetime.timezone.utc)
    oldest = now - datetime.timedelta(days=KEEP_DAYS)
    kept = {}
    for events in sources:
        for ev in events or []:
            end = _when(ev.get("end"))
            if ev.get("eventID") and ev.get("start") and end and oldest < end < now:
                kept[ev["eventID"]] = slim(ev)
    kept = {k: ev for k, ev in kept.items() if not _placeholder(ev, kept.values())}
    return sorted(kept.values(), key=lambda e: (e.get("start") or "", e["eventID"]))


def archive_past_events(current):
    """Call before events.json is overwritten: its ended events move to the archive."""
    files = os.path.join(ROOT, "..", "files")
    past = _load(os.path.join(files, "events_past.json"), os.path.join(ROOT, "events_past_seed.json"))
    out = merge_past([past, _load(os.path.join(files, "events.json")), current])
    print(f"  -> Kept {len(out)} past events for the calendar.")
    return out
