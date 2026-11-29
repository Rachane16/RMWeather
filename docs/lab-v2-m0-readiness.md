# M0 Readiness Review — งบอนุมัติแล้ว แต่ยังไม่อนุญาต Cloud

สถานะ 29 พ.ย. 2026 (Asia/Bangkok): เจ้าของอนุมัติ Operational resource framework
และแผน M0–M5 ในหลักการ โดยอนุญาตให้เริ่ม **M0 เท่านั้น**
ไม่ถือเป็นสิทธิ์เรียก Cloud, download forecast, deploy, provision หรือเปิด schedule

`lab_v2/resource-budget-proposal.json` คงชื่อเดิมเพื่ออ้างอิงประวัติ แต่เปลี่ยนสถานะเป็น
`framework-approved-execution-not-authorized` มี safety reserve 20% และ approved phase M0
`operational_config.json` บันทึก approved framework/download/storage limits แล้ว
แยก `resource_framework_approved=true` ออกจาก `resource_limits_activated=false`
และ `cloud_execution_authorized=false` อย่างชัดเจน ไม่มี runtime ใดได้เพิ่ม quota จากการแก้ metadata นี้

## ผล Readiness Review

| รายการ M0 | ผล |
| --- | --- |
| Source เดิมและ branch LAB แยก | ใช้ `codex/lab-forecast-v2`; ไม่เริ่มระบบใหม่ |
| Approved Final Configuration | ECMWF 0.1°/3h, GFS 0.25°/1h, 120h, 82–124E/6S–30N |
| Budget separation | PoC 2/day/12MiB-run คงเดิม; Operational framework 4/day ยังไม่ activated |
| Operational caps | 1GiB ECMWF, 256MiB GFS/run; R2 512MiB; A100k/B500k-period; protected600/day,10/min; gateway3000/day; RAM/disk2GiB;45/30min |
| Cost/Public/WeatherNext flags | 0 บาท; Cloud/Schedule/Public integration/WeatherNext ยัง false |
| Auth/session/SHA | ไม่แก้ executable ของ auth/client/gateway; ไม่มี auth lease/cache/skip validation |
| Retention/promotion/cleanup | คง current+previous และ atomic promotion; fenced cleanup ยังต้องมี adapter/การทดสอบ Cloud ก่อนใช้จริง |
| Account-wide Billing/Free Tier | **รอข้อมูลเจ้าของบัญชี**; ยังยืนยัน headroom ไม่ได้ |
| Existing isolated private storage/route | **ยังไม่ยืนยัน**; ไม่สร้าง resource หรือแก้ Production เพื่อข้ามจุดนี้ |
| Cloud operational quota/chunk/GC adapter | **ยังไม่เชื่อม R2**; เป็น precondition ก่อน M3/Operational |
| Mobile FPS/RSS, Worker CPU, Actions runtime | **ยังไม่ได้วัดบนอุปกรณ์/บัญชีจริง** |
| M1 admission | **BLOCKED — ไม่มี Cloud permission และยังไม่มี Billing evidence** |

จบการตรวจ M0 ส่วนที่ทำในเครื่องได้แล้ว แต่ยังไม่ถือว่า M0 ทั้งหมดผ่าน gate ไป M1
ต้องรับ Billing/resource inventory, ประเมินยอดรวม แล้วรายงานต่อเจ้าของก่อนเริ่ม M1

## ผลตรวจ 10 Protected Requests/minute

**ไม่สามารถรับรองว่าเพดานนี้ไม่เป็นอุปสรรคในทุกกรณี**
Worker PoC เดิมใช้ durable counter แบบ **global V2** ร่วมกันทุก session/อุปกรณ์
ไม่ใช่ 10/minute ต่อแท็บ ส่วน 600/day เป็นงบ Operational ที่อนุมัติแต่ยังไม่เปิดใช้
PoC Worker ยังอยู่ที่ 120 protected reads/day และ 10/minute ตามเดิม

