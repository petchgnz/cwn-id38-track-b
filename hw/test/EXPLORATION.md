# บันทึกผลการสำรวจเว็บ (Exploratory Testing) · ShopSnap (แทร็ก B)

- **วันที่สำรวจ:** 22 ธันวาคม 2569 (09:48–09:59 น. เวลา Asia/Bangkok / 02:48–02:59 UTC)
- **เว็บที่สำรวจ:** `http://127.0.0.1:3431` · โหมดจำลอง (`AI_MODE=mock` · `STUDENT_TAG=hw-38b-efupa7` · `BUG_MODE=0`)
- **เครื่องมือ:** `playwright-cli` โดยแยก session ต่อ Charter (`-s=ch1` · `-s=ch2` · `-s=ch3` · `-s=ch4`) · รีเซ็ตฐานข้อมูลก่อนเริ่มแต่ละ Charter ด้วย `POST /api/test/reset` (หัวข้อ `X-Test-Key` ตาม `hw/docs/TEST-DATA.md`) และปิดทุก session ด้วย `playwright-cli close-all` พร้อมลบโฟลเดอร์ `.playwright-cli/` เมื่อจบงาน
- **อ้างอิง Charter:** [`hw/test/CHARTERS.md`](CHARTERS.md) · ข้อมูลทดสอบ [`hw/docs/TEST-DATA.md`](../docs/TEST-DATA.md) · ข้อกำหนด [`hw/docs/REQUIREMENTS.md`](../docs/REQUIREMENTS.md) · การออกแบบ [`hw/docs/DESIGN.md`](../docs/DESIGN.md)

## ภาพรวมผลการสำรวจ

| Charter | Session | บทบาท / บัญชีที่ลอง | BR ที่ตรวจ | ตรงตามคาด | ข้อสังเกต / สิ่งผิดปกติ | ลองไม่ได้ในเบราว์เซอร์ (ส่งต่อ Unit Test) |
|---|---|---|---|---|---|---|
| **CH-1** สิทธิ์ 3 บทบาทและการเข้าถึงหน้า | `ch1` | ไม่ล็อกอิน · `staff1` · `staff2` · `reviewer1` · `admin1` | BR-G12 | ครบทุกจุด | 3 ข้อสังเกตย่อย (ดูด้านล่าง) | — |
| **CH-2** การส่งชุดงาน ชุดด่วน และคิว | `ch2` | `staff1` · `admin1` | BR-G1 – G6 | ครบทุกจุด | ไม่พบข้อผิดพลาดเชิงกติกา | G5 timeout 59/60/61 s · G4 unit streak · G6 `n=16/17` |
| **CH-3** ค่าขอบกติกาสถานะ R1–R4 และ G7 | `ch3` | `staff1` | BR-R1 – R4 · G7 | ครบ 26 กรณี | 1 ข้อสังเกต (`data-*` ไม่มี `data-conf`/`data-desc-len`) | logprobs หลาย token · JSON เสีย · `desc_len` ภาษาไทย/trim |
| **CH-4** หน้าผลลัพธ์ แก้ผล รายงาน CSV และ telemetry | `ch4` | `staff1` · `staff2` · `reviewer1` · `admin1` | BR-G8 – G12 | ครบทุกจุด | 2 ข้อสังเกตย่อย (ดูด้านล่าง) | ปัดครึ่งขึ้น 59.94/59.95 (10,000 ชิ้น) · เขตเวลารอบเที่ยงคืน UTC+7 |

---

## CH-1 · สิทธิ์ 3 บทบาทและการเข้าถึงหน้า

**อ้างอิง:** FR-01 · FR-02 · FR-13 · FR-17 · FR-18 · BR-G12 · US-01 · US-14

### ผลที่คาด (ก่อนสำรวจ)

- ผู้ที่ยังไม่ล็อกอินพิมพ์ URL `/submit` · `/results` · `/report` · `/telemetry` โดยตรง ต้องถูกพากลับ `/login`
- ล็อกอินด้วยรหัสผิดหรือผู้ใช้ที่ไม่มีอยู่จริง ต้องแสดงข้อความใน `[data-testid="login-error"]` และไม่เปิดเผยว่าชื่อผู้ใช้นั้นมีอยู่ในระบบหรือไม่
- `staff1` (ร้าน `U1`) เข้า `/submit` และ `/results` เห็นเฉพาะแถว `data-unit="U1"` ไม่มีปุ่ม `override-open` เข้า `/report` และ `/telemetry` ไม่ได้ และเรียก `POST /api/items/:id/override` โดยตรงได้ HTTP 403
- `staff2` (ร้าน `U2`) สลับบัญชีในแท็บเดียวกัน เห็นเฉพาะแถว `data-unit="U2"` ไม่เห็นแถวของ `U1` เข้า `/report` และ `/telemetry` ไม่ได้
- `reviewer1` เห็นแถวของทุกร้าน (`U1` และ `U2`) มีปุ่ม `override-open` เข้า `/report` ได้ และเข้า `/submit` · `/telemetry` ไม่ได้
- `admin1` เข้าได้เฉพาะ `/telemetry` เข้า `/submit` · `/results` · `/report` ไม่ได้ และเรียก API ส่งงาน/แก้ผล/ดูผล/ดูรายงานได้ HTTP 403
- ทุกหน้า (`/login` · `/submit` · `/results` · `/report` · `/telemetry`) มี `[data-testid="build-stamp"]` แสดง `STUDENT_TAG` · `AI_MODE` · commit · เวลา UTC

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
curl -s -X POST http://127.0.0.1:3431/api/test/reset -H "X-Test-Key: <TEST_KEY>"
playwright-cli -s=ch1 open --config=.playwright-cli/cli.config.json http://127.0.0.1:3431/login
playwright-cli -s=ch1 snapshot
playwright-cli -s=ch1 console
# ตรวจเส้นทางโดยไม่ล็อกอิน
for p in /submit /results /report /telemetry; do
  playwright-cli -s=ch1 goto "http://127.0.0.1:3431$p"
  playwright-cli -s=ch1 eval "() => location.pathname" --raw
