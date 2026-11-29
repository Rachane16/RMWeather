import unittest

from lab_v2.m0_review import review,trace,peak_rolling_minute,batches
from lab_v2.sizing import load_plan


class M0Tests(unittest.TestCase):
    def test_approval_keeps_m1_and_all_execution_blocked_and_budgets_separate(self):
        r=review()
        self.assertTrue(r['framework_approved']);self.assertFalse(r['framework_runtime_activated'])
        self.assertFalse(r['cloud_execution_enabled']);self.assertEqual(r['network_requests'],0)
        self.assertEqual((r['poc_runs_per_day'],r['operational_target_runs_per_day']),(2,4))
        self.assertEqual(r['m1_admission'],'BLOCKED_NOT_AUTHORIZED_AND_NO_ACCOUNT_BILLING_EVIDENCE')

    def test_fast_streaming_bottlenecks_but_conservative_single_session_can_fit(self):
        s=review()['scenarios']
        for model in ('ecmwf_ifs','gfs_global'):
            self.assertTrue(s[model+'_naive_1s_full']['exceeds_10_per_minute'])
            self.assertTrue(s[model+'_bounded_batch_1s_full']['exceeds_10_per_minute'])
            self.assertFalse(s[model+'_buffered_8s_full']['exceeds_10_per_minute'])
        self.assertTrue(s['two_simultaneous_full_ecmwf_8s']['exceeds_10_per_minute'])
        self.assertTrue(s['12_model_switches_in_first_minute']['exceeds_10_per_minute'])

    def test_rolling_window_detects_bursts_across_fixed_minute_boundary(self):
        self.assertEqual(peak_rolling_minute([59]*10+[60]*10),20)
        self.assertEqual(peak_rolling_minute([0]*10+[60]*10),10)
        self.assertEqual(peak_rolling_minute([]),0)
        with self.assertRaises(ValueError):batches([3],2)

    def test_full_native_domain_bytes_prevent_unbounded_batch_assumptions(self):
        p=load_plan()
        e=trace(p,'ecmwf_ifs',8,4,True);g=trace(p,'gfs_global',8,1,True)
        self.assertEqual(e['requests_per_temporal_group'],2)
        self.assertEqual(g['requests_per_temporal_group'],1)
        self.assertEqual(e['frames'],40);self.assertEqual(g['frames'],120)


if __name__=='__main__':unittest.main()
