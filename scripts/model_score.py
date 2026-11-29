#!/usr/bin/env python3
"""Saves each day's rain forecasts of the six Model charts models and, once the
rain has fallen, lines them up with what the TN-SMART rain gauges recorded.

  python3 scripts/model_score.py OUTDIR [--verbose]

Run once a day (.github/workflows/model-score.yml, about 9 AM IST). Writes, in
OUTDIR (the `modelscore/` folder of the `data` branch):

  snap/<YYYY-MM-DD>.json  the forecast made that day: for each of the next three
                          rain days (named by the day they end on, as TN-SMART
                          names them) each model's rain at every point.
  scores.json             for each rain day with gauge readings: the observed
                          rain at every point and what each model had forecast
                          one, two and three days ahead. The app does the scoring.

Rain days run 8:30 AM to 8:30 AM IST, so a rain day "ending on D" is the
24 hours to 03:00 UTC on D. Open-Meteo's 3-hourly rain (temporal_resolution=
hourly_3) is the rain in the 3 hours to each time, so the eight values at
06, 09 ... 03 UTC add up to that day, as in js/models.js.

Points: Chennai (index 0) and spots spread over Tamil Nadu. A point's observed
rain is the mean of the reporting gauges within RADIUS_KM of it.
Prints "changed" when something was written.
"""
import json, math, os, sys, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta

API = "https://api.open-meteo.com/v1/forecast"
TNS = "https://beta-tnsmart.rimes.int/Rainfall_Python_IDW/Hourly_json/hourly_rainfall_%s.json"
MODELS = [
    "ecmwf_ifs025", "ecmwf_aifs025_single", "gfs_seamless",
    "icon_seamless", "ukmo_global_deterministic_10km", "gem_seamless",
]
# Index 0 is Chennai; the rest make up "Tamil Nadu".
POINTS = [
    ("Chennai", 13.08, 80.27),
    ("Tiruvallur", 13.14, 79.91), ("Kancheepuram", 12.83, 79.70), ("Vellore", 12.92, 79.13),
    ("Villupuram", 11.94, 79.49), ("Cuddalore", 11.75, 79.77), ("Tiruvannamalai", 12.23, 79.07),
    ("Salem", 11.66, 78.15), ("Namakkal", 11.22, 78.17), ("Erode", 11.34, 77.72),
    ("Coimbatore", 11.00, 76.96), ("Nilgiris", 11.41, 76.70), ("Tiruppur", 11.11, 77.34),
    ("Karur", 10.96, 78.08), ("Tiruchirappalli", 10.80, 78.69), ("Thanjavur", 10.79, 79.14),
    ("Nagapattinam", 10.77, 79.84), ("Pudukkottai", 10.38, 78.82), ("Dindigul", 10.36, 77.98),
    ("Madurai", 9.93, 78.12), ("Sivaganga", 9.85, 78.48), ("Ramanathapuram", 9.37, 78.83),
    ("Thoothukudi", 8.76, 78.13), ("Tirunelveli", 8.73, 77.70), ("Kanniyakumari", 8.18, 77.43),
    ("Dharmapuri", 12.13, 78.16), ("Ariyalur", 11.14, 79.08),
]
RADIUS_KM = 25
CHENNAI_RADIUS_KM = 15
MAX_GAUGE_MM = 600  # a reading above this is a fault
KEEP_DAYS = 75
KEEP_SNAPS = 10
LOOK_BACK = 10  # rain days to try to score on each run
verbose = "--verbose" in sys.argv
out = sys.argv[1]
os.makedirs(os.path.join(out, "snap"), exist_ok=True)
IST = timezone(timedelta(hours=5, minutes=30))
UA = {"User-Agent": "MyWeather model score (github.com/gkgsiva/myweather)"}


def log(*a):
    if verbose:
        print(*a, file=sys.stderr)


def get_json(url, tries=3):
    err = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            err = e
        except Exception as e:  # noqa: BLE001 - retry on any network fault
            err = e
        time.sleep(5 * (i + 1))
    raise RuntimeError(f"{url.split('?')[0]}: {err}")