done
# ตรวจรหัสผ่านผิด และผู้ใช้ไม่มีในระบบ
playwright-cli -s=ch1 fill f4e21 staff1
playwright-cli -s=ch1 fill f4e24 Wrong-Pass
playwright-cli -s=ch1 click f4e25
playwright-cli -s=ch1 fill f4e21 unknown_user
playwright-cli -s=ch1 fill f4e24 <TEST_PASS>
playwright-cli -s=ch1 click f4e25
# ล็อกอินสลับบทบาท staff1 -> staff2 -> reviewer1 -> admin1, อัปโหลด, ตรวจ route/API/logout
playwright-cli -s=ch1 run-code "<ตรวจ staff1, staff2, reviewer1, admin1, API 403 และปุ่มออกจากระบบ>"
playwright-cli -s=ch1 close
```

### ผลที่พบ (จากการสำรวจจริง)

| รายการที่สำรวจ | ผลที่พบจริง | เทียบผลที่คาด |
|---|---|---|
| ไม่ล็อกอินเข้า `/submit`, `/results`, `/report`, `/telemetry` | ทุกเส้นทางถูก redirect กลับ `/login` | ตรงตามคาด |
| ล็อกอินรหัสผิด (`staff1` / `Wrong-Pass`) | ค้างหน้า `/login` · `login-error` แสดง `"ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"` | ตรงตามคาด |
| ล็อกอินผู้ใช้ไม่มีอยู่จริง (`unknown_user`) | ค้างหน้า `/login` · `login-error` แสดงข้อความกลางแบบเดียวกัน `"ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"` (ไม่เปิดเผยการมีอยู่ของบัญชี) | ตรงตามคาด |
| `staff1` (`U1`) เมนู · ส่งงาน · `/results` · สิทธิ์ | เปิดมาที่ `/submit` · เมนูมี `ส่งงาน`, `ผลการตรวจ`, `ออกจากระบบ` · ส่ง `kA_f90_d100.jpg` แล้วเห็นแถว `data-unit="U1"`, `data-status="OK"`, ไม่มี `override-open` · เข้า `/report` และ `/telemetry` ถูกพากลับ `/login` · เรียก `POST /api/items/1/override` ได้ HTTP `403` (`{"error":"ไม่มีสิทธิ์แก้ผลการตรวจ"}`) | ตรงตามคาด |
| สลับบัญชีเป็น `staff2` (`U2`) ในแท็บเดียวกัน | ล็อกอินทับที่ `/login` สำเร็จโดยไม่ค้างสิทธิ์เดิม · ส่ง `kA_f79_d100.jpg` แล้วใน `/results` เห็นเฉพาะแถวของ `U2` (1 แถว, `WARN`, ไม่มี `override-open`) ไม่เห็นแถว `U1` · เข้า `/report`, `/telemetry` ถูกพากลับ `/login` | ตรงตามคาด |
| สลับบัญชีเป็น `reviewer1` | เปิดมาที่ `/results` · เมนูมี `ผลการตรวจ`, `รายงานรายวัน`, `ออกจากระบบ` · เห็นทั้ง `U2` และ `U1` ครบ 2 แถวพร้อมปุ่ม `override-open` · เปิด `/report` ได้ มี 2 `report-row` และปุ่ม `report-export-csv` · เข้า `/submit`, `/telemetry` ถูกพากลับ `/login` | ตรงตามคาด |
| สลับบัญชีเป็น `admin1` | เปิดมาที่ `/telemetry` · เมนูมี `สถานะระบบ`, `ออกจากระบบ` · เห็น `telemetry-pending="0"` และ `upstream-row` · เข้า `/submit`, `/results`, `/report` ถูกพากลับ `/login` · เรียก API `POST /api/items/1/override` ได้ `403`, `POST /api/batches` ได้ `403`, `GET /api/results` ได้ `403`, `GET /api/report` ได้ `403`, `GET /api/telemetry` ได้ `200` | ตรงตามคาด |
| ปุ่ม `ออกจากระบบ` | กดแล้วพากลับ `/login` และเมื่อเข้า `/telemetry` ซ้ำถูกพากลับ `/login` (session ถูกล้างจริง) | ตรงตามคาด |
| `build-stamp` ทุกหน้า | พบครบทั้ง 5 หน้า (`/login`, `/submit`, `/results`, `/report`, `/telemetry`) รูปแบบ `hw-38b-efupa7 · mock · dev · 2026-12-22T02:51:05Z UTC` | ตรงตามคาด (มีข้อสังเกตเรื่อง `dev`) |

**สิ่งผิดปกติ / ข้อสังเกตที่พบใน CH-1:**
1. **Console error 404 `/favicon.ico`:** พบ `[ERROR] Failed to load resource: the server responded with a status of 404 (Not Found) @ /favicon.ico` ใน console ของเบราว์เซอร์ (ไม่กระทบฟังก์ชันหลัก แต่ควรรู้ไว้หากชุดทดสอบตรวจ console errors)
2. **`build-stamp` แสดง commit เป็น `dev`:** ในโหมดจำลองปัจจุบันส่วนรหัส commit แสดงคำว่า `dev` แทนรหัส git commit สั้น (ไม่ขัดโหมดจำลอง แต่ก่อนส่งงานจริงควรตรวจให้ build ส่งค่า git short SHA เข้าไป)
3. **การ redirect หน้าไม่มีสิทธิ์:** เมื่อผู้ใช้ที่ล็อกอินอยู่แล้วเข้า URL ของบทบาทอื่น เว็บพาไป `/login` โดย session cookie เดิมยังไม่ถูกล้าง (สอดคล้อง FR-02 ที่ระบุให้พากลับ `/login` หรือได้ 403)

### สรุป CH-1

สิทธิ์ทั้ง 3 บทบาท การแยกข้อมูลระหว่าง `U1`/`U2` การป้องกัน API 403 และการแสดง `build-stamp` ครบทุกหน้า ทำงานตรงตาม FR-01 · FR-02 · FR-13 · FR-17 · FR-18 และ BR-G12 ทุกข้อ ไม่พบการรั่วไหลของข้อมูลข้ามร้านหรือสิทธิ์เกินบทบาท

---

## CH-2 · การส่งชุดงาน ชุดด่วน และคิว

**อ้างอิง:** FR-03 – FR-10 · FR-19 · FR-20 · BR-G1 · G2 · G3 · G4 · G5 · G6 · US-02 – US-07

### ผลที่คาด (ก่อนสำรวจ)

- **G1 (ขนาดชุด):** ส่ง 0 หรือ 31 ไฟล์ → ปฏิเสธทั้งชุด (HTTP 422 + `submit-error` และไม่เพิ่มแถวใหม่) · ส่ง 1, 29, 30 ไฟล์ → รับ (HTTP 201)
- **G2 (ขนาดและชนิดไฟล์):** PNG 5,242,879 และ 5,242,880 ไบต์ (ส่งคู่กับ `kA_f90_d100.jpg`) → รับทั้งชุด · PNG 5,242,881 ไบต์ / `fake.jpg` (ข้อความ ASCII) / `doc.pdf` (ส่งคู่กับ `kA_f90_d100.jpg`) → ปฏิเสธทั้งชุด (ไม่รับแม้ไฟล์ที่ดีในชุดเดียวกัน)
- **G3 (ชุดด่วน):** ติ๊ก `submit-urgent` ส่ง 4 และ 5 ไฟล์ → รับพร้อม `data-urgent="true"` · ส่ง 6 ไฟล์ → ปฏิเสธทั้งชุด
- **G4 (ลำดับ 4 : 1):**
  - หยุด Dispatcher → ส่งปกติ 10 (`n01`–`n10`) + ด่วน 5 (`u01`–`u05`) + ด่วน 5 (`u06`–`u10`) → เปิด: `data-seq` 1–4 เป็นด่วน · 5 เป็นปกติ `n01` · 6–9 เป็นด่วน · 10 เป็นปกติ `n02` · 11–12 เป็นด่วน · 13–20 เป็นปกติ `n03`–`n10`
  - หยุด Dispatcher → ส่งด่วน 5 + ด่วน 1 (ไม่มีปกติรอ) → เปิด: `data-seq` 1–6 เป็นด่วนติดกันทั้งหมดตามลำดับที่ส่ง
- **G5 (ลองซ้ำ 3 ครั้ง):** `good` → `OK` (`attempts="1"`) · `fail2` → `OK` (`attempts="3"`) · `poison` → `ERROR` (`attempts="3"` และไม่มีครั้งที่ 4)
- **G6 (เพดาน 200 + 429):** หยุด Dispatcher → เติมปกติ 199 → +1 (`P+n=200`) รับ · +1 (`201`) → HTTP 429 + `Retry-After: 60` · +8 (`208`) → 429 + `Retry-After: 60` · +9 (`209`) → 429 + `Retry-After: 120` · ชุดด่วน 5 รายการยังรับได้ และ `telemetry-pending` คงอยู่ที่ `200` (ไม่นับงานด่วน)

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
curl -s -X POST http://127.0.0.1:3431/api/test/reset -H "X-Test-Key: <TEST_KEY>"
playwright-cli -s=ch2 open --config=.playwright-cli/cli.config.json http://127.0.0.1:3431/login
# ส่วนที่ 1: ทดสอบ G1 (0/1/29/30/31), G2 (5,242,879/80/81 + fake.jpg + doc.pdf), G3 (ด่วน 4/5/6)
playwright-cli -s=ch2 run-code "<ล็อกอิน staff1, หยุด dispatcher และส่งชุดทดสอบ G1, G2, G3 พร้อมตรวจ HTTP status, submit-error และจำนวนแถว>"
# ส่วนที่ 2: ทดสอบ G4 (4:1 ทั้งแบบมีปกติรอและไม่มีปกติรอ) และ G5 (good, fail2, poison)
playwright-cli -s=ch2 run-code "<ทดสอบ G4 data-seq และ G5 data-attempts>"
# ส่วนที่ 3: ทดสอบ G6 (P=199 -> 200 -> 201/208/209 -> ด่วน 5 -> ตรวจ /telemetry ด้วย admin1)
playwright-cli -s=ch2 run-code "<ทดสอบ G6 เพดาน 200, 429, Retry-After และ telemetry-pending>"
playwright-cli -s=ch2 close
```

