import copy
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from scripts import sync_air_quality as air


class AirQualityTests(unittest.TestCase):
    def setUp(self):
        self.fixture = json.loads((Path(__file__).parent/'fixtures/et-fire-upstream.json').read_text(encoding='utf-8'))
        self.now = datetime(2026, 12, 20, tzinfo=timezone.utc)

    def fetch(self, path):
        if path == 'cams.json.gz': return self.fixture['cams']
        if path == 'cams-grid.geojson.gz': return self.fixture['grid']
        if path == 'fire/index.json':
            return dict(schema_version=1, mock=False, generated_at_utc='2026-12-19T09:29:39Z',
                        days=[dict(date='2026-12-19', path='fire/2026-12-19.geojson.gz', national_count=1)], sources=[])
        if path == 'fire/2026-12-19.geojson.gz': return self.fixture['fire']
        raise ValueError('Unapproved test request: '+path)

    def test_hourly_selection_preserves_every_real_et_value_and_original_grid(self):
        result = air.normalize_air(self.fixture['cams'], self.fixture['grid'])
        original = self.fixture['cams']['products']['cams_et_pm25']
        expected = original['frames']
        self.assertEqual(result['metadata']['frames'], expected)
        self.assertEqual(len(expected), 97)
        self.assertEqual(result['grid'], self.fixture['grid'])
        self.assertEqual(result['metadata']['model_run_time_utc'], None)
        self.assertEqual(result['metadata']['retrieved_at_utc'], original['retrieved_at_utc'])

    def test_another_pm25_product_or_invalid_et_values_cannot_substitute(self):
        for mutation in ('direct', 'blocked', 'negative', 'unknown-cell'):
            raw = copy.deepcopy(self.fixture['cams'])
            if mutation == 'direct': raw['products'] = {'cams_direct_pm25': dict(status='available')}
            elif mutation == 'blocked': raw['products']['cams_et_pm25']['status'] = 'blocked'
            else:
                frame = next(f for f in raw['products']['cams_et_pm25']['frames'] if air.instant(f['valid_time_utc']).astimezone(air.THAI).hour % 6 == 0)
                frame['cells'][0][1 if mutation == 'negative' else 0] = -1 if mutation == 'negative' else 'not-a-native-cell'
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                air.normalize_air(raw, self.fixture['grid'])

    def test_firms_uses_actual_thai_day_and_rejects_wrong_day_duplicate_or_future_points(self):
        point = self.fixture['fire']['features'][0]
        result = air.normalize_day(self.fixture['fire'], '2026-12-19', now=self.now)
        self.assertEqual(result['features'], [point])
        self.assertEqual(point['properties']['acquired_utc'], '2026-12-18T21:40:00Z')
        for mutation in ('date', 'duplicate', 'future'):
            raw = copy.deepcopy(self.fixture['fire'])
            if mutation == 'date': raw['features'][0]['properties']['thai_date'] = '2026-12-18'
            elif mutation == 'duplicate': raw['features'].append(copy.deepcopy(point))
            else: raw['features'][0]['properties']['acquired_utc'] = '2026-12-19T09:00:00Z'
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                air.normalize_day(raw, '2026-12-19', now=datetime(2026, 12, 19, 8, tzinfo=timezone.utc))

    def test_complete_mirror_checksum_and_cached_source_revision(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(air, 'open_url', side_effect=OSError('no prior release')):
            root = Path(tmp)
            bundle = air.sync({'fingerprint': 'verified-source'}, root/'cache', root/'live', self.fetch)
            index = json.loads((root/'live/air-quality.json').read_text())
            raw = (root/'live'/index['pack'].removeprefix('data/live/')).read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(), index['sha256'])
            self.assertEqual(json.loads(gzip.decompress(raw)), bundle)
            self.assertEqual(bundle['air']['metadata']['id'], 'cams_et_pm25')
            self.assertEqual(bundle['fire']['days'][0]['national_count'], 1)
            again = air.sync({'fingerprint': 'verified-source'}, root/'cache', root/'restored', lambda path: self.fail('unchanged source downloaded again'))
            self.assertEqual(again, bundle)

    def test_fire_mirror_keeps_only_latest_five_source_days(self):
        def fetch(path):
            if path == 'fire/index.json':
                return dict(schema_version=1, mock=False, generated_at_utc='2026-12-19T09:29:39Z', days=[dict(date=f'2026-12-{d}', path=f'fire/2026-12-{d}.geojson.gz', national_count=0) for d in range(12, 20)])
            day = path.split('/')[-1].split('.')[0]
            return dict(type='FeatureCollection', mock=False, date=day, time_zone='Asia/Bangkok', quantity='active_fire_detections', generated_at_utc='2026-12-19T09:29:39Z', national_count=0, features=[])
        self.assertEqual([d['date'] for d in air.collect_fire(fetch)['days']], [f'2026-12-{d}' for d in range(15, 20)])

    def test_blocked_et_retains_dated_et_without_using_direct_pm25(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(air, 'open_url', side_effect=OSError('no prior release')):
            root = Path(tmp)
            previous = air.sync({'fingerprint': 'first'}, root/'cache', root/'live', self.fetch)
            self.fixture['cams']['products']['cams_et_pm25']['status'] = 'blocked'
            self.fixture['cams']['products']['cams_direct_pm25'] = {'status': 'available', 'frames': [{'cells': [['wrong', 999]]}]}
            updated = air.sync({'fingerprint': 'second'}, root/'cache', root/'live', self.fetch)
            self.assertEqual(updated['air'], previous['air'])
            self.assertIn('air', updated['warnings'])
            self.assertIsNone(updated['fingerprint'])

    def test_total_initial_failure_never_overwrites_published_pointer(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(air, 'open_url', side_effect=OSError('no prior release')):
            root = Path(tmp);(root/'live').mkdir();pointer = root/'live/air-quality.json';pointer.write_text('complete prior pointer')
            with self.assertRaises(ValueError):
                air.sync(None, root/'cache', root/'live', lambda path: (_ for _ in ()).throw(OSError('offline')))
            self.assertEqual(pointer.read_text(), 'complete prior pointer')
