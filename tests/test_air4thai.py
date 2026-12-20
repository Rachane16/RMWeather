import copy
from datetime import datetime, timezone
import json
import io
from pathlib import Path
import ssl
import tempfile
import unittest
from unittest.mock import patch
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

    def test_other_pollutants_and_overall_aqi_preserve_source_fields_and_missing_values(self):
        raw=copy.deepcopy(self.raw)
        extra={'PM10':{'value':'0','aqi':'0','color_id':'1'},'O3':{'value':'-1','aqi':'-1'},'CO':{'value':'0.40','aqi':'2'},'NO2':{'value':'8'},'SO2':{'value':'2'},'AQI':{'aqi':'27','param':'PM10','color_id':'2'}}
        raw['stations'][0]['AQILast'].update(extra)
        row=air.normalize(raw,self.now)['stations'][0]
        for key,value in extra.items():self.assertEqual(row['AQILast'][key],value)
        self.assertEqual(row['pm25'],10.7)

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

    def test_supplementary_chain_keeps_hostname_and_full_trusted_root_verification(self):
        context = air.tls_context()
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertFalse(context.verify_flags & getattr(ssl, 'VERIFY_X509_PARTIAL_CHAIN', 0))

    def test_official_feed_read_uses_the_verifying_context_and_preserves_json(self):
        raw = json.dumps(self.raw).encode()
        with patch.object(air.urllib.request, 'urlopen', return_value=io.BytesIO(raw)) as request:
            self.assertEqual(air.read(), self.raw)
        context = request.call_args.kwargs['context']
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