### ผลที่พบ (จากการสำรวจจริง)

| กติกา | กรณีที่ทดสอบ | ผลที่พบจริง (HTTP · ข้อความ · จำนวนแถว / ค่า attribute) | เทียบผลที่คาด |
|---|---|---|---|
| **G1** | 0 ไฟล์ | HTTP `422` · `submit-error`: `"ต้องส่งชุดละ 1–30 ไฟล์ (ส่งมา 0)"` · แถวรวม `0` | ตรงตามคาด |
| **G1** | 1 / 29 / 30 ไฟล์ | HTTP `201` ทุกชุด · แถวรวม `1` → `30` → `60` | ตรงตามคาด |
| **G1** | 31 ไฟล์ | HTTP `422` · `submit-error`: `"ต้องส่งชุดละ 1–30 ไฟล์ (ส่งมา 31)"` · แถวรวมคง `60` (ปฏิเสธทั้งชุด) | ตรงตามคาด |
| **G2** | `size_under.png` (5,242,879 B) + ไฟล์ดี | HTTP `201` · แถวรวม `2` | ตรงตามคาด |
| **G2** | `size_exact.png` (5,242,880 B) + ไฟล์ดี | HTTP `201` · แถวรวม `4` | ตรงตามคาด |
| **G2** | `size_over.png` (5,242,881 B) + ไฟล์ดี | HTTP `422` · `"ไฟล์ size_over.png ใหญ่เกิน 5 MB (5242881 ไบต์)"` · แถวรวมคง `4` | ตรงตามคาด |
| **G2** | `fake.jpg` (ข้อความ ASCII) + ไฟล์ดี | HTTP `422` · `"ไฟล์ fake.jpg ไม่ใช่ภาพ JPG หรือ PNG"` · แถวรวมคง `4` (ตรวจ magic bytes จริง) | ตรงตามคาด |
| **G2** | `doc.pdf` + ไฟล์ดี | HTTP `422` · `"ไฟล์ doc.pdf ไม่ใช่ภาพ JPG หรือ PNG"` · แถวรวมคง `4` | ตรงตามคาด |
| **G3** | ด่วน 4 / 5 ไฟล์ | HTTP `201` · แถวรวม `4` → `9` · ทุกแถวมี `data-urgent="true"` | ตรงตามคาด |
| **G3** | ด่วน 6 ไฟล์ | HTTP `422` · `"ชุดด่วนส่งได้ไม่เกิน 5 ไฟล์ (ส่งมา 6)"` · แถวรวมคง `9` | ตรงตามคาด |
| **G4** | ปกติ 10 + ด่วน 5 + ด่วน 5 | ลำดับ `data-seq`: 1–4=`u01`–`u04` (ด่วน), **5=`n01` (ปกติ)**, 6–9=`u05`–`u08` (ด่วน), **10=`n02` (ปกติ)**, 11–12=`u09`–`u10` (ด่วน), 13–20=`n03`–`n10` (ปกติ) | ตรงตามคาดทุกตำแหน่ง |
| **G4** | ด่วน 5 + ด่วน 1 (ไม่มีปกติรอ) | `data-seq` 1–6 = `u01`–`u06` (`data-urgent="true"`) เรียงตามลำดับรับทั้งหมด | ตรงตามคาด |
| **G5** | ชุด 3 ไฟล์ (`good`, `fail2`, `poison`) | `good` → `OK` (`attempts="1"`, `seq="1"`) · `fail2` → `OK` (`attempts="3"`, `seq="2"`) · `poison` → `ERROR` (`original="ERROR"`, `attempts="3"`, `seq="3"`) · รอเพิ่ม 2.5 วินาที `attempts` ยังคง `3` | ตรงตามคาด |
| **G6** | เติมปกติ 30×6 + 19 = 199 แล้ว +1 (`200`) | HTTP `201` ทุกชุด · แถวรวม `199` → `200` | ตรงตามคาด |
| **G6** | ปกติ +1 (`201`) | HTTP `429` · `Retry-After: 60` · `submit-error`: `"คิวงานปกติเต็ม (ค้าง 200 รายการ) · ลองใหม่ใน 60 วินาที"` · แถวรวมคง `200` | ตรงตามคาด |
| **G6** | ปกติ +8 (`208`) | HTTP `429` · `Retry-After: 60` · แถวรวมคง `200` | ตรงตามคาด |
| **G6** | ปกติ +9 (`209`) | HTTP `429` · `Retry-After: 120` · `submit-error`: `"คิวงานปกติเต็ม (ค้าง 200 รายการ) · ลองใหม่ใน 120 วินาที"` · แถวรวมคง `200` | ตรงตามคาด |
| **G6** | ด่วน 5 ขณะ `P=200` + ดู `/telemetry` | HTTP `201` · แถวรวมเป็น `205` · หน้า `/telemetry` แสดง `telemetry-pending = 200` | ตรงตามคาด |

