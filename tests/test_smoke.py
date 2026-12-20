import copy
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from scripts import sync_smoke as smoke


class SmokeTests(unittest.TestCase):
    def setUp(self):
        self.fixture=json.loads((Path(__file__).parent/'fixtures/smoke-source.json').read_text(encoding='utf-8'))
        self.calls=[]

    def fetch(self,url):
        self.calls.append(url)
        if url==smoke.BASE+'manifest.json':return json.dumps(self.fixture['manifest']).encode()
        if not url.startswith(smoke.BASE):raise OSError('no prior public snapshot in this fixture')
        path=url.removeprefix(smoke.BASE)
        for frame in self.fixture['manifest']['frames']:
            for key,kind in [('concentration_path','surface'),('trajectory_path','tracks')]:
                if path!=frame[key]:continue
                data=copy.deepcopy(self.fixture[kind])
                # Reuse a controlled public-geometry subset to exercise the transport contract.
                # No fixture outputs are packaged or published as scientific data.
                for feature in data['features']:
                    feature['properties']['valid_time_utc']=frame['valid_time_utc']
                    if kind=='surface':feature['properties']['forecast_hour']=frame['forecast_hour']
                    else:
                        p=feature['properties'];count=sum(smoke.instant(t)<=smoke.instant(frame['valid_time_utc']) for t in p['point_times_utc'])
                        p['point_times_utc']=p['point_times_utc'][:count]
                        p['terminal_time_utc']=p['point_times_utc'][-1]
                        feature['geometry']['coordinates']=feature['geometry']['coordinates'][:count]
                return gzip.compress(json.dumps(data).encode(),mtime=0)
        raise OSError('missing source file')

    def test_public_fixture_quantities_coordinates_and_real_times_validate_without_changes(self):
        before=copy.deepcopy(self.fixture)
        smoke.validate_manifest(self.fixture['manifest'])
        smoke.validate_surface(self.fixture['surface'],self.fixture['manifest']['frames'][5])
        smoke.validate_tracks(self.fixture['tracks'],self.fixture['manifest']['frames'][5])
        self.assertEqual(self.fixture,before)

    def test_manifest_rejects_incomplete_mock_wrong_height_path_or_mass_accounting(self):
        for name in ('mock','height','missing','path','mass'):
            m=copy.deepcopy(self.fixture['manifest'])
            if name=='mock':m['mock']=True
            if name=='height':m['physics']['vertical']['receptor_height_agl_m']=10
            if name=='missing':m['frames'].pop()
            if name=='path':m['frames'][1]['concentration_path']='../outside.gz'
            if name=='mass':m['frames'][1]['mass_balance']['unresolved_kg']=1
            with self.subTest(name=name),self.assertRaises(ValueError):smoke.validate_manifest(m)

    def test_wrong_units_duplicate_bands_and_future_track_points_are_rejected(self):
        frame=self.fixture['manifest']['frames'][5]
        for name in ('unit','height','band','future','coordinate'):
            surface=copy.deepcopy(self.fixture['surface']);tracks=copy.deepcopy(self.fixture['tracks'])
            if name=='unit':surface['features'][0]['properties']['unit']='AQI'
            if name=='height':surface['features'][0]['properties']['receptor_height_agl_m']=10
            if name=='band':surface['features'].append(copy.deepcopy(surface['features'][0]))
            if name=='future':tracks['features'][0]['properties']['point_times_utc'][-1]=self.fixture['manifest']['frames'][6]['valid_time_utc']
            if name=='coordinate':tracks['features'][0]['geometry']['coordinates'][0][0]=float('nan')
            with self.subTest(name=name),self.assertRaises(ValueError):
                smoke.validate_surface(surface,frame);smoke.validate_tracks(tracks,frame)

    def test_complete_run_is_atomic_and_gzip_payloads_remain_identical_to_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache=Path(tmp)/'cache';out=Path(tmp)/'live'
            selection=smoke.plan(self.fetch);record=smoke.sync(selection,cache,out,self.fetch)
            self.assertEqual(len(record['files']),147)
            index=json.loads((out/'smoke.json').read_text());m=json.loads((out/'smoke'/record['manifest_path']).read_text())
            self.assertEqual(index['sha256'],record['files'][record['manifest_path']])
            for frame in m['frames']:
                for key in ('concentration_path','trajectory_path'):
                    source=self.fetch(smoke.BASE+frame['source_'+key]);local=out/Path(frame[key]).relative_to('data/live')
                    self.assertEqual(local.read_bytes(),source)
            self.assertEqual(m['reference_time_utc'],self.fixture['manifest']['reference_time_utc'])
            self.calls.clear();smoke.sync(selection,cache,out,self.fetch)
            self.assertEqual(self.calls,[])
            # Cache hashes are checked, including on an otherwise matching source revision.
            file=next(p for p in record['files'] if '/surface/' in p);(cache/file).write_bytes(b'broken')
            smoke.sync(selection,cache,out,self.fetch)
            self.assertIn(smoke.BASE+self.fixture['manifest']['frames'][0]['concentration_path'],self.calls)
            self.assertTrue(smoke.receipt_valid(record,cache))

    def test_missing_frame_never_publishes_partial_initial_run_and_retains_old_dated_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache=Path(tmp)/'cache';out=Path(tmp)/'live';selection=smoke.plan(self.fetch)
            def broken(url):
                if url.endswith('/f032.geojson.gz'):raise OSError('frame missing')
                return self.fetch(url)
            with self.assertRaises(OSError):smoke.sync(selection,cache,out,broken)
            self.assertFalse((out/'smoke.json').exists())
            record=smoke.sync(selection,cache,out,self.fetch)
            newer=copy.deepcopy(selection);newer['fingerprint']='b'*20;newer['source_sha256']='b'*64
            fallback=smoke.sync(newer,cache,out,broken)
            index=json.loads((out/'smoke.json').read_text())
            self.assertEqual(fallback,record);self.assertEqual(index['warning'],'retained_complete_previous_run')
            self.assertEqual(index['manifest'],'data/live/smoke/'+record['manifest_path'])

    def test_cache_identity_changes_with_the_source_manifest(self):
        first=smoke.plan(self.fetch);self.fixture['manifest']['generated_at_utc']='2026-12-19T23:00:00Z'
        second=smoke.plan(self.fetch)
        self.assertNotEqual(first['cache_key'],second['cache_key'])
        raw=json.dumps(self.fixture['manifest']).encode()
        self.assertEqual(second['source_sha256'],hashlib.sha256(raw).hexdigest())


if __name__=='__main__':unittest.main()
