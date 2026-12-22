import unittest
from datetime import datetime,timezone
from scripts.sync_air_sensors import normalize,hourly_records

class Sensors(unittest.TestCase):
    def test_hourly_records_exclude_open_hours_and_preserve_other_measurements(self):
        now=datetime(2026,12,22,13,30,tzinfo=timezone.utc)
        payload={'sensors':{key:{'data':[['2026-12-22T12:00:00Z',value],['2026-12-22T13:00:00Z',999],['2026-12-22T13:17:00Z',888]]} for key,value in [('pm_2_5',8),('pm_10',12),('temperature',27),('humidity',70)]}}
        rows=hourly_records(payload,now)
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['pm25'],8)
        self.assertEqual(rows[0]['temperature'],27)
        self.assertEqual(rows[0]['humidity'],70)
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
        self.assertEqual(result['stations'][0]['source'],'LCS PSU CALLAB')