**สิ่งผิดปกติ / ข้อสังเกตที่พบใน CH-2:**
- ไม่พบข้อผิดพลาดเชิงกติกาใน G1–G6 · ข้อความ error ชัดเจนระบุชื่อไฟล์/ขนาด/เวลารอเป็นภาษาไทย และปฏิเสธแบบ atomic ทุกกรณี
- **ส่วนที่ทดสอบผ่านเบราว์เซอร์ไม่ได้และควรครอบคลุมด้วย Unit Test ใน `TEST-PLAN.md`:** กรณี G5 timeout ที่ 59 s / 60 s / 61 s และกรณีล้มเหลวครั้งที่ 1 สำเร็จครั้งที่ 2 (`attempts=2`), กรณี G6 `n=16 → 120` / `n=17 → 180`

### สรุป CH-2

กติกากลาง G1–G6 (ขนาดชุด, ขนาดและ magic bytes ของไฟล์, ชุดด่วน, การจัดคิว 4 : 1, ลองซ้ำสูงสุด 3 ครั้ง และเพดานคิว 200 พร้อม 429 / `Retry-After`) ผ่านทุกจุดขอบโดยไม่มีการรับบางส่วนหรือ off-by-one error

---

## CH-3 · ค่าขอบของกติกาสถานะ R1–R4 และ G7

