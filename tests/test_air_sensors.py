import unittest
from datetime import datetime,timezone
from scripts.sync_air_sensors import normalize

class Sensors(unittest.TestCase):
    def test_no_duplicate_stale_offline_or_invalid_coordinates(self):
        now=datetime(2026,12,22,8,tzinfo=timezone.utc)
        def row(**kw):
            return dict(id='pm25_eng',lat=7,long=100,lng=100,name='PSU',online=True,pm25=0,time='2026-12-22T08:00:00Z',**kw)
        good=row()
        old={**good,'time':'2026-12-21T08:00:00Z'}
        bad={**good,'lat':0,'lng':0}
        result=normalize([('Geoint sensor','a',good),('Geoint sensor','a',good),('Geoint sensor','old',old),('Geoint sensor','bad',bad),('Geoint sensor','offline',{**good,'online':False})],now)
        self.assertEqual(len(result['stations']),1)
        self.assertEqual(result['stations'][0]['pm25'],0)
        self.assertIn('ไม่ระบุ',result['stations'][0]['period'])

    def test_original_hourly_sensor_is_preferred_over_republished_copy(self):
        now=datetime(2026,12,22,8,tzinfo=timezone.utc)
        original=dict(coordinate=[7,100],device_id='pm25_eng',name='PSU',data={'pm_2_5_hourly_avg':8},device_status={'status':True,'last_update':now.isoformat()})
        copy=dict(lat=7,lng=100,name='PSU',online=True,pm25=8,time=now.isoformat())
        result=normalize([('PSU AirThai','object-id',original),('Geoint sensor','pm25_eng',copy)],now)
        self.assertEqual(len(result['stations']),1)
        self.assertEqual(result['stations'][0]['source'],'PSU AirThai')
