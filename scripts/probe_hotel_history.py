"""Probe: can GitHub's runners reach a public, Dubai-wide monthly hotel room rate (DET's average daily rate)?

Read-only check, saves nothing. Tries, politely (one request a second, honest User-Agent):
  1. Dubai Pulse's open CSV of DET's "Hotel establishment performance" (the file hotel_stats.py reads).
  2. Dubai Pulse's catalogue entry for the same dataset (CKAN API), to see if it lists another download.
  3. DET's monthly "Tourism performance report" pages for the last 14 months (several URL spellings),
     printing every "Average daily rate" figure each page shows.
Prints what came back, so a person can decide whether a real source exists before any code uses it.

Usage: python3 scripts/probe_hotel_history.py [--months 14]
"""
import argparse
import datetime
import html
import re
import time
import urllib.error
import urllib.request

UA = "dubai-rent-atlas/1.0 (+https://github.com/jamalxcode/dubai_map)"
PULSE_CSV = ("https://www.dubaipulse.gov.ae/dataset/5ce622ab-91f2-4207-a694-79ac7eb39165/resource/"
             "b4ea30a4-42ee-4d82-a7ea-98a5a1363ce4/download/hotel_establishment_performance.csv")
PULSE_API = "https://www.dubaipulse.gov.ae/api/3/action/package_show?id=dtcm_hotel_establishment_performance-open"
DET = ["https://www.dubaidet.gov.ae/en/research-and-insights/", "https://dubaidet.gov.ae/en/research-and-insights/"]
MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]


def get(url, timeout=25):
    time.sleep(1)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get("content-type", ""), r.read()
    except urllib.error.HTTPError as e:
        return e.code, "", b""
    except Exception as e:  # noqa: BLE001 (a probe reports every failure)
        return None, type(e).__name__ + ": " + str(e)[:120], b""


def text_of(body):
    t = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", body.decode("utf-8", "replace"))
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t)))


def adr_bits(t):
    """Every stretch of text around 'average daily rate' or 'ADR', so the figures and their years show in the log."""
    return [t[max(0, m.start() - 60):m.end() + 120] for m in re.finditer(r"(?i)average daily rate|\bADR\b", t)][:6]


def slugs(y, m):
    full, short = MONTHS[m - 1], MONTHS[m - 1][:3]
    names = [f"{full}-{y}", f"{short}-{y}", f"jan-{full}-{y}", f"january-{full}-{y}"]
    return list(dict.fromkeys(names))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=14)
    a = ap.parse_args()

    print("== 1. Dubai Pulse open CSV")
    code, ctype, body = get(PULSE_CSV)
    print(" ", code, ctype, len(body), "bytes")
    if body:
        print("  first lines:", body[:400].decode("utf-8", "replace").replace("\n", " | "))

    print("== 2. Dubai Pulse catalogue (CKAN)")
    code, ctype, body = get(PULSE_API)
    print(" ", code, ctype, len(body), "bytes")
    if body:
        for u in sorted(set(re.findall(rb'"url":\s*"([^"]+)"', body)))[:10]:
            print("  resource:", u.decode())

    print("== 3. DET monthly tourism performance reports")
    today = datetime.date.today()
    found = 0
    for back in range(1, a.months + 1):
        y, m = today.year, today.month - back
        while m < 1:
            y, m = y - 1, m + 12
        hit = False
        for base in DET:
            for s in slugs(y, m):
                url = base + "tourism-performance-report-" + s
                code, ctype, body = get(url)
                if code == 200 and body:
                    bits = adr_bits(text_of(body))
                    print(f"  {y}-{m:02d} 200 {url}")
                    for b in bits:
                        print("     ", b)
                    if not bits:
                        print("      (page found, no 'average daily rate' text)")
                    found += bool(bits)
                    hit = True
                    break
                elif code not in (404,):
                    print(f"  {y}-{m:02d} {code} {ctype} {url}")
            if hit:
                break
        if not hit:
            print(f"  {y}-{m:02d} no page found")
    print(f"== Summary: {found} of {a.months} months had an average daily rate on DET's site")


if __name__ == "__main__":
    main()