**อ้างอิง:** FR-11 · FR-12 · FR-20 · BR-R1 · R2 · R3 · R4 · BR-G7 · US-08 – US-13

### ผลที่คาด (ก่อนสำรวจ)

- **R1 (ความมั่นใจหมวดหมู่):** `f49` → `ALERT` · `f50`, `f51`, `f79` → `WARN` · `f80`, `f81` → `OK`
- **R2 (ความยาวคำบรรยาย L):** `d19`, `d201` → `WARN` · `d20`, `d21`, `d199`, `d200` → `OK`
- **R3 (หมวดหมู่):** `kP` (`Personal Care`) → `WARN` · `kA` (`Apparel`), `kC` (`Accessories`), `kF` (`Footwear`) → `OK`
- **R4 (ด้านสั้นของภาพ S):** ภาพ `49 × 80` → `INVALID` · ภาพ `80 × 49` (สลับแนวตั้ง-แนวนอนเพื่อยืนยันว่าใช้ด้านสั้นไม่ใช่ด้านกว้าง) → `INVALID` · `50 × 80` → `OK` · `51 × 80` → `OK`
- **G7 (ลำดับความสำคัญ `INVALID > ALERT > WARN > OK`):** `kP_f40_d100` → `ALERT` · `kA_f40_d100` (49 × 80) → `INVALID` · `kP_f90_d19` → `WARN`
- **Mock รูปแบบพิเศษ:** `shirt.jpg` → ค่าตั้งต้น (`Apparel`, `90`, `100`) `OK` · `kA_f80_d100_a.jpg` → `OK` · `kC_f79_d100.png` → `WARN`

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
curl -s -X POST http://127.0.0.1:3431/api/test/reset -H "X-Test-Key: <TEST_KEY>"
playwright-cli -s=ch3 open --config=.playwright-cli/cli.config.json http://127.0.0.1:3431/login
# ส่งชุดที่ 1 (21 ไฟล์ 60×80: R1, R2, R3, G7 และ mock รูปแบบพิเศษ)
# รีเซ็ตแล้วส่งชุดที่ 2 (5 ไฟล์แยกขนาดจริง: 49×80, 50×80, 51×80, 80×49 และ 49×80 แบบ f40)
playwright-cli -s=ch3 run-code "<ล็อกอิน staff1 ส่งทั้ง 2 ชุด รอประมวลผลเสร็จ ตรวจ data-* และ /api/results>"
playwright-cli -s=ch3 close
```

### ผลที่พบ (จากการสำรวจจริง)

| กลุ่ม | ไฟล์ / ขนาดภาพ (px) | ค่าที่แปลงได้ (`category`, `conf_pct`, `desc_len`, `short_side_px`) | `data-status` ที่พบ | เทียบผลที่คาด |
|---|---|---|---|---|
| **R1** | `kA_f49_d100.jpg` (60×80) | `Apparel`, `49`, `100`, `60` | `ALERT` | ตรงตามคาด |
| **R1** | `kA_f50_d100.jpg` (60×80) | `Apparel`, `50`, `100`, `60` | `WARN` | ตรงตามคาด |
| **R1** | `kA_f51_d100.jpg` (60×80) | `Apparel`, `51`, `100`, `60` | `WARN` | ตรงตามคาด |
| **R1** | `kA_f79_d100.jpg` (60×80) | `Apparel`, `79`, `100`, `60` | `WARN` | ตรงตามคาด |
| **R1** | `kA_f80_d100.jpg` (60×80) | `Apparel`, `80`, `100`, `60` | `OK` | ตรงตามคาด |
| **R1** | `kA_f81_d100.jpg` (60×80) | `Apparel`, `81`, `100`, `60` | `OK` | ตรงตามคาด |
| **R2** | `kA_f90_d19.jpg` (60×80) | `Apparel`, `90`, `19`, `60` | `WARN` | ตรงตามคาด |
| **R2** | `kA_f90_d20.jpg` (60×80) | `Apparel`, `90`, `20`, `60` | `OK` | ตรงตามคาด |
| **R2** | `kA_f90_d21.jpg` (60×80) | `Apparel`, `90`, `21`, `60` | `OK` | ตรงตามคาด |
| **R2** | `kA_f90_d199.jpg` (60×80) | `Apparel`, `90`, `199`, `60` | `OK` | ตรงตามคาด |
| **R2** | `kA_f90_d200.jpg` (60×80) | `Apparel`, `90`, `200`, `60` | `OK` | ตรงตามคาด |
| **R2** | `kA_f90_d201.jpg` (60×80) | `Apparel`, `90`, `201`, `60` | `WARN` | ตรงตามคาด |
| **R3** | `kP_f90_d100.jpg` (60×80) | `Personal Care`, `90`, `100`, `60` | `WARN` | ตรงตามคาด |
| **R3** | `kA_f90_d100.jpg` (60×80) | `Apparel`, `90`, `100`, `60` | `OK` | ตรงตามคาด |
| **R3** | `kC_f90_d100.jpg` (60×80) | `Accessories`, `90`, `100`, `60` | `OK` | ตรงตามคาด |
| **R3** | `kF_f90_d100.jpg` (60×80) | `Footwear`, `90`, `100`, `60` | `OK` | ตรงตามคาด |
| **R4** | `kA_f90_d100.jpg` (**49×80**) | `Apparel`, `90`, `100`, `49` | `INVALID` | ตรงตามคาด |
| **R4** | `kA_f90_d100.jpg` (**50×80**) | `Apparel`, `90`, `100`, `50` | `OK` | ตรงตามคาด |
| **R4** | `kA_f90_d100.jpg` (**51×80**) | `Apparel`, `90`, `100`, `51` | `OK` | ตรงตามคาด |
| **R4** | `kA_f90_d100.jpg` (**80×49**) | `Apparel`, `90`, `100`, `49` | `INVALID` | ตรงตามคาด (ยืนยันว่าใช้ด้านสั้น `min(w,h)`) |
| **G7** | `kP_f40_d100.jpg` (60×80) | `Personal Care`, `40`, `100`, `60` | `ALERT` | ตรงตามคาด (`ALERT > WARN`) |
| **G7** | `kA_f40_d100.jpg` (**49×80**) | `Apparel`, `40`, `100`, `49` | `INVALID` | ตรงตามคาด (`INVALID > ALERT`) |
| **G7** | `kP_f90_d19.jpg` (60×80) | `Personal Care`, `90`, `19`, `60` | `WARN` | ตรงตามคาด |
| **Mock** | `shirt.jpg` (60×80) | `Apparel`, `90`, `100`, `60` | `OK` | ตรงตามคาด |
| **Mock** | `kA_f80_d100_a.jpg` (60×80) | `Apparel`, `80`, `100`, `60` | `OK` | ตรงตามคาด |
| **Mock** | `kC_f79_d100.png` (60×80 PNG) | `Accessories`, `79`, `100`, `60` | `WARN` | ตรงตามคาด |

**สิ่งผิดปกติ / ข้อสังเกตที่พบใน CH-3:**
1. **แอตทริบิวต์ DOM บน `[data-testid="result-row"]`:** พบครบตาม `DESIGN.md` ได้แก่ `data-id`, `data-item`, `data-unit`, `data-urgent`, `data-status`, `data-original-status`, `data-seq`, `data-attempts`, `data-upstream`, `data-request-id` แต่ **ไม่มี** `data-conf` หรือ `data-desc-len` บน DOM (`conf_pct` แสดงเป็นข้อความเช่น `90%` และอยู่ใน JSON ของ `GET /api/results` ใต้ `answer.conf_pct` และ `answer.desc_len`) — ผู้เขียน Playwright Test ควรอ้าง `data-status` และข้อความหรือ API ไม่ควรอ้าง `data-conf`
2. **ส่วนที่ส่งต่อ Unit Test:** การคำนวณ `conf_pct` จาก logprobs หลาย token, การตัดช่องว่างหัวท้ายและการนับ code point ภาษาไทยของ `desc_len`, และ JSON ที่แปลงไม่ได้ (`answer = null`)

### สรุป CH-3

ค่าขอบทั้ง 26 กรณีของ R1–R4, ลำดับความสำคัญ G7 และชื่อไฟล์ mock รูปแบบพิเศษ ผ่านครบ 100% รวมถึงพิสูจน์แล้วว่า R4 อ่านด้านสั้นจริงจาก header ของไฟล์ทั้งแนวตั้ง (`49×80`) และแนวนอน (`80×49`)

---

## CH-4 · หน้าผลลัพธ์ การแก้ผล รายงาน CSV และ telemetry

**อ้างอิง:** FR-13 – FR-17 · BR-G8 · G9 · G10 · G11 · G12 · US-14 – US-18

### ผลที่คาด (ก่อนสำรวจ)

- **G8 (การแก้ผล):** `reviewer1` แก้สถานะจาก `WARN` → `OK` ด้วยเหตุผล 9 ตัวอักษรหลัง trim (`" 123456789 "` และภาษาไทย 9 ตัว `" กขคงจฉชซฌ "` ซึ่งยาว 27 ไบต์) → ปฏิเสธและขึ้น `override-error` สถานะคง `WARN` (ทั้ง UI และ API) · เหตุผล 10 ตัว (`" 1234567890 "`, `" กขคงจฉชซฌญ "`) และ 11 ตัว (`" 12345678901 "`) → รับ พร้อมเก็บ `data-original-status="WARN"`, ผู้แก้ (`reviewer1`) และเวลา
- **G9 (ตัวหาร 0 และไม่นับ `INVALID`/`ERROR`):** เริ่มด้วย 1 `INVALID` + 1 `ERROR` → `data-ok-rate="NA"`, `data-total="2"`, `data-alert="none"` · เพิ่ม 1 `OK` → `100.0`, `total="3"` · เพิ่ม 1 `WARN` → `50.0`, `total="4"`, `alert="red"`
- **G9 · G10 (เส้นอัตราปกติ 75.0 และสีแดง):**
  - `(OK, WARN) = (146, 49)` → `74.9` / `data-alert="red"`
  - `(OK, WARN) = (3, 1)` → `75.0` / `data-alert="none"` · เมื่อแก้ 1 `OK` เป็น `WARN` → `50.0` / `red` โดย `total` ยังคง `4`
  - `(OK, WARN) = (148, 49)` → `75.1` / `data-alert="none"`
- **G11 (ส่งออก CSV):** มีข้อมูลทั้ง `U1` และ `U2` กด `report-export-csv` → ได้ไฟล์ CSV บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` และตัวเลขตรงกับ `report-row` ทุกช่อง
- **FR-13 (หน้า `/results` ≥ 300 แถว):** เมื่อมีรายการ ≥ 300 แถว ต้องแสดงครบในหน้าเดียวไม่แบ่งหน้า โดยรายการใหม่อยู่บน
- **FR-17 · V15 · V16 (Telemetry และ Failover):** ส่ง 30 รายการ → `upstream-row` 2 แถวมี `data-count > 0` ทั้งคู่และสถานะ `up` · หยุด `mock-ai-1` (`docker stop shopsnap-mock-ai-1-1`) รอ 10 วินาที แล้วส่ง 20 รายการ → ได้สถานะที่ไม่ใช่ `ERROR` ครบ 20 รายการ และ `upstream-row` ของตัวที่หยุดเปลี่ยนเป็น `down` · เปิดกลับแล้วฟื้นเป็น `up`

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
curl -s -X POST http://127.0.0.1:3431/api/test/reset -H "X-Test-Key: <TEST_KEY>"
playwright-cli -s=ch4 open --config=.playwright-cli/cli.config.json http://127.0.0.1:3431/login
# ส่วนที่ 1: ทดสอบ G8 (9/10/11 ตัวอักษร + ภาษาไทย), G9 (NA -> 100.0 -> 50.0), G10 (3,1 และหลังแก้ผล), G11 (CSV)
playwright-cli -s=ch4 run-code "<ทดสอบ override, report NA/75.0/50.0 และดาวน์โหลด CSV>"
# ส่วนที่ 2A: ทดสอบ G8 ฝั่งเซิร์ฟเวอร์, G10 เส้น (146,49) -> 74.9 และ (148,49) -> 75.1, และ /results 307 แถว
playwright-cli -s=ch4 run-code "<ทดสอบ G8 API 422, (146,49), (148,49) และหน้า /results >= 300 แถว>"
# ส่วนที่ 2B: โหลดบาลานซ์ 30 รายการ + Failover หยุด/เปิด shopsnap-mock-ai-1-1
playwright-cli -s=ch4 run-code "<ส่ง 30 รายการและตรวจ /telemetry>"
docker stop shopsnap-mock-ai-1-1 && sleep 10
playwright-cli -s=ch4 run-code "<ส่ง 20 รายการระหว่าง failover และตรวจ /telemetry>"
docker start shopsnap-mock-ai-1-1 && sleep 5
playwright-cli -s=ch4 run-code "<ส่ง 10 รายการตรวจการฟื้นตัวบน /telemetry>"
playwright-cli close-all
```

### ผลที่พบ (จากการสำรวจจริง)

| หัวข้อ / กติกา | กรณีที่ทดสอบ | ผลที่พบจริง | เทียบผลที่คาด |
|---|---|---|---|
| **G8 (UI)** | เหตุผล `" 123456789 "` (9 ตัวหลัง trim) | ถูกปฏิเสธก่อนส่งคำขอ · `override-error`: `"เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร"` · สถานะคง `WARN` | ตรงตามคาด |
| **G8 (UI)** | เหตุผล `" กขคงจฉชซฌ "` (9 code point / 27 ไบต์) | ถูกปฏิเสธด้วยข้อความเดียวกัน (ยืนยันว่านับ Unicode code point ไม่ใช่นับไบต์) | ตรงตามคาด |
| **G8 (API)** | ยิง `POST /api/items/:id/override` ตรงด้วย `" 123456789 "` | HTTP `422` · `{"error":"เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร","rule":"G8"}` | ตรงตามคาด |
| **G8 (UI)** | เหตุผล `" 1234567890 "` (10) · `" กขคงจฉชซฌญ "` (10 ไทย) · `" 12345678901 "` (11) · `"ตรวจสอบแล้วครับ"` (15 ไทย) | รับทุกกรณี · แถวแสดง `data-status` ใหม่และคง `data-original-status="WARN"` เสมอแม้แก้หลายรอบ · หน้าจอแสดง `"แก้จาก WARN โดย reviewer1 · 22 ธ.ค. 09:56:07"` · API คืน `override_by`, `override_at`, `override_reason` ครบ | ตรงตามคาด |
| **G9 (NA)** | 1 `INVALID` + 1 `ERROR` → +1 `OK` → +1 `WARN` | `report-date` = `2026-12-22` · U1: `NA` (`none`, `total=2`) → `100.0` (`none`, `total=3`) → `50.0` (`red`, `total=4`) | ตรงตามคาด |
| **G9 · G10** | `(3 OK, 1 WARN)` แล้วแก้ 1 `OK` → `WARN` | ก่อนแก้: `okRate="75.0"`, `alert="none"`, `total="4"` · หลังแก้: `okRate="50.0"`, `alert="red"`, `total="4"` | ตรงตามคาด |
| **G9 · G10** | `(146 OK, 49 WARN)` (195 ชิ้น) | `okRate="74.9"`, `alert="red"`, `total="195"` | ตรงตามคาด |
| **G9 · G10** | `(148 OK, 49 WARN)` (197 ชิ้น) | `okRate="75.1"`, `alert="none"`, `total="197"` | ตรงตามคาด |
| **G11 (CSV)** | ส่งออกไฟล์ `shopsnap-report-2026-12-22.csv` (มีทั้ง U1 และ U2) | บรรทัด 1: `date,unit,total,ok,warn,alert,invalid,error,ok_rate`<br>บรรทัด 2: `2026-12-22,U1,4,2,2,0,0,0,50.0`<br>บรรทัด 3: `2026-12-22,U2,2,1,0,1,0,0,50.0`<br>ตรงกับ `report-row` ทุกช่อง | ตรงตามคาด |
| **FR-13** | 307 รายการในหน้า `/results` | แสดงครบทั้ง `307` แถวในหน้าเดียว (ไม่แบ่งหน้า) · แถวบนสุด `seq=307`, แถวล่างสุด `seq=1` (รายการใหม่อยู่บน) | ตรงตามคาด |
| **V15 (LB)** | ส่ง 30 รายการ → ดู `/telemetry` | `172.20.0.2:8000` (`up`, `count="16"`) และ `172.20.0.4:8000` (`up`, `count="14"`) รวม 30 · `hw/app/logs/nginx_access.log` บันทึกครบทั้ง 2 upstream ตามรูปแบบ `hw` | ตรงตามคาด |
| **V16 (Failover)** | หยุด `shopsnap-mock-ai-1-1` → รอ 10 s → ส่ง 20 รายการ | ได้ `OK` ครบ `20/20` (0 `ERROR`) · 4 คำขอแรกเกิด passive failover (`X-Upstream`: `"172.20.0.2:8000, 172.20.0.4:8000"`) และ 16 คำขอหลังไป `172.20.0.4:8000` · `/telemetry` แสดง `172.20.0.2:8000` เป็น `state="down"` (`count="16"`) ทันที และ `172.20.0.4:8000` เป็น `state="up"` (`count="34"`) | ตรงตามคาด |
| **Recovery** | เปิด `shopsnap-mock-ai-1-1` กลับ → รอ 5 s → ส่ง 10 รายการ | `/telemetry` ฟื้นกลับเป็น `up` ทั้ง 2 แถว (`172.20.0.2:8000` count `18`, `172.20.0.4:8000` count `42`) | ตรงตามคาด |

**สิ่งผิดปกติ / ข้อสังเกตที่พบใน CH-4:**
1. **การแสดงป้าย "แก้จาก ..." เมื่อแก้กลับเป็นสถานะเดิม:** เมื่อ `reviewer1` แก้รายการที่เดิมเป็น `WARN` ไปเป็น `OK` แล้วแก้กลับเป็น `WARN` อีกครั้ง ข้อความ `"แก้จาก WARN"` บนแถวจะหายไป (เหลือเฉพาะ `"โดย reviewer1 · <เวลา>"`) แต่ข้อมูลประวัติใน DB/API (`override_by`, `override_at`, `override_reason`) ยังอยู่ครบและ `data-original-status` ยังเป็น `WARN`
2. **การแสดงแถว `upstream-row` เมื่อเพิ่ง reset:** หลัง `POST /api/test/reset` หากส่งงานไปเพียง 1–2 รายการที่ตกไปยัง upstream เดียว หน้า `/telemetry` จะแสดงเฉพาะ upstream ที่เคยตอบแล้ว (จะเห็นครบ 2 แถวเมื่อทั้ง 2 upstream ได้รับคำขอแล้ว)
3. **ส่วนที่ทดสอบไม่ได้ตามเวลาจริงของเบราว์เซอร์ (ส่งต่อ Unit Test / DB Test):** การปัดครึ่งขึ้นที่ตัวหาร 10,000 (`5,994 → 59.9`, `5,995 → 60.0`, `5,996 → 60.0`) และการข้ามวันรอบเที่ยงคืนเขตเวลา `Asia/Bangkok` (เนื่องจากสำรวจเวลา 09:56 น. UTC+7 ซึ่งตรงวันเดียวกับ UTC)

### สรุป CH-4

การทำงานของกล่องแก้ผล (`override-*`), รายงานรายวัน (`/report`) ที่ค่าขอบ 74.9 / 75.0 / 75.1 และตัวหาร 0 (`NA`), การส่งออก CSV, การแสดงผล ≥ 300 แถวในหน้าเดียว และระบบ Telemetry + Passive Failover ทำงานสอดคล้องกับ FR-13 – FR-17 และ BR-G8 – G12 ครบถ้วน

---

## สรุปภาพรวมและประเด็นส่งต่อสำหรับ Test Plan (D03) และ Playwright E2E (D05)

1. **ไม่พบบั๊กขัดข้อกำหนดในโหมดปกติ (`BUG_MODE=0`):** ทุกกติกาที่สำรวจได้ผ่านเบราว์เซอร์ (BR-G1–G12 และ BR-R1–R4) ตรงกับผลที่คาดทั้งหมด
2. **ประเด็นที่ควรใส่เป็น Unit Test ใน `TEST-PLAN.md` (เพราะไม่เหมาะหรือทำไม่ได้ตรง ๆ ในเบราว์เซอร์):**
   - `lib/parse.ts`: logprobs หลาย token, `conf_pct = 0` และ `100`, JSON เสีย (`answer = null`), `desc_len` หลัง trim และอักษรไทย
   - G4: unit test ตัวเลือกงานที่ `urgent_streak` = 3 / 4 (มีและไม่มีปกติรอ)
   - G5: timeout 59 s / 60 s / 61 s และล้มเหลวครั้งที่ 1 สำเร็จครั้งที่ 2 (`attempts = 2`)
   - G6: สูตร `Retry-After` ที่ `n = 16` (120 s) และ `n = 17` (180 s)
   - G9: ปัดครึ่งขึ้นที่ `5,994 / 5,995 / 5,996` จาก 10,000 และวันที่ข้ามเที่ยงคืนเขตเวลา `Asia/Bangkok`
3. **ข้อควรระวังสำหรับสคริปต์ Playwright E2E (D05):**
   - `result-row` ไม่มี `data-conf` / `data-desc-len` ให้ตรวจจาก `data-status` และข้อความในแถวหรือ `GET /api/results`
   - Console มี `404 /favicon.ico` 1 รายการ ไม่ควรตั้ง assertion `console errors === 0` แบบไม่กรอง favicon
   - เมื่อจบการสำรวจได้สั่ง `POST /api/test/reset`, เปิด `shopsnap-mock-ai-1-1` กลับเรียบร้อย, ปิดทุก session (`playwright-cli close-all`) และลบ `.playwright-cli/` ออกแล้ว · `/api/health` ตอบ `{"status":"ok"}` และทั้ง 5 container ทำงานปกติ
