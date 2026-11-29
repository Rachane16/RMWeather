# RMWeather LAB V2 — Operational Budget และ Manual Cloud Test Proposal

สถานะใหม่: เจ้าของอนุมัติ resource framework และแผนในหลักการแล้ว โดยให้เริ่ม M0 เท่านั้น
ดู [M0 readiness review](lab-v2-m0-readiness.md) สำหรับผลตรวจ 10/min และ gate ล่าสุด
เอกสารนี้คงรายละเอียดข้อเสนอเดิมไว้; ไม่มีสิทธิ์ Cloud/M1 หรือ schedule เกิดจากการอนุมัติกรอบ

29 พ.ย. 2026, Asia/Bangkok. ต่อยอดจาก main LAB commit `432b064` และ
undeployed V2 gateway commit `3b6b7b5`; Offline architecture ผ่านเบื้องต้น 199 tests
เอกสารและ `lab_v2/resource-budget-proposal.json` เป็น **ข้อเสนอเท่านั้น**
ไม่ถูกอ่านโดย runtime และไม่เพิ่มเพดานของ PoC/Worker ที่มีอยู่
Cloud execution, schedule, Public integration, WeatherNext 3 ยังคง false
ไม่มี forecast download, cloud mutation, provisioning, billing change, push/merge/deploy ในรอบนี้

## เงื่อนไขก่อนเริ่ม: ใช้ของเดิม แต่ต้องแยกสิทธิ์ได้จริง

ใช้ repository, Pages และ LAB เดิม ไม่สร้าง hosting/application ซ้ำ
Auth/session ของ Public/LAB V1 และ gateway ที่ deploy อยู่ต้องไม่แก้ไข
ต้องตรวจว่ามี **private LAB V2 storage binding และ LAB-only route/runtime เดิม** ที่รองรับหรือไม่
การมี R2 account หรือ Public bucket อยู่แล้ว ไม่ได้พิสูจน์ว่ามีพื้นที่ที่อนุญาตให้ V2 เขียนได้
โค้ด V2 ปัจจุบันปฏิเสธ binding/credential ของ Public ตามเดิม

ถ้า route/private binding ที่แยกอย่างปลอดภัยยังไม่มี ให้สถานะ **BLOCKED — infrastructure approval**
ห้ามเพิ่ม route ใน Production gateway, ใช้ Public writer token หรือสร้าง resource ใหม่เพื่อข้ามข้อจำกัด
เจ้าของต้องอนุญาตทางเลือกเฉพาะ LAB เพิ่มก่อน การอนุมัติทดสอบ Cloud ในอนาคต
ไม่ถือเป็นการอนุมัติแก้ Production หรือสร้าง bucket/Worker/hosting โดยปริยาย
Token ของ R2 โดยทั่วไปเป็นสิทธิ์ระดับ bucket; อย่าถือว่า prefix เป็นขอบเขต IAM โดยอัตโนมัติ
ห้ามส่ง client presigned URL/credential เพื่อข้าม live session verification

## งบที่เสนอ — ยังไม่เปิดใช้

คงโดเมน 82–124°E, 6°S–30°N, horizon 120h, current+previous ต่อโมเดล
ไม่มี initial t0 rain frame เพิ่มในจำนวนด้านล่าง

| รายการ | ECMWF IFS | NOAA GFS |
| --- | ---: | ---: |
| Grid / output cadence | 0.1° / 3h | 0.25° / 1h |
| Forecast endpoints/run | 40 | 120 |
| Operational runs/day | 2 | 2 |
| GRIB input proxy เดิม | 323–344 MB/run | 9–36 MB/run (scenario) |
| **Download cap ที่เสนอ** | **1 GiB/run** | **256 MiB/run** |
| Source requests cap/run รวม retries | 240 | 180 |
| Maximum response/range | 16 MiB | 1 MiB |
| Compressed output cap/run | 80 MiB | 40 MiB |
| Wall runtime cap/run | 45 นาที | 30 นาที |
| Process CPU cap/run | 20 CPU-minutes | 15 CPU-minutes |

