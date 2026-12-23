import copy,json,tempfile,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from scripts import sync_air4thai_hourly as a

class HourlyAirTests(unittest.TestCase):
    def setUp(self):
        f=json.loads((Path(__file__).parent/'fixtures/air4thai-hourly-source.json').read_text(encoding='utf-8'))
        self.raw=f['payload'];self.stations={'stations':[{'stationID':i} for i in f['station_ids']]};self.now=datetime.fromisoformat(f['captured_at_utc'])

    def test_actual_hourly_values_and_thai_timestamps_are_preserved_separately_from_24h(self):
        d=a.validate(a.normalize(self.raw,self.stations,self.now));self.assertEqual(d['averaging_hours'],1);self.assertEqual(d['query_type'],'hr')
        source={(s['stationID'],datetime.strptime(r['DATETIMEDATA'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=a.THAI).astimezone(timezone.utc).isoformat().replace('+00:00','Z')):r['PM25'] for s in self.raw['stations'] for r in s['data']}
        for f in d['frames']:
            for i,v in f['cells']:self.assertEqual(v,float(source[i,f['valid_time_utc']]))

    def test_request_explicitly_selects_hourly_pm25_and_known_stations(self):
        url=a.source_url(self.stations,self.now);self.assertIn('type=hr',url);self.assertIn('param=PM25',url);self.assertIn('stationID=',url)

    def test_full_24h_window_includes_delayed_stations_but_excludes_older_and_future(self):
        raw=copy.deepcopy(self.raw);at=self.now.replace(minute=0,second=0,microsecond=0)
        for s in raw['stations']:
            s['data']=[dict(DATETIMEDATA=(at-timedelta(hours=h)).astimezone(a.THAI).strftime('%Y-%m-%d %H:%M:%S'),PM25=h) for h in range(-1,27)]
        d=a.validate(a.normalize(raw,self.stations,self.now));self.assertGreater(len(d['frames']),4)
        for f in d['frames']:
            age=self.now-datetime.fromisoformat(f['valid_time_utc'].replace('Z','+00:00'))
            self.assertGreaterEqual(age,timedelta());self.assertLessEqual(age,timedelta(hours=24))

    def test_missing_negative_future_malformed_and_duplicate_observations_are_not_fabricated(self):
        raw=copy.deepcopy(self.raw)
        for s in raw['stations']:
            at=self.now.astimezone(a.THAI).replace(minute=0,second=0,microsecond=0)
            s['data']=[{'DATETIMEDATA':(at-timedelta(hours=1)).strftime('%Y-%m-%d %H:%M:%S'),'PM25':0},{'DATETIMEDATA':at.strftime('%Y-%m-%d %H:%M:%S'),'PM25':'-'},{'DATETIMEDATA':(at+timedelta(hours=1)).strftime('%Y-%m-%d %H:%M:%S'),'PM25':99},{'DATETIMEDATA':'invalid','PM25':5}]
        d=a.normalize(raw,self.stations,self.now);self.assertEqual(len(d['frames']),1);self.assertTrue(all(v==0 for i,v in d['frames'][0]['cells']))
        raw['stations'][0]['data'].append(raw['stations'][0]['data'][0])
        with self.assertRaises(ValueError):a.normalize(raw,self.stations,self.now)

    def test_failure_retains_dated_1h_data_and_never_substitutes_24h(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'hourly.json';d=a.sync(self.stations,lambda url:self.raw,p,self.now)
            failed=a.sync(self.stations,lambda url:(_ for _ in ()).throw(OSError('offline')),p,self.now+timedelta(hours=1))
            self.assertEqual(failed['frames'],d['frames']);self.assertEqual(failed['retrieved_at_utc'],d['retrieved_at_utc']);self.assertTrue(failed['warning'])
            bad=copy.deepcopy(d);bad['averaging_hours']=24
            with self.assertRaises(ValueError):a.validate(bad)

    def test_initial_failure_without_a_real_hourly_fallback_does_not_publish(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'hourly.json'
            with self.assertRaises(OSError):a.sync(self.stations,lambda url:(_ for _ in ()).throw(OSError('offline')),p,self.now)
            self.assertFalse(p.exists())

if __name__=='__main__':unittest.main()
