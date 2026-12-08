import collections, csv, io, sys, urllib.request, zipfile
data = urllib.request.urlopen(urllib.request.Request("https://files.mobilitydatabase.org/mdb-3359/latest.zip", headers={"User-Agent": "dubai-rent-atlas/1.0"}), timeout=120).read()
z = zipfile.ZipFile(io.BytesIO(data))
print([(i.filename, i.file_size) for i in z.infolist()])
def rows(n):
    with z.open(n) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))
routes = {r["route_id"]: r for r in rows("routes.txt")}
print("route types", collections.Counter(r["route_type"] for r in routes.values()))
for r in list(routes.values()):
    if r["route_type"] in ("0", "1", "2", "12"): print("RAIL", r)
trips = {t["trip_id"]: t for t in rows("trips.txt")}
print("trips", len(trips), "by type", collections.Counter(routes[t["route_id"]]["route_type"] for t in trips.values()))
print("trip sample", list(trips.values())[:2])
for n in ("calendar.txt", "calendar_dates.txt", "frequencies.txt"):
    if n in z.namelist():
        rs = list(rows(n)); print(n, len(rs), rs[:4])
st = 0; first = None
for r in rows("stop_times.txt"):
    st += 1
    if first is None: first = r
print("stop_times", st, first)
