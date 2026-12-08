import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from scripts.forecast_http import read_forecast_json, curl_get, ForecastTransportError
from scripts import sync_development as sync

URL = 'https://ensemble-api.open-meteo.com/v1/ensemble?latitude=7&longitude=100'


class ForecastTransportTests(unittest.TestCase):
    def test_transient_tls_retry_reserves_each_attempt_before_provider_get(self):
        events = []
        responses = iter([(35, 0, b''), (0, 200, b'{"hourly":{}}')])
        def transport(url):
            events.append('get')
            return next(responses)
        result = read_forecast_json(URL, reserve_call=lambda _: events.append('reserve'),
                                    transport=transport, sleeper=lambda _: None)
        self.assertEqual(events, ['reserve', 'get', 'reserve', 'get'])
        self.assertEqual(result, {'hourly': {}})

    def test_ambiguous_ledger_timeout_never_sends_an_upstream_request(self):
        provider = Mock()
        with self.assertRaisesRegex(ForecastTransportError, 'budget service blocked'):
            read_forecast_json(URL, reserve_call=Mock(side_effect=TimeoutError('TLS timeout')),
                               transport=provider)
        provider.assert_not_called()

    def test_invalid_certificate_is_never_bypassed_or_retried(self):
        reserve, provider, sleep = Mock(), Mock(return_value=(60, 0, b'')), Mock()
        with self.assertRaisesRegex(ForecastTransportError, 'curl=60'):
            read_forecast_json(URL, reserve_call=reserve, transport=provider, sleeper=sleep)
        self.assertEqual(reserve.call_count, 1)
        self.assertEqual(provider.call_count, 1)
        sleep.assert_not_called()

    def test_provider_rate_limit_waits_and_still_consumes_two_reservations(self):
        reserve, sleep = Mock(), Mock()
        provider = Mock(side_effect=[(0, 429, b'{}'), (0, 200, b'[]')])
        self.assertEqual(read_forecast_json(URL, reserve_call=reserve, transport=provider, sleeper=sleep), [])
        self.assertEqual(reserve.call_count, 2)
        sleep.assert_called_once_with(65)

    def test_invalid_model_request_is_reported_without_retries(self):
        provider = Mock(return_value=(0, 400, b'{"reason":"Unsupported variable"}'))
        with self.assertRaisesRegex(ForecastTransportError, 'Unsupported variable'):
            read_forecast_json(URL, reserve_call=Mock(), transport=provider)
        provider.assert_called_once()

    def test_curl_uses_verified_ipv4_https_and_is_time_and_size_bounded(self):
        def run(command, stdout, **kwargs):
            stdout.write(b'{}')
            self.assertIn('--ipv4', command)
            self.assertIn('--proto', command)
            self.assertIn('=https', command)
            self.assertIn('--max-filesize', command)
            self.assertIn('--connect-timeout', command)
            self.assertIn('--max-time', command)
            self.assertFalse({'--insecure', '-k', '--location'} & set(command))
            self.assertEqual(kwargs['timeout'], 40)
            return SimpleNamespace(returncode=0, stderr=b'HTTP_STATUS:200')
        with patch('scripts.forecast_http.subprocess.run', side_effect=run):
            self.assertEqual(curl_get(URL), (0, 200, b'{}'))
        for url in ['http://ensemble-api.open-meteo.com/', 'https://other.test/',
                    'https://token@ensemble-api.open-meteo.com/']:
            with self.assertRaises(ValueError):
                curl_get(url)

    def test_an_unavailable_transport_cannot_return_partial_data(self):
        with patch('scripts.forecast_http.subprocess.run', side_effect=subprocess.TimeoutExpired('curl', 40)):
            with self.assertRaises(ForecastTransportError):
                curl_get(URL)

    def test_past_only_provider_forecast_is_rejected(self):
        row = {'hourly': {'time': [3600, 7200, 10800], 'precipitation': [0, 1, 2],
                          'wind_speed_10m': [1]*3, 'wind_direction_10m': [90]*3}}
        with patch.object(sync, 'model_grid', return_value={'north': 7, 'west': 100, 'step': 1, 'nx': 1, 'ny': 1}), \
             patch.object(sync, 'read_forecast_json', return_value=[row]), patch.object(sync.time, 'sleep'):
            with self.assertRaisesRegex(ValueError, 'no future coverage'):
                sync.fetch_model('google_weathernext3_ensemble_mean')

    def test_targeted_failure_preserves_cached_bytes_and_exits_unsuccessfully(self):
        model = 'google_weathernext3_ensemble_mean'
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/(model+'.json')
            old = json.dumps({'schema_version': 3, 'domain': sync.DOMAIN,
                              'grid': sync.model_grid(model), 'collected_at': 0}).encode()
            path.write_bytes(old)
            with patch.object(sys, 'argv', ['sync', '--model', model, '--output', tmp]), \
                 patch.object(sync, 'fetch_model', side_effect=ForecastTransportError('upstream failed')):
                with self.assertRaises(SystemExit):
                    sync.main()
            self.assertEqual(path.read_bytes(), old)
            self.assertEqual(json.loads((Path(tmp)/'health.json').read_text())['updates'][model], 'unavailable')

    def test_oldest_cache_priority_does_not_depend_on_menu_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            paths = [Path(tmp)/str(n) for n in range(3)]
            for path, stamp in zip(paths, [200, 50, 100]):
                path.write_text(json.dumps({'schema_version': 3, 'collected_at': stamp}))
            self.assertEqual(sorted(paths, key=sync.cache_age_key), [paths[1], paths[2], paths[0]])
