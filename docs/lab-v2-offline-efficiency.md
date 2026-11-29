# LAB V2 — Offline chunk, retention และ protected-request experiments

29 พ.ย. 2026 (Asia/Bangkok). ทำเฉพาะ local branches `codex/lab-forecast-v2`
ไม่มี forecast download, cloud request/execution, R2 upload, hosting/resource creation,
preview registration, billing change, push, merge หรือ deploy ในรอบนี้
ใช้ cache เดิมและ synthetic fixtures เท่านั้น; ไม่ใช้ Open-Meteo หรือ WeatherNext 3

## การลดคำขอโดยรักษา Security เดิม

เพิ่ม selection bundle ใน **worker V2 ที่ยังไม่ deploy**:
`/lab-v2/data/selection/{ecmwf_ifs|gfs_global}.json`
ส่ง capabilities + manifest + ข้อมูลเฉพาะโมเดลที่เลือก ภายใต้เพดาน response 2 MiB เดิม
UI เริ่มที่ ECMWF และยังไม่อ่าน GFS จนกดเลือก GFS จากนั้น cache ใน memory ของ V2
การกลับไปดูโมเดลที่มีใน memory ยังตรวจ session ใหม่ผ่าน capabilities ก่อนแสดง

ทุก protected HTTP request ยังคง:

- ตรวจ master/source/cost flags, Origin และ bearer token
- จอง durable quota ด้วย CAS ก่อนเรียก auth เดิม (รวม token ที่ไม่ถูกต้อง)
- ตรวจ session กับ `/lab/auth/session` ของ LAB V1 **ทุกครั้ง** ไม่มี auth cache/lease
- ตรวจ snapshot pin, key/model, byte length, SHA-256, schema และหน่วยข้อมูล
- ใช้ `no-store, private`, ไม่ใช้ cookie, localStorage, service worker cache หรือ Public fallback
- จำกัด 120 protected requests/day, 10/minute เช่นเดิม ไม่มีการคืน quota/แจก block permits

คำขอที่เกิดพร้อมกันสำหรับ route เดียวกันใน V2 client รวมเป็น in-flight promise เดียว
เมื่อตอบกลับจะลบ promise; ไม่กลายเป็น cache ของสิทธิ์ และ logout จะ abort/ทิ้งผลที่มาช้า
Source/zero-cost gate และ durable cap ไม่เปลี่ยนตามจำนวนผู้ใช้หรือจำนวน chunks

ผลวัดผ่าน **Worker V2 + auth Worker V1 เดิม** กับ in-memory R2 fixtures:

| เปิด V2 ครั้งแรก | Class A PUT | Class B GET รวม auth bucket | Live session checks |
| --- | ---: | ---: | ---: |
| ก่อน: capability + manifest + ECMWF + GFS | 4 | 13 | 4 |
| หลัง: selected ECMWF bundle | 1 | 4 | 1 |

Startup ลด PUT **75%**, GET ประมาณ **69%** ใน scenario นี้
เป็นตัวนับ local calls ไม่มี R2 billing measurement และยังไม่ใช่ผล benchmark full forecast
การอ่าน GFS ครั้งแรกเพิ่ม selection request อีกหนึ่งครั้ง ไม่ถูกนับว่าฟรี
CAS retries, failure, login/logout, UI V1 และ Public อาจเพิ่มการใช้จริง

## Session Heartbeat

คงการตรวจสิทธิ์ทุก **60 วินาทีขณะเปิดดู** ไม่เพิ่มช่วงเวลา revocation
คำขอข้อมูลที่ผ่าน auth สำเร็จจะตั้ง deadline ถัดไปแทนการเพิ่ม heartbeat ซ้อน
มี timer เดียว; logout/close/error หยุด timer และล้าง memory
เมื่อ document ถูกซ่อน จะล้างและปิด V2 ทันที ไม่ poll เบื้องหลัง
เมื่อกลับมา ผู้ใช้ต้องเปิด V2 ใหม่เพื่อผ่าน auth ก่อนแสดงข้อมูล
V1/Public session, login/logout implementation และ credentials เดิมไม่ถูกแก้ไข

