# RMWeather LAB — Simplified ECMWF Forecast: Local/Offline checkpoint

**Historical checkpoint:** this document records the earlier offline stage.
Deployment was subsequently authorized and completed using the existing service.
For current online data, enabled flags, workflow status and rollback, see
[Online LAB report](lab-online-status.md). Statements below about pending approval,
disabled cloud transfers or uninspected remote schedules describe that earlier stage.

29 พ.ย. 2026 (Asia/Bangkok). ข้อกำหนด Simplified LAB แทนแผน V2/GRIB2/Zarr/Operational Budget เดิม
ทำเฉพาะ Local/Offline ไม่มี push, merge, force push/reset, cloud mutation, source forecast download,
new hosting/bucket/Worker/DB, billing/subscription/credit purchase, deployment หรือ scheduled update ใหม่

## Repository Audit และ Archive

| Repository | Local archive branch / tip | Active development branch |
| --- | --- | --- |
| RMWeather | `archive/lab-v2-grib2` → `f37b31e5fd19e04e9bf36e85000ca98168ac3fca` | `codex/lab-simplified-ecmwf` |
| RMWeather-access | `archive/lab-v2-grib2` → `3b6b7b5ecfe28267b4134ad28cc6313cf7b302fa` | `codex/lab-simplified-ecmwf` |

Local production refs ยังเป็น main `718fb7a` และ Gateway main `0682a10`
เป็น known baseline ในเครื่อง ไม่ใช่การยืนยัน Remote HEAD แบบสดในรอบ Offline นี้
Archive ไม่ถูก push; original V2 feature branches ยังอยู่ด้วย
Archive tip เก็บ V2 decoder/pipeline, PoC evidence/tests, codec, retention,
protected-request experiments, budgets/cloud plans/rollback, WN3 preparation และ LAB V1 multi-model/comparison/wind เดิมทั้งหมด
WN3/Zarr ที่มีเฉพาะแผนหรือ disabled scaffolding ไม่ได้อ้างว่ามี integration ที่ใช้งานสำเร็จ

ตรวจ tracked paths ของ archive tips: ไม่มี `lab-cache`/`lab-fallback`, signing keys, `.env`,
หรือ private dataset ที่ควรถูก ignore และสแกน V2 delta ทั้งสอง repo ไม่พบ high-confidence
private-key/AWS/GitHub-token patterns ผลนี้เป็น tip/delta audit ไม่ใช่รับรองประวัติ Git ทุก commit
ไม่มีการนำ cache จริง, decoder venv, local budget ledger หรือ credential เข้า Archive commit
ไฟล์เหล่านี้ยัง ignored และไม่ทำงานด้วยตัวเอง

## สิ่งที่หยุด/ถอดจาก Active Branch

- ถอด `lab_v2/` ทั้งชุด, V2 documentation/tests และ workflows ECMWF/NOAA PoC สองรายการ
- ถอด undeployed `worker/lab-v2.js`, env example และ V2 worker tests จาก Gateway active branch
- หยุด local V2 preview process เดิม ไม่มี GRIB2/Zarr source runner หรือ schedule ใหม่เปิดอยู่
- ถอด NOAA/ICON/WN3, model comparison, wind controls/data และ GRIB2 PoC interface จาก active LAB
- Workflow LAB Open-Meteo เดิมถอด `schedule` ออกใน Local และเพิ่ม explicit manual variable gate
  `LAB_SIMPLIFIED_DOWNLOADS_ENABLED`; source/cloud switches ใน config ยังคง false
- Public multi-model 10 ตัวเลือกและ Public WeatherNext/Radar/Wind เดิมไม่ได้ถูกถอด เพราะอยู่นอก LAB scope

**ข้อจำกัดเรื่อง Remote:** main baseline มี `lab-forecast.yml` cron เดิม `31 20 * * *`
ยังไม่ได้ปิด/แก้บน GitHub Remote และไม่ได้ยืนยันว่าปัจจุบัน enabled หรือกำลัง run อยู่หรือไม่
การแก้ Local ไม่หยุด Remote workflow ที่มีอยู่ ต้องได้รับอนุญาตให้ตรวจ/disable เฉพาะ LAB workflow เดิมก่อน
จึงไม่อ้างว่า backend บน Cloud ถูกหยุดทั้งหมดแล้ว และไม่แตะ Public workflow เพื่อทำเรื่องนี้
V2 workflows ไม่เคยถูก push/deploy โดยงานชุดนี้ ส่วน archived local branches ไม่สามารถรัน schedule เองได้

## Final LAB Configuration

