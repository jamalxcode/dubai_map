"""The map's rent history file: every snapshot the build kept (data/history/<date>.json, one per publication, never
deleted) in one small file for the time slider (deploy, like stays_page.py).

    python3 scripts/rent_history.py data

Writes <folder>/rent_history.json:
    {"dates": ["2026-11-16", ...], "areas": {"<label>": {"m": [all-homes median or null per date],
                                                          "u": {"<home type>": [median or null per date]},
                                                          "y": [gross yield or null per date], "uy": {"<home type>": [...]}}}}
(yields are kept in the snapshots from 1 Dec; earlier dates are null)
Areas and home types with no figure on any date are left out. A folder without history writes nothing.
"""
import glob
import json
import os
import sys


def build(folder):
    files = sorted(glob.glob(os.path.join(folder, "history", "*.json")))
    snaps = []
    for p in files:
        try:
            with open(p, encoding="utf-8") as f:
                snaps.append((os.path.basename(p)[:10], json.load(f).get("areas") or {}))
        except (OSError, ValueError):
            continue  # an unreadable snapshot is skipped, never guessed
    if not snaps:
        return None
    dates = [d for d, _ in snaps]
    areas = {}
    for i, (_, a) in enumerate(snaps):
        for label, x in a.items():
            e = areas.setdefault(label, {"m": [None] * len(snaps), "u": {}, "y": [None] * len(snaps), "uy": {}})
            e["m"][i] = x.get("m")
            e["y"][i] = x.get("y")
            for unit, v in (x.get("u") or {}).items():
                e["u"].setdefault(unit, [None] * len(snaps))[i] = v[0] if isinstance(v, list) else v
            for unit, v in (x.get("uy") or {}).items():
                e["uy"].setdefault(unit, [None] * len(snaps))[i] = v
    out = {}
    for label, e in sorted(areas.items()):
        u = {k: v for k, v in e["u"].items() if any(x is not None for x in v)}
        uy = {k: v for k, v in e["uy"].items() if any(x is not None for x in v)}
        if any(x is not None for x in e["m"]) or u:
            out[label] = {"m": e["m"], "u": u}
            if any(x is not None for x in e["y"]):
                out[label]["y"] = e["y"]
            if uy:
                out[label]["uy"] = uy
    return {"dates": dates, "areas": out}


def main(folder):
    out = build(folder)
    if not out:
        print("rent history: no snapshots; nothing written")
        return None
    path = os.path.join(folder, "rent_history.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"rent history: {len(out['dates'])} snapshots, {len(out['areas'])} areas → {path} ({os.path.getsize(path) // 1024} KB)")
    return out


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data")
