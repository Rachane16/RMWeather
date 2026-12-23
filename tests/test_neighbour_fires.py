import copy,json,unittest
from pathlib import Path
from datetime import datetime,timezone
from scripts.fire_countries import country
from scripts.sync_air_quality import normalize_day,collect_neighbours

class NeighbourFireTests(unittest.TestCase):
    def test_actual_country_boundaries_include_only_requested_land(self):
        for code,xy in {'LA':(102.63,17.97),'KH':(104.92,11.56),'MM':(96.16,16.84),'MY':(101.69,3.14),'ID':(106.84,-6.21)}.items():
            self.assertEqual(country(*xy),code)
        for xy in [(100.5,13.75),(105.85,21.03),(103.82,1.35),(90.4,23.8),(147.18,-9.47),(110,10)]:self.assertIsNone(country(*xy))

    def test_neighbour_country_classification_preserves_thai_totals_and_excludes_other_countries(self):
        raw=json.loads((Path(__file__).parent/'fixtures/et-fire-upstream.json').read_text(encoding='utf8'))['fire'];original=copy.deepcopy(raw['features'][0]);raw['features']=[original]
        for i,xy in enumerate([(102.63,17.97),(104.92,11.56),(96.16,16.84),(101.69,3.14),(106.84,-6.21),(105.85,21.03)]):
            f=copy.deepcopy(original);f['geometry']['coordinates']=list(xy);f['properties'].update(id=f'{i+10:024x}',inside_thailand=False);raw['features'].append(f)
        d=normalize_day(raw,'2026-12-19',datetime(2026,12,20,tzinfo=timezone.utc))
        self.assertEqual(d['national_count'],1);self.assertEqual(d['features'],[original]);self.assertEqual({f['properties']['country_code'] for f in d['neighbour_features']},{'LA','KH','MM','MY','ID'})

    def test_direct_csv_keeps_northern_myanmar_deduplicates_and_excludes_other_countries_future_times(self):
        text='latitude,longitude,acq_date,acq_time,satellite,instrument,frp,confidence\n27.33,97.4,2026-12-24,0100,Terra,MODIS,4,h\n27.33,97.4,2026-12-24,0100,Terra,MODIS,4,h\n21.03,105.85,2026-12-24,0100,Terra,MODIS,8,h\n27.33,97.4,2026-12-24,2300,Terra,MODIS,9,h\n'
        def fetch(path):
            if path=='neighbours/modis.csv':return text
            raise OSError('one public satellite temporarily unavailable')
        days,sources=collect_neighbours(fetch,now=datetime(2026,12,24,2,tzinfo=timezone.utc))
        features=[f for d in days for f in d['features']];self.assertEqual(len(features),1);self.assertEqual(features[0]['properties']['country_code'],'MM');self.assertEqual(features[0]['geometry']['coordinates'],[97.4,27.33]);self.assertEqual(len(sources),3)
        again,_=collect_neighbours(fetch,{features[0]['properties']['id']},now=datetime(2026,12,24,2,tzinfo=timezone.utc));self.assertFalse(any(d['features'] for d in again))

if __name__=='__main__':unittest.main()