| รายการ | ค่า |
| --- | --- |
| Model / Endpoint | ECMWF IFS HRES / `https://api.open-meteo.com/v1/forecast`, `models=ecmwf_ifs` |
| Variables | `precipitation,precipitation_probability` คำขอเดียว ไม่ขอ wind |
| Bounds | 97.5–103°E, 5.5–10.5°N, EPSG:4326 |
| Grid | 22 longitude × 20 latitude = 440 จุด รวมขอบครบทั้งสี่ด้าน |
| Target / actual spacing | เป้าหมาย0.27°; dx=5.5/21≈0.261905°, dy=5/19≈0.263158° |
| Horizon / intervals | 72h / 72 เฟรมต่อเนื่อง ช่วงละ1h ไม่มี initial fake frame |
| Refresh | เป้าหมาย12h/2ครั้งต่อวัน; actual source downloads/schedule ยัง disabled |
| Cell selection / elevation | nearest / nan ต่อทุกพิกัด ไม่ใช้ land mask ไม่ downscale elevation |
| Layers | Rain Forecast mm/h, Rain Accumulation mm, Rain Probability % |
| Accumulation | 1,3,6,12,24,48,72h จาก hourly amounts ชุดเดียว; ช่วงเริ่ม/สิ้นสุดชัดเจน |
| Source run / collection | `model_run_at=null` เมื่อไม่มีหลักฐาน; `collected_at` แยก UTC |
| Freshness | Updated ภายใน18h, Stale เมื่อเกิน18h, Unavailable เมื่อพ้น forecast window |
| Display | เวลา Bangkok, metadata sampling≈30km แยกจากต้นทาง≈9km |

