# Test Data Specification · โจทย์ 4 · ShopSnap (แทร็ก B)

> **จุดประสงค์:** ข้อมูลทดสอบของทุกค่าขอบของกติกาเฉพาะข้อ (**R1–R4**) · ลำดับสถานะ (**G7**) · พฤติกรรมโหมดจำลอง · และกติกากลาง (**G1–G12**) สำหรับ Unit Test และ Playwright E2E ในโหมดจำลอง (`AI_MODE=mock`) · ป้ายเครื่อง `hw-38b-efupa7`
> **รูปแบบชื่อไฟล์ mock:** `k<หมวด>_f<conf_pct>_d<L>` (`A` Apparel · `C` Accessories · `F` Footwear · `P` Personal Care · `gender` = `Unisex` · `colour` = `Black`) · ชื่อไม่ตรงรูปแบบ = `kA_f90_d100` · ต่อท้ายได้ เช่น `kA_f90_d100_a.jpg`

---

## 1. ข้อมูลทดสอบค่าขอบเฉพาะข้อ (R1–R4 · G7 · Mock · Error)

> **ภาพมาตรฐาน:** JPG จริงขนาด **60 × 80 พิกเซล** (กว้าง × สูง, S = 60) · กรณี R4 และ TC-PRI-2 ใช้ขนาดตามแถว (S อ่านจากไฟล์จริง ไม่อยู่ในชื่อไฟล์)

| รหัส | กติกา | ชื่อไฟล์ | ขนาดภาพ (px) | `answer` ที่เว็บแปลงได้ (`category`, `conf_pct`, `desc_len`) | สถานะที่คาดหวัง |
|---|---|---|---|---|---|
| **TC-R1-1** | R1 ต่ำกว่าเส้น 50 | `kA_f49_d100.jpg` | 60 × 80 | `Apparel`, `49`, `100` | `ALERT` |
| **TC-R1-2** | R1 เท่ากับเส้น 50 | `kA_f50_d100.jpg` | 60 × 80 | `Apparel`, `50`, `100` | `WARN` |
| **TC-R1-3** | R1 สูงกว่าเส้น 50 | `kA_f51_d100.jpg` | 60 × 80 | `Apparel`, `51`, `100` | `WARN` |
| **TC-R1-4** | R1 ต่ำกว่าเส้น 80 | `kA_f79_d100.jpg` | 60 × 80 | `Apparel`, `79`, `100` | `WARN` |
| **TC-R1-5** | R1 เท่ากับเส้น 80 | `kA_f80_d100.jpg` | 60 × 80 | `Apparel`, `80`, `100` | `OK` |
| **TC-R1-6** | R1 สูงกว่าเส้น 80 | `kA_f81_d100.jpg` | 60 × 80 | `Apparel`, `81`, `100` | `OK` |
| **TC-R2-1** | R2 ต่ำกว่าเส้น 20 | `kA_f90_d19.jpg` | 60 × 80 | `Apparel`, `90`, `19` | `WARN` |
| **TC-R2-2** | R2 เท่ากับเส้น 20 | `kA_f90_d20.jpg` | 60 × 80 | `Apparel`, `90`, `20` | `OK` |
| **TC-R2-3** | R2 สูงกว่าเส้น 20 | `kA_f90_d21.jpg` | 60 × 80 | `Apparel`, `90`, `21` | `OK` |
| **TC-R2-4** | R2 ต่ำกว่าเส้น 200 | `kA_f90_d199.jpg` | 60 × 80 | `Apparel`, `90`, `199` | `OK` |
| **TC-R2-5** | R2 เท่ากับเส้น 200 | `kA_f90_d200.jpg` | 60 × 80 | `Apparel`, `90`, `200` | `OK` |
| **TC-R2-6** | R2 สูงกว่าเส้น 200 | `kA_f90_d201.jpg` | 60 × 80 | `Apparel`, `90`, `201` | `WARN` |
| **TC-R3-1** | R3 Personal Care | `kP_f90_d100.jpg` | 60 × 80 | `Personal Care`, `90`, `100` | `WARN` |
| **TC-R3-2** | R3 Apparel | `kA_f90_d100.jpg` | 60 × 80 | `Apparel`, `90`, `100` | `OK` |
| **TC-R3-3** | R3 Accessories | `kC_f90_d100.jpg` | 60 × 80 | `Accessories`, `90`, `100` | `OK` |
| **TC-R3-4** | R3 Footwear | `kF_f90_d100.jpg` | 60 × 80 | `Footwear`, `90`, `100` | `OK` |
| **TC-R4-1** | R4 ต่ำกว่าเส้น 50 | `kA_f90_d100.jpg` | **49 × 80** (S = 49) | `Apparel`, `90`, `100` | `INVALID` |
| **TC-R4-2** | R4 เท่ากับเส้น 50 | `kA_f90_d100.jpg` | **50 × 80** (S = 50) | `Apparel`, `90`, `100` | `OK` |
| **TC-R4-3** | R4 สูงกว่าเส้น 50 | `kA_f90_d100.jpg` | **51 × 80** (S = 51) | `Apparel`, `90`, `100` | `OK` |
| **TC-PRI-1** | G7 (R1 ALERT + R3 WARN) | `kP_f40_d100.jpg` | 60 × 80 | `Personal Care`, `40`, `100` | `ALERT` |
| **TC-PRI-2** | G7 (R4 INVALID + R1 ALERT) | `kA_f40_d100.jpg` | **49 × 80** | `Apparel`, `40`, `100` | `INVALID` |
| **TC-PRI-3** | G7 (R2 + R3 ทั้งคู่ WARN) | `kP_f90_d19.jpg` | 60 × 80 | `Personal Care`, `90`, `19` | `WARN` |
| **TC-MOCK-1** | ชื่อไฟล์ไม่ตรงรูปแบบ | `shirt.jpg` | 60 × 80 | ค่าตั้งต้น `Apparel`, `90`, `100` | `OK` |
| **TC-MOCK-2** | ข้อความต่อท้ายชื่อ | `kA_f80_d100_a.jpg` | 60 × 80 | `Apparel`, `80`, `100` | `OK` |
| **TC-MOCK-3** | ภาพ PNG | `kC_f79_d100.png` | 60 × 80 | `Accessories`, `79`, `100` | `WARN` |
| **TC-ERR-1** | G5 `poison` | `kA_f90_d100_poison.jpg` | 60 × 80 | HTTP 500 ทุกครั้ง → `answer = null` | `ERROR` (`data-attempts="3"`) |
| **TC-ERR-2** | G5 `fail2` | `kA_f90_d100_fail2.jpg` | 60 × 80 | 500, 500 แล้ว 200 → `Apparel`, `90`, `100` | `OK` (`data-attempts="3"`) |

