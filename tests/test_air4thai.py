import copy
from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest
from scripts import sync_air4thai as air


class Air4ThaiTests(unittest.TestCase):
    def setUp(self):
        self.raw = json.loads((Path(__file__).parent/'fixtures/air4thai.json').read_text(encoding='utf-8'))
        self.now = datetime(2026, 12, 19, 16, tzinfo=timezone.utc)

    def test_real_station_and_aqilast_pm25_values_and_thai_times_are_preserved(self):
        data = air.normalize(self.raw, self.now)
        first = data['stations'][0]
        self.assertEqual(first['stationID'], self.raw['stations'][0]['stationID'])
        self.assertEqual(first['AQILast'], self.raw['stations'][0]['AQILast'])
        self.assertEqual(first['pm25'], 10.7)
        self.assertEqual(first['observed_at_utc'], '2026-12-19T15:00:00Z')
        self.assertEqual(first['lat'], 8.0506237)

    def test_missing_or_negative_pm25_is_not_changed_to_zero_or_other_pollutant(self):
        data = air.normalize(self.raw, self.now)
        self.assertIsNone(data['stations'][2]['pm25'])
        raw = copy.deepcopy(self.raw)
        raw['stations'][0]['AQILast']['PM25'] = {'value': 'NaN'}
        self.assertIsNone(air.normalize(raw, self.now)['stations'][0]['pm25'])

    def test_future_or_unknown_measurement_times_cannot_enter_idw(self):
        for date in ('2026-12-20', 'invalid'):
            raw = copy.deepcopy(self.raw)
            raw['stations'][0]['AQILast']['date'] = date
            first = air.normalize(raw, self.now)['stations'][0]
            self.assertIsNone(first['observed_at_utc'])
            self.assertIsNone(first['pm25'])

    def test_invalid_locations_and_duplicate_stations_are_not_published(self):
        raw = copy.deepcopy(self.raw)
        raw['stations'].append(copy.deepcopy(raw['stations'][0]))
        raw['stations'][1]['lat'] = '91'
        data = air.normalize(raw, self.now)
        self.assertEqual(data['skipped_invalid_stations'], 2)
        self.assertEqual(len(data['stations']), 3)

    def test_failed_refresh_retains_actual_observation_and_retrieval_times(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'air4thai.json'
            old = air.normalize(self.raw, self.now)
            path.write_text(json.dumps(old), encoding='utf-8')
            result = air.sync(lambda url: (_ for _ in ()).throw(OSError('offline')), path)
            self.assertEqual(result['stations'], old['stations'])
            self.assertEqual(result['retrieved_at_utc'], old['retrieved_at_utc'])
            self.assertIsNotNone(result['warning'])

    def test_no_initial_data_never_publishes_a_fabricated_station_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'air4thai.json'
            with self.assertRaises(OSError):
                air.sync(lambda url: (_ for _ in ()).throw(OSError('offline')), path)
            self.assertFalse(path.exists())
