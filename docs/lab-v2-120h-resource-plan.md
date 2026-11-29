# RMWeather LAB V2 — Local Preview และแผนทรัพยากร 120 ชั่วโมง

สถานะ 29 พฤศจิกายน 2026 (Asia/Bangkok): พัฒนาเฉพาะ LAB บน branch
`codex/lab-forecast-v2` ไม่มี push, merge, deploy, forecast download เพิ่ม,
cloud execution, resource creation, preview registration หรือ billing change ในรอบนี้

## เปิดตรวจหน้าจอ

Local Preview: <http://127.0.0.1:8766/> เปิดแท็บ Chrome ไว้ให้ตรวจแล้ว
เข้า RMWeather LAB ด้วย fixture `lab-test` / `preview-only-pass` แล้วเปิด Forecast V2 PoC
เป็นบัญชีทดสอบเฉพาะเครื่อง ไม่ใช่รหัส Production; session หมดอายุให้ login ใหม่
เซิร์ฟเวอร์ยังเปิดไว้ตามคำขอตรวจ Preview และผูกกับ loopback เท่านั้น

```powershell
node lab_v2/preview.mjs --fixture-auth
```

ใช้ cache ที่ดาวน์โหลดสำเร็จแล้ว ไม่เรียก provider เพื่อเติมข้อมูล
ตัวอย่างทั้งสองโมเดลมาจาก run 28 พ.ย. 2026 00 UTC ช่วง +0 ถึง +3 ชั่วโมง
หรือ 07:00–10:00 Bangkok มีเพียงหนึ่งเฟรมบนพื้นที่ 100–101E, 7–8N
ECMWF มี 121 จุด ส่วน GFS มี 25 จุด ปุ่มดูขอบเขตเต็มแสดงตำแหน่งโดเมนเป้าหมาย
โดยไม่เติมฝนนอกพื้นที่ตัวอย่าง ไม่มีการสร้างเฟรม GFS รายชั่วโมงจากข้อมูลฝน 3 ชั่วโมง
Playback จึงยัง disabled; Rain Probability แสดง unavailable เพราะไม่มี ensemble probability
หน้าจอแยกข้อความ “ข้อมูลตัวอย่างจริง” ออกจาก “เป้าหมาย 120 ชั่วโมง” ชัดเจน
ตรวจได้ทั้งฝนเฉลี่ย/สะสม 3 ชม., wind จาก U/V ที่มีอยู่, point popup, model switch และ logout

Preview ใช้ LAB เดิมและ auth implementation เดิมผ่าน test R2 ใน memory
hook ถูกเพิ่มเฉพาะ HTTP response ของ preview ไม่แก้ Public source หรือ gateway ที่ deploy อยู่
ยังไม่ใช่การทดสอบ owner-account cloud integration หรือข้อมูลครบ 5 วัน

## Final Configuration และการแยกงบ

| โมเดล | Grid | ช่วงเวลา | Horizon | Forecast endpoints/run | เป้าหมาย runs/day |
| --- | --- | --- | --- | --- | --- |
| ECMWF IFS | 0.1° | 3 ชม. | 120 ชม. | +3 ถึง +120 = 40 | 2 |
| NOAA GFS | 0.25° | 1 ชม. | 120 ชม. | +1 ถึง +120 = 120 | 2 |

ขอบเขต 82–124°E, 6°S–30°N; endpoints ไม่รวม initial t0
เวลา source run 00/12 UTC เป็นเพียงข้อเสนอ ยังไม่มี schedule เปิดใช้งาน
เวลาข้อมูลที่แสดงใน UI ใช้ Asia/Bangkok

- `lab_v2/config.json`: PoC เดิม **2 รัน/วัน**, 12 MiB/run, ไม่มีสิทธิ์เพิ่มเอง
- `lab_v2/operational_config.json`: แผน Operational แยก namespace **4 รัน/วัน**
  ยัง disabled และ `resource_limits_approved=false`; transfer/storage caps ยังเป็น null
  ตัวเลข 4 ไม่ได้เพิ่มงบ PoC หรือเปิดสิทธิ์ดาวน์โหลดจริง
- Cloud execution, scheduled updates, Public integration และ WeatherNext 3 เป็น false
- Public/LAB V1 ที่ยังมีข้อความหรือ config 168h คงไว้ตาม baseline; เปลี่ยนเฉพาะ LAB V2

