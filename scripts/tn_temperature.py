#!/usr/bin/env python3
"""Hourly temperature records for Tamil Nadu (the app's "TN temperature" screen).

Reads Open-Meteo's hourly model temperature and humidity (no key) at the 54
places in js/tnplaces.json (every district headquarters plus hill stations and
other towns) in one request, and keeps one file per day on the `data` branch:

  python3 scripts/tn_temperature.py OUTDIR

Writes in OUTDIR:
  days/YYYY-MM-DD.json   {"day","updated","last","t":{id:[24]},"rh":{id:[24]}}
                         hours 0-23 (IST, the value at that hour); hours that
                         haven't happened yet are null (not forecasts)
  daily.json             {"updated","days":{"YYYY-MM-DD":{id:[max,min,avg]}}} for 62 days
  latest.json            {"updated","hour","places":{id:[temp,humidity]}}
Prints "changed" when something was written. On the first run (or when fewer
than 25 days are kept) the last 31 days are filled in.
These are model values (not station readings); the app says so.
"""
import json, os, sys, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta

IST = timezone(timedelta(hours=5, minutes=30))
HERE = os.path.dirname(os.path.abspath(__file__))
PLACES = json.load(open(os.path.join(HERE, "..", "js", "tnplaces.json")))
API = "https://api.open-meteo.com/v1/forecast"
KEEP_DAYS = 62
out = sys.argv[1]
os.makedirs(os.path.join(out, "days"), exist_ok=True)


def jload(path, default):
    try:
        return json.load(open(path))
    except (OSError, ValueError):
        return default


def fetch(past_days):
    q = urllib.parse.urlencode({
        "latitude": ",".join(str(p["lat"]) for p in PLACES),
        "longitude": ",".join(str(p["lon"]) for p in PLACES),
        "hourly": "temperature_2m,relative_humidity_2m",
        "past_days": past_days,
        "forecast_days": 1,
        "timezone": "Asia/Kolkata",
    })
    last = None
    for attempt in range(5):
        try:
            req = urllib.request.Request(f"{API}?{q}", headers={"User-Agent": "MyWeather data job"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.load(r)
            return data if isinstance(data, list) else [data]
        except Exception as e:  # rate limit, network: wait and retry
            last = e
            time.sleep(8 * (attempt + 1))
    raise SystemExit(f"Open-Meteo could not be read: {last}")


def r1(v):
    return None if v is None else round(float(v), 1)


daily = jload(os.path.join(out, "daily.json"), {"days": {}})
kept = len(daily.get("days", {}))
now = datetime.now(IST)
answers = fetch(31 if kept < 25 else 2)
if len(answers) != len(PLACES):
    raise SystemExit(f"expected {len(PLACES)} places, got {len(answers)}")

# day -> {"t": {id: [24]}, "rh": {id: [24]}}
by_day = {}
for p, a in zip(PLACES, answers):
    h = a.get("hourly") or {}
    for stamp, t, rh in zip(h.get("time", []), h.get("temperature_2m", []), h.get("relative_humidity_2m", [])):
        when = datetime.strptime(stamp, "%Y-%m-%dT%H:%M").replace(tzinfo=IST)
        if when > now:  # a forecast hour: not a record
            continue
        d = by_day.setdefault(when.strftime("%Y-%m-%d"), {"t": {}, "rh": {}})
        d["t"].setdefault(p["id"], [None] * 24)[when.hour] = r1(t)
        d["rh"].setdefault(p["id"], [None] * 24)[when.hour] = r1(rh)

updated = now.strftime("%Y-%m-%dT%H:%M+05:30")
for day, d in by_day.items():
    last = max((i for v in d["t"].values() for i, x in enumerate(v) if x is not None), default=-1)
    json.dump({"day": day, "updated": updated, "last": last, **d}, open(os.path.join(out, "days", f"{day}.json"), "w"), separators=(",", ":"))
    row = {}
    for pid, v in d["t"].items():
        got = [x for x in v if x is not None]
        if got:
            row[pid] = [max(got), min(got), round(sum(got) / len(got), 1)]
    daily.setdefault("days", {})[day] = row

# Keep the newest KEEP_DAYS days only.
for day in sorted(daily["days"])[:-KEEP_DAYS]:
    del daily["days"][day]
    try:
        os.remove(os.path.join(out, "days", f"{day}.json"))
    except OSError:
        pass
daily["updated"] = updated
json.dump(daily, open(os.path.join(out, "daily.json"), "w"), separators=(",", ":"))

today = now.strftime("%Y-%m-%d")
td = by_day.get(today, {"t": {}, "rh": {}})
json.dump({
    "updated": updated, "hour": now.hour,
    "places": {pid: [v[now.hour] if now.hour < len(v) else None, td["rh"].get(pid, [None] * 24)[now.hour]] for pid, v in td["t"].items()},
}, open(os.path.join(out, "latest.json"), "w"), separators=(",", ":"))
print("latest")