ประเมินด้วย geometry ของ native full domain, 40/120 endpoints, spatial 240-cell tiles,
ECMWF temporal 2 frames/GFS 4 frames, compression expansion 1.01 เท่า,
chunk metadata 4KiB และกัน framing 64KiB ภายในเพดาน response 2MiB
นับ metadata startup และ heartbeat 60s โดยไม่หักส่วนที่อาจรวมกับ protected read ได้
ใช้ rolling-minute peak ซึ่งเข้มกว่าขอบนาทีคงที่ของ PoC Worker
ทั้งหมดเป็น **Offline request-demand traces** ไม่ใช่การเล่น full forecast บน Cloud จริง

| Scenario | Peak requests/rolling minute | ภายใน 10 หรือไม่ |
| --- | ---: | --- |
| ECMWF เต็มโดเมน 1 frame/s, แยกทุก tile | 81 | ไม่ผ่าน |
| ECMWF 1 frame/s, สมมติรวม chunks ตามเพดาน bytes | 41 | ไม่ผ่าน |
| GFS 1 frame/s | 16 | ไม่ผ่าน |
| ECMWF 8s/forecast frame + bounded batching, หนึ่ง session | 9 | ผ่านภายใต้สมมติฐาน |
| GFS 8s/forecast frame, หนึ่ง session | 3 | ผ่านภายใต้สมมติฐาน |
| ECMWF 8s/frame สอง session พร้อมกัน | 18 | ไม่ผ่าน global cap |
| กดสลับโมเดล 12 ครั้งในนาทีแรก | 13 | ไม่ผ่าน |

8s/frame เป็น scenario ทดสอบ demand ไม่ใช่การเปลี่ยนความเร็ว UI ให้ช้าลงแล้วอ้างว่าแก้เสร็จ
Bounded multi-chunk request ยังเป็นข้อกำหนดที่ต้อง implement; route ปัจจุบันมีเฉพาะ PoC JSON bundle
ECMWF full spatial group ก่อน gzip ประมาณ 3.76MB จึงรวมทุก tile เป็น request เดียว
ภายใต้ 2MiB ไม่ได้ ต้องอย่างน้อยสอง requests ใน scenario นี้

### Timeline Playback

โหลดล่วงหน้าเป็นช่วงสั้น ๆ และเล่นจาก memory ที่ผ่าน SHA/session แล้ว
เมื่อ buffer ว่างให้ค้างเฟรมล่าสุดพร้อมสถานะ buffering ไม่วน retry ทุก animation frame
การ scrub ถี่ต้องยกเลิก intent เก่าและรวมคำขอซ้ำ ตาม snapshot/model/time/viewport
การเล่นจาก buffer อาจเร็วได้ แต่การดูเต็ม horizon ที่ยังไม่โหลดมี cold-start latency จริง
ห้ามแสดงว่าข้อมูลครบก่อน chunk ครบ หรือเพิ่ม quota เพื่อให้ demo ลื่น

### Animated Wind

U/V อยู่ใน chunk เดียวกับ rain สำหรับเวลาเดียวกัน
วาดอนุภาค/animation โดยใช้ field ใน memory ไม่เรียก auth/data ทุกเฟรมของลม
ดังนั้นเพดาน protected requests ไม่กำหนด FPS ของอนุภาคโดยตรง
การเปลี่ยนเวลา/viewport ที่ต้องใช้ chunk ใหม่ยังใช้งบ และ FPS จริงต้องวัดบน mobile GPU/CPU

### Model Switching และ concurrent sessions

ใช้ latest-intent/coalescing แทนการส่งทุก tap; render โมเดลใหม่เมื่อผ่าน auth และได้ข้อมูลแล้ว
การกลับไปหาโมเดลที่อยู่ใน memory ยังคงต้องตรวจ session ตาม policy เดิม
เพดาน global หมายความว่าคิว client แต่ละแท็บอย่างเดียวไม่รับประกันว่าไม่ชนกัน
ต้องมี server admission ที่เห็นยอดรวม หรือกำหนด single-review session ในระยะแรก
ไม่แจก auth lease, ไม่แยก quota ต่อแท็บเพื่อหลบ cap และไม่เปลี่ยนเป็น 10 ต่ออุปกรณ์เอง

### Mobile performance