## สิ่งที่วัดได้จาก cache จริง

ขนาดต่อหนึ่งเฟรม crop; หน่วย byte ไม่ใช่ขนาด GRIB2 ต้นทาง
gzip level 6 ทำในเครื่อง ไม่เขียน forecast arrays ลงรายงานหรือ repository

| รูปแบบ | ECMWF (121 จุด) | GFS (25 จุด) |
| --- | ---: | ---: |
| JSON เดิมหลัง crop | 4,276 | 1,757 |
| JSON เดิม + gzip | 1,593 | 911 |
| เฉพาะค่า rain/U/V JSON | 3,101 | 582 |
| เฉพาะค่า JSON + gzip | 917 | 212 |
| float32 + validity bitmap | 1,500 | 312 |
| float32 + bitmap + gzip | 864 | 240 |

gzip ไม่สูญเสียข้อมูลของ bytes ที่บีบอัด แต่ float32 เป็นการ cast ตัวเลข
จึงไม่อ้างว่าตรงกับ JSON double ทุกบิต รูปแบบ binary นี้ใช้คำนวณขนาดเท่านั้น
ไม่ได้เปลี่ยน storage protocol ที่ใช้งานอยู่ ตัวอย่างเล็กและมีฝนไม่เป็นศูนย์ทั้งหมด
อัตราบีบอัดข้างบนไม่สามารถรับประกันอัตราของ full domain ได้

## GRIB2 download กับข้อมูลหลัง Crop ต้องคิดแยกกัน

**ECMWF:** วัด transfer เดิม 8,602,222 bytes รวม index และ selected global GRIB fields
index เดิมไม่ได้เก็บขนาดแยก แต่ถูกจำกัด 512 KiB จึงประเมิน selected GRIB ของ sample
ได้ 8,077,934–8,602,222 bytes หากทุก lead มีขนาดเท่า sample คูณ 40 จะได้
**323.12–344.09 MB/run**; sensitivity 0.5–2 เท่าเป็น **161.56–688.18 MB/run**
ไม่ใช่ค่าที่วัดจาก full forecast จริง ขนาดต่างกันตาม packing, field และ lead time
วิธีปัจจุบันอ่าน selected global fields แล้ว crop หลัง decode จึงลด download
ตามสัดส่วนพื้นที่ crop ไม่ได้

**GFS:** regional filtered GRIB ที่เคยวัดมีเพียง **828 bytes** และมี APCP ซ้ำแบบ byte-identical
ขนาด header จึงมีผลสูง ไม่ควรคูณจำนวนจุดอย่างเดียว สมมติ 8–32 packed bits/value
สำหรับ 3 fields บวก header 1 KiB/field และ 120 steps ให้ช่วง **9.19–35.66 MB/run**
เป็น scenario ไม่ใช่ผลวัด GFS hourly full domain (ยังไม่มีข้อมูลนี้)

ไม่ได้เก็บ cropped GRIB2 output แยกไว้ จึงไม่มีตัวเลข cropped-GRIB ที่วัดจริง
ตัวเลขหลัง crop ด้านล่างเป็น decoded field payload ไม่ใช่ไฟล์ GRIB2 re-encoded
หากต้องการวัด cropped GRIB2 โดยตรงจะต้องเพิ่มขั้น encode/measure ภายหลัง

| Decoded domain/run (3 fields rain/U/V) | ECMWF | GFS |
| --- | ---: | ---: |
| Inclusive grid | 421 × 361 | 169 × 145 |
| จำนวนจุด | 151,981 | 24,505 |
| Frames | 40 | 120 |
| float32 bytes | 72,950,880 | 35,287,200 |
| validity bitmap bytes | 2,279,760 | 1,103,040 |
| รวม binary ก่อน gzip | **75.23 MB** | **36.39 MB** |

Rain/U/V เป็นสาม fields ที่มีหลักฐานจาก PoC การทำ GFS rain 3h แบบ rolling จาก hourly
ต้องเพิ่มการตรวจ interval/reset และ warm-up ของชั่วโมงต้น ไม่สมมติว่า PoC ได้ยืนยันแล้ว
Rain Probability ยังไม่มี input จึงไม่รวมในประมาณการ หากอนุมัติ ensemble ภายหลังต้อง sizing ใหม่

## R2 Storage: ข้อเสนอสำหรับคิดขนาด ยังไม่ implement