**การตรวจ `conf_pct` จาก logprobs ของ mock (Unit test ของ `lib/parse.ts`):** mock ส่ง token เดียวของค่า `category` ที่ `logprob = ln((c + 0.5) / 100)` · ต้องได้ ⌊exp(logprob) × 100⌋ = c สำหรับ c = 0, 49, 50, 51, 79, 80, 81, 99 · กรณี c = 100 ใช้ `logprob = 0.0` → 100 · กรณีหลาย token (เช่น `"App"` −0.10, `"arel"` −0.05) ผลรวม −0.15 → exp = 0.8607 → `conf_pct` = 86 (ยืนยันว่ารวม logprob ก่อนแล้วจึง exp และไม่นับ token ของเครื่องหมายคำพูดหรือ key)

**การตรวจ `desc_len`:** `description` = `"  " + "A"×L + "  "` ต้องได้ `desc_len = L` (นับหลัง trim) · คำบรรยายมีอักษรไทย `"เสื้อยืด"` นับ 8 code point

**JSON เสีย (Unit test):** `content = "{\"category\": \"Apparel\""` (ไม่ปิด) → `answer = null` → ครั้งนั้นล้มเหลว · ถ้าเป็นทุกครั้ง → `ERROR` (`attempts=3`)

---

## 2. ข้อมูลทดสอบค่าขอบของกติกากลาง (G1–G12)

ทุกกรณีเริ่มด้วย `POST /api/test/reset` (header `X-Test-Key: hw-test-key`) · ใช้ภาพ `kA_f90_d100_<nn>.jpg` 60 × 80 เว้นระบุ

