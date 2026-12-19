import copy
import datetime as dt
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from scripts import sync_wind_forecast as wind

FIXTURES = Path(__file__).parent/'fixtures'


class WindForecastTests(unittest.TestCase):
    def setUp(self):
        self.plan = json.loads((FIXTURES/'gfs-10m.json').read_text())
        self.raw = (FIXTURES/'gfs-10m.grib2').read_bytes()

    def test_real_noaa_grib_verifies_run_level_and_native_grid(self):
        p = self.plan
        value = wind.decode(self.raw, p['run'], p['first'])
        self.assertEqual(len(value['u']), 2405)
        self.assertEqual(len(value['v']), 2405)
        self.assertEqual(value['axes'][0], [5+i*.25 for i in range(65)])
        self.assertEqual(value['axes'][1], [97+i*.25 for i in range(37)])
        self.assertTrue(any(abs(x) > .1 for x in value['u']))
        for run, lead in [(p['run']+21600, p['first']), (p['run'], p['first']+1)]:
            with self.assertRaisesRegex(ValueError, 'run or valid'):
                wind.decode(self.raw, run, lead)
        with self.assertRaises(ValueError):
            wind.decode(self.raw[:-5], p['run'], p['first'])

    def field(self, run, lead):
        return dict(run=wind.iso(run), lead=lead,
                    axes=[[5+i*.25 for i in range(65)], [97+i*.25 for i in range(37)]],
                    u=[float(lead)]*2405, v=[-3.]*2405,
                    source_url=wind.field_url(run, lead), source_sha256='a'*64,
                    retrieved_at_utc='2026-12-19T13:00:00Z')

    def test_transactional_73_hour_publication_cache_reuse_and_original_times(self):
        p = self.plan
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.object(wind, 'decode', side_effect=lambda raw, run, lead: self.field(run, lead)) as decode:
                data = wind.sync(p, root/'cache', root/'live', fetch=lambda url: b'real-decoder-covered-separately', wait=lambda seconds: None)
                self.assertEqual(decode.call_count, 73)
                again = wind.sync(p, root/'cache', root/'live', fetch=lambda url: self.fail('immutable cached hour re-downloaded'))
                self.assertEqual(decode.call_count, 73)
            self.assertEqual(data, again)
            self.assertEqual(len(data['frames']), 73)
            self.assertEqual(wind.epoch(data['window_end_utc'])-wind.epoch(data['window_start_utc']), 72*3600)
            index = json.loads((root/'live/wind-forecast.json').read_text())
            pack = root/'live'/index['pack'].removeprefix('data/live/')
            self.assertEqual(json.loads(gzip.decompress(pack.read_bytes())), data)
            wind.restore(root/'cache', root/'restored')
            restored = json.loads((root/'restored/wind-forecast.json').read_text())
            self.assertEqual(restored, index)

    def test_failed_hour_never_replaces_complete_published_pointer(self):
        p = self.plan
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'live').mkdir()
            previous = root/'live/wind-forecast.json'
            previous.write_text('previous complete pointer')
            with patch.object(wind, 'decode', side_effect=ValueError('bad GRIB')):
                with self.assertRaises(ValueError):
                    wind.sync(p, root/'cache', root/'live', fetch=lambda url: b'invalid', wait=lambda seconds: None)
            self.assertEqual(previous.read_text(), 'previous complete pointer')

    def test_discovery_demands_full_horizon_not_just_first_available_hour(self):
        p = self.plan
        reference = p['reference']
        calls = []
        def inventory(url, limit):
            calls.append(url)
            if len(calls) == 1:
                return b':UGRD:10 m above ground:79 hour fcst:'
            lead = int(url.split('.f')[-1].split('.')[0])
            return f':UGRD:10 m above ground:{lead} hour fcst:\n:VGRD:10 m above ground:{lead} hour fcst:'.encode()
        with patch.object(wind, 'read_url', side_effect=inventory):
            selected = wind.plan(reference)
        self.assertEqual(selected['run'], p['run']-21600)
        self.assertEqual(selected['last']-selected['first'], 72)
        self.assertEqual(len(calls), 2)