Open-Meteo ระบุ HRES hourly ถึง lead+90h และ probability เป็น ENS0.25°,
threshold >0.1mm ของชั่วโมงก่อนหน้า รวมใน ECMWF endpoint ได้
timestamp t จึงเป็น interval t−1h ถึง t; rain rate = amount/1h
exact source run/lead และ native temporal interpolation ของ probability ไม่ได้เปิดเผยครบ
จึงระบุ unverified/unknown ไม่สร้าง/แทรก hourly frames เอง
Requested coordinates และ returned coordinates แยกเก็บ พร้อมตรวจ ordering/offset
ค่าพิกัด returned ของ probability แยกตาม field ไม่ได้เปิดเผย จึงไม่อ้างว่าเป็น HRES grid เดียวกัน
[ECMWF API documentation](https://open-meteo.com/en/docs/ecmwf-api)

ทุก batch ใช้หน้าต่าง UTC เดียวกัน ถ้าเวลาขาด/ซ้ำ, unit ผิด, source run ที่ส่งกลับขัดแย้งกัน,
กริดไม่ครบ หรือทั้งหมดไม่มีฝน จะไม่ publish; ไม่มีการยืมบางเซลล์จาก previous generation
เพราะ forecast endpoint ไม่เปิด source run ที่ยืนยันได้ จึงยังตรวจว่า provider อัปเดตข้ามรุ่น
ระหว่าง batches ได้ไม่สมบูรณ์ metadata ระบุความไม่แน่นอนนี้ไว้ ต้องตรวจ manual ก่อนอนุมัติ source intake

## Weighted Calls และงบ Public Priority

2 variables, 3 days, 1 model อยู่ใน basic call weighting ที่เอกสารปัจจุบันอธิบาย
แต่ละตำแหน่งยังนับแยก ถึงจะรวม20จุดต่อ HTTP request จึงเป็น22 HTTP batches / **440 weighted/run**
ไม่ใช้ ensemble-member endpoint ไม่สร้าง probability จาก deterministic rain
ตัวเลขเป็น reservation estimate ไม่ใช่ provider-metered usage จาก live request
[Open-Meteo call weighting/pricing](https://open-meteo.com/en/pricing)

| ช่วงเวลา | Public สมมติ | LAB เป้าหมาย | รวม | เทียบเพดานภายใน |
| --- | ---: | ---: | ---: | --- |
| วัน | 7,584 | 880 | 8,464 | 8,500; เหลือ36 |
| 30วัน | 227,520 | 26,400 | 253,920 | 255,000; เหลือ1,080 |
| 31วัน | 235,104 | 27,280 | 262,384 | **เกิน255,000 อยู่7,384** |

คง budget guard เดิม 8,500/day, LAB916/day, 500/min, 4,500/hour, 255,000/month
ไม่เพิ่มเพดานหรือแยก API key เพื่อหลีกเลี่ยงข้อจำกัด
ในเดือน31วัน ถ้าสำรอง Public7,584/day ตลอดเดือน จะเหลือ LAB19,896 calls
รับ complete440-point runs ได้สูงสุด **45 รอบจากเป้าหมาย62รอบ**; อย่างน้อย17รอบต้อง deferred
ไม่ลด Public และไม่รับรองว่าจะได้2รอบทุกวันภายใต้ monthly cap เดิม

จองทั้ง440จุดก่อน provider GET แรก; retries/failed reservation ไม่ refund ไม่มี hidden source retries
Preflight สำรอง Public ที่เหลือทั้งวันนี้และวันถัดไป; ถ้าไม่พอครบ440ให้ข้ามทั้งรอบและใช้ last-known-good
เตรียม candidate สำหรับ atomic Public-future-reserve guard เฉพาะ LAB บน service เดิมด้วย
ยังไม่ได้ deploy guard นี้ จึง `budget_priority_guard_verified=false` และ download ถูกปิด
Public7,584 เป็นสมมติฐานเดิม ยังต้องรวม usage อื่น, retries, readiness probes,
แหล่ง API อื่นและผู้ใช้/งานที่ไม่ได้ผ่าน ledger เท่าที่เกี่ยวข้องกับข้อจำกัดของ provider
ไม่ดึง readiness probe ฟรีนอกงบ; ถ้าจะเพิ่มให้ reserve และรายงานก่อน

Free API ปัจจุบันไม่อนุญาต commercial use; ต้องยืนยันลักษณะการใช้งานที่เข้าข่าย
data licence CC BY4.0 ไม่ได้แทนเงื่อนไข Free API service
ไม่ซื้อ paid plan และยังไม่รับรองค่าใช้จ่าย0จนตรวจสิทธิ์/usageจริงและบัญชี R2/Actions
[Open-Meteo terms](https://open-meteo.com/en/terms)

## ขนาดข้อมูลและ Gateway Compatibility

ใช้ JSON เดิม ไม่สร้าง binary/chunks/R2 infrastructure ใหม่
วัด synthetic fixture เท่านั้น (ซ้ำและเรียบกว่าข้อมูลจริง, gzip ไม่ใช่การคาดการณ์ขนาดจริง):

| รูปแบบ | ขนาด |
| --- | ---: |
| 24-frame JSON + metadata แบบเดียวกัน | 113,386 bytes |
| 72-frame JSON | 272,597 bytes ≈266.2 KiB |
| 72-frame gzip | ประมาณ6,016 bytes |
| Full base64-encoded snapshot รวม manifest/settings/health | ประมาณ365,467 bytes |
| Existing encoded snapshot/body limit | 8,388,608 bytes |

Frames เพิ่ม3เท่า; JSONรวม metadataคงที่เพิ่มประมาณ2.40เท่า
ทฤษฎี numeric float32 ของสอง fields คือ253,440 bytes แต่ไม่ได้เปลี่ยน format เป็น float32
Rain/accumulation ใช้ rain array ร่วมกัน ไม่เก็บสะสมแยก7ชุด
Browser JS number arrays มี overhead ต่างจาก float32; ยังไม่มี physical-device heap profiler result

**Gateway source ที่ deploy อยู่ไม่เปลี่ยนแม้แต่ byte เดียว** (`worker/access.js`, build entry)
guard LAB เดิมเมื่อ manifest phase≥3 ตรวจ13×11/0.75/schema2 จึงยังไม่ compatible กับ schema3/440/72
ห้ามใช้การละ phase ใน manifest เพื่อข้าม schema check
เตรียม `RMWeather-access/worker/lab-simplified-candidate.mjs` สำหรับ local review เท่านั้น:
นำ worker/auth เดิมมาปรับ LAB whitelist/schema และ atomic future-Public budget guard ใน memory
ไม่อยู่ใน deployment build, ไม่มี route/serviceใหม่, auth/Public code เดิมไม่แก้
ต้อง review/package candidate เป็น **LAB-only patch ของ gateway เดิม** และขออนุญาตก่อน deployจริง
config `gateway_schema_verified=false`, `cloud_transfers_enabled=false` จึงยัง uploadจริงไม่ได้

## Local Preview และ Offline Validation

เปิดไว้ที่ <http://127.0.0.1:8767/>
เลือก LAB, fixture user **lab-test**, password **preview-only-pass**
เป็น disposable local authentication ไม่ใช่ production credentials; source run Unknown
ใช้ existing LAB/auth worker/map engine/palette/styles ไม่สร้างเว็บไซต์หรือ hosting registration ใหม่
ข้อมูลทั้งหมดขึ้นป้าย **SYNTHETIC FIXTURE / ไม่ใช่พยากรณ์จริง**
พื้นหลังไม่มี remote tiles ใน preview; ไลบรารี MapLibre/PMTiles ชุดเดิมอาศัย CDN/browser cache
CSP ปิด external forecast/data connections; local data/blob textures ทำงานได้
จึงไม่ใช่ standalone offline asset package และไม่อ้างว่ามี basemap tiles offline ครบ
Public source basemap/default/layout ไม่เปลี่ยน

เริ่ม preview เมื่อหยุดไปแล้ว:

```powershell
python -m scripts.lab_fixture
node scripts/lab_preview.mjs --fixture-auth
```

ตรวจ Chrome Desktop และ390×844: 3 layers, 72/72 frame selection, 72h accumulation,
probability legend%, play/pause (เลื่อนเฟรมได้จริง), map point popup, compact mobile controls
และไม่มี horizontal overflow การเลื่อน/เล่น/เปลี่ยน layer ใช้ memory ไม่เรียก provider API
SHA-256 ถูกตรวจบน exact response text ก่อน parse และ snapshot pin/session/logout เดิมยังทำงาน
ไม่ได้วัด mobile FPS/physical Android memory หรือทดสอบ APKใหม่

Automated checks **148 ผ่าน**: Python40 + main Node89 + local gateway-candidate integration2
+ unchanged gateway regression17. Archived V2 tests ไม่ถูกลบถาวร แต่ไม่อยู่ใน active suite
ทดสอบครบ grid/time, missing/duplicate rows, units/probability, source-order/run mismatch,
all approved accumulation windows, boundary/sea sampling, SHA/session revocation,
whole-run/monthly Public reservation, snapshot size/integrity และ Public preservation
Public baseline ทั้งหมดนอก allowlist LAB ที่แก้โดยตรงตรงกับ known production blobs
Android/PWA/Public pipeline/10 models/Public caches/gateway auth ไม่เปลี่ยน

## ไฟล์ที่แก้/เพิ่ม/นำออก

แก้: `scripts/lab_config.json`, `sync_lab_forecast.py`, `lab_storage.py`,
`assets/lab.js`, `lab-data.js`, `lab-access.js`, `lab.css`, LAB workflow เดิม และ LAB tests
เพิ่ม: `scripts/lab_fixture.py`, `lab_preview.mjs`, `tests/public-baseline.json`,
`tests/lab-gateway-candidate.integration.cjs`, รายงานนี้ และ local candidate ใน Gateway repo
นำออกจาก active: V2tree/workflows/docs/tests และ undeployed V2 gateway สามไฟล์
รายการ diff จริงอยู่ใน commits ของ branchใหม่; ทุกไฟล์เดิมยังเรียกคืนจาก archiveได้
`tests/public-baseline.json` มีเฉพาะชื่อไฟล์/hash ของ baseline ไม่ใช่ private forecast arrays
fixtures/cache/report bytesอยู่ใน ignored `data/lab-cache/simplified/`

ทวน tests:

```powershell
python -m unittest discover -s tests
node --test tests/*.test.js
node --test tests/lab-gateway-candidate.integration.cjs
# ใน RMWeather-access:
node --test tests/*.test.mjs
```

Candidate integration test ต้องมีทั้งสอง checkout ใน workspace จึงแยกจาก Public CI test glob
Public workflow เดิมไม่ถูกแก้เพื่อให้หา sibling repo และไม่มีค่าใช้จ่าย CI ใหม่เกิดในรอบนี้

## Remaining Issues / Permissions และ Rollback

ต้องได้รับอนุญาตก่อน: ตรวจ/ปิด Remote LAB schedule เก่า, push/archive remote,
apply/review LAB-only gateway patch, cloud transfer, manual real440-point fetch,
deploy frontend/Pages, เปิด12h schedule หรือเปลี่ยนบัญชี/ทรัพยากรCloud
การอัปเดต6h, grid>440, modelอื่น และ paid services ไม่ได้รับอนุญาต
ยังต้องยืนยัน API weighting/supportจากผลจริงเมื่ออนุญาต, source run consistency,
Free API non-commercial eligibility, R2/Actions account-wide headroom และ monthly31day tradeoff

Local rollback (ไม่ใช่ production deployment): หยุด previewด้วยCtrl+C แล้วสลับทั้งสอง repo
กลับ `archive/lab-v2-grib2` หรือ branchเดิม หลังเก็บการแก้ไขlocalที่ต้องการก่อน
ห้าม reset/force-push/delete dataset ของ Public; archive flagsV2ยังoff และห้าม push/deploy archiveโดยอัตโนมัติ
ไม่มี Cloud resourceใหม่ให้ลบในรอบนี้; private cachesที่ยังเก็บในเครื่องไม่เรียก APIหรือรันด้วยตนเอง
หากจะลบ cacheภายหลัง ให้ระบุ directoryเฉพาะ LAB แยกจากPublicและต้องมีคำสั่งก่อน
