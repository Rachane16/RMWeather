import unittest

from scripts.sync_lab_weathernext import FRAME_COUNT, HOUR, select_run, utc_hour


class WeatherNextRunTest(unittest.TestCase):
    now = 1_800_000_000

    def rows(self, hours_ago, count=FRAME_COUNT):
        start = self.now - hours_ago * HOUR
        return [[f"run{hours_ago}_{i}", utc_hour(start), (self.now + i * HOUR) * 1000]
                for i in range(1, count + 1)]

    def test_selects_complete_latest_run(self):
        rows = self.rows(12) + self.rows(3) + self.rows(1, FRAME_COUNT - 1)
        origin, frames = select_run(reversed(rows), self.now)
        self.assertEqual(origin, self.now - 3 * HOUR)
        self.assertEqual(len(frames), FRAME_COUNT)
        self.assertEqual(frames[0][0], self.now + HOUR)
        self.assertEqual(frames[-1][0], self.now + FRAME_COUNT * HOUR)

    def test_duplicate_cannot_replace_complete_older_run(self):
        newest = self.rows(1)
        rows = newest + [newest[0]] + self.rows(6)
        self.assertEqual(select_run(rows, self.now)[0], self.now - 6 * HOUR)

    def test_expired_future_and_incomplete_candidates_do_not_publish(self):
        rows = self.rows(25) + self.rows(-1) + self.rows(3, FRAME_COUNT - 1)
        self.assertIsNone(select_run(rows, self.now))
