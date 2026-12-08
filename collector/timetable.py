"""Where the Metro, Tram, buses and boats are by their timetable, for the map's "Moving" switch (the owner's request, 8 Dec).

From the same RTA GTFS feed as routes.py (run by it, weekly). Not live positions: RTA publishes no open live feed, so the
page places each vehicle where its timetable says it is now, and says so. Every trip of the Metro (route type 1), the
Tram (0), buses (3) and boats (4) is reduced to:
  - a pattern: the line (mode, number, colour) and its stops in order, each with the share of the trip's running time
    at which it is reached (taken from the pattern's first trip; later trips of the same pattern are scaled to their
    own running time);
  - a trip: its pattern, its start (seconds after midnight) and its running time.
Vehicles move in straight lines between stops (bus stops are a few hundred metres apart; the page draws them there).

Written beside routes.json:
    timetable.json      {"fetched", "source", "feed": {"from", "to"}, "stops": [[lat, lng], ...],
                         "patterns": [{"m": "metro"|"tram"|"bus"|"marine", "ref", "c": "#RRGGBB", "s": [stop index, ...],
                                       "f": [share of the running time x 1000, ...]}, ...]}
    timetable_<d>.json  d = 0 (Monday) to 6 (Sunday): {"d": d, "trips": [[pattern, start s, running time s], ...]}, the
                        trips of the services that run on that weekday, plus the previous day's trips still running
                        after midnight (their start made negative), sorted by start.
The feed's calendar dates are not applied: the free copy can be older than today, so the weekday pattern is used and the
page names the timetable's own dates.
"""
import collections
import csv
import io

MODES = {"0": "tram", "1": "metro", "3": "bus", "4": "marine"}
DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
MIN = {"metro_trips": 100, "patterns": 20}  # a weekday with fewer Metro trips, or fewer patterns, is a broken feed


def rows(z, name):
    if name not in z.namelist():
        return
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))


def secs(t):
    try:
        h, m, s = (int(x) for x in t.strip().split(":"))
        return h * 3600 + m * 60 + s
    except (AttributeError, ValueError):
        return None


def build(z):
    routes = {r["route_id"]: r for r in rows(z, "routes.txt") if r.get("route_type") in MODES}
    trip_route, trip_svc = {}, {}
    for t in rows(z, "trips.txt"):
        if t.get("route_id") in routes:
            trip_route[t["trip_id"]] = t["route_id"]
            trip_svc[t["trip_id"]] = t.get("service_id", "")
    times = collections.defaultdict(list)
    for r in rows(z, "stop_times.txt"):
        tid = r["trip_id"]
        if tid not in trip_route:
            continue
        a, d = secs(r.get("arrival_time") or ""), secs(r.get("departure_time") or "")
        if a is None and d is None:
            continue
        times[tid].append((int(r["stop_sequence"]), r["stop_id"], a if a is not None else d, d if d is not None else a))
    stops_all = {s["stop_id"]: s for s in rows(z, "stops.txt")}
    stop_ix, stops, patterns, pat_ix, trips = {}, [], [], {}, []
    for tid in sorted(times):
        st = sorted(times[tid])
        st = [x for x in st if x[1] in stops_all]
        if len(st) < 2:
            continue
        start, end = st[0][3], st[-1][2]
        dur = end - start
        if dur <= 0:
            continue
        rid = trip_route[tid]
        key = (rid, tuple(x[1] for x in st))
        if key not in pat_ix:
            r = routes[rid]
            for x in st:
                if x[1] not in stop_ix:
                    s = stops_all[x[1]]
                    stop_ix[x[1]] = len(stops)
                    stops.append([round(float(s["stop_lat"]), 5), round(float(s["stop_lon"]), 5)])
            col = (r.get("route_color") or "").strip()
            pat_ix[key] = len(patterns)
            patterns.append({"m": MODES[r["route_type"]], "ref": (r.get("route_short_name") or rid).strip(),
                             "c": "#" + col.upper() if len(col) == 6 else "",
                             "s": [stop_ix[x[1]] for x in st],
                             # each stop's share of the running time (departure from it, arrival at the last)
                             "f": [min(1000, max(0, round((x[3] - start) / dur * 1000))) for x in st[:-1]] + [1000]})
        trips.append((pat_ix[key], start, dur, trip_svc[tid]))
    on = {}
    for c in rows(z, "calendar.txt"):
        on[c["service_id"]] = [c.get(day) == "1" for day in DAYS]
    days = {}
    for d in range(7):
        prev = (d - 1) % 7
        today = [[p, s, du] for p, s, du, svc in trips if on.get(svc, [False] * 7)[d]]
        late = [[p, s - 86400, du] for p, s, du, svc in trips if on.get(svc, [False] * 7)[prev] and s + du > 86400]
        days[d] = {"d": d, "trips": sorted(today + late, key=lambda t: (t[1], t[0]))}
    return {"stops": stops, "patterns": patterns}, days


def check(base, days):
    bad = []
    if len(base["patterns"]) < MIN["patterns"]:
        bad.append(f"only {len(base['patterns'])} timetable patterns (at least {MIN['patterns']})")
    metro = {i for i, p in enumerate(base["patterns"]) if p["m"] == "metro"}
    for d, day in days.items():
        n = sum(1 for t in day["trips"] if t[0] in metro)
        if n < MIN["metro_trips"]:
            bad.append(f"{DAYS[d]}: only {n} Metro trips (at least {MIN['metro_trips']})")
    return bad
