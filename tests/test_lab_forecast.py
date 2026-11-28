import base64
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.parse
from scripts.sync_lab_forecast import grid, hourly_dataset, validate, sync, fetch_model, CONFIG
from scripts.lab_storage import validate as validate_snapshot
from scripts.api_budget import weighted_calls, reserve, BudgetDeferred


def fixture(model='ecmwf_ifs', hours=168):
    g = grid(); rows = []
    for j in range(g['ny']):
        for i in range(g['nx']):
            rows.append(dict(latitude=g['north']-j*g['step'], longitude=g['west']+i*g['step'],
                hourly_units=dict(precipitation='mm', wind_speed_10m='m/s', wind_direction_10m='°', precipitation_probability='%'),
                hourly=dict(time=[3600*(t+1) for t in range(hours)], precipitation=[1]*hours,
                    wind_speed_10m=[5]*hours, wind_direction_10m=[90]*hours, precipitation_probability=[60]*hours)))
    return rows


class LabForecastTests(unittest.TestCase):
    def test_shared_geographic_grid_and_168h_units_probability_and_vectors(self):
        g = grid(); self.assertEqual((g['nx'], g['ny']), (13, 11))
        self.assertEqual(g['north']-(g['ny']-1)*g['step'], 4.5)
        for model in CONFIG['models']:
            d = hourly_dataset(fixture(), model, 0)
            self.assertEqual(len(d['frames']), 168)
            self.assertEqual(d['frames'][0]['rain'][0], 1)
            self.assertEqual(d['frames'][0]['u'][0], -5)
            self.assertAlmostEqual(d['frames'][0]['v'][0], 0)
            self.assertIsNone(d['model_run_at'])
            self.assertEqual('probability' in d['frames'][0], model == 'ecmwf_ifs')

    def test_no_missing_rain_to_zero_and_no_synthetic_probability(self):
        rows = fixture(hours=3); rows[0]['hourly']['precipitation'][1] = None
        rows[0]['hourly']['precipitation_probability'][0] = 101
        d = hourly_dataset(rows, 'ecmwf_ifs', 0)
        self.assertIsNone(d['frames'][1]['rain'][0]); self.assertIsNone(d['frames'][0]['probability'][0])
        d = hourly_dataset(rows, 'gfs_global', 0)
        self.assertNotIn('probability', d['frames'][0]); self.assertIsNone(d['probability_definition'])

    def test_schema_rejects_missing_hours_misaligned_rows_units_and_coastal_cells(self):
        for mutation in [lambda r: r[1]['hourly']['time'].__setitem__(1, 999),
                         lambda r: r[1]['hourly_units'].__setitem__('wind_speed_10m', 'km/h'),
                         lambda r: r[1].__setitem__('longitude', 160)]:
            rows = fixture(hours=3); mutation(rows)
            with self.assertRaises(ValueError):
                hourly_dataset(rows, 'ecmwf_ifs', 0)
        d = hourly_dataset(fixture(hours=3), 'ecmwf_ifs', 0); d['frames'].pop(1)
        with self.assertRaises(ValueError):
            validate(d)
        cfg = copy.deepcopy(CONFIG); cfg['grid_spacing'] = .25
        with self.assertRaises(ValueError):
            grid(cfg)

    def test_private_snapshot_integrity_and_full_encoded_168h_size(self):
        files, datasets = {}, []
        for model in CONFIG['models']:
            d = hourly_dataset(fixture(), model, 0)
            raw = json.dumps(d, separators=(',', ':')).encode(); name = 'forecast/'+model+'.json'
            sha = hashlib.sha256(raw).hexdigest(); files[name] = dict(data=base64.b64encode(raw).decode(), sha256=sha)
            datasets.append(dict(id=model, file=name, sha256=sha))
        for name, value in [('manifest.json', dict(scope='lab', schema_version=1, datasets=datasets)), ('health.json', {})]:
            files[name] = dict(data=base64.b64encode(json.dumps(value).encode()).decode())
        self.assertLess(len(json.dumps(dict(files=files)).encode()), 8*1024*1024)
        self.assertEqual(len(validate_snapshot(files)), 6)
        files['forecast/ecmwf_ifs.json']['sha256'] = '0'*64
        with self.assertRaises(ValueError):
            validate_snapshot(files)

    def test_budget_counts_locations_variables_models_and_horizon_not_http_batches(self):
        base = 'https://api.open-meteo.com/v1/forecast?latitude=7,8&models=ecmwf_ifs,gfs_global&hourly=precipitation,wind_speed_10m&forecast_days=7'
        self.assertEqual(weighted_calls(base), 4)
        self.assertEqual(weighted_calls(base.replace('forecast_days=7', 'forecast_days=28')), 8)
        self.assertEqual(weighted_calls('https://api.open-meteo.com/v1/forecast?latitude=7&hourly='+','.join('v'+str(i) for i in range(15))), 2)
        with self.assertRaises(BudgetDeferred):
            reserve(base, config={'unconfigured': 'yes'})

    def test_sea_elevation_has_one_entry_per_coordinate_and_every_attempt_is_reserved(self):
        calls = []
        def fetch(url):
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
            lat = q['latitude'][0].split(','); lon = q['longitude'][0].split(',')
            self.assertEqual(len(q['elevation'][0].split(',')), len(lat))
            self.assertTrue(all(x == 'nan' for x in q['elevation'][0].split(',')))
            all_rows = fixture(hours=3)
            first = len(calls)*CONFIG['batch_size']; calls.append(url)
            rows = all_rows[first:first+len(lat)]
            self.assertEqual([float(x) for x in lat], [r['latitude'] for r in rows])
            return rows
        with patch('scripts.sync_lab_forecast.reserve') as reserved:
            d = fetch_model('ecmwf_ifs', fetch=fetch, sleeper=lambda _: None)
        self.assertEqual(len(calls), 8); self.assertEqual(reserved.call_count, 8)
        self.assertEqual(len(d['frames']), 3)

    def test_failed_refresh_retains_complete_last_known_good_and_labels_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); path = root/'forecast/ecmwf_ifs.json'; path.parent.mkdir()
            old = hourly_dataset(fixture(hours=3), 'ecmwf_ifs', 1); path.write_text(json.dumps(old))
            with patch('scripts.sync_lab_forecast.fetch_model', side_effect=BudgetDeferred('cap')):
                entries = sync(root)
            self.assertEqual(json.loads(path.read_text()), old)
            self.assertEqual(entries[0]['status'], 'stale')
            self.assertEqual(len(entries), 1)
