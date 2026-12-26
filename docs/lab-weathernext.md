# Google WeatherNext 3 ใน Dev Beta

ขั้นตอนตั้งอัปเดตอัตโนมัติผ่าน Earth Engine API ดูที่ [แหล่งข้อมูล Dev Beta](lab-live-sources.md#weathernext-3-ผ่าน-earth-engine)

เลือก **WeatherNext 3 · ย้อนหลัง** เพื่อดูพยากรณ์ฝนจาก Google Earth Engine รอบ 24 ธันวาคม 2569 เวลา 07:00 น. ไทย มี 12 ช่วงรายชั่วโมง กริดตัวอย่าง 56 × 51 จุด ครอบคลุม 97.5–103°E, 5.5–10.5°N ใช้ค่าเฉลี่ย Ensemble ของ `total_precipitation_1hr_mean` จากชุด WeatherNext 3 Gridded 0.1° หน้าต่างแสดงเวลาของรอบแบบจำลองและช่วงที่พยากรณ์

ที่มา Google LLC, [Google Earth Engine WeatherNext 3 Gridded](https://developers.google.com/weathernext/guides/earth-engine) ข้อมูลย้อนหลังใช้ [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ตาม [เงื่อนไข WeatherNext](https://developers.google.com/weathernext/guides/disclaimers) RMWeather เลือกขอบเขตและ 12 ช่วงเวลา เก็บตัวอย่างที่จุดกริด 0.1° แปลงเมตรเป็นมิลลิเมตร และประมาณระหว่างจุดสำหรับการแสดงผล แฟ้มย้อนหลังที่เผยแพร่คือ `data/archive/weathernext-3-20261224.csv.gz`

## เปิดรอบอื่นด้วย CSV

เปิด [Earth Engine Code Editor](https://code.earthengine.google.com/) ด้วยบัญชีที่ได้รับอนุมัติ ใช้โค้ดด้านล่าง ปรับ `runTime` เป็นรอบ UTC ที่มีข้อมูล แล้วกด Run เลือก **Download CSV** ใน Console เข้า Dev Beta เปิด **นำเข้า WeatherNext 3** แล้วเลือกไฟล์ CSV เบราว์เซอร์เก็บไฟล์ไว้ในหน่วยความจำของเซสชัน และล้างเมื่อออกจากระบบ ใช้ 1–72 ช่วงจากรอบเดียวและขอบเขตเดียวกัน รอบระหว่างรอบหลักของ WeatherNext 3 มีระยะพยากรณ์สั้นกว่า 72 ชั่วโมง

```javascript
var runTime = '2026-12-24T00:00:00Z';
var product = 'weathernext_3_0_0_0p1deg';
var images = ee.ImageCollection('projects/gcp-public-data-weathernext/assets/' + product)
  .filter(ee.Filter.eq('start_time', runTime)).sort('forecast_hour').limit(12);
var grid = ee.FeatureCollection(ee.List.sequence(975, 1030).map(function (x) {
  return ee.List.sequence(55, 105).map(function (y) {
    var lon = ee.Number(x).divide(10);
    var lat = ee.Number(y).divide(10);
    return ee.Feature(ee.Geometry.Point([lon, lat]), {longitude: lon, latitude: lat});
  });
}).flatten());
var rows = ee.FeatureCollection(images.map(function (image) {
  var rain = image.select('total_precipitation_1hr_mean');
  return rain.multiply(1000).rename('precipitation_mm').sampleRegions({
    collection: grid, projection: rain.projection(), tileScale: 2
  }).map(function (row) {
    var format = "yyyy-MM-dd'T'HH:mm:ss'Z'";
    return row.set({
      model_id: product,
      init_time: ee.Date(image.get('start_time')).format(format),
      valid_time: ee.Date(image.get('end_time')).format(format)
    });
  });
})).flatten();
var columns = ['model_id', 'init_time', 'valid_time', 'longitude', 'latitude', 'precipitation_mm'];
print(ui.Label('Download CSV', {}, rows.getDownloadURL({
  format: 'CSV', selectors: columns, filename: 'rmweather-weathernext3'
})));
```

ทางเลือก [BigQuery](https://developers.google.com/weathernext/guides/bigquery) ใช้ตาราง `PROJECT.DATASET.weathernext_3_0_0_0p1deg` ที่ได้รับสิทธิ์ Export ผลลัพธ์เป็น CSV แบบมีหัวตาราง และจำกัดข้อมูลที่สแกนก่อนรัน

```sql
SELECT
  'weathernext_3_0_0_0p1deg' AS model_id,
  FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', t.init_time, 'UTC') AS init_time,
  FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', f.time, 'UTC') AS valid_time,
  ROUND(ST_X(t.geography), 6) AS longitude,
  ROUND(ST_Y(t.geography), 6) AS latitude,
  f.total_precipitation_1hr_mean * 1000 AS precipitation_mm
FROM `PROJECT.DATASET.weathernext_3_0_0_0p1deg` AS t
CROSS JOIN UNNEST(t.forecast) AS f
WHERE t.init_time = TIMESTAMP('2026-12-24 00:00:00+00')
  AND ST_INTERSECTS(t.geography, ST_GEOGFROMTEXT(
    'POLYGON((97.499999 5.499999,103.000001 5.499999,103.000001 10.500001,97.499999 10.500001,97.499999 5.499999))'))
  AND f.hours BETWEEN 1 AND 12
ORDER BY f.time, latitude DESC, longitude;
```

การดึงอัตโนมัติต้องมีบัญชีงานที่ Google อนุมัติและขอบเขตของการประมวลผลที่เจ้าของยืนยัน การล็อกอิน Dev Beta ใช้สำหรับแผนที่ของ RMWeather ส่วนสิทธิ์เข้าถึงต้นทางตรวจโดย Google ตามบัญชีงาน [วิธีให้สิทธิ์ WeatherNext](https://developers.google.com/weathernext/guides/access-forecast)
