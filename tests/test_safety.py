"""Safety rails from the 29 Nov review: whole-file writes, the stay price history never replaced by one day, and
network errors that stop for today instead of crashing a collector."""
import http.client
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "collector"))
import net  # noqa: E402
import store  # noqa: E402
import stay_history  # noqa: E402


class SafetyTests(unittest.TestCase):
    def test_every_page_file_is_saved(self):
        # A file the page loads from the data branch must also be in the save list, or a collector's new file is
        # written on the runner and lost (timetable*.json, 8 Dec).
        import re
        sh = open(os.path.join(os.path.dirname(__file__), "..", "scripts", "data-branch.sh")).read()
        arr = lambda name: re.search(name + r"=\(([^)]*)\)", sh, re.S).group(1).replace("'", "").split()
        saved = set(arr("GENERATED"))
        for f in arr("PAGE_FILES"):
            self.assertIn(f, saved, f + " is loaded for the page but never saved to the data branch")

    def test_every_deploy_gets_the_secrets(self):
        """A workflow that deploys through pages.yml must pass the secrets on, or the page goes out without the Google key."""
        wf = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".github", "workflows")
        for name in os.listdir(wf):
            with open(os.path.join(wf, name), encoding="utf-8") as f:
                lines = f.read().splitlines()
            for i, ln in enumerate(lines):
                if ln.strip() == "uses: ./.github/workflows/pages.yml":
                    job = []
                    for nxt in lines[i + 1:]:
                        if nxt.strip() and len(nxt) - len(nxt.lstrip()) < len(ln) - len(ln.lstrip()):
                            break
                        job.append(nxt.strip())
                    self.assertTrue(any(j.startswith("secrets: inherit") for j in job), f"{name} line {i + 1}: add 'secrets: inherit'")

    def test_write_text_is_whole_or_nothing(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "x.json")
            store.write_json(p, {"a": 1})
            with mock.patch("os.replace", side_effect=OSError("disk full")):
                with self.assertRaises(OSError):
                    store.write_json(p, {"a": 2})
            with open(p, encoding="utf-8") as f:
                self.assertEqual(json.load(f), {"a": 1}, "a failed write leaves the previous file")

    def test_unreadable_stay_history_is_never_replaced(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(store, "DATA", d):
            with open(os.path.join(d, "stay_history.json"), "w", encoding="utf-8") as f:
                f.write('{"days":[{"d":"2026-11-20"')  # truncated
            with open(os.path.join(d, "hotel_prices.json"), "w", encoding="utf-8") as f:
                json.dump({"hotels": [["A", 25.1, 55.2, 500, 2, 450, 550, "2026-11-29"]], "keep_days": 10}, f)
            with open(os.path.join(d, "areas.json"), "w", encoding="utf-8") as f:
                json.dump({"areas": [{"label": "X", "lat": 25.1, "lng": 55.2}]}, f)
            import datetime
            code = stay_history.main(datetime.date(2026, 11, 29))
            self.assertEqual(code, 1)
            with open(os.path.join(d, "stay_history.json"), encoding="utf-8") as f:
                self.assertTrue(f.read().startswith('{"days":[{"d":"2026-11-20"'), "left as it was")

    def test_dropped_connection_stops_for_today(self):
        with mock.patch("urllib.request.urlopen", side_effect=http.client.IncompleteRead(b"")):
            with self.assertRaises(net.StopForToday):
                net.request("https://example.invalid/", attempts=1, sleep=lambda s: None)
        with mock.patch("urllib.request.urlopen", side_effect=ConnectionResetError()):
            with self.assertRaises(net.StopForToday):
                net.request("https://example.invalid/", attempts=1, sleep=lambda s: None)


if __name__ == "__main__":
    unittest.main()