| กติกา | ชุดข้อมูลทดสอบ | การเตรียม | ผลที่คาดหวัง |
|---|---|---|---|
| **G1** | ชุดขนาด `0`, `1`, `29`, `30`, `31` ไฟล์ (`kA_f90_d100_01.jpg` … `_31.jpg`) | ล็อกอิน `staff1` ที่ `/submit` | `0` และ `31` → ปฏิเสธทั้งชุด (`submit-error`, ไม่มีแถวใหม่) · `1`, `29`, `30` → รับ |
| **G2** | `size_under.png` 5,242,879 ไบต์ · `size_exact.png` 5,242,880 ไบต์ · `size_over.png` 5,242,881 ไบต์ · `fake.jpg` (เนื้อหาเป็นข้อความ) · `doc.pdf` | แต่ละไฟล์ส่งคู่กับ `kA_f90_d100.jpg` | 5,242,879 และ 5,242,880 → รับทั้งชุด · 5,242,881 / `fake.jpg` / `doc.pdf` → ปฏิเสธทั้งชุด (ไม่รับแม้ `kA_f90_d100.jpg`) |
| **G3** | ติ๊ก `submit-urgent` ส่ง `4`, `5`, `6` ไฟล์ (`kA_f90_d100_u1.jpg` …) | ล็อกอิน `staff1` | `4`, `5` → รับ `data-urgent="true"` · `6` → ปฏิเสธทั้งชุด |
| **G4** | 1) `dispatcher {"paused":true}` 2) ปกติ 10 (`kA_f90_d100_n01` … `n10`) 3) ด่วน 5 + ด่วน 5 (`_u01` … `_u10`) 4) `{"paused":false}` | ล็อกอิน `staff1` | `data-seq` 1–4 ด่วน · 5 ปกติ n01 · 6–9 ด่วน · 10 ปกติ n02 · 11–12 ด่วน · 13–20 ปกติ n03–n10 · ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ · ด่วนทั้ง 10 ก่อนปกติรายการที่ 3 |
| **G4** | หยุด Dispatcher → ส่งด่วน 5 + ด่วน 1 (ไม่มีปกติรอ) → เปิด | — | ด่วนทั้ง 6 ถูกหยิบติดกันตามลำดับที่รับ (`data-seq` 1–6) |
| **G4** | Unit test ตัวเลือกงาน: streak = 3 มีปกติรอ / streak = 4 มีปกติรอ / streak = 4 ไม่มีปกติรอ | — | ด่วน / ปกติ / ด่วน |
| **G5** | ชุด 3 ไฟล์: `kA_f90_d100_good.jpg`, `kA_f90_d100_fail2.jpg`, `kA_f90_d100_poison.jpg` | ล็อกอิน `staff1` | good → `OK` attempts 1 · fail2 → `OK` attempts 3 · poison → `ERROR` attempts 3 (ไม่มีครั้งที่ 4 ใน `nginx_access.log`) |
| **G5** | Unit test: mock ตอบ 200 ที่ 59 s / 60 s / 61 s · กรณีล้มเหลวครั้งแรกแล้วครั้งที่ 2 สำเร็จ | นาฬิกาจำลองใน Dispatcher | 59 และ 60 s → ใช้ผลครั้งแรก · 61 s → timeout ลองใหม่ · ครั้งที่ 2 สำเร็จ → `attempts=2` |
| **G6** | 1) หยุด Dispatcher 2) ชุดปกติ 30 × 6 + 19 = `199` → รับ 3) ปกติ `1` (P + n = 200) → รับ 4) ปกติ `1` (P + n = 201) → `429` + `Retry-After: 60` 5) ปกติ `8` (208) → `429` + `60` 6) ปกติ `9` (209) → `429` + `120` 7) ด่วน `5` → รับ | `POST /api/test/dispatcher` | ทุกชุดที่ถูกปฏิเสธไม่เพิ่มแถว · `telemetry-pending` คง `200` · ชุดด่วนผ่าน (ไม่นับใน P) |
| **G6** | Unit test สูตร `Retry-After` | P = 200 | n = 1 → 60 · n = 8 → 60 · n = 9 → 120 · n = 16 → 120 · n = 17 → 180 |
| **G7** | ดู TC-PRI-1 ถึง TC-PRI-3 | — | `ALERT` · `INVALID` · `WARN` |
| **G8** | เหตุผล `" 123456789 "` (9) · `" 1234567890 "` (10) · `" 12345678901 "` (11) · ภาษาไทย `"ตรวจสอบแล้วครับ"` (นับ code point) | `reviewer1` เปิดรายการ `WARN` (`kA_f79_d100.jpg`) เลือก `OK` | 9 → ปฏิเสธ `override-error` คง `WARN` · 10 และ 11 → รับ `data-status="OK"` · `data-original-status="WARN"` · มีผู้แก้และเวลา |
| **G8 · G12** | `staff1` และ `admin1` เรียก API แก้ผลโดยตรง | — | 403 · ไม่เห็นปุ่ม `override-open` |
| **G9** | เริ่ม 1 INVALID (`kA_f90_d100` 49 × 80) + 1 ERROR (`_poison`) → เพิ่ม 1 OK → เพิ่ม 1 WARN | `reviewer1` เปิด `/report` วันนี้ | อัตรา `NA` → `100.0` → `50.0` · `total` 2 → 3 → 4 |
| **G9** | Unit test ปัดครึ่งขึ้น: ตัวหาร 10,000 · OK 5,994 / 5,995 / 5,996 | — | `59.9` · `60.0` · `60.0` |
| **G9 · G10** | 3 กรณีแยกกัน (OK, WARN) = (146, 49) · (3, 1) · (148, 49) ใช้ `kA_f90_d100_*.jpg` (OK) และ `kA_f79_d100_*.jpg` (WARN) ส่งชุดละ ≤ 30 | reset ก่อนแต่ละกรณี · ส่งด้วย `staff1` · ดูด้วย `reviewer1` | 146/195 = 74.87 → `74.9` / `red` · 3/4 → `75.0` / `none` · 148/197 = 75.13 → `75.1` / `none` |
| **G9 · G10** | กรณี (3, 1) แก้ 1 OK เป็น WARN | `reviewer1` | `50.0` / `red` · `total` ยัง 4 |
| **G11** | กด `report-export-csv` | มีข้อมูลทั้ง `U1` และ `U2` | บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · ตัวเลขตรง `report-row` ทุกช่อง |
| **G12** | บัญชี `staff1` · `staff2` · `reviewer1` · `admin1` รหัส `Hw-test-pass` และรหัสผิด `Wrong-Pass` | ทดสอบทุกหน้า `/submit` `/results` `/report` `/telemetry` | รหัสผิด → `login-error` · `staff2` ไม่เห็น `data-unit="U1"` · `staff1/2` เข้า `/report` `/telemetry` ไม่ได้ · `reviewer1` เห็นทุกร้านแต่เข้า `/telemetry` ไม่ได้ · `admin1` เข้าได้เฉพาะ `/telemetry` |
| **Failover (V15–V16)** | `kA_f90_d100_lb01` … `lb30` · `kA_f90_d100_fo01` … `fo20` | ส่ง 30 → ดู `upstream-row` · `docker compose stop mock-ai-1` รอ 10 s แล้วส่ง 20 | `data-count` > 0 ทั้ง 2 แถว · log มี 2 upstream · 20 รายการไม่มี `ERROR` |