รวม Operational **4 runs/day**, download สูงสุด **2.5 GiB/day**, source requests **840/day**
ไม่ใช่การใช้ input จริงที่วัดแล้ว แต่เป็น stop limits ที่เผื่อ sample-size variability
ECMWF actual +3h transfer เดิมประมาณ 8.20 MiB และ worst sensitivity ที่เคยวิเคราะห์ ~688 MB/run
GFS cap เผื่อ header/packing/duplicate และการ reserve response สูงสุดก่อน GET
ค่า 1 MiB/NOAA response × 180 requests = 180 MiB ยังอยู่ภายใน 256 MiB/run
ECMWF ranged bytes ต้อง reserve ตามขนาด range จริง และ index จำกัด 512 KiB
ไม่ reserve 16 MiB ทุก range โดยไม่สนใจ Content-Range เพราะจะทำให้ cap เต็มก่อนเวลา

ทั้ง actual/failed attempts และ in-flight reservations ต้องนับรวม ไม่ให้ replay เพิ่มสิทธิ์
ไม่มี automatic extra run หรือ retry ทั้ง run โดยไม่นับ budget
ทำ sequential source GET, เคารพ 429/Retry-After และหยุดตาม cap แทน mirror/endpoint rotation
PoC เดิมคง **2 runs/day, 12 MiB/run** ไม่เปลี่ยนและห้ามยืมงบ Operational
นโยบายนี้ยังต้อง implement/review server-side แยก namespace ก่อนใช้จริง

### R2 Storage ที่เสนอ: 512 MiB รวมทุกส่วนของ Operational V2

| ส่วน | Cap |
| --- | ---: |
| Committed current+previous ของสองโมเดล | 256 MiB |
| Active staging, writer เดียว | 96 MiB |
| Expired/orphan ที่ยังไม่เก็บกวาด | 96 MiB |
| Manifest, quota ledger, lease/GC metadata | 16 MiB |
| Headroom ที่ไม่จัดสรร | 48 MiB |
| **รวม** | **512 MiB** |

ขนาดคาดหมายก่อนหน้านี้ current+previous รวม atomic staging peak ~0.303 GB
จึงมีส่วนเผื่อภายใต้ cap นี้ แต่ไม่ใช่การรับประกัน compression ของ full forecast
ห้ามเริ่ม writer ถ้าไม่มี reservation สำหรับผลลัพธ์และ staging ทั้ง run
ถ้า orphan/metadata เต็ม ให้หยุด intake ก่อนลบ current/previous หรือขยาย cap
ข้อมูล source GRIB เก็บชั่วคราวเฉพาะ runner, crop/compress แล้วทิ้ง ไม่ upload global raw ไป R2

### R2 Operations และ Gateway ที่เสนอ

| Counter ของ Operational V2 | Daily cap | Billing-period cap |
| --- | ---: | ---: |
| R2 Class A รวม writes, CAS attempts, LIST | 3,000 | 100,000 |
| R2 Class B รวม auth bucket/GET/HEAD | 15,000 | 500,000 |
| Protected requests รวม invalid attempts/heartbeat | 600 | 20,000 |
| External gateway entry requests รวม admin/data | 2,400 | ใช้ daily cap และ account allowance |
| Shared LAB auth invocations จาก V2 | 600 | ไม่เกิน protected cap |
| Combined V2 + auth execution load | 3,000 | ตรวจบัญชีรวมก่อนเปิด |

ช่วงนาทีคง **10 protected requests/minute** ไม่ลด authentication เพื่อให้ครบ timeline
ทุก limiter ต้องนับ invalid attempts ก่อนเรียก shared auth; ผลที่มาช้า/logout ไม่คืน quota
Billing-period อ้างอิงรอบบิลจริงของบัญชี ไม่ hard-code ว่าเดือนมี 30 วัน
PoC และ Manual tests ต้องนับยอดบัญชีรวมด้วย ไม่ใช้ namespace แยกเป็นเหตุให้ละเลย bill รวม