def jload(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def jsave(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, separators=(",", ":"))


def r1(v):
    return None if v is None else round(v, 1)


def day_add(day, n):
    return (datetime.strptime(day, "%Y-%m-%d") + timedelta(days=n)).strftime("%Y-%m-%d")


def rain_day_times(end):
    """The eight 3-hourly UTC stamps that make up the rain day ending on `end`."""
    start = datetime.strptime(end, "%Y-%m-%d") - timedelta(hours=24 - 6)
    return [(start + timedelta(hours=3 * i)).strftime("%Y-%m-%dT%H:%M") for i in range(8)]


def fetch_forecasts():
    """{model: [per point: {time: mm}]}"""
    q = {
        "latitude": ",".join(str(p[1]) for p in POINTS),
        "longitude": ",".join(str(p[2]) for p in POINTS),
        "hourly": "precipitation",
        "models": ",".join(MODELS),
        "timezone": "GMT",
        "temporal_resolution": "hourly_3",
        "forecast_days": 5,
    }
    data = get_json(API + "?" + urllib.parse.urlencode(q))
    if isinstance(data, dict):
        data = [data]
    if not data or len(data) != len(POINTS):
        raise RuntimeError("Open-Meteo answered with the wrong number of points")
    res = {m: [] for m in MODELS}
    for loc in data:
        h = loc.get("hourly") or {}
        times = h.get("time") or []
        for m in MODELS:
            vals = h.get("precipitation_" + m)
            if vals is None and len(MODELS) == 1:
                vals = h.get("precipitation")
            res[m].append(dict(zip(times, vals)) if vals else {})
    return res


def day_total(series, end):
    vals = [series.get(t) for t in rain_day_times(end)]
    if any(not isinstance(v, (int, float)) for v in vals):
        return None
    return r1(max(0.0, sum(vals)))


def km(lat1, lon1, lat2, lon2):
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6371 * math.hypot(x, y)


def observed(end):
    """Per-point mean gauge rain for the rain day, or None if the file isn't there."""
    rows = get_json(TNS % end)
    if not rows:
        return None
    gauges = [
        (r["latitude"], r["longitude"], r["total"])
        for r in rows
        if isinstance(r.get("latitude"), (int, float)) and isinstance(r.get("longitude"), (int, float))
        and isinstance(r.get("total"), (int, float)) and 0 <= r["total"] <= MAX_GAUGE_MM
    ]
    res = []
    for i, (_, lat, lon) in enumerate(POINTS):
        lim = CHENNAI_RADIUS_KM if i == 0 else RADIUS_KM
        near = [g[2] for g in gauges if km(lat, lon, g[0], g[1]) <= lim]
        res.append(r1(sum(near) / len(near)) if near else None)
    # Chennai has over a hundred gauges; if it has none the file is not complete yet.
    return res if res[0] is not None else None


def main():
    today = datetime.now(IST).strftime("%Y-%m-%d")
    changed = False

    # 1. Today's forecast (skipped if already saved today).
    snap_path = os.path.join(out, "snap", today + ".json")
    if not os.path.exists(snap_path):
        fc = fetch_forecasts()
        snap = {"issued": today, "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "fc": {}}
        for lead in (1, 2, 3):
            end = day_add(today, lead)
            snap["fc"][end] = {m: [day_total(s, end) for s in fc[m]] for m in MODELS}
        jsave(snap_path, snap)
        log("saved", snap_path)
        changed = True

    # 2. Score the rain days that have ended.
    sc = jload(os.path.join(out, "scores.json"), {})
    days = sc.get("days", {})
    for back in range(1, LOOK_BACK + 1):
        end = day_add(today, -back)
        if end in days:
            continue
        leads = {}
        for lead in (1, 2, 3):
            snap = jload(os.path.join(out, "snap", day_add(end, -lead) + ".json"), None)
            if snap and end in snap.get("fc", {}):
                leads[str(lead)] = snap["fc"][end]
        if not leads:
            continue
        obs = observed(end)
        if obs is None:
            log("no gauge file yet for", end)
            continue
        days[end] = {"obs": obs, "fc": leads}
        log("scored", end, "leads", sorted(leads))
        changed = True
    for end in sorted(days)[:-KEEP_DAYS]:
        del days[end]
    if changed:
        sc = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "models": MODELS,
              "points": [p[0] for p in POINTS], "days": dict(sorted(days.items()))}
        jsave(os.path.join(out, "scores.json"), sc)

    # 3. Forget old forecasts.
    snaps = sorted(f for f in os.listdir(os.path.join(out, "snap")) if f.endswith(".json"))
    for f in snaps[:-KEEP_SNAPS]:
        os.remove(os.path.join(out, "snap", f))
    print("changed" if changed else "")


if __name__ == "__main__":
    main()