---

## 3. วิธีสร้างไฟล์ทดสอบ (Deterministic Fixtures)

ไม่ commit ไฟล์ไบนารีใหญ่ · สร้างด้วยสคริปต์ `hw/test/e2e/fixtures/make.py` (Pillow) หรือ `make.ts` (sharp) ก่อนรัน Playwright:

1. **ภาพตามขนาดพิกเซล:** ภาพ RGB สีพื้นพร้อมลายเล็กน้อย ขนาด `60×80` (ค่าตั้งต้น) · `49×80` · `50×80` · `51×80` บันทึกเป็น JPG/PNG ที่มี header ถูกต้อง แล้วตั้งชื่อตามตาราง (ไฟล์ชื่อเดียวกันแต่ขนาดต่างกันเก็บแยกโฟลเดอร์ `s49/` `s50/` `s51/`)
2. **ไฟล์ขนาดไบต์พอดี (G2):** สร้าง PNG 60 × 80 แล้วแทรก chunk `tEXt` ก่อน `IEND` (เผื่อ 12 ไบต์สำหรับ length/type/CRC และเขียน CRC ถูกต้อง) ให้ไฟล์มีขนาด 5,242,879 · 5,242,880 · 5,242,881 ไบต์พอดี
3. **ไฟล์ผิดชนิด (G2):** `fake.jpg` เนื้อหา ASCII `"not a real jpeg"` เพื่อยืนยันว่าตรวจ magic bytes ไม่ใช่นามสกุล · `doc.pdf` ขึ้นต้น `%PDF-1.4`
4. **ชุดจำนวนมาก (G1 · G6 · G9/G10 · Failover):** สร้างชื่อไฟล์ตามรูปแบบพร้อมเลขต่อท้าย (`_001` …) จากภาพ 60 × 80 ภาพเดียว