เหตุผลของ cap: แผนเดิมมี source claims ~560/day, สูงสุดที่เสนอ 840/day
รวม data writes 220/day, manifest/pointer, reservation/finalize, protected 600/day,
cleanup และ CAS retry allowance อยู่ใน 3,000 A/day; Class B เผื่ออ่านกลับทุก chunk,
auth/pointer/data reads และ retry ภายใน 15,000 B/day
ค่าพื้นฐาน 30 วันราว writer A 24,000 + protected สูงสุด 18,000 = 42,000 A
ยังมีส่วนเผื่อก่อน billing-period cap 100,000 แต่ทุก attempt ต้องคิดจริง ไม่ใช้ค่าเฉลี่ยแทนการบังคับ
ถ้า CAS contention เกินส่วนเผื่อ ให้หยุด V2 ไม่เปลี่ยนเป็น in-memory quota หรือ fail-open

Gateway load ~840 source permits + 220 uploads + 600 protected + cleanup/control
จึงเสนอ 2,400 external/day บวก shared auth ไม่เกิน 600/day
ตัวเลข combined เป็น **execution/load planning** ไม่อ้างว่าทุก internal service invocation
ถูกคิดเงินเป็น request เพิ่มแบบเดียวกัน; ตรวจ billing/metrics ของ service binding ที่ใช้จริง
Class A/B และ invocation caps ต้องมีฝั่ง server; client throttling อย่างเดียวไม่พอ
Unauthenticated floods/OPTIONS ยังอาจใช้ platform invocations ก่อน app limiter
จึงห้ามรับประกัน hard account cost ceiling ด้วย application ledger เพียงอย่างเดียว

### CPU, RAM, Runtime

Decoder/crop/compression ทำบน **standard ubuntu-latest ของ Public repository** เท่านั้น
concurrency writer = 1, process/native threads = 1, process RAM cap **2 GiB**,
task scratch cap **2 GiB**, wall รวมไม่เกิน **150 นาที/day** (4 runs)
สมมติ 30 วันคือไม่เกิน 4,500 wall-runner-minutes; CPU รวม cap 70 CPU-minutes/day
เป็นเพดานที่เสนอ ไม่ใช่ runtime/RSS ที่วัดจาก full domain แล้ว
ใช้ OS resource limits/watchdog ก่อนรับทรัพยากรใหม่ และนับ child/native process ด้วย
ไม่เก็บไฟล์ของทุก global timestep พร้อมกัน ไม่เก็บ Actions artifact/cache เพิ่ม

