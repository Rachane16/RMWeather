import copy
import json
from pathlib import Path
import tempfile
import unittest

from lab_v2.policy import load
from lab_v2.sizing import load_plan,geometry,sample_metrics


class SizingTests(unittest.TestCase):
    def test_final_horizon_cadence_and_budgets_are_separate_and_disabled(self):
        p=load_plan();c=load()
        self.assertEqual(c['target_forecast_hours'],120)
        self.assertEqual(c['limits']['runs_per_day'],2)
        self.assertEqual(p['budget']['runs_per_day_total'],4)
        self.assertNotEqual(p['budget']['namespace'],'local-budget')
        for k in ('enabled','cloud_execution_enabled','scheduled_updates_enabled','public_integration_enabled','weathernext3_enabled'):self.assertFalse(p[k])
        self.assertTrue(p['budget']['resource_framework_approved'])
        self.assertFalse(p['budget']['resource_limits_activated'])
        self.assertFalse(p['budget']['cloud_execution_authorized'])

    def test_native_inclusive_geometry_uses_40_and_120_interval_endpoints(self):
        p=load_plan();e=geometry(p,'ecmwf_ifs');g=geometry(p,'gfs_global')
        self.assertEqual((e['nx'],e['ny'],e['cells'],e['frames']),(421,361,151981,40))
        self.assertEqual((g['nx'],g['ny'],g['cells'],g['frames']),(169,145,24505,120))
        self.assertEqual((e['data_objects_per_run'],g['data_objects_per_run']),(80,30))
        self.assertEqual(e['float32_bytes_per_run'],151981*40*3*4)
        self.assertGreater(e['binary_bytes_per_run'],e['float32_bytes_per_run'])

    def test_measured_compression_does_not_turn_a_3h_sample_into_1h_frames(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'sample.json';d={'grid':{'nx':2,'ny':1},'frames':[{'start':0,'time':10800,'rain_mm':[0,None],'u':[1,2],'v':[3,4]}]};path.write_text(json.dumps(d))
            m=sample_metrics(path)
            self.assertEqual(m['cells'],2);self.assertEqual(m['actual_interval_hours'],3)
            self.assertGreater(m['json_gzip_bytes'],0);self.assertEqual(m['float32_bitmap_bytes'],27)
            self.assertFalse(m['all_rain_values_zero'])
            self.assertEqual(json.loads(path.read_text()),d)

    def test_planning_cannot_enable_execution_or_change_final_cadence(self):
        for mutate in (lambda p:p.update(enabled=True),lambda p:p.update(forecast_hours=168),lambda p:p['models']['gfs_global'].update(step_hours=3),lambda p:p['budget'].update(resource_limits_activated=True),lambda p:p['budget'].update(cloud_execution_authorized=True),lambda p:p['budget'].update(account_wide_headroom_verified=True)):
            p=copy.deepcopy(load_plan());mutate(p)
            with tempfile.TemporaryDirectory() as tmp:
                path=Path(tmp)/'p.json';path.write_text(json.dumps(p))
                with self.assertRaises(ValueError):load_plan(path)


if __name__=='__main__':unittest.main()
