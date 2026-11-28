import copy
import datetime as dt
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from lab_v2.policy import CONFIG, ROOT, CACHE, Disabled, load, require_enabled, private_output
from lab_v2.sources import Fetcher, plan, ecmwf_ranges, download
from lab_v2.grib import normalise_field, dataset, messages
from lab_v2.poc import execute, NoRedirect
from lab_v2.local_poc import LocalBudget
from scripts.package_public import package


def enabled(model='gfs_global'):
    c = load()
    c['flags']['LAB_V2_ENABLED'] = True
    c['flags']['NOAA_GFS_GRIB2_ENABLED' if model == 'gfs_global' else 'ECMWF_GRIB2_ENABLED'] = True
    c['models'][model]['licence_reviewed'] = True
    return c


def metadata(kind='tp', step=.25):
    return dict(edition=2, shortName=kind, typeOfLevel='surface' if kind == 'tp' else 'heightAboveGround',
                level=0 if kind == 'tp' else 10, gridType='regular_ll', stepUnits=1,
                dataDate=20261128, dataTime=0, validityDate=20261128, validityTime=300,
                startStep=0 if kind == 'tp' else 3, endStep=3, stepType='accum' if kind == 'tp' else 'instant',
                units='kg m**-2' if kind == 'tp' else 'm s**-1', uvRelativeToGrid=0,
                iDirectionIncrementInDegrees=step, jDirectionIncrementInDegrees=step, missingValue=9999)


class Response(io.BytesIO):
    status = 200
    headers = {}
    def __init__(self, body, url, status=200, headers=None):
        super().__init__(body)
        self.url, self.status, self.headers = url, status, headers or {}
    def geturl(self):
        return self.url