ใช้ spatial tile ไม่เกิน 240 × 240 จุด, temporal chunk ECMWF 2 frames / GFS 4 frames
เก็บสาม fields และ bitmap รวมกัน จึงมี ECMWF **80 data objects/run**, GFS **30/run**
บวก allowance metadata 4,096 bytes/object ไม่เก็บ global raw GRIB ใน R2
สมมติ 2 runs/day/model และเขียน snapshot ใหม่ครบก่อนเปลี่ยน pointer

หน่วย GB ด้านล่างเป็น decimal ขนาดเฉพาะ V2 payload + metadata allowance
ไม่ใช่ account usage ที่วัดจริง และไม่รวม Public, auth ledger, manifest, object history,
multipart ค้างหรือ retries; ต้องเผื่อส่วนเหล่านี้แยกก่อนอนุมัติ cap

| สมมติ gzip payload เทียบ binary | Output/day (4 runs) | เก็บ current+previous/model + atomic peak | เก็บ 7 วัน + peak | เก็บ 30 วัน + peak |
| --- | ---: | ---: | ---: | ---: |
| 25% | 0.0567 GB | 0.0758 GB | 0.4161 GB | 1.7205 GB |
| 50% | 0.1125 GB | 0.1505 GB | 0.8256 GB | 3.4136 GB |
| 101% (เผื่อ gzip ขยาย) | 0.2264 GB | **0.3027 GB** | **1.6609 GB** | **6.8676 GB** |

แนะนำพิจารณา current+previous/model ก่อน แทน archive 30 วัน แต่ยังไม่เปลี่ยน retention จริง
การเก็บ raw ECMWF 323–344 MB สองรอบ/วัน 30 วัน จะเพิ่มประมาณ 19.4–20.6 GB
โดยยังไม่รวมข้อมูลอื่น จึงไม่อยู่ในแผน R2 ข้างบน