ตัวอย่างเปิดดู 30 นาทีโดยไม่มี request อื่น:
เดิม startup 4 + heartbeat 30 = **34 protected requests**, PUT 34, GET ประมาณ 73
ใหม่ startup 1 + heartbeat 30 = **31 requests**, PUT 31, GET ประมาณ 64
สมมติไม่มี retry และ 30 heartbeat เกิดจริง; ไม่อ้างว่าการลด startup ลด bill ทั้งเดือนได้ 75%
ข้อจำกัด 120 reads/day ยังคงอยู่ จึงยังต้องออกแบบ/อนุมัติงบ Operational ก่อนใช้งานจริง

## Spatial/Temporal chunks: codec ต้นแบบ Offline

`lab_v2/chunks.py` ไม่ import network/R2 client และไม่ถูกเรียกโดย uploader/Production
ข้อมูลหนึ่ง chunk เรียง **time → rain/U/V → row north-to-south → column west-to-east**
ใช้ little-endian float32 + validity bitmap รวมหนึ่งชุด แล้ว gzip
null ไม่กลายเป็นศูนย์; zero rain และ signed U/V คงอยู่
float32 เป็น numerical cast ที่ยังไม่ได้อนุมัติเป็น storage format จริง

Manifest ระบุ native grid, explicit start/end ของทุก interval, source provenance,
rain amount semantics, shape, byte size และ SHA-256 ของแต่ละ object
มี bounds/object-count/decompression limits และปฏิเสธ gzip bomb, truncated/concatenated gzip,
missing/overlapping chunks, inventory/key tampering, negative rain, non-finite values,
grid mismatch และการนำ rate/dBZ มาใส่เป็น rain amount
Viewport selector อ่านเฉพาะ spatial tiles/temporal chunk ของเฟรมที่เลือก
พร้อมหนึ่ง grid-cell halo เพื่อให้ interpolation ตรงรอยต่อไม่ขาด

เปรียบเทียบ **36 layouts**: tiles 4/8/240 จุด × temporal 1/2/4 frames
สำหรับ cached ECMWF/GFS และ synthetic ECMWF/GFS
**34 layouts ผ่าน round-trip** อีก **2 ถูกปฏิเสธตามเพดาน 512 objects**
ไม่ยกเพดานเพื่อบังคับให้ fixture ผ่าน และไม่สร้าง array ฝนจริงใหม่เพื่อเติม horizon

ตัวอย่างขนาด measured cache เมื่อทั้ง crop อยู่ในหนึ่ง tile:

| Source cache เดิม (หนึ่ง interval 3 ชม.) | float32+bitmap | gzip |
| --- | ---: | ---: |
| ECMWF 121 จุด | 1,498 B | 861 B |
| GFS 25 จุด | 310 B | 238 B |

ขนาด bitmap ต่างจากรายงานก่อนเล็กน้อยเพราะ codec นี้รวม bitmap ของทุก field
ไม่ padding bitmap แยกสามชุด ผล round-trip เทียบกับค่าที่ cast float32 แบบเดียวกัน
ข้อมูลจริงของ GFS ยังคงเป็น **3 ชั่วโมงหนึ่งเฟรม** ไม่เปลี่ยนเป็นข้อมูลรายชั่วโมง
Synthetic fixtures แยก label ชัดเจน ใช้ ECMWF 40 × 3h และ GFS 120 × 1h ถึง +120h
ทดสอบ full-domain spatial edge tiles จริงด้วย synthetic หนึ่งเฟรมต่อโมเดลด้วย
ยังไม่ได้ decode/download full-domain operational GRIB เพิ่ม

รายละเอียดทุก layout อยู่ใน `lab_v2/offline-experiment-results.json`
รายงานมีเฉพาะขนาด/ตัวนับ ไม่มี forecast arrays หรือ credentials
อัตรา gzip ของ synthetic/พื้นที่เล็กไม่ใช้รับประกันขนาด forecast จริง
ข้อเสนอ 240-cell tiles, ECMWF 2 frames/chunk, GFS 4 frames/chunk ยังอยู่ระหว่างประเมิน
Full-domain geometry ยังคง 80 และ 30 objects/run ตามลำดับ

## Current + Previous Model Run

เพิ่มนโยบายลง `operational_config.json` และทดสอบด้วย **OfflineRunStore** ใน memory:

