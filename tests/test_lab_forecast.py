import base64
import copy
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import re
import unittest
from unittest.mock import patch
import urllib.parse
from scripts.sync_lab_forecast import grid,coordinates,hourly_dataset,validate,fetch_model,query_url,ensure_full_run_budget,CONFIG,sync
from scripts.lab_fixture import fixture,files
from scripts.lab_storage import validate as snapshot,transfer
from scripts.api_budget import weighted_calls,BudgetDeferred

def rows():
    return [{'latitude':lat,'longitude':lon,'hourly_units':{'precipitation':'mm','precipitation_probability':'%'},'hourly':{'time':[(i+1)*3600 for i in range(72)],'precipitation':[2]*72,'precipitation_probability':[50]*72}} for lat,lon in coordinates()]

class LabForecastTests(unittest.TestCase):
    def test_rectangular_grid_includes_all_four_boundaries_and_actual_spacing(self):
        g=grid();self.assertEqual((g['nx'],g['ny']),(22,20));self.assertEqual(len(coordinates()),440)
        self.assertEqual((g['longitude'][0],g['longitude'][-1]),(97.5,103))
        self.assertEqual((g['latitude'][0],g['latitude'][-1]),(10.5,5.5))
        self.assertNotEqual(g['dx'],g['dy']);self.assertAlmostEqual(g['dx'],.2619047619)
        cfg=copy.deepcopy(CONFIG);cfg['grid_columns']=23
        with self.assertRaises(ValueError):grid(cfg)

    def test_72_real_hourly_intervals_unknown_model_run_and_separate_probability_source(self):
        d=hourly_dataset(rows(),'ecmwf_ifs',0,window_start=0)
        self.assertEqual(len(d['frames']),72);self.assertEqual(d['forecast_window_end'],72*3600)
        self.assertEqual(d['frames'][0]['start'],0);self.assertIsNone(d['model_run_at'])
        self.assertEqual(d['frames'][0]['rain'][0],2);self.assertNotIn('u',d['frames'][0])
        self.assertEqual(d['probability_definition']['source_resolution_degrees'],.25)

    def test_missing_probability_and_zero_rain_preserved_without_invention(self):
        r=rows();r[0]['hourly']['precipitation'][0]=0;r[1]['hourly']['precipitation'][0]=None
        r[0]['hourly'].pop('precipitation_probability');r[2]['hourly']['precipitation_probability'][0]=101
        d=hourly_dataset(r,'ecmwf_ifs',0)
        self.assertEqual(d['frames'][0]['rain'][0],0);self.assertIsNone(d['frames'][0]['rain'][1])
        self.assertIsNone(d['frames'][0]['probability'][0]);self.assertIsNone(d['frames'][0]['probability'][2])

    def test_incomplete_misaligned_duplicate_units_location_or_run_fail_closed(self):
        for change in [lambda r:r.pop(),lambda r:r[0]['hourly']['time'].pop(),lambda r:r[1]['hourly']['time'].__setitem__(1,3600),lambda r:r[0]['hourly_units'].update(precipitation='dBZ'),lambda r:r[0].update(longitude=110),lambda r:(r[0].update(model_run_at=1),r[1].update(model_run_at=2))]:
            r=rows();change(r)
            with self.assertRaises(ValueError):hourly_dataset(r,'ecmwf_ifs',0)

    def test_single_endpoint_query_locks_72_hours_sea_cells_and_counts_weighted_locations(self):
        url=query_url(coordinates(),0);q=urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        self.assertEqual(weighted_calls(url),440);self.assertEqual(q['hourly'],['precipitation,precipitation_probability'])
        self.assertEqual(q['models'],['ecmwf_ifs']);self.assertEqual(len(q['elevation'][0].split(',')),440)
        self.assertEqual(q['cell_selection'],['nearest']);self.assertEqual(q['start_hour'],['1970-01-01T01:00']);self.assertEqual(q['end_hour'],['1970-01-04T00:00'])

    def test_network_and_upload_remain_disabled_even_with_force(self):
        switches={k:False for k in ('downloads_enabled','cloud_transfers_enabled','gateway_schema_verified','budget_priority_guard_verified','account_free_tier_verified')}
        with patch.dict(CONFIG,switches), patch('scripts.sync_lab_forecast.usage',side_effect=AssertionError('network')):
            with self.assertRaises(BudgetDeferred):fetch_model()
            with self.assertRaises(BudgetDeferred):sync(force=True)
            with self.assertRaises(ValueError):transfer()

    def test_complete_run_budget_protects_public_future_month_and_skips_31_day_overrun(self):
        s={'day':'2026-11-01','month_calls':0,'prior_days_reserved':0,'public':0,'lab':0}
        self.assertEqual(ensure_full_run_budget(s),7584*30)
        s.update(day='2026-12-24',month_calls=7584*23+440*45)
        with self.assertRaises(BudgetDeferred):ensure_full_run_budget(s)
        s.update(day='2026-11-01',month_calls=0,lab=500)
        with self.assertRaises(BudgetDeferred):ensure_full_run_budget(s)

    def test_half_day_slots_avoid_duplicate_downloads_and_completion_jitter(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(CONFIG,downloads_enabled=True):
            root=Path(tmp);path=root/'forecast/ecmwf_ifs.json';path.parent.mkdir()
            original=json.dumps(fixture(3600));path.write_text(original)
            with patch('scripts.sync_lab_forecast.time.time',return_value=43100), patch('scripts.sync_lab_forecast.fetch_model',side_effect=BudgetDeferred('cap')) as fetched:
                self.assertEqual(sync(root)[0]['status'],'cached');fetched.assert_not_called()
            with patch('scripts.sync_lab_forecast.time.time',return_value=43500), patch('scripts.sync_lab_forecast.fetch_model',side_effect=BudgetDeferred('cap')) as fetched:
                self.assertEqual(sync(root)[0]['status'],'stale');fetched.assert_called_once()
                self.assertEqual(path.read_text(),original)

    def test_schedule_kill_switch_stops_source_before_any_network(self):
        with patch.dict(CONFIG,downloads_enabled=True,scheduled_updates_enabled=False), patch.dict(os.environ,LAB_SCHEDULED_RUN='true'), patch('scripts.sync_lab_forecast.fetch_model',side_effect=AssertionError('network')):
            with self.assertRaises(BudgetDeferred):sync()

    def test_snapshot_integrity_and_encoded_size_fit_existing_limit(self):
        payload=files(fixture(0));self.assertEqual(len(snapshot(payload)),4)
        self.assertLess(len(json.dumps({'files':payload}).encode()),8*1024*1024)
        payload['forecast/ecmwf_ifs.json']['sha256']='0'*64
        with self.assertRaises(ValueError):snapshot(payload)
        payload=files(fixture(0));payload['forecast/gfs_global.json']=payload['forecast/ecmwf_ifs.json']
        with self.assertRaises(ValueError):snapshot(payload)

    def test_first_schema3_restore_can_skip_legacy_without_replacing_local_or_remote_data(self):
        old={'scope':'lab','schema_version':2,'model_id':'ecmwf_ifs','grid':{'nx':13,'ny':11,'step':.75}}
        payload={'files':{'forecast/ecmwf_ifs.json':{'data':base64.b64encode(json.dumps(old).encode()).decode()}}}
        raw=json.dumps(payload).encode()
        with tempfile.TemporaryDirectory() as tmp, patch.dict(CONFIG,cloud_transfers_enabled=True):
            root=Path(tmp);sentinel=root/'keep.txt';sentinel.write_text('unchanged')
            with patch('scripts.lab_storage.urllib.request.urlopen',return_value=io.BytesIO(raw)) as opened:
                self.assertFalse(transfer(root,restore=True,config={'LAB_UPLOAD_TOKEN':'test-only'},allow_legacy_migration=True))
                self.assertIsNone(opened.call_args.args[0].data)
                self.assertEqual(list(root.iterdir()),[sentinel]);self.assertEqual(sentinel.read_text(),'unchanged')
            with patch('scripts.lab_storage.urllib.request.urlopen',return_value=io.BytesIO(raw)):
                with self.assertRaises(ValueError):transfer(root,restore=True,config={'LAB_UPLOAD_TOKEN':'test-only'})
            payload['files']['forecast/ecmwf_ifs.json']['data']=base64.b64encode(json.dumps({'schema_version':3,'invalid':True}).encode()).decode()
            with patch('scripts.lab_storage.urllib.request.urlopen',return_value=io.BytesIO(json.dumps(payload).encode())):
                with self.assertRaises(ValueError):transfer(root,restore=True,config={'LAB_UPLOAD_TOKEN':'test-only'},allow_legacy_migration=True)

    def test_public_baseline_except_explicit_lab_files_is_identical(self):
        baseline=json.loads(Path('tests/public-baseline.json').read_text(encoding='utf-8-sig'))
        allowed={'assets/lab.js','assets/lab-data.js','assets/lab-access.js','assets/lab.css','scripts/lab_config.json','scripts/sync_lab_forecast.py','scripts/lab_storage.py','.github/workflows/lab-forecast.yml','tests/test_lab_forecast.py','tests/lab.test.js','tests/lab-access.test.js','docs/rmweather-lab.md'}
        for name,blob in baseline['protected_files'].items():
            if name not in allowed:self.assertEqual(subprocess.check_output(['git','hash-object','--path='+name,name],text=True).strip(),blob,name)
        workflow=Path('.github/workflows/lab-forecast.yml').read_text()
        if CONFIG['scheduled_updates_enabled']:
            self.assertEqual(re.findall(r"cron: '([^']+)'",workflow),['31 8,20 * * *'])
            self.assertIn('LAB_SCHEDULED_RUN',workflow)
        else:self.assertNotIn('cron:',workflow)
        self.assertIn('LAB_SIMPLIFIED_DOWNLOADS_ENABLED',workflow)
        self.assertFalse(Path('lab_v2/poc.py').exists())

if __name__=='__main__':unittest.main()