R2 Standard มี free allowance 10 GB-month, Class A 1 ล้าน, Class B 10 ล้าน/เดือน
คิดรวมการใช้งานบัญชี; storage ใช้ค่าเฉลี่ย daily peak ตลอดรอบบิล
Infrequent Access ไม่อยู่ใน free tier และ egress ฟรีไม่ได้ทำให้ storage/operations ฟรี
อ้างอิง [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

## R2 Class A / Class B และความเสี่ยงจากการอ่าน

สมมติเดือน 30 วัน ไม่มี retry/cache/multipart และหนึ่ง LIST page/run:

- Provider GET ประมาณ **560/day**: ECMWF 40 steps × 4 requests × 2 runs,
  GFS 120 filters × 2 runs ตัวเลขนี้ไม่ใช่ R2 reads และ 4 runs ไม่ได้แปลว่า 4 HTTP requests
- Writer: data 220 objects/day, manifest+pointer 8 writes/day,
  quota claims 560/day + reservation/finalization 8/day และ cleanup LIST 4/day
  รวมประมาณ **24,000 Class A/month**, **17,160 Class B/month**
- Full two-model timeline: 110 chunks + 2 manifests + 1 capability = 113 protected requests
  session 30 นาทีมี capability heartbeat อีก 30 = **143 requests/session**
- ถ้ายังคง auth/quota pattern ของ PoC แต่ละ protected request ใช้ ledger PUT 1 ครั้ง (Class A)
  และ R2 GET ได้ถึง 4 ครั้ง (Class B) รวม auth bucket ที่แชร์ด้วย การอ่านจึงมีค่า Class A ด้วย

| Full sessions/day (สองโมเดล, session 30 นาที) | Class A/month รวม writer | Class B/month รวม writer |
| --- | ---: | ---: |
| 10 | 66,900 | 188,760 |
| 100 | 453,000 | 1,733,160 |
| 1,000 | 4,314,000 | 17,177,160 |

1,000 sessions/day เกิน allowance ทั้งสองชนิดก่อนรวม Public
failed CAS/retry, login/logout, extra polling, monitoring และการใช้บัญชีเดิมเพิ่มตัวเลขได้
current PoC มี cap 120 protected reads/day และ 10/minute จึงรองรับหนึ่ง full review
ตาม scenario 143 requests ไม่ได้ ต้องออกแบบ Operational budget/protocol ใหม่อย่างชัดเจน
ห้ามยก cap PoC โดยถือว่า Operational 4 runs/day อนุมัติแล้ว

## GitHub Actions, CPU/RAM/disk และสิ่งที่ยังไม่ได้วัด

ประเมิน source input ECMWF ตาม proxy + GFS scenarios อยู่ประมาณ 0.665–0.760 GB/day
หรือ sensitivity กว้างประมาณ 0.342–1.448 GB/day ยังไม่รวม index/HTTP overhead/retries
ไม่มี download นี้เกิดขึ้นจริงในรอบนี้

ECMWF global decoded grid ประมาณ 6.48 ล้านจุด: สาม float64 arrays ราว 155.6 MB
เพิ่มอีก field/buffer/native decoder อาจใช้หลายร้อย MB ต้อง stream ทีละ step/chunk
ไม่ถือ global fields ของทั้ง 40 steps พร้อมกัน ไม่ได้วัด peak RSS, CI runtime หรือ CPU
ของ full domain จาก sample เล็กนี้ จึงยังยืนยัน timeout และ disk cap ของ Operational ไม่ได้
ถ้าหนึ่ง run ใช้ T นาที เป้าหมาย 4 runs/day คือ 120T runner-minutes/30 วัน

Standard GitHub-hosted runner ใน Public repository ใช้งานฟรีตาม
[เอกสาร GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
แต่ต้องตรวจว่า repository และ runner ที่รันจริงตรงเงื่อนไข
ไม่ใช้ larger runner, private-repository paid minutes, artifact retention หรือ Actions cache เพิ่ม
workflow PoC เดิมเป็น manual only; workflow Operational เต็มรูปแบบยังไม่เปิดหรือสร้าง schedule
ไม่ merge workflow สู่ default branch เพื่อให้ปุ่ม dispatch ปรากฏเอง

## เจ้าของต้องตรวจ Dashboard อะไรก่อนยืนยัน Zero Additional Cost

ตรวจบัญชีเจ้าของ resource ที่ใช้จริง ไม่ใช่เพียงโดเมนหรือหนึ่ง bucket
ยังไม่มีการอ่าน owner billing ในรอบนี้ จึงยังยืนยัน cloud เพิ่ม 0 บาทไม่ได้

### Cloudflare

1. **Manage Account → Billing → Billable Usage** (ถ้าบัญชีมีเมนูนี้): เลือกรอบบิลปัจจุบัน
   ตรวจ total usage, billable usage/cost และแนวโน้ม projected spend ของ R2/Workers
   เทียบกับ Public baseline เพื่อแยกค่าเพิ่มของ LAB
   [ตำแหน่งเมนูจาก Cloudflare](https://developers.cloudflare.com/changelog/post/2026-04-13-billable-usage-dashboard-and-budget-alerts/)
2. **R2 Object Storage → ทุก bucket ที่ใช้ในบัญชี → Metrics**:
   ตั้งช่วงเวลาให้ครอบคลุมรอบบิล (ค่าเริ่มต้นอาจเป็นเพียง 24h)
   เลือก **Request count** ไม่ใช้ requests/second มาคูณแทนยอดบิล
   รวม Standard storage/GB-month, Class A และ Class B ของ Public, LAB V1,
   auth/quota storage และ resource อื่นในบัญชี ตรวจ multipart/object retention ด้วย
   [R2 Metrics](https://developers.cloudflare.com/r2/platform/metrics-analytics/)
3. ตรวจ storage class เป็น Standard และสรุป allowance ที่เหลือหลัง Public + other usage
   + V2 scenario + headroom ที่ตกลง ไม่ใช้พื้นที่ว่างปัจจุบันอย่างเดียวแทน GB-month
4. **Workers & Pages → gateway เดิม → Metrics/Settings** และ Billing:
   ตรวจ Free/Paid plan, requests, CPU/limits และค่าเพิ่มรวมบัญชี ห้ามอัปเกรด plan
   ถ้า Free limit หมด Public ต้องได้สิทธิ์ก่อน LAB และต้องหยุด LAB ก่อนกระทบ Public
5. Cloudflare Budget Alert เป็นแจ้งเตือน projected spend ไม่ใช่ hard cap 0 บาท
   และ threshold ต้องมากกว่า $0 จึงใช้แทน server-side allowance/cap ไม่ได้
   ไม่เปิด billing/alert ใหม่ในรอบนี้

### GitHub

1. ตรวจ repository เป็น **Public** และ YAML job ใช้ standard `ubuntu-latest`
   ไม่ใช่ larger/self-hosted paid service หรือ private repo ที่มี billable minutes
2. บัญชีบุคคลเปิด <https://github.com/settings/billing> → **Usage / Metered usage**;
   ถ้าเป็นองค์กรใช้ **Settings → Billing & Licensing** ขององค์กรเจ้าของ repo
   เลือกรอบบิล กรอง **Actions + repository** และ group by **SKU**
   ตรวจ billable amount/minutes, Actions storage, artifacts/cache และค่าเพิ่มเป็น 0
   [วิธีดู usage](https://docs.github.com/en/billing/how-tos/products/view-productlicense-use)
3. ตรวจ **Budgets and alerts** รวมเงื่อนไข **Stop usage when budget limit reached**
   ที่มีให้ใช้: alert อย่างเดียวไม่ได้หยุดค่าใช้จ่าย
   อย่าปรับ account-wide budget จนหยุด Public; หากจะเพิ่ม guard ต้อง scoped LAB
   และยืนยันก่อนว่า UI รองรับวงเงิน/พฤติกรรมที่ต้องการ
   [GitHub budgets](https://docs.github.com/en/billing/how-tos/set-up-budgets)
4. ตรวจไม่มี artifact/cache upload, Pages/APK deployment permission หรือ paid SKU แฝง
   ไม่มีการซื้อเครดิต Codex หรือ service subscription เพิ่ม

ข้อมูลที่ส่งกลับมาประเมินได้คือยอด storage, A/B, ช่วงรอบบิล, plan/runner type,
billable cost และ Public baseline โดยปิด account IDs/ข้อมูลชำระเงินได้
ไม่ต้องส่ง password, token, Secret หรือเลขบัตร

## ก่อนดำเนินการจริง ยังต้องอนุญาตและพิสูจน์อะไร

1. หลักฐาน account-wide Cloudflare/GitHub headroom และค่าเพิ่ม 0 บาทตามรายการข้างบน
2. อนุมัติ Operational download/storage/read/write caps, retention และ resource headroom
   แยกจาก PoC; ทดสอบ protocol chunks, missing/reset handling, kill switch และ regression
3. อนุญาต cloud execution อย่างชัดเจน แล้วจึงพิจารณา manual full-domain test ภายใต้งบใหม่
   ไม่ถือว่ารายงานนี้อนุญาต download/upload หรือสร้าง bucket/token/environment เพิ่ม
4. อนุมัติ Scheduled Updates แยกหลังทดสอบผ่าน และ Public push/merge/deploy แยกต่างหาก
5. WeatherNext 3 ยังคงข้ามจนเจ้าของยืนยันสิทธิ์

หากพิสูจน์ค่าเพิ่ม 0 บาทไม่ได้ ให้คง execution off และพัฒนาจาก cache ต่อ
Public ไม่ต้องพึ่ง V2, ไม่มีการเปลี่ยน gateway ที่ deploy อยู่หรือ Public datasets
Rollback: หยุด local preview และย้อนเฉพาะ commit LAB V2 บน branch นี้
โดยไม่ reset/ลบ Public cache, storage, workflow หรือ credentials

## ไฟล์และการทำซ้ำแบบ Offline

Config: `lab_v2/config.json`, `policy.py`, `operational_config.json`
Preview: `lab_v2/preview.mjs`, `ui.js`
Sizing: `lab_v2/sizing.py`, `resource-estimate.json`, `tests/test_lab_v2_sizing.py`
รายงานนี้และ status เดิมเป็นเอกสาร LAB เท่านั้น

```powershell
python -m lab_v2.sizing
python -m unittest discover -s tests
node --test tests/*.test.js
```

`resource-estimate.json` มีเฉพาะตัวเลข sizing ไม่มี forecast arrays หรือ credentials
data cache และ local budget ยัง ignored เหมือนเดิม

ผลตรวจรอบนี้: **181 tests ผ่าน** (Python 59, main Node 92, gateway Node 30)
รวม baseline comparison ของ Public เดิม 207 ไฟล์ และ deployed gateway/build entry
syntax checks ของ UI/preview และ `git diff --check` ผ่าน
การทดสอบใช้ fixtures/local data ไม่มี forecast provider download เพิ่ม
Repository gateway ไม่มี diff ใหม่ในรอบนี้