1. ตรวจ manifest/chunks และ SHA/units/coverage ก่อน staging
2. อ่านกลับและตรวจทุก object หลัง staging สำเร็จ
3. เทียบ catalog revision ด้วย CAS และปฏิเสธ source model run ที่เก่าหรือซ้ำ
4. เปลี่ยน current แบบ atomic, เลื่อน current เดิมเป็น previous ของโมเดลนั้น
5. ลบเฉพาะ run ที่หลุดจาก previous หลัง promotion สำเร็จ และอยู่ใน namespace Offline V2

ไม่มีการลบ previous ก่อนรุ่นใหม่ผ่าน ไม่มีการ copy/ลบรุ่นของอีกโมเดล
ทดสอบ corrupt readback, concurrent promotion, stale run และ Public sentinel ที่ต้องไม่เปลี่ยน
หาก staging ล้มเหลว อาจเหลือ orphan ใน simulator แต่ไม่ลบด้วย blind prefix sweep
การเก็บกวาด orphan แบบมี TTL/owner reservation และ storage caps ต้องออกแบบต่อก่อน cloud
PoC lifetime storage reservation เดิมยังไม่ refund ตาม simulator และยังไม่เพิ่ม quota จริง
ไม่เก็บ global raw GRIB2 ใน R2 หรือเปิด archive เพิ่ม

**Retention/chunk protocol ยังไม่เชื่อมกับ R2 และไม่ถูกเปิดบน Gateway จริง**
Selection bundle ปัจจุบันยังให้บริการเฉพาะ PoC JSON ขนาดเล็ก ไม่เปิด arbitrary chunk proxy
ดังนั้นรายงานทรัพยากร full forecast ก่อนหน้ายังเป็น planning scenario
ห้ามแทนที่ด้วยตัวเลข gzip/GET ของ fixture แล้วสรุปว่า Cloud ฟรีแน่นอน

## Validation และ Production Isolation

Automated tests: **199 passed** = Python 69 + main Node 96 + gateway Node 34
รวม UI integration แบบ DOM/map test surface ที่รัน Offline:
เริ่ม ECMWF เท่านั้น, switch GFS แบบ lazy, revalidate cached model,
hide/logout ล้าง private view และหยุด heartbeat
ไม่มีการทดสอบ browser โดยเรียก tile/CDN/provider เพิ่มในรอบนี้
ไม่มี live cloud/owner-account R2 integration test

Restart local server เดิมที่ `127.0.0.1:8766` เพื่อโหลด V2 worker/module ล่าสุดแล้ว
ตรวจผ่าน HTTP loopback เท่านั้น: fixture login 200, ECMWF selection 200,
ข้อมูลเดิมหนึ่ง interval 3 ชม. พร้อม `no-store, private`, logout แล้ว V2 ปฏิเสธ 401
ไม่ได้เปิด browser หรือเรียก tile/CDN/provider เพิ่มเพื่อทำการตรวจนี้
หากใช้แท็บ Preview เดิม ให้ reload และ login fixture ใหม่หลัง restart

Public เดิมทั้ง 207 ไฟล์ผ่าน baseline check; deployed `worker/access.js` และ build entry
ยังไม่เปลี่ยน และ regression เดิมของ Public/LAB V1 ผ่าน
แก้เฉพาะ V2 modules/config/tests/docs และ V2 worker ที่ไม่อยู่ใน build/deploy
Cloud/Schedule/Public integration/WeatherNext flags เป็น false ทั้งหมด
PoC 2 runs/day และ Operational target 4 runs/day ยังแยกกันตามเดิม

รันทวน Offline:

```powershell
python -m lab_v2.offline_experiment
python -m unittest discover -s tests
node --test tests/*.test.js
# ใน RMWeather-access:
node --test tests/*.test.mjs
```

ก่อน Cloud ยังต้องรับข้อมูล Billing/Free Tier รวมบัญชีจากเจ้าของ,
อนุมัติ resource caps/retention/headroom/cleanup และ manual cloud execution แยก
Scheduled Updates และ Public promotion ต้องอนุมัติแยกต่อไป
ไม่ต้องสร้าง hosting ใหม่เพื่อทดสอบขั้นนี้

Rollback: ย้อนเฉพาะ local LAB commits หรือถอด modules/fixtures เหล่านี้
ไม่มี migration, cloud object หรือ credential ใหม่ให้ลบ และไม่ reset Public repository/data