GitHub ระบุ standard Public `ubuntu-latest` เป็น runner 4 CPU/16 GB RAM/14 GB SSD
และ standard Public runner ใช้งานฟรี แต่ยังต้องยืนยัน visibility/runner จริง
[GitHub hosted runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

Gateway ไม่ decode GRIB หรือทำ gzip ใหม่: ส่ง chunk ที่เตรียมไว้และตรวจ SHA/metadata
เสนอ admission target **CPU ≤5 ms/invocation** เพื่อเผื่อ Free limit **10 ms**,
memory platform **128 MB/isolate**, body/chunk ≤2 MiB และไม่มี multipart processing ใหญ่ใน Worker
ต้องวัด p95/p99 และค่าเกิน limit บนบัญชีจริง; local timing ไม่ใช้แทน Cloud CPU
128 MB เป็นขอบเขต shared isolate ไม่ใช่ RAM แยกต่อ request
ถ้าทดสอบ SHA/JSON/binary ที่ขนาดสูงสุดไม่ผ่าน Free CPU ให้หยุดและแบ่ง payload เล็กลง
ห้ามแก้ด้วยการเปิด Workers Paid หรือเพิ่ม billing
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

## Orphan Objects และ Cleanup: ปลอดภัยต่อ concurrency

ข้อเสนอนี้ยังไม่ implement บน R2 จริง ใช้ CAS ของ metadata ใน private V2 storage เดิม
ไม่เพิ่ม Durable Object, KV, Queue, database หรือบริการเสียเงิน
namespace Operational คือ **`v2/operational/`**; PoC `v2/current.json` และ Public prefixes
ไม่อยู่ใน cleanup allowlist ทุก key ต้องเกิดจาก validated model + canonical UUID + inventory
ห้ามรับ prefix/delete-list ตามอิสระจาก browser หรือ uploader payload

State machine: `staging → verified → committed`, หรือ
`staging/verified → abandoned → gc_claimed → deleted`
`abandoned/gc_claimed` เป็น terminal สำหรับการ publish และห้ามนำ run กลับมาใช้

1. ก่อนเขียนจอง bytes/object count และ run UUID พร้อม lease 10 นาที, owner/fencing epoch
   ต่ออายุภายใต้งบ เช่นทุก 5 นาที; lease หมดแล้ว writer เดิมห้ามเขียน/commit ต่อ
2. ทุกรอบ commit ต้องตรวจ manifest/chunks ด้วย SHA และ readback ก่อน CAS catalog
   Catalog ต้องอัปเดต reference current/previous และ run state แบบ atomic
3. ขณะ GC ให้ CAS เปลี่ยน expired run เป็น abandoned/gc_claimed และเพิ่ม fencing epoch
   **การอ่านว่าไม่ referenced แล้ว DELETE ทันทีไม่เพียงพอ** เพราะเกิด race กับ writer ได้
   Writer ต้องไม่สามารถ publish หลัง GC claim สำเร็จ
4. staging ที่ lease หมด รอ grace **24 ชั่วโมง** ก่อน GC;
   run ที่ถูก evict หลัง valid promotion เก็บกวาดได้หลังยืนยัน catalog ไม่อ้างถึงแล้ว
   ปกป้อง current+previous ของทุกโมเดลเสมอ
5. ลบตาม verified object inventory ของ run นั้นเท่านั้น; object ที่ไม่รู้จักให้ quarantine/report
   discovery LIST ต้องส่ง fixed V2 prefix และ key ที่ไม่ตรง schema ห้ามลบ
6. สูงสุด **4 passes/day**, pass ละ 2 LIST pages × 100 keys,
   DELETE ไม่เกิน 100 objects, metadata writes 32, GETs 64, wall 60 วินาที
   ถ้างบใกล้หมดให้คง cursor/หยุด ไม่กวาดทั้ง bucket และไม่ลบ Public เพื่อคืนพื้นที่
7. DELETE ที่ล้มเหลวถือว่ายังใช้พื้นที่; release storage reservation ต่อเมื่อยืนยันผลสำเร็จ
   retries idempotent และนับ operations ทุกครั้ง; ไม่ refund source run หรือ consumed auth quota

R2 Standard DELETE ไม่มีค่า operation แต่ LIST/PUT/GET ยังคิด Class A/B
อย่าใช้ bucket-wide lifecycle TTL ลบ object ที่ current ยังอ้างถึง
ถ้า metadata/catalog เสียหาย, SHA ไม่ตรง หรือยืนยัน fencing ไม่ได้ ให้หยุด cleanup แบบ fail-closed
[R2 pricing และ operations](https://developers.cloudflare.com/r2/pricing/)

## Manual Cloud Test — ทุกขั้นยังต้องอนุญาตก่อนเริ่ม

### M0: Readiness review (ทำได้ตอนนี้โดยไม่มี Cloud execution)

ยืนยัน local commits, 199 tests, flags off, source/license, private paths,
เจ้าของบัญชี/billing cycle, allowance ที่เหลือ, route/binding แยกจาก Public และ rollback target
รวบรวมชื่อ resource ที่มีอยู่จากเจ้าของแบบไม่ส่ง Secret
ไม่สร้าง workflow/environment/token/bucket/hosting ใหม่เพื่อผ่าน checklist

### M1: Existing endpoint/auth smoke test — หลังอนุญาต, ไม่ดาวน์โหลด forecast

เริ่มจาก endpoint เดิมและ session check แบบ manual เจ้าของ login ผ่าน auth เดิม
ทดสอบ anonymous 401, exact Origin, session valid/expired/revoked และ master off
อ่าน dataset เฉพาะถ้ามี V2 ที่แยกอยู่แล้ว ห้ามถือ endpoint ที่ยังไม่มีว่าเป็น auth failure
ตั้ง phase cap **16 external requests, 16 shared-auth calls, A≤32, B≤128, wall≤5 นาที**
รวมค่าจาก login rate ledger/session writes โดยใช้บัญชี/fixture ที่เจ้าของอนุญาต
หาก endpoint/binding ยังไม่มีให้หยุด ไม่แก้ Production gateway เพื่อให้ตอบ 200

### M2: Cached real-data test — ไม่มี source download

ใช้ cached ECMWF และ GFS ที่ตรวจแล้วอย่างละหนึ่ง interval 3h
ตัว payload รวมราว 6 KB; เสนอ cap **32 KiB dataset payload**, added R2 **8 MiB**
เพื่อรวม PoC reservations/metadata, **ไม่เกิน 2 PoC reservations**, **64 protected requests**,
external gateway **128**, shared auth **64**, Class A **256**, Class B **512**, session≤10 นาที
ทุกตัวนับรวม M1; หากเหลือไม่พอให้ลดจำนวนตรวจหรือหยุด ไม่เพิ่มงบเอง
การ reserve แม้ไม่ดาวน์โหลดก็ใช้สิทธิ์ PoC ตาม server ledger และไม่ refund
จึงไม่เรียก source fetch เพิ่มในวันนั้นหากใช้ครบ 2 reservations

ขั้นแรกใช้ PoC JSON contract ที่มีอยู่ ไม่ถือว่า chunk storage พร้อมใช้งานแล้ว
ก่อนเขียนต้องยืนยันว่า private V2 PoC slot เดิมว่าง/เป็น disposable test slot ที่เจ้าของอนุญาต
หากมี V2 current ของงานอื่นอยู่ ห้าม overwrite; รอ namespace-qualified LAB-only adapter
ไม่ใช้ Public/LAB V1 pointer เป็น test slot และไม่ restore pointer ด้วย blind overwrite
ตรวจ upload → SHA/readback → manifest pin → selected model → logout 401 → master-off
เก็บเฉพาะ summary/counter/hash ใน log ไม่เก็บ arrays/token ใน repository, artifacts หรือ Pages

### M3: Chunk + retention cloud test ด้วย cached/synthetic bytes เท่านั้น

ทำหลัง M2 ผ่าน และ **LAB-only chunk/lease/GC adapter** ถูก implement/review และอนุมัติให้ใช้
เพราะส่วนนี้ปัจจุบันยังเป็น Offline simulator ไม่ใช่ route ที่ deploy ได้ทันที
ใช้ namespace `v2/integration-tests/{test_uuid}/` ที่ไม่เกี่ยวกับ Operational current
สร้างเพียง 3–4 chunks รวม≤256 KiB, ทำ 3 synthetic model runs เพื่อทดสอบ current+previous,
corrupt staging, stale writer, gc-claim race และ cleanup dry-run ก่อนลบ fixture ที่อนุญาต
ไม่เพิ่ม source calls หรือ artifact publishing และไม่ยืมงบ Operational ที่ยังไม่อนุมัติ
ต้องเสนอ/อนุมัติ phase-specific test write quota แยกก่อน หากต้องเกิน PoC 2 reservations
ไม่เปลี่ยนกฎเป็น 3 reservations เองเพื่อให้ retention test เสร็จในวันเดียว

### M4: Source integration ขนาดเล็ก — ต้องขออนุญาตดาวน์โหลดใหม่แยก

เมื่อ M1–M3 ผ่านและยืนยัน 0 บาทแล้ว จึงเสนอ explicit source run + small crop/one interval
ตรวจ TLS โดยไม่ปิด certificate verification, content ranges, units/reset, native grid,
total transfer, RSS/CPU/runtime, compressed output และ all-account metric deltas
ยังไม่ถือว่าขั้นนี้ได้รับอนุญาตตามคำขอปัจจุบัน

### M5: ขยาย horizon โดยมี stop gate ทุกระดับ

ค่อยเพิ่ม 6h → 24h → 120h และ full domain ไม่เปิด schedule พร้อมการทดลองครั้งแรก
แต่ละระยะใช้ **งบ Operational ที่ได้รับอนุมัติแล้ว** ไม่ใช่การยืม/เพิ่มงบ PoC
ขั้น full domain ต้องทดสอบ actual hourly GFS rainfall/reset/rolling 3h,
ECMWF 40 endpoints/GFS 120 endpoints, missing intervals, two-model retention และ CPU
Probability ยัง unavailable หากไม่มี probability input ที่ได้รับอนุญาต ไม่สร้างจาก deterministic run
ผ่านแล้วจึงให้เจ้าของพิจารณา schedule 00/12 UTC และ freshness/SLA แยก
2 model cycles/day ไม่ใช่ข้อมูลใหม่ทุกนาที; แสดง run time, collection time,
valid interval และ stale status ใน Bangkok ห้ามนำ cache เก่ามาแสดงว่าเป็น Near Real-time
Public integration/Pages default entry/APK ยังต้องขออนุญาตต่างหาก

### Stop และ Rollback ของทุก phase

หยุดทันทีเมื่อ account evidence ไม่ครบ/เปลี่ยน, resource cap ใดใกล้เต็ม,
unexpected paid SKU, Free CPU/RAM limit, source error ซ้ำ หรือพบ Public regression
ปิดเฉพาะ LAB V2 switch และยกเลิกเฉพาะ LAB job ไม่ reset resource/global account ของ Public
ชี้กลับ validated previous V2 ด้วย CAS + expected revision; ถ้ายืนยันไม่ได้ให้ V2 unavailable
ห้ามย้อนไป Public dataset เป็น private fallback และไม่ลบ current/previous เพื่อให้ test ผ่าน

## ข้อมูล Billing ที่เจ้าของต้องตรวจและส่งกลับมา

ไม่ต้องส่ง Secret, token, password, account ID เต็ม หรือข้อมูลบัตร
ขอค่ารวมและช่วงเวลา พร้อม plan/visibility/runner type; ปิดข้อมูลระบุตัวบัญชีได้

| Dashboard | ค่าที่ต้องบันทึก |
| --- | --- |
| Cloudflare → Manage Account → Billing → Billable Usage (ถ้ามีใน plan) | รอบบิลจริง, product usage/billable usage, ค่าใช้จ่ายสะสม/คาดหมาย แยก R2/Workers |
| R2 Object Storage → ทุก bucket → Metrics | Standard GB-month/daily peak, Class A/B **request count** รวมทั้งบัญชี, object/metadata/multipart bytes |
| Workers & Pages → gateway/LAB runtime เดิม → Metrics/Settings | Free/Paid plan, daily requests ทุก Worker, service-binding execution load, CPU p95/p99/limits, errors, memory/usage ที่มีให้ดู |
| GitHub personal Billing หรือองค์กร Billing & Licensing → Usage/Metered usage | บัญชีเจ้าของ repo, รอบบิล, Actions/SKU/repo, billable amount/minutes, storage/artifacts/cache |
| GitHub repository/workflow settings/log ที่มีอยู่ | Public visibility, standard ubuntu-latest label, Environment/Secrets ชื่อแยก, branch/default-branch dispatch availability, ไม่มี Pages/APK permissions |
| Billing budgets/spending controls ที่มีอยู่ | hard stop/alerts scope และผลต่อ Public; ห้ามเปลี่ยน account-wide budget โดยไม่อนุมัติ |

ตรวจ R2 **Standard** free allowance 10 GB-month, A 1 ล้าน, B 10 ล้าน/เดือน
โดยรวม Public, LAB V1, auth bucket, PoC และ resource อื่นทั้งหมด; ไม่ใช้ค่าของ bucket เดียว
เกณฑ์รับแผนต้องมี available headroom หลัง Public reserve มากกว่า V2 cap:
storage อย่างน้อย 512 MiB ต่อเนื่อง (แปลงเป็น GB-month ตามรอบบิล), A≥100,000,
B≥500,000 ต่อรอบบิล และ allowance รายวันของ Workers เพียงพอสำหรับ V2 load ที่เสนอ
ใช้ daily peaks, remaining days และการเติบโตของ Public ประกอบ ไม่ใช่ดู invoice วันนี้เป็น 0 อย่างเดียว
หาก account อาจใช้ allowance หมดก่อนรอบบิลจบ ให้คง Cloud off

เสนอ account-wide safety reserve อีก **20% ของ Free allowance** ให้ Public/การเติบโต
นอกเหนือจาก V2 cap โดยไม่เปลี่ยนหรือลด budget ของ Public:

| Resource | V2 cap | Safety reserve | Public + other + PoC forecast usage ต้องไม่เกิน |
| --- | ---: | ---: | ---: |
| Standard storage (คิดต่อเนื่องทั้งรอบ) | 512 MiB ≈0.537 GB-month | 2 GB-month | ประมาณ 7.46 GB-month |
| Class A/billing period | 100,000 | 200,000 | 700,000 |
| Class B/billing period | 500,000 | 2,000,000 | 7,500,000 |
| Free Worker invocation load/day (conservative) | 3,000 | 20,000 | 77,000 |

ตัวเลข safety reserve เป็นข้อเสนอการรับ V2 ไม่ใช่ hard limit ที่ไปบังคับ Public
หาก Public ต้องใช้มากกว่านี้ ให้ลด/ปิด V2 หรือคง Cloud off ไม่เพิ่ม billing
เผื่อ metrics lag และการเติบโตด้วย; forecast account usage ไม่ใช่หลักฐานรับประกันค่าใช้จ่ายล่วงหน้า

Workers Free ปัจจุบันมี 100,000 requests/day และ CPU 10ms/invocation;
ต้องหัก Public/บริการอื่นและส่วนเผื่อก่อน V2 3,000 invocations/day
Existing Paid plan ไม่ถือว่าเปิดจ่ายเพิ่มได้โดยอัตโนมัติ ต้องพิสูจน์ incremental 0 ตาม plan จริง
Cloudflare Budget Alert เป็นการแจ้งเตือน threshold มากกว่า $0 ไม่ใช่ hard stop สำหรับนโยบาย 0 บาท
GitHub budget อาจ block เมื่อเปิด Stop usage แต่ scope ร่วมอาจกระทบ Public จึงตรวจอย่างเดียวก่อน

แหล่งอ้างอิงทางการที่ตรวจรอบนี้:
[R2 usage metrics](https://developers.cloudflare.com/r2/platform/metrics-analytics/),
[Cloudflare Billable Usage/alerts](https://developers.cloudflare.com/changelog/post/2026-04-13-billable-usage-dashboard-and-budget-alerts/),
[GitHub metered usage](https://docs.github.com/en/billing/how-tos/products/view-productlicense-use),
[GitHub budgets](https://docs.github.com/en/billing/how-tos/set-up-budgets)

## สถานะส่งมอบรอบนี้

เพิ่มเฉพาะข้อเสนอ resource budget และ manual-test/cleanup runbook
ไม่แก้ executable/auth/session/SHA pipeline, workflow, operational active caps หรือ gateway source
199-test checkpoint เดิมยังเป็นผลทดสอบโค้ดล่าสุด ไม่สร้าง feature Offline ใหม่เพื่อเพิ่มจำนวน tests
ยังไม่สามารถยืนยันว่า Cloud เพิ่ม 0 บาทจนเจ้าของตรวจ account-wide evidence และอนุมัติแต่ละ phase
สิ่งที่ยังต้อง implement ก่อน Operational cloud: bounded chunk upload/read adapter,
server-side Operational budgets, fenced run registry/GC และ deployment isolation ที่ยืนยันได้
