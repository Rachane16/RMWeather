# NOAA GFS 10 เมตร ล่วงหน้า 72 ชั่วโมง

ลมมี 73 เฟรมรายชั่วโมง ตั้งแต่ต้นชั่วโมงปัจจุบันถึง +72 ชั่วโมง ใช้ UGRD/VGRD ระดับ `10 m above ground` ของ NOAA GFS native 0.25° ขอบเขตเดิมของ RMWeather 97–106°E / 5–21°N (37 × 65 จุด) เมื่อเปิดเฉพาะชุดข้อมูลลม จะแสดงกล่องเวลาเล็กแบบเดียวกับ RainViewer พร้อมปุ่มก่อนหน้า/เล่น/ถัดไป กดชื่อกล่องเพื่อเปิดแถบเลื่อนแบบกระทัดรัดและปุ่ม **ตอนนี้** รายละเอียดรอบแบบจำลองกดขยายดูได้ เวลาในหน้าจอเป็น Asia/Bangkok ค่าเริ่มต้นที่เปิด RainViewer และลมพร้อมกันจะไม่แสดงกล่องหรือแถบเวลาลม เมื่อเปิดข้อมูลอื่นเพิ่มจะซ่อนแถบลม หยุด playback และคืนลมเป็นชั่วโมงปัจจุบัน

## ต้นแบบและการเชื่อมต่อ

- ดัดแปลงการเลือก cycle, การดึง regional GRIB2 แบบ serialized/paced และการตรวจ run/validTime/level/units/grid จาก `scripts/thailand_wind.py` และ `scripts/smoke_meteorology.py` ของ [kuan-kreng-monitoring-platform](https://github.com/Rachane16/kuan-kreng-monitoring-platform)
- ดัดแปลง data contract และการเลือก valid time จาก `web/wind.js` ของโปรเจกต์เดียวกัน
- ตัวอ่านนี้รับเฉพาะ U10/V10 ไม่มี HPBL, ควัน, จุดความร้อน, PM2.5 หรือข้อมูลรับรองของโปรเจกต์ควนเคร็ง
- คง renderer MapLibre และเส้นลมเดิม แปลงลำดับแถว south-to-north ของ contract เป็น north-to-south ที่ renderer รับ โดยไม่เปลี่ยนค่าหรือทิศทางเวกเตอร์
- ค่าความเร็วจริงเป็น m/s การเร่งภาพอนุภาคไม่เปลี่ยนข้อมูลลมจริง

## การดึงและเผยแพร่

`scripts/sync_wind_forecast.py --prepare` เลือกรอบ GFS ปัจจุบันที่มี U/V ถึงปลายช่วง +72 ชั่วโมงแล้ว ใช้ระยะรอ 4 ชั่วโมงหลัง cycle เช่นเดียวกับต้นแบบ และตรวจสำรองได้อีกสอง cycle ภายในอายุ 24 ชั่วโมง เวลาพยากรณ์ไม่ใช่เวลาโหลดและไม่ใช่อายุแบบจำลอง

`scripts/sync_wind_forecast.py` ตรวจ GRIB2 ทุกชั่วโมงว่ารอบ เวลา parameter ระดับ 10 เมตร หน่วย m/s native grid ทิศทางแถวและองค์ประกอบ U/V ตรงกัน ก่อนเปลี่ยน public pointer ทั้งชุด ห้ามเติมกริดด้วยค่าศูนย์หรือผสมเฟรมจากคนละรอบ

Workflow Pages เดิมเพิ่มเพียงขั้นตอนลมและ dependencies `requirements-wind.txt` มี Actions cache ของชั่วโมงที่ถอดรหัสแล้ว ดึงชั่วโมงใหม่เท่านั้นเมื่อ reference time เดินหน้า แคชอยู่ใน `_wind-cache` ไม่เข้า Pages ข้อมูล public คือ index `data/live/wind-forecast.json` และ immutable gzip pack ที่ index ชี้ หน้าเว็บโหลด pack เมื่อ pointer เปลี่ยนเท่านั้น ไม่โหลดกริดเต็มซ้ำทุกนาที

ถ้าต้นทางล้มเหลวจะคืน last-good จากแคชหรือ public publication เดิม โดยรักษารอบและเวลาจริง หน้าเว็บแจ้งข้อมูลเก่า/โหลดไม่สำเร็จ หากยังไม่มีชุดครบเลยจะแสดง snapshot OneData เดิมเป็นหนึ่งเวลาและปิดแถบเลื่อน ไม่ใช้ snapshot นั้นแทนลมในอนาคต

การเลือกเวลาล่วงหน้าคง validTime เดิมเมื่อมี snapshot ใหม่ หากเวลาเดิมหมด coverage จะแสดงว่าไม่มีข้อมูลและให้กด **ตอนนี้** ไม่เปลี่ยนไปเวลาอื่นเงียบ ๆ ปุ่ม **ตอนนี้** เลือกชั่วโมงปัจจุบันจริงแม้อยู่ใน snapshot เก่า หาก snapshot หมดช่วงแล้วจะไม่แสดงค่าลมเก่าแทนปัจจุบัน การปิดแถบเวลาไม่ได้ปิดเลเยอร์ลม การปิดเลเยอร์หยุด playback และเอาลมออก ปุ่ม reset เดิมคืนเวลาปัจจุบัน

ชั้นลมของโมเดลพยากรณ์อื่นยังใช้ลำดับการซ้อนเดิม หากเปิดอยู่พร้อมกัน แถบลม GFS จะบอกว่ามีชั้นลมแบบจำลองอื่นแสดงทับอยู่ ไม่มีการปิดหรือแก้โมเดลอื่นให้เอง

## ตรวจสอบ

```sh
python -m pip install -r requirements-wind.txt certifi
python scripts/sync_wind_forecast.py
node --test tests/*.test.js
python -m unittest discover -s tests
```

`tests/fixtures/gfs-10m.grib2` เป็น regional NOAA จริงขนาดประมาณ 7 KB พร้อม cycle/lead ใน `gfs-10m.json` ใช้ตรวจ decoder และปฏิเสธ run/lead ที่ผิด รวมกับการทดสอบ 73 ชั่วโมง การแคช การเก็บ publication เดิม การแปลงแกน การเปลี่ยนทิศลมเมื่อเลือกเวลา refresh ซ้อนกัน และไม่แอบใช้ลมปัจจุบันแทนอนาคต
