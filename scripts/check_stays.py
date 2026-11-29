"""Check the places-to-stay files before the stays job saves them (daily-ejari.yml): each one that exists must parse,
and the price history must keep at least the days the data branch already has (it is never shortened).

    python3 scripts/check_stays.py
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILES = ("hotel_prices.json", "holiday_homes.json", "serp_stays.json", "stay_history.json")


def published_days():
    try:
        subprocess.run(["git", "fetch", "-q", "--depth=1", "origin", "data"], cwd=ROOT, check=True, capture_output=True, timeout=120)
        out = subprocess.run(["git", "show", "FETCH_HEAD:data/stay_history.json"], cwd=ROOT, check=True, capture_output=True, timeout=60).stdout
        return len(json.loads(out).get("days") or [])
    except (subprocess.SubprocessError, OSError, ValueError):
        return None  # no branch or no history yet: nothing to compare with


def main():
    bad = []
    for name in FILES:
        p = os.path.join(ROOT, "data", name)
        if not os.path.exists(p):
            continue
        try:
            with open(p, encoding="utf-8") as f:
                json.load(f)
        except ValueError as e:
            bad.append(f"{name} doesn't parse ({e})")
    try:
        with open(os.path.join(ROOT, "data", "stay_history.json"), encoding="utf-8") as f:
            now = len(json.load(f).get("days") or [])
    except (OSError, ValueError):
        now = None
    before = published_days()
    if before and (now or 0) < before:
        bad.append(f"stay_history.json has {now or 0} days, fewer than the {before} already published")
    for b in bad:
        print("check_stays: " + b, file=sys.stderr)
    print("check_stays: " + ("refused" if bad else f"ok (history {now} days, published {before})"))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