class LabV2Tests(unittest.TestCase):
    def test_207_existing_production_files_are_byte_identical(self):
        baseline = json.loads((ROOT/'lab_v2/production-baseline.json').read_text())
        self.assertGreaterEqual(len(baseline['protected_files']), 207)
        for name, blob in baseline['protected_files'].items():
            path = ROOT/name
            # Git blob hashing normalises working-tree line endings consistently.
            actual = subprocess.check_output(['git', 'hash-object', '--path='+name, str(path)], cwd=ROOT, text=True).strip()
            self.assertEqual(actual, blob, name)
        self.assertIs(type(baseline['remote_verified_this_audit']),bool)

    def test_flags_bounds_and_zero_api_budget_are_explicit(self):
        c = load()
        self.assertFalse(any(c['flags'].values()))
        self.assertEqual(c['public_bounds'], dict(west=82,east=124,south=-6,north=30))
        self.assertEqual(c['limits']['open_meteo_calls'], 0)
        self.assertEqual(c['cost_policy']['additional_cost_limit_thb'],0)
        self.assertFalse(c['cost_policy']['cloud_execution_enabled'])
        for model in c['models']:
            with self.assertRaises(Disabled): require_enabled(c, model)

    def test_master_off_never_requests_network_or_decodes(self):
        def forbidden(*args): raise AssertionError('Attempted work while disabled')
        with self.assertRaises(Disabled):
            execute(load(), 'gfs_global', '2026112800', CACHE, grant=forbidden, decoder=forbidden)

    def test_local_budget_is_durable_and_ecmwf_exception_is_exactly_one_run(self):
        CACHE.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            c=enabled('ecmwf_ifs');b=LocalBudget(tmp)
            first=b.reserve('ecmwf_ifs',c);b.reserve('ecmwf_ifs',c)
            with self.assertRaises(Disabled):LocalBudget(tmp).reserve('ecmwf_ifs',c)
            with patch('lab_v2.local_poc.bangkok_today',return_value='2099-01-01'):
                with self.assertRaises(Disabled):b.reserve('ecmwf_ifs',c,one_off_ecmwf=True)
            with patch('lab_v2.local_poc.bangkok_today',return_value='2026-11-29'):
                grant=LocalBudget(tmp).reserve('ecmwf_ifs',c,one_off_ecmwf=True)
            with self.assertRaises(Disabled):b.reserve('ecmwf_ifs',c,one_off_ecmwf=True)
            for _ in range(4):b.charge(grant,100,c)
            with self.assertRaises(Disabled):b.charge(grant,100,c)
            b.finish(grant,True);state=json.loads(b.path.read_text())
            self.assertTrue(all(not v['active'] and v['restored_daily_limit']==2 for v in state['one_off_ecmwf'].values()))
            self.assertEqual(load()['limits']['runs_per_day'],2)

    def test_zero_cost_policy_stops_unverified_cloud_before_secrets_or_network(self):
        with self.assertRaises(Disabled):require_enabled(enabled(),'gfs_global','workflow_dispatch')
        with tempfile.TemporaryDirectory() as tmp:
            c=load();c['cost_policy']['paid_services_allowed']=True;p=Path(tmp)/'c.json';p.write_text(json.dumps(c))
            with self.assertRaises(ValueError):load(p)

    def test_schedule_public_weather_next_and_unreviewed_source_fail_closed(self):
        c = enabled()
        for key in ('PUBLIC_INTEGRATION_ENABLED','LAB_SCHEDULE_ENABLED','WEATHERNEXT3_ENABLED'):
            invalid = copy.deepcopy(c); invalid['flags'][key] = True
            with tempfile.TemporaryDirectory() as tmp:
                p = Path(tmp)/'config.json';p.write_text(json.dumps(invalid))
                with self.assertRaises(ValueError): load(p)
        with self.assertRaises(Disabled): require_enabled(c, 'gfs_global', 'schedule')
        with self.assertRaises(Disabled): require_enabled(c, 'weathernext3')
        c['models']['gfs_global']['licence_reviewed'] = False
        with self.assertRaises(Disabled): require_enabled(c, 'gfs_global')

    def test_config_cannot_expand_sample_or_resource_budget(self):
        for mutate in [lambda c:c['sample_bounds'].update(east=125), lambda c:c['limits'].update(open_meteo_calls=1), lambda c:c['limits'].update(requests_per_run=5)]:
            c=load();mutate(c)
            with tempfile.TemporaryDirectory() as tmp:
                p=Path(tmp)/'c.json';p.write_text(json.dumps(c))
                with self.assertRaises(ValueError): load(p)
        for path in (ROOT/'data/live/v2.json', ROOT/'assets/private', CACHE/'../../live'):
            with self.assertRaises(ValueError): private_output(path)

    def test_explicit_runs_native_resolution_and_no_silent_fallback(self):
        c=load();e=plan(c,'ecmwf_ifs','2026112800');g=plan(c,'gfs_global','2026112806')
        self.assertIn('/0p1/',e['grib_url']);self.assertNotIn('0p25',e['grib_url'])
        self.assertIn('0p25.f003',g['grib_url']);self.assertIn('leftlon=100',g['grib_url'])
        self.assertEqual(e['status'],'requested-product-unverified')
        for run in ('latest','2026112801','2026132800','2026112800;echo'):
            with self.assertRaises(ValueError): plan(c,'gfs_global',run)

    def test_ecmwf_index_requires_all_three_unique_fields(self):
        rows=[dict(param=p,step='3',type='fc',levtype='sfc',_offset=i*100,_length=100) for i,p in enumerate(['tp','10u','10v'])]
        enc=lambda rows:'\n'.join(json.dumps(r) for r in rows).encode()
        self.assertEqual(ecmwf_ranges(enc(rows))['10u'],(100,199))
        for bad in (rows[:-1],rows+[rows[0]],[{**r,'step':'6'} for r in rows]):
            with self.assertRaises(ValueError): ecmwf_ranges(enc(bad))
        class IndexOnly:
            bytes=0
            def get(self,url,**kw):
                if not url.endswith('.index'):raise AssertionError('Oversized global field was requested')
                self.bytes=len(enc(rows));return enc(rows)
        c=load();c['limits']['download_bytes_per_run']=200
        with self.assertRaises(RuntimeError):download(c,'ecmwf_ifs','2026112800',IndexOnly())

    def test_fetcher_caps_requests_bytes_ranges_and_disables_redirects(self):
        url='https://nomads.ncep.noaa.gov/data';limits={**load()['limits'],'requests_per_run':1,'download_bytes_per_run':10}
        fetch=Fetcher(limits,lambda req,**kw:Response(b'123',req.full_url))
        self.assertEqual(fetch.get(url),b'123')
        with self.assertRaises(RuntimeError):fetch.get(url)
        fetch=Fetcher(limits,lambda req,**kw:Response(b'1'*11,req.full_url))
        with self.assertRaises(RuntimeError):fetch.get(url)
        fetch=Fetcher(limits,lambda req,**kw:Response(b'123',req.full_url))
        with self.assertRaises(RuntimeError):fetch.get(url,(0,2))
        with self.assertRaises(ValueError):fetch.get('https://other.test/data')
        with self.assertRaises(RuntimeError):NoRedirect().redirect_request(None,None,None,None,None,None)

    def test_emergency_server_gate_prevents_next_provider_request(self):
        def disabled():raise Disabled('server disabled')
        fetch=Fetcher(load()['limits'],lambda *a,**k:self.fail('Network was reached'),before_request=disabled)
        with self.assertRaises(Disabled):fetch.get('https://nomads.ncep.noaa.gov/data')
        self.assertEqual(fetch.requests,0)

    def test_html_or_incomplete_grib_never_becomes_forecast(self):
        class Bad:
            def get(self,*a,**k):return b'<html>unavailable</html>'
        with self.assertRaises(ValueError):download(load(),'gfs_global','2026112800',Bad())
        raw=b'GRIB000\x02'+(21).to_bytes(8,'big')+b'x7777'
        self.assertEqual(list(messages(raw+raw)),[raw])
        for invalid in (raw[:-1],raw+b'bad',b'<html>'):
            with self.assertRaises(ValueError):list(messages(invalid))

    def test_native_grib_metadata_units_grid_orientation_and_missing_values(self):
        c=load();meta=metadata();args=([7,7,7.25,7.25],[100,100.25,100,100.25],[1,0,9999,3])
        kind,g,v=normalise_field(meta,*args,c,'gfs_global','2026112800')
        self.assertEqual(kind,'rain_mm');self.assertEqual(v,[None,3,1,0]);self.assertEqual(g['north'],7.25)
        for patch in ({'stepType':'avg'},{'startStep':1},{'units':'dBZ'},{'uvRelativeToGrid':1},{'dataTime':600},{'iDirectionIncrementInDegrees':.5},{'endStep':6}):
            with self.assertRaises(ValueError):normalise_field({**meta,**patch},*args,c,'gfs_global','2026112800')
        m={**metadata(step=.1),'units':'m'}
        self.assertEqual(normalise_field(m,[7],[100],[.001],c,'ecmwf_ifs','2026112800')[2],[1])
        with self.assertRaises(ValueError):normalise_field(metadata(),[7],[100],[1],c,'ecmwf_ifs','2026112800')

    def test_rain_wind_intervals_and_probability_are_not_fabricated(self):
        c=load();fields=[normalise_field(metadata(k),[7],[100],[n],c,'gfs_global','2026112800') for k,n in [('tp',3),('10u',-2),('10v',4)]]
        value=dataset(fields,c,'gfs_global','2026112800',1795825000)
        self.assertEqual(value['frames'][0]['rain_mm'],[3]);self.assertEqual(value['frames'][0]['u'],[-2])
        self.assertEqual(value['frames'][0]['time']-value['frames'][0]['start'],10800)
        self.assertIsNone(value['probability']);self.assertEqual(value['units']['rain_mm'],'mm/3h')
        with self.assertRaises(ValueError):dataset(fields[:-1],c,'gfs_global','2026112800',1)

    def test_budget_exhaustion_gateway_failure_or_decode_failure_preserves_last_good(self):
        CACHE.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            target=Path(tmp);old=target/'gfs_global.json';old.write_text('{"last_good":true}')
            def denied(*a):raise Disabled('private budget exhausted or gateway unavailable')
            with self.assertRaises(Disabled):execute(enabled(),'gfs_global','2026112800',target,grant=denied,decoder=lambda *a:None)
            self.assertEqual(json.loads(old.read_text()),{'last_good':True})
            class Tiny:
                requests=1;bytes=20
                def get(self,*a,**kw):return b'GRIB000\x02'+b'0'*8+b'7777'
            def bad_decode(*a):raise ValueError('corrupt GRIB')
            with self.assertRaises(ValueError):execute(enabled(),'gfs_global','2026112800',target,grant=lambda *a:{'reservation':'test'},fetcher=Tiny(),decoder=bad_decode)
            self.assertEqual(json.loads(old.read_text()),{'last_good':True});self.assertFalse(list(target.glob('*.part')))

    def test_workflows_are_manual_private_and_do_not_depend_on_public_secrets(self):
        for name in ('ecmwf','noaa'):
            content=(ROOT/f'.github/workflows/lab-v2-{name}-poc.yml').read_text()
            self.assertIn('workflow_dispatch:',content);self.assertIn('environment: rmweather-lab-v2',content)
            self.assertIn('github.event.repository.private == false',content)
            self.assertIn('runs-on: ubuntu-latest',content)
            for forbidden in ('schedule:', 'pages: write', 'id-token:', 'contents: write', 'uses: actions/upload-artifact', 'secrets.DEVELOPMENT_UPLOAD_TOKEN','secrets.LAB_UPLOAD_TOKEN','publish-apk'):
                self.assertNotIn(forbidden,content)
            self.assertIn('secrets.LAB_V2_UPLOAD_TOKEN',content)
        for name in ('index.html','assets/app.js','service-worker.js'):
            self.assertNotIn('lab_v2/',(ROOT/name).read_text(encoding='utf-8'))

    def test_actual_public_packager_excludes_v2_code_and_private_json_and_grib(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);(root/'assets').mkdir();(root/'lab_v2').mkdir()
            (root/'lab_v2'/'config.json').write_text('{"private":true}')
            for name in ('index.html','legacy.html'):(root/name).write_text('public')
            for name in ('lab-cache/v2/gfs_global.json','lab-cache/v2/ecmwf_ifs.grib2.part','live/wind.json'):
                p=root/'data'/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('fixture')
            out=root/'output';package(root,out)
            self.assertTrue((out/'data/live/wind.json').exists())
            self.assertFalse((out/'lab_v2').exists());self.assertFalse((out/'data/lab-cache').exists())


if __name__=='__main__':unittest.main()
