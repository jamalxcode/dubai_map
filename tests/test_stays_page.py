"""scripts/stays_page.py: the map's one small file for places-to-stay prices."""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
import stays_page  # noqa: E402


class StaysPageTests(unittest.TestCase):
    def write(self, d, name, obj):
        with open(os.path.join(d, name), "w", encoding="utf-8") as f:
            json.dump(obj, f)

    def test_keeps_what_the_map_reads_and_drops_the_collectors_notes(self):
        with tempfile.TemporaryDirectory() as d:
            self.write(d, "hotels.json", {"hotels": [["A", "", "hotel", 4, 25.1, 55.2]]})
            self.write(d, "hotel_prices.json", {"fetched": "2026-11-29", "source": "X", "keep_days": 10, "hotels": [["A", 25.1, 55.2, 500, 2, 450, 550, "2026-11-28"]],
                                                "keys": {"A|25.1|55.2": "k"}, "tried": {"A|25.1|55.2": "2026-11-28"},
                                                "info": {"A|25.1|55.2": [4.5, 100, "https://www.tripadvisor.com/x"], "Gone|1|1": [3, 1, ""]}})
            self.write(d, "serp_stays.json", {"fetched": "2026-11-29", "keep_days": 10, "hotels": [], "homes": [["H", 25, 55, 300]], "seen": {"t": 1}, "used": 5})
            self.write(d, "holiday_homes.json", {"fetched": "2026-11-29", "keep_days": 10, "homes": [["B", 25, 55, 400]], "places": {"x": 1}, "tried": {"x": 1}, "listed": 9})
            out = stays_page.main(d)
            with open(os.path.join(d, "stays.json"), encoding="utf-8") as f:
                self.assertEqual(json.load(f), out)
            self.assertEqual(out["hotel_prices"]["hotels"][0][3], 500)
            self.assertEqual(list(out["hotel_prices"]["info"]), ["A|25.1|55.2"], "only hotels on the map keep their rating and link")
            self.assertNotIn("keys", out["hotel_prices"]); self.assertNotIn("tried", out["hotel_prices"])
            self.assertNotIn("seen", out["serp"]); self.assertNotIn("used", out["serp"])
            self.assertEqual(out["serp"]["homes"][0][0], "H")
            self.assertNotIn("places", out["homes"]); self.assertNotIn("tried", out["homes"])
            self.assertEqual(out["homes"]["keep_days"], 10)

    def test_missing_sources_are_left_out(self):
        with tempfile.TemporaryDirectory() as d:
            self.write(d, "holiday_homes.json", {"homes": [["B", 25, 55, 400]]})
            self.assertEqual(list(stays_page.main(d)), ["homes"])


if __name__ == "__main__":
    unittest.main()


class RentHistoryTests(unittest.TestCase):
    """scripts/rent_history.py: snapshots into one file for the time slider, yields included where kept (from 1 Dec)."""

    def test_rents_and_yields_by_date(self):
        import rent_history
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "history"))
            for day, snap in (("2026-11-30", {"A": {"m": 60000, "n": 9, "u": {"Studios": [40000, 5]}}}),
                              ("2026-12-01", {"A": {"m": 62000, "n": 9, "u": {"Studios": [41000, 5]}, "y": 6.1, "uy": {"Studios": 6.8}}})):
                with open(os.path.join(d, "history", day + ".json"), "w", encoding="utf-8") as f:
                    json.dump({"areas": snap, "through": day}, f)
            out = rent_history.main(d)
            a = out["areas"]["A"]
            self.assertEqual(out["dates"], ["2026-11-30", "2026-12-01"])
            self.assertEqual(a["m"], [60000, 62000])
            self.assertEqual(a["u"]["Studios"], [40000, 41000])
            self.assertEqual(a["y"], [None, 6.1], "yields from the day they were kept")
            self.assertEqual(a["uy"]["Studios"], [None, 6.8])