ควรใช้ viewport + interpolation halo, decoded typed arrays และ LRU window สั้น ๆ
ตัวอย่าง full ECMWF ทุกเฟรม float32+bitmap ราว 75MB ก่อน overhead
การ preload ทั้งสองโมเดลพร้อม DOM/renderer อาจใช้ memory สูง จึงไม่ควร preload ทุกเฟรมบนมือถือ
เสนอเริ่มพิจารณา decoded LRU≤24MiB + compressed cache≤8MiB เป็น **ค่าทดลองที่ยังไม่อนุมัติ/วัดจริง**
จำเป็นต้องทดสอบ memory pressure, pan/zoom, decode/render latency และเน็ตช้าบนอุปกรณ์จริงในขั้นถัดไป
M0 นี้ไม่เปิด browser/CDN/tiles หรือทำ network/mobile benchmark เพิ่ม

### เงื่อนไขก่อน Operational playback

- คง 10/minute และจัดสรรคิวรวมให้เหลือช่องสำหรับ heartbeat/control; ไม่ใช้เต็มทั้ง 10 กับ data
- รวม chunks ตาม byte cap และจอง Class A/B/bytes ตามจำนวน objects จริงก่อนอ่าน ไม่คิดเป็น object เดียวเพราะ HTTP เดียว
- Prefetch/LRU/buffering และลดคำขอซ้ำต้องไม่เปลี่ยน session/SHA/revocation checks
- จัดการ 429/Retry-After แบบ bounded wait; ตอนนี้ V2 client fail-closed และปิด view เมื่อ response ไม่สำเร็จ
  จึงต้องออกแบบ UX นี้ก่อนใช้งานจริง ไม่ถือว่า PoC ปัจจุบันมี graceful throttling แล้ว
- ทดสอบร่วมกับ slow network, packet loss, panning, cache eviction, rapid switching และสอง session
  ภายใต้งบ daily/monthly รวม หากไม่พอให้ลด workload/session concurrency และรายงาน ไม่เพิ่ม cap เอง

## Billing และข้อสรุปก่อน M1

รอรอบบิลจริง, Standard storage/GB-month/daily peaks, A/B รวมทุก bucket,
Workers plan/request totals/CPU, GitHub Public visibility/standard runner/billable SKU
รวม Public/LAB V1/auth/PoC/บริการอื่น พร้อม projected usage และ resource inventory ของ LAB เดิม
ไม่ต้องส่งรหัสผ่าน/token/ข้อมูลบัตร

ใช้ approved caps และ account-wide safety reserve 20% ประเมิน:
Public+other+PoC projected storage≤ประมาณ7.46GB-month,
A≤700,000, B≤7,500,000/period และ Free Worker load≤77,000/day
เป็น admission planning ตาม free allowance ที่อ้างไว้ใน runbook ไม่ใช่ hard cap ไปบังคับ Public
เมื่อได้รับข้อมูลจะตรวจ plan/ราคาและ billing cycle ที่ใช้จริงอีกครั้ง ก่อนสรุปว่าเพียงพอหรือไม่
ถ้าไม่พอให้คง Cloud off และรายงานข้อจำกัด ไม่ย้ายภาระหรือเพิ่มค่าใช้จ่ายให้ Public

อนุมัติ M0–M5 ในหลักการไม่ใช่อนุมัติ M1 แต่ละขั้นต้องผ่าน gate และได้รับคำสั่งก่อน
Cloud deployment, downloads, new resources, schedule และ Public integration ยังคงไม่ได้รับอนุญาต

## ไฟล์/ผลการตรวจ

- บันทึก approval: `resource-budget-proposal.json`, `operational_config.json`
- ตรวจ config/จำลอง request trace แบบไม่มี network: `m0_review.py`, `m0-readiness-results.json`
- ปรับ validator/test ให้แยก framework approval จาก activation: `sizing.py`, V2 tests
- ผล regression รอบนี้: **203 tests ผ่าน** (Python 73, main Node 96, gateway Node 34)
- Public 207 ไฟล์และ gateway ที่ deploy อยู่คงเดิม; ไม่แก้ workflow/API/auth/SHA pipeline

```powershell
python -m lab_v2.m0_review
python -m unittest discover -s tests
node --test tests/*.test.js
```

เอกสารข้อเสนอเดิม: [Manual Cloud Test และ Billing Checklist](lab-v2-manual-cloud-readiness.md)
ตัวเลขในเอกสารก่อนหน้านี้เป็นประวัติ; สถานะล่าสุดคือ framework อนุมัติแล้วแต่ execution ยังปิด
