# แหล่งข้อมูล Dev Beta

## WeatherNext 3 ผ่าน Earth Engine

[Sync WeatherNext 3 for Dev Beta](https://github.com/Rachane16/RMWeather/actions/workflows/lab-weathernext.yml) เลือกรอบแบบจำลองใหม่ที่สุดที่มีฝนครบ 25 ช่วง ตั้งแต่ชั่วโมงปัจจุบันถึงอีก 24 ชั่วโมง ใช้ค่าเฉลี่ย ensemble ของฝนสะสมหนึ่งชั่วโมง กริด 0.1° ขนาด 56 × 51 ที่ 97.5–103°E, 5.5–10.5°N ครอบคลุมภาคใต้ตอนล่างและทะเลใกล้เคียง แถบเวลาแสดงขอบเขตทั้งสองด้านของแต่ละช่วงสะสมตามเวลาไทย

### ตั้งสิทธิ์บัญชีงาน

1. ให้ผู้ดูแลเลือก Google Cloud project ที่ลงทะเบียน Earth Engine แล้วเปิด Earth Engine API, IAM Credentials API และ Security Token Service API
2. สร้าง service account เฉพาะงานนี้ เช่น `rmweather-weathernext` ให้มี `roles/earthengine.viewer` และ `roles/serviceusage.serviceUsageConsumer` ในโครงการที่จะรับโควต้า
3. ส่งอีเมลของ service account ผ่าน [แบบฟอร์มขอใช้ WeatherNext](https://developers.google.com/weathernext/guides/access-forecast#step_1_request_data_access_to_weathernext_datasets) ใส่อีเมลบัญชีงานหรือ Google Group เพิ่มได้หากจะให้ทีมอ่านข้อมูล Google อนุมัติทีละตัวตน สิทธิ์ส่วนบุคคลที่มีอยู่จึงต้องขอเพิ่มสำหรับ service account
4. ตั้ง [Workload Identity Federation สำหรับ GitHub Actions](https://github.com/google-github-actions/auth#workload-identity-federation-through-a-service-account) จำกัด provider ด้วย claims `assertion.repository_id` ของ repository นี้, `assertion.ref == 'refs/heads/main'` และ `assertion.workflow_ref == 'Rachane16/RMWeather/.github/workflows/lab-weathernext.yml@refs/heads/main'` ให้ principalSet ที่แมปกับ repository ID มี `roles/iam.workloadIdentityUser` บน service account นี้
5. ที่ GitHub Settings → Secrets and variables → Actions → Variables ตั้ง `WEATHERNEXT_PROJECT` เป็น Project ID, `WEATHERNEXT_WIF_PROVIDER` เป็น resource name เต็ม `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER` และ `WEATHERNEXT_SERVICE_ACCOUNT` เป็นอีเมล service account เชื่อมกับ secret `LAB_UPLOAD_TOKEN` ของ gateway เดิม

### เปิดที่เก็บข้อมูลส่วนตัว

ให้ผู้ดูแลซอร์ส gateway เพิ่ม [โมดูล WeatherNext](../gateway/weathernext.mjs) ใน Worker ปัจจุบัน เรียก handler ก่อน route ที่จับพาธกว้างกว่า ส่ง R2 binding เดิม และส่ง `isViewer(request)` กับ `isUploader(request)` ที่คืน boolean จากการตรวจ LAB session และ uploader bearer ตามลำดับ ใช้ `null` เพื่อส่งคำขอพาธอื่นต่อให้ Worker เดิม จำกัดการอ่านให้เฉพาะผู้ใช้ LAB ที่ได้รับอนุญาตให้ดู WeatherNext ตาม [เงื่อนไขเรียลไทม์](https://developers.google.com/weathernext/guides/disclaimers)

ทดสอบ HTTP 401 จากภายนอกเมื่อไม่มีเซสชันที่ `GET /lab/data/forecast/weathernext_3.json` และเมื่อไม่มี uploader bearer ที่ `GET /lab/admin/weathernext` ทดสอบกับบัญชี LAB ที่ได้รับสิทธิ์ด้วย ระบบเก็บเพียงไฟล์ล่าสุดที่ `lab/live/weathernext_3.json` ใน R2 และใช้ conditional write เพื่อรักษารอบล่าสุด

### ทดสอบและตั้งโควต้า

1. รัน `readiness` เพื่อตรวจ gateway และสิทธิ์อ่าน metadata โดยไม่มีการขอกริด แล้วรัน `update` หนึ่งครั้ง เปิด Dev Beta เลือก **WeatherNext 3 · รอบอัตโนมัติ** ตรวจเวลาของแบบจำลอง แถบเวลา และแผนที่
2. ตรวจ [โควต้ารายเดือนของโครงการ](https://developers.google.com/earth-engine/guides/noncommercial_tiers) และ EECU ที่ใช้ในรอบตัวอย่าง ตั้ง [เพดาน EECU รายวัน](https://developers.google.com/earth-engine/guides/usage#eecu-time_per_day) หากโครงการรองรับ กริดหนึ่งรอบมี 71,400 ค่า ขนาดดิบประมาณ 286 KB ส่วนการใช้ EECU ขึ้นกับงานที่ Earth Engine ประมวลผล
3. ตั้ง `WEATHERNEXT_SYNC_ENABLED=true` เพื่อเปิดตารางเวลานาทีที่ 49 ทุกสามชั่วโมง หรือแปดรอบต่อวันตามตาราง GitHub อาจเริ่มช้ากว่ากำหนด ลบตัวแปรนี้เพื่อหยุดงานตามเวลา การทดสอบแบบสั่งรันเองยังใช้ได้

งานหนึ่งรอบขอข้อมูลเวลาแบบจำกัดหนึ่งครั้งและขอกริดหนึ่งครั้งเมื่อพบรอบที่ครบ เมื่อขอข้อมูลไม่สำเร็จ ระบบเก็บรอบล่าสุดพร้อมเวลาและสถานะ ปริมาณฝนของชั่วโมงปัจจุบันเป็นค่าพยากรณ์ของแบบจำลอง โดย Earth Engine ตั้งเป้าเผยแพร่รอบย่อยประมาณ 7 ชั่วโมง 25 นาทีหลังเริ่มแบบจำลอง [เวลาเผยแพร่ WeatherNext](https://developers.google.com/weathernext/guides/dissemination)

## ตรวจโควต้า WeatherNext 3 บน BigQuery

ใช้ [ชุดข้อมูล WeatherNext 3 ที่เชื่อมจาก Analytics Hub](https://developers.google.com/weathernext/guides/bigquery) จากงาน BigQuery แบบ on-demand โดยค่าเริ่มต้นคำสั่งนี้ทำเพียง dry run เพื่อรายงานจำนวนไบต์โดยประมาณ เลือก partition ของรอบเดียว ช่วง 25 ชั่วโมง และพิกัดภาคใต้ตอนล่างกับทะเลใกล้เคียง

```sh
python -m pip install google-cloud-bigquery
python scripts/check_lab_weathernext_bigquery.py --project BILLING_PROJECT --dataset LINKED_PROJECT.DATASET --location LOCATION
```

หากยืนยันโควต้าฟรีที่เหลือของบัญชีแล้ว สามารถใช้ `--trial --free-remaining-bytes N` เพื่อทดสอบหนึ่งครั้ง สคริปต์ใช้เพดานสูงสุด 1 GiB ต่อคำขอและลดเพดานลงตามโควต้าที่เหลือ การสแกนจริงใช้เงื่อนไข `maximum_bytes_billed` ข้อมูลที่ผ่านการตรวจจะเก็บใน `data/lab-cache/weathernext-bigquery.csv` สำหรับนำเข้า Dev Beta แบบส่วนตัว [โควต้าและราคา BigQuery](https://cloud.google.com/bigquery/pricing) · [กำหนดเพดานข้อมูลที่คิดค่าบริการ](https://docs.cloud.google.com/bigquery/docs/best-practices-costs)

## สี ECMWF IFS HRES

- **Rain Forecast** ใช้เฉดเขียว เหลือง แดง และชมพูจากเกณฑ์สี RainViewer ที่ 0.1, 5, 25 และ 50 มม./ชม.
- **Rain Accumulation** ใช้สีเป็นช่วง โดยแสดงเกณฑ์ครบถึง 1,000 มม. ที่แถบสีย่อย
- **Rain Probability** ใช้หกช่วงที่ 0, 10, 30, 50, 70 และ 90% ไปจนถึง 100% ค่าสูญหายแสดงโปร่งใส

## เช็คฝุ่น GISTDA และกล้อง ปภ.

- **เช็คฝุ่น** แสดงแผนที่สีและหมุดอ้างอิงครบ 77 จังหวัดตามรหัสจังหวัดของ GISTDA หมุดขอบเข้มเมื่อซูมเข้าคือสถานีตรวจวัด Air4Thai ตามตำแหน่งจริง แตะจังหวัดหรือพื้นที่เพื่อดูค่าล่าสุด ประวัติสูงสุด 24 ชั่วโมง และพยากรณ์สูงสุด 3 ชั่วโมง เอกสารข้อมูลเปิดที่ตรวจพบให้ค่าตามจุดและพื้นที่ ยังไม่พบสิทธิ์ใช้ชั้นภาพกริด 1 กม. บนเว็บไซต์ภายนอก [เอกสาร GISTDA](https://air.gistda.or.th/service) · [ขอบเขต geoBoundaries และข้อมูลใบอนุญาต](https://www.geoboundaries.org/api/current/gbOpen/THA/ADM1/) · [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright)
- **กล้อง ปภ.** แสดงภาพ JPEG จาก endpoint ภาพสาธารณะของ ปภ. โดยให้เลือกจุดเฝ้าระวังในกาญจนบุรี เลือกมุมกล้อง หรือขอภาพใหม่ เวลาที่แสดงคือเวลาโหลดภาพใน RMWeather ส่วนการฝังหน้าเล่นสตรีมของ ปภ. ยังจำกัดอยู่ที่โดเมนของ ปภ. [เว็บกล้อง ปภ.](https://cctv.disaster.go.th/)
