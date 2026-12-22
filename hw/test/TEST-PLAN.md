# Test Plan · ShopSnap (แทร็ก B · โหมดจำลอง)

- **ที่มา:** `hw/docs/REQUIREMENTS.md` (FR-01–FR-22 · BR-G1–G12 · BR-R1–R4 · NFR-01–NFR-10) · `hw/docs/TEST-DATA.md` · `hw/docs/USER-STORIES.md` · `hw/docs/DESIGN.md` หัวข้อ 2–4 (API · `data-testid` · `data-*` · API ทดสอบ) · `hw/test/CHARTERS.md` (CH-1–CH-4) · `hw/test/EXPLORATION.md` · โจทย์ `PROBLEM.md` หัวข้อ 9
- **ผู้เขียน:** บัญชี yolo4 (Claude Code) บล็อก D03 · **ผู้ตรวจไขว้:** CLI ต่างค่ายในขั้น D3 (ผลที่ `hw/test/PLAN-REVIEW.md`) · **วันที่:** 22 ธ.ค. 2569 · รุ่นแผน v1.1 (แก้ตาม PLAN-REVIEW REV-01–REV-15)
- **หลักของแผน:** ผลที่คาดทุกข้อ**คำนวณจาก Requirement และ TEST-DATA** ไม่ได้คัดลอกจากสิ่งที่เว็บแสดงตอนสำรวจ · เรื่องที่ Requirement ไม่ได้บอกแล้วแผนต้องตั้งเอง ติดป้าย **[ข้อสมมติ A-n]** (หัวข้อ 9)
- **Test Case ทุกข้อในหัวข้อ 5 รันอัตโนมัติด้วย Playwright (`@playwright/test`) กับเว็บโหมดจำลองได้จริง** โดยใช้ `data-testid` และ `data-*` ที่มีอยู่จริงในเว็บ (ตรวจกับซอร์สใน `hw/app/web/app/**` แล้ว) · 1 `test()` = 1 Test Case = 1 GIF

---

## 1. ภาพรวม

| รายการ | ค่า |
|---|---|
| ระบบที่ทดสอบ | เว็บ ShopSnap: ร้านค้าส่งชุดรูปสินค้า → Outbox + Dispatcher (4 : 1 · ลองซ้ำ 3 ครั้ง · เพดาน 200) → NGINX `least_conn` → `mock-ai-0` / `mock-ai-1` → คิดสถานะ R1–R4 + G7 → ผู้ตรวจทานแก้ผล รายงานรายวัน CSV → ไอทีดู `/telemetry` |
| สภาพแวดล้อม | `BASE_URL` = `http://127.0.0.1:3431` (เครื่องทีม · ตั้งด้วย `WEB_PORT`) · ชุดตรวจของผู้สอนใช้ `3430` ให้สคริปต์อ่าน `BASE_URL` จาก env · `AI_MODE=mock` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `ENABLE_TEST_API=1` · compose project ที่ `hw/app/` (container `shopsnap-web-1` · `shopsnap-db-1` · `shopsnap-nginx-1` · `shopsnap-mock-ai-0-1` · `shopsnap-mock-ai-1-1`) |
| บัญชี | `staff1` (`U1` ร้านค้า A) · `staff2` (`U2` ร้านค้า B) · `reviewer1` (ผู้ตรวจทาน) · `admin1` (ไอที) · รหัสผ่าน `Hw-test-pass` · รหัสผิดที่ใช้ทดสอบ `Wrong-Pass` |
| เป้าหมาย | (1) กติกา 16 ข้อ (G1–G12 · R1–R4) ถูกที่ค่าขอบต่ำกว่า / เท่ากับ / สูงกว่าทุกจุด (2) ชุดที่ถูกปฏิเสธไม่บันทึกรายการใด (3) แต่ละบทบาททำได้เฉพาะที่มีสิทธิ์ ทั้งหน้าและ API (4) ไม่มีรายการหาย / ลองซ้ำเกิน 3 (5) Failover ไม่ทำให้เกิด `ERROR` |
| จำนวน Test Case | **61 ข้อ** ใน 7 กลุ่ม (P1 = 54 · P2 = 7) · รวม Test Case ขั้นต่ำของโจทย์หัวข้อ 9 ครบ **22 / 22** (หัวข้อ 7.1) |
| ส่วนเสริม (ไม่นับใน 61) | การตรวจระดับ Unit `UT-01`–`UT-11` สำหรับค่าที่ทำผ่านเบราว์เซอร์ไม่ได้ (timeout 59/60/61 s · ปัดครึ่งขึ้นที่ตัวหาร 10,000 · ข้ามเที่ยงคืน Asia/Bangkok · logprobs หลาย token) (หัวข้อ 6) |

## 2. ขอบเขต

### 2.1 ในขอบเขต

| กลุ่ม | Requirement |
|---|---|
| 5.1 เข้าสู่ระบบและสิทธิ์ | FR-01 · FR-02 · FR-13 · FR-14 · FR-17 · BR-G8 (สิทธิ์) · BR-G12 |
| 5.2 ระบบและ API ทดสอบ | FR-07 · FR-08 · FR-18 · FR-19 · NFR-07 (ส่วน `/api/health`) |
| 5.3 ส่งชุด คิว ลองซ้ำ เพดาน | FR-03 – FR-10 · FR-17 · FR-20 · BR-G1 – G6 · NFR-08 |
| 5.4 สถานะของรายการ | FR-11 · FR-12 · FR-20 · FR-21 (ด้าน `BUG_MODE=0`) · BR-R1 – R4 · BR-G7 |
| 5.5 หน้าผลและการแก้ผล | FR-13 · FR-14 · BR-G8 |
| 5.6 รายงานและ CSV | FR-15 · FR-16 · BR-G9 · G10 · G11 |
| 5.7 Telemetry · Load balance · Failover · API key | FR-09 · FR-17 · FR-22 (ส่วน NGINX `least_conn`) · NFR-09 · NFR-10 |

### 2.2 นอกขอบเขต Playwright (ตรวจด้วยหลักฐานระยะอื่น)

| เรื่อง | วิธีจัดการ |
|---|---|
| FR-22 ส่วนเทรน LoRA และ vLLM บน GPU · NFR-01–NFR-05 (SLO · `acc_mean`) | ตรวจจากหลักฐานระยะ M / C (`results/train/` · `COMPARE.md` · `SERVING.md` · `summary.json`) |
| NFR-06 (`max_tokens=160` · `temperature=0` · `logprobs=true` · `top_logprobs=1`) | ตรวจด้วยการอ่าน `prompt.md` + โค้ด Dispatcher (`hw/app/web/dispatcher/`) ในรายการตรวจโค้ดของ `TEST-REPORT.md` ไม่ใช่ TC (ผ่านเบราว์เซอร์เห็นไม่ได้) |
| NFR-07 ส่วน "เปิดระบบภายใน 600 วินาที" | ตรวจตอนเปิดระบบ (Entry E-1) ไม่ใช่ TC |
| FR-21 ส่วน `BUG_MODE=1` | รันชุด TC เดียวกันซ้ำในขั้น D5 (Exit X-9) โดยไม่เปิด `BUGS-SECRET.md` |
| ความแข็งแรงของรหัสผ่าน · การโจมตีเชิงลึก · ความแม่นยำของโมเดลจริง | นอกขอบเขตรุ่นนี้ (ตาม CHARTERS) |

## 3. เทคนิคและระดับ

| เทคนิค | ใช้กับ | ตัวอย่าง TC |
|---|---|---|
| Boundary Value Analysis (ต่ำกว่า · เท่ากับ · สูงกว่า) | G1 · G2 · G3 · G5 · G6 · G8 · G9 · G10 · R1 · R2 · R4 | TC-G1-1/2 · TC-G6-1/2 · TC-R1-1–6 · TC-R4-1–3 · TC-G10-1–3 |
| Equivalence Partitioning | ชนิดไฟล์ · หมวดสินค้า · บทบาท | TC-G2-2 · TC-R3-1–4 · TC-G12-2 |
| Decision Table (ลำดับ G7) | หลายกติกาชนกัน | TC-PRI-1–3 · TC-ANS-1 |
| State Transition | `QUEUED → PROCESSING → OK/WARN/ALERT/INVALID/ERROR` · ลองซ้ำ | TC-SYS-1 · TC-G5-1 · TC-ERR-1/2 |
| Sequence / Ordering | `data-seq` ของ 4 : 1 | TC-G4-1/2 · TC-G1-2 |
| Error Guessing จาก Exploration | R4 ด้านสั้นแนวนอน · ปัดครึ่งขึ้น · ALERT ในตัวหาร | TC-R4-4 · TC-G9-2 |

| ระดับ | สิ่งที่ทดสอบ | เครื่องมือ | TC |
|---|---|---|---|
| System (UI) | หน้า `/login` `/submit` `/results` `/report` `/telemetry` ผ่าน `data-testid` | Playwright `page` | เกือบทุกข้อ |
| System (API ของเว็บ) | HTTP status · `Retry-After` · 403/401 · JSON ของ `GET /api/results` | Playwright `page.waitForResponse` · `page.request` (ใช้ cookie เดียวกับหน้า) | TC-G6-* · TC-G8-2 · TC-G12-3 · TC-AUTH-3 |
| Integration (เว็บ ↔ NGINX ↔ mock) | ล็อก `hw/app/logs/nginx_access.log` · หยุด/เปิด `mock-ai-1` · คำขอไม่มี key | Playwright + `fs` + `child_process` (`docker compose`) | TC-G5-1 · TC-ERR-1/2 · TC-TEL-1/2 · TC-SEC-1 |
| Unit (ส่วนเสริม) | ฟังก์ชันใน `hw/app/web/lib/rules.ts` · `lib/report.ts` | vitest ติดตั้งและรันจาก `hw/test/e2e/` (ไม่แก้ `hw/app/` · ดูหัวข้อ 6) | UT-01–UT-11 |

---

## 4. ขั้นร่วม (ทุก TC อ้างรหัสขั้นเหล่านี้)

| รหัส | ขั้น | รายละเอียดที่สคริปต์ต้องทำ |
|---|---|---|
| **ข-1** | reset | `POST {BASE_URL}/api/test/reset` header `X-Test-Key: hw-test-key` → ต้องได้ `200` · ไม่ใช่ 200 ให้หยุด TC (ทุก TC เริ่มด้วย ข-1 เพื่อให้เป็นอิสระต่อกัน) |
| **ข-2(u)** | ล็อกอิน | `goto /login` → `login-username` = u · `login-password` = `Hw-test-pass` → คลิก `login-submit` → รอ URL ไม่ใช่ `/login` · สลับบัญชีใช้ browser context ใหม่ |
| **ข-3(ไฟล์, ด่วน?)** | ส่งชุด | (บัญชีร้านค้า) `goto /submit` → `setInputFiles('[data-testid=submit-files]', ไฟล์)` → ถ้าด่วนติ๊ก `submit-urgent` → คลิก `submit-send` พร้อม `waitForResponse(POST /api/batches)` → บันทึก HTTP status · header `retry-after` · ข้อความ `submit-error` (ถ้ามี) · ไฟล์ส่งเป็น buffer พร้อมชื่อได้ (`{name, mimeType, buffer}`) |
| **ข-4** | รอสถานะสุดท้าย | อ่าน `GET /api/results` (หรือ `result-row` ที่รีเฟรชทุก 2 วินาที) ซ้ำจนทุกรายการของ TC มี `status` ∈ {`OK`,`WARN`,`ALERT`,`INVALID`,`ERROR`} · เพดาน 60 วินาทีต่อชุด ≤ 30 รายการ (NFR-08) · ชุดสะสม > 30 รายการ (TC-G6 · TC-G10 · TC-RES-1) เพดาน = 60 s × ⌈รายการ ÷ 30⌉ และต้อง**รอจนจำนวนแถวที่คาดครบก่อน** แล้วจึงตรวจสถานะ (ไม่อ่านแถวที่มีอยู่แล้วแล้วผ่านก่อนเวลา) · TC ที่ส่งชื่อไฟล์เดิมซ้ำ ให้อ้างแถวด้วย `data-id` ที่ใหญ่กว่า |
| **ข-5(ไฟล์)** | อ่านแถว | `[data-testid=result-row][data-item="<ชื่อไฟล์>"]` โดย `<ชื่อไฟล์>` คือ **basename เสมอ** (เบราว์เซอร์ส่งเฉพาะชื่อไฟล์ ไม่มีโฟลเดอร์ `s49/` `s50/` `s51/` `s49w/`) · **ห้ามส่งชื่อซ้ำในรอบเดียวกัน** (strict mode) เว้น TC-ERR-1 ที่อ้างด้วย `data-id` → `data-status` · `data-original-status` · `data-urgent` · `data-unit` · `data-seq` · `data-attempts` · `data-upstream` · `data-request-id` · ค่า `answer` (`category` `gender` `colour` `conf_pct` `desc_len`) และ `short_side_px` อ่านจาก `GET /api/results` → `items[]` (DOM ไม่มี `data-conf`/`data-desc-len` ตาม EXPLORATION CH-3) |
| **ข-6** | นับรายการ | `reviewer1` เรียก `GET /api/results` → `count` (เห็นทุกร้าน) |
| **ข-7** | ล็อก NGINX | อ่าน `hw/app/logs/nginx_access.log` นับบรรทัดก่อน TC · หลัง TC แยกเฉพาะบรรทัดที่เพิ่ม รูปแบบ `request_id\|msec\|upstream_addr\|upstream_response_time\|request_time\|status\|method\|uri\|hw-38b-efupa7` |
| **ข-8(p)** | หยุด/เปิด Dispatcher | `POST /api/test/dispatcher` header `X-Test-Key: hw-test-key` body `{"paused": p}` → `200` · **ทุก TC ที่สั่ง `paused: true` ต้องมี `finally: ข-8(false)` เสมอ** (TC-SYS-1 · TC-G4-1/2 · TC-G6-1/2) |
| **ข-9(วันที่?)** | เปิดรายงาน | `reviewer1` → `/report` (ไม่ระบุ = วันนี้) → `report-row[data-unit=U1/U2]` อ่าน `data-total` `data-n-ok` `data-n-warn` `data-n-alert` `data-n-invalid` `data-n-error` `data-ok-rate` `data-alert` |
| **S(ไฟล์)** | ขั้นมาตรฐานของ TC สถานะ | ข-1 → ข-2(`staff1`) → ข-3(ไฟล์, ปกติ) ต้องได้ `201` → ข-4 → ข-5 · **ตรวจร่วมทุกข้อ:** `data-unit="U1"` · `data-urgent="false"` · `data-original-status` = `data-status` · `data-attempts="1"` · `data-upstream` ไม่ว่าง · `data-request-id` ตรง `^[0-9a-f]{32}$` |

ภาพมาตรฐาน = JPG จริง 60 × 80 (S = 60) เว้นระบุ · ค่า `answer` ที่คาดคิดจากรูปแบบ mock `k<หมวด>_f<conf_pct>_d<L>` (A = Apparel · C = Accessories · F = Footwear · P = Personal Care · `gender` = `Unisex` · `colour` = `Black` · ชื่อนอกรูปแบบ = `kA_f90_d100`)

---

## 5. Test Case

รูปแบบ: รหัส · ขั้นตอน · ข้อมูล · ผลที่คาด (คำนวณ) · FR / BR ที่ผูก · P (P1 = กติกาธุรกิจ / สิทธิ์ / รายการหาย / ความปลอดภัย (NFR-10) / ข้อ V ของผู้สอน · P2 = ส่วนเสริม) · V ที่ตรงกับชุดตรวจของผู้สอน

### 5.1 เข้าสู่ระบบและสิทธิ์ (6 ข้อ)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-AUTH-1 | ข-1 → ข-2 ทีละบัญชีใน context ใหม่ → เปิดหน้าที่บทบาทนั้นมีสิทธิ์ | `staff1` `staff2` `reviewer1` `admin1` + `Hw-test-pass` | 4 / 4 บัญชีออกจาก `/login` และไม่มี `login-error` · `staff1`/`staff2` เปิด `/submit` เห็น `submit-files` · `reviewer1` เปิด `/results` และ `/report` เห็น `report-date` · `admin1` เปิด `/telemetry` เห็น `telemetry-pending` [A-6] · กดปุ่ม `ออกจากระบบ` (form `/api/auth/logout` · หาด้วย `getByRole('button',{name:'ออกจากระบบ'})`) แล้วเปิดหน้าเดิมซ้ำ → จบที่ `/login` และ `GET /api/auth/me` → `401` | FR-01 · BR-G12 | P1 | V1 |
| TC-AUTH-2 | ข-1 → context ใหม่ กรอกรหัสผิด → คลิก `login-submit` · แล้วกรอกผู้ใช้ที่ไม่มีจริง · เรียก `GET /api/auth/me` | (ก) `staff1` / `Wrong-Pass` (ข) `nobody` / `Hw-test-pass` | ทั้ง 2 กรณี: URL ยังเป็น `/login` · `login-error` มองเห็นและไม่ว่าง · ข้อความของ (ก) = (ข) (ไม่บอกว่าบัญชีมีอยู่) [A-7] · `GET /api/auth/me` → `401` (ไม่มี session) | FR-01 · BR-G12 | P1 | V1 |
| TC-AUTH-3 | ข-1 → context ใหม่ไม่มี cookie เปิด 4 หน้า · เรียก API 6 เส้นทาง · ข-6 | หน้า `/submit` `/results` `/report` `/telemetry` · API `GET /api/results` · `GET /api/report` · `GET /api/telemetry` · `POST /api/batches` (1 ไฟล์ `kA_f90_d100.jpg`) · `POST /api/items/1/override` body `{"status":"OK","reason":"ทดสอบไม่ล็อกอิน"}` · `GET /api/report/csv` | 4 / 4 หน้าจบที่ path `/login` · 6 / 6 API ได้ `401` หรือ `403` และไม่มี `items` ในคำตอบ · ข-6 `count` = 0 (ส่งงานโดยไม่ล็อกอินไม่ถูกบันทึก) | FR-02 · BR-G12 | P1 | V14 |
| TC-G12-1 | ข-1 → `staff1` ข-3 → `staff2` ข-3 → ข-4 → เปิด `/results` ด้วย `staff1` · `staff2` · `reviewer1` และเรียก `GET /api/results` ของแต่ละคน | `staff1`: `kA_f90_d100_s1.jpg` · `staff2`: `kA_f79_d100_s2.jpg` | `staff1`: `result-row` 1 แถว `data-unit="U1"` · `staff2`: 1 แถว `data-unit="U2"` ไม่มีแถว `data-item="kA_f90_d100_s1.jpg"` และ API ไม่มี `unit` = `U1` · `reviewer1`: 2 แถว (`U1` + `U2`) แต่ละแถวมี `override-open` 1 ปุ่ม · `staff1`/`staff2`: จำนวน `override-open` = 0 | FR-02 · FR-13 · FR-14 · BR-G12 | P1 | V14 |
| TC-G12-2 | ข-1 → แต่ละบัญชี (context แยก) เปิด 4 หน้าตรงด้วย URL | ตาราง 4 บัญชี (3 บทบาท) × 4 หน้า = 16 ช่อง | ✓ = อยู่ที่ path นั้นและเห็น testid หลัก (`submit-files` / `results-table` (หรือ `results-count`; ตารางว่างไม่มี `result-row`) / `report-date` / `telemetry-pending`) · ✗ = จบที่ `/login` หรือ HTTP `403` · **staff1, staff2:** `/submit` ✓ `/results` ✓ `/report` ✗ `/telemetry` ✗ · **reviewer1:** `/submit` ✗ `/results` ✓ `/report` ✓ `/telemetry` ✗ · **admin1:** `/submit` ✗ `/results` ✗ `/report` ✗ `/telemetry` ✓ → ✓ 7 ช่อง · ✗ 9 ช่อง ตรงทั้ง 16 | FR-02 · FR-17 · BR-G12 | P1 | V14 |
| TC-G12-3 | ข-1 → `staff1` ข-3 ข-4 เก็บ `id` → ยิง API ด้วย `page.request` ของแต่ละบัญชี → ข-5 · ข-6 | `kA_f79_d100_z1.jpg` (WARN) · override body `{"status":"OK","reason":"ทดสอบสิทธิ์ร้านค้า"}` | `staff1` และ `admin1` `POST /api/items/{id}/override` → `403` ทั้งคู่ · `data-status` ยัง `WARN` · `override_by` = null · `admin1` และ `reviewer1` `POST /api/batches` (1 ไฟล์) → `403` · ข-6 ยัง 1 · `staff2` `POST /api/items/{id}/override` (รายการของ U1) → `403` · `staff1` `GET /api/report` `GET /api/report/csv` `GET /api/telemetry` → `403` · `admin1` `GET /api/report/csv` → `403` · `reviewer1` `GET /api/telemetry` → `403` · `admin1` `GET /api/results` `GET /api/report` → `403` · ตัวควบคุม: `reviewer1` `GET /api/report` → `200` · `reviewer1` `GET /api/report/csv` → `200` · `admin1` `GET /api/telemetry` → `200` | FR-02 · FR-14 · BR-G8 · BR-G12 | P1 | V12 · V14 |

### 5.2 ระบบและ API ทดสอบ (2 ข้อ)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-SYS-1 | (1) `GET /api/health` (2) ข-1 → `staff1` ข-3 ข-4 (3) reset **ไม่มี** header · header ผิด · dispatcher ไม่มี header → ข-6 (4) ข-1 → ข-6 (5) ข-8(true) → ข-3 → รอ 5 s → ข-5 (6) ข-8(false) → รอ ≤ 10 s → ข-5 | `kA_f90_d100_k1.jpg` · `kA_f90_d100_k2.jpg` · header ผิด `X-Test-Key: wrong-key` | (1) `200` และ JSON `status` = `"ok"` (2) `k1` = `OK` (3) `403` ทั้ง 3 คำขอ · ข-6 ยัง 1 (ไม่ถูกล้าง) (4) `200` · ข-6 = 0 (5) `k2`: `data-status="QUEUED"` · `data-seq=""` · `data-attempts="0"` · `data-urgent="false"` (6) `k2`: `OK` · `data-seq="1"` (reset ตั้งตัวนับเป็น 0 → หยิบแรกได้ 1) · `data-attempts="1"` | FR-19 · FR-07 · FR-08 · BR-G4 | P1 | V1 |
| TC-SYS-2 | ข-1 → เปิด `/login` (ไม่ล็อกอิน) · `/submit` `/results` (`staff1`) · `/report` (`reviewer1`) · `/telemetry` (`admin1`) อ่าน `build-stamp` | เวลาเครื่องทดสอบ (UTC) ตอนเปิดหน้า | 5 / 5 หน้ามี `build-stamp` มองเห็น · ข้อความมี `hw-38b-efupa7` · `mock` · commit สั้นตรง `\b[0-9a-f]{7,12}\b` · เวลา UTC ตรง `\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z` และห่างจากเวลาเครื่องทดสอบ ≤ 300 วินาที (ดูความเสี่ยง Q-1) | FR-18 | P2 | — |

### 5.3 ส่งชุด คิว ลองซ้ำ และเพดาน (12 ข้อ)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-G1-1 | ข-1 → `staff1` (ก) คลิก `submit-send` โดยไม่เลือกไฟล์ (ข) `page.request.post('/api/batches')` multipart ไม่มีไฟล์ (ค) ข-3 31 ไฟล์ → ข-6 | `kA_f90_d100_01.jpg` … `_31.jpg` | n = 0 < 1 → (ก) `submit-error` มองเห็น และถ้ามีคำขอ `POST /api/batches` ต้องได้ `422` [A-3] (ข) `422` · n = 31 > 30 → (ค) `422` · `submit-error` มองเห็น · ข-6 = 0 (ไม่บันทึกแม้ 30 ไฟล์แรก) | FR-04 · FR-07 · BR-G1 | P1 | V7 |
| TC-G1-2 | ข-1 → `staff1` ข-3 ชุด 1 → ข-4 → ชุด 29 → ข-4 (คิวว่างก่อนวัด) → ชุด 30 (จับเวลา t0 ตอนได้ `201` ของชุด 30) → ข-4 → ข-6 · อ่าน `data-seq` ทุกแถว | ชุด 1: `kA_f90_d100_a01` · ชุด 29: `kA_f90_d100_b01`–`b29` · ชุด 30: `kA_f90_d100_c01`–`c30` (ชื่อไม่ซ้ำข้ามชุด · วัด NFR-08 ซ้ำที่ TC-TEL-1) | 1 · 29 · 30 อยู่ในช่วง 1–30 → `201` ทั้ง 3 · ข-6 = 1 + 29 + 30 = **60** · ทุกแถว `OK` `data-attempts="1"` · 30 รายการของชุดสุดท้ายได้สถานะสุดท้ายภายใน t0 + 60 s (NFR-08) · `data-seq` ทั้ง 60 แถว = {1, 2, …, 60} ไม่ซ้ำไม่ขาด (ไม่หยิบซ้ำ · `SKIP LOCKED`) | FR-03 · FR-04 · FR-07 · FR-08 · BR-G1 | P1 | V7 |
| TC-G2-1 | ข-1 → `staff1` ข-3 ชุด A → ชุด B → ข-4 → ข-5 · ข-6 | ชุด A: `size_under.png` (5,242,879 B) + `kA_f90_d100_a.jpg` · ชุด B: `size_exact.png` (5,242,880 B) + `kA_f90_d100_b.jpg` | 5,242,879 ≤ 5,242,880 และ 5,242,880 ≤ 5,242,880 → `201` ทั้ง 2 ชุด · ข-6 = 2 + 2 = 4 · `size_under.png` และ `size_exact.png` ชื่อนอกรูปแบบ → `kA_f90_d100` → `OK` และ `short_side_px` = 60 (อ่าน S จาก PNG จริง) | FR-03 · FR-04 · FR-07 · BR-G2 | P1 | V7 |
| TC-G2-2 | ข-1 → `staff1` ข-3 ทีละชุด → ข-6 หลังทุกชุด | ชุด C: `size_over.png` (5,242,881 B) + `kA_f90_d100.jpg` · ชุด D: `fake.jpg` (ข้อความ `not a real jpeg`) + `kA_f90_d100.jpg` · ชุด E: `doc.pdf` (`%PDF-1.4`) + `kA_f90_d100.jpg` | C: 5,242,881 > 5,242,880 → `422` · D, E: ไบต์ต้นไม่ใช่ `FF D8 FF` / `89 50 4E 47 0D 0A 1A 0A` → `422` (ตรวจ magic bytes ไม่ใช่นามสกุล) · ทุกชุด `submit-error` มองเห็นและมีชื่อไฟล์ที่ผิด · ข-6 = 0 ทุกครั้ง (ไม่รับแม้ `kA_f90_d100.jpg`) | FR-04 · FR-07 · BR-G2 | P1 | V7 |
| TC-G3-1 | ข-1 → `staff1` ข-3 ด่วน 4 → ด่วน 5 → ด่วน 6 → ปกติ 1 → ข-4 → ข-5 · ข-6 | ด่วน: `kA_f90_d100_a1` … `_a4` · `_b1` … `_b5` · `_c1` … `_c6` (ไม่ซ้ำข้ามชุด) · ปกติ: `kA_f90_d100_01.jpg` | 4 ≤ 5 → `201` · 5 ≤ 5 → `201` · 6 > 5 → `422` + `submit-error` · ปกติ 1 → `201` · ข-6 = 4 + 5 + 1 = **10** · 9 แถวด่วน `data-urgent="true"` · 1 แถวปกติ `data-urgent="false"` · ทั้ง 10 แถวจบ `OK` | FR-05 · FR-07 · BR-G3 | P1 | V8 |
| TC-G4-1 | ข-1 → ข-8(true) → `staff1` ข-3 ปกติ 10 → ด่วน 5 → ด่วน 5 (ทุกชุด `201`) → ข-8(false) → ข-4 → เรียงแถวตาม `data-seq` | ปกติ `kA_f90_d100_n01` … `n10` · ด่วน `kA_f90_d100_u01` … `u05` และ `u06` … `u10` | คำนวณจาก "ด่วนก่อน · ด่วนติดกันครบ 4 และมีปกติรอ → ปกติ 1 · ในกลุ่มเรียงตามเวลาที่รับ": seq 1–4 = `u01`–`u04` · **5 = `n01`** · 6–9 = `u05`–`u08` · **10 = `n02`** · 11–12 = `u09`–`u10` · 13–20 = `n03`–`n10` · ตรวจซ้ำแบบกติกา: ไม่มีด่วนติดกัน > 4 ขณะยังมีปกติรอ · seq ของด่วนทั้ง 10 < seq ของ `n03` (= 13) | FR-05 · FR-08 · BR-G4 | P1 | V9 |
| TC-G4-2 | ข-1 → ข-8(true) → `staff1` ข-3 ด่วน 5 → ด่วน 1 → ข-8(false) → ข-4 | ด่วน `kA_f90_d100_u01` … `u05` · `u06` | ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด: seq 1–6 = `u01`–`u06` ตามลำดับที่รับ (seq 5 และ 6 ยังเป็นด่วน) · ทั้ง 6 แถว `data-urgent="true"` `OK` | FR-08 · BR-G4 | P1 | — |
| TC-G5-1 | ข-1 → ข-7 (นับก่อน) → `staff1` ข-3 ชุด 3 ไฟล์ → ข-4 → ข-5 → รออีก 5 s → ข-5 ซ้ำ → ข-7 | `kA_f90_d100_good.jpg` · `kA_f90_d100_fail2.jpg` · `kA_f90_d100_poison.jpg` | good: สำเร็จครั้งแรก → `OK` `data-attempts="1"` · fail2: 500, 500, 200 → `OK` `data-attempts="3"` `data-original-status="OK"` · poison: 500 × 3 → `ERROR` `data-attempts="3"` `data-original-status="ERROR"` · หลังรอ 5 s attempts ยังไม่เกิน 3 · ล็อกที่เพิ่ม (`POST /v1/chat/completions`) = 1 + 3 + 3 = **7** บรรทัด (`200` × 2 · `500` × 5) | FR-10 · FR-20 · BR-G5 | P1 | V10 |
| TC-ERR-1 | ข-1 → ข-7 → `staff1` ข-3 → ข-4 → รอ 5 s → ข-5 (เก็บ `data-id` = id1) · ข-7 → ส่งไฟล์เดิมเป็นชุดใหม่ → ข-4 **รอจนมี 2 แถวและแถวที่ `data-id` > id1 ได้สถานะสุดท้าย** → ข-6 · ข-7 | `kA_f90_d100_poison.jpg` (ส่ง 2 ครั้ง) | ครั้งแรก: `ERROR` · `data-attempts="3"` · ล็อกเพิ่ม 3 บรรทัด status `500` ทั้งหมด (ไม่มีครั้งที่ 4 หลังรอ 5 s) · ส่งใหม่ได้ [A-5]: `201` · ข-6 = 2 (แถวใหม่ `data-item` เดิม) · แถวใหม่จบ `ERROR` `data-attempts="3"` · ล็อกรวม 6 บรรทัด `500` | FR-10 · FR-20 · BR-G5 | P1 | V10 |
| TC-ERR-2 | ข-1 → ข-7 → `staff1` ข-3 → ข-4 → ข-5 · ข-7 เรียงตาม `msec` | `kA_f90_d100_fail2.jpg` | `OK` · `data-attempts="3"` · `answer` = `Apparel`, 90, 100 · ล็อกเพิ่ม 3 บรรทัดเรียงเวลา `500` → `500` → `200` · `data-request-id` = `request_id` ของบรรทัด `200` (32 hex) · `data-upstream` = `upstream_addr` ของบรรทัด `200` (เก็บค่าจาก NGINX ไม่สร้างเอง) | FR-09 · FR-10 · FR-20 · BR-G5 | P1 | V10 |
| TC-G6-1 | ข-1 → ข-8(true) → `staff1` ข-3 ปกติ 30 × 6 → ปกติ 19 → ปกติ 1 → ปกติ 1 → ด่วน 5 → `admin1` `/telemetry` → **`staff2` (ร้าน U2) ปกติ 1 ไฟล์ `kA_f90_d100_x1.jpg`** → `staff1` ปกติ 1 อีกครั้ง → ข-6 → ข-8(false) (finally) | `kA_f90_d100_q001` … `q199` · `q200` · `q201` · ด่วน `kA_f90_d100_qu1` … `qu5` | P + n = 180 + 19 = 199 ≤ 200 → `201` · 199 + 1 = 200 ≤ 200 → `201` · 200 + 1 = 201 > 200 → `429` · `Retry-After` = max(60, ⌈1 ÷ 8⌉ × 60) = **`60`** · `submit-error` มองเห็น · ด่วน 5 ไม่นับใน P → `201` · `telemetry-pending` = **`200`** · `staff2` ปกติ 1 → **`429`** `Retry-After` `60` (P นับรวมทั้งระบบ U1 + U2 ไม่แยกตามร้าน · ไม่บันทึก) · ปกติ 1 อีกครั้ง → ยัง `429` `60` (ด่วนไม่เพิ่ม P) · ข-6 = 200 + 5 = **205** | FR-06 · FR-07 · FR-17 · BR-G6 | P1 | V11 |
| TC-G6-2 | ข-1 → ข-8(true) → `staff1` ข-3 ปกติ 30 × 6 + 20 (P = 200) → ปกติ 8 → ปกติ 9 → ข-6 → ข-8(false) → รอ `telemetry-pending` = `0` (≤ 120 s) → ปกติ 9 อีกครั้ง | `kA_f90_d100_q001` … `q200` · ชุด 8 (`q201`–`q208`) · ชุด 9 (`q201`–`q209`) | 200 + 8 = 208 → `429` · ⌈8 ÷ 8⌉ × 60 = **`60`** · 200 + 9 = 209 → `429` · ⌈9 ÷ 8⌉ × 60 = **`120`** · ข-6 คง 200 · หลังเปิด Dispatcher P = 0 → 0 + 9 ≤ 200 → `201` · ข-6 = 209 | FR-06 · FR-17 · BR-G6 | P1 | V11 |

### 5.4 สถานะของรายการ R1–R4 · G7 · mock (28 ข้อ · รวม Test Case ขั้นต่ำของโจทย์ 22 ข้อ)

ทุกข้อใช้ขั้นมาตรฐาน **S(ไฟล์)** (หัวข้อ 4) · 1 TC = 1 `test()` = ส่งชุดของตัวเอง (1 ไฟล์ เว้นระบุ) · กติกาที่ไม่ได้กล่าวถึงในแถว = ไม่เข้า (L = 100 อยู่ใน 20–200 · หมวดไม่ใช่ Personal Care · S = 60 ≥ 50)

| รหัส | ขั้นตอน | ข้อมูล (ไฟล์ · ภาพ) | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-R1-1 | S | `kA_f49_d100.jpg` · 60 × 80 | `conf_pct` = 49 < 50 → **`ALERT`** · `answer.conf_pct` = 49 | FR-11 · FR-12 · BR-R1 (เส้น 50 ต่ำกว่า) | P1 | V2 |
| TC-R1-2 | S | `kA_f50_d100.jpg` · 60 × 80 | 50 ≤ 50 ≤ 79 → **`WARN`** · `conf_pct` = 50 | FR-11 · FR-12 · BR-R1 (เส้น 50 เท่ากับ) | P1 | V2 |
| TC-R1-3 | S | `kA_f51_d100.jpg` · 60 × 80 | 50 ≤ 51 ≤ 79 → **`WARN`** · `conf_pct` = 51 | FR-11 · FR-12 · BR-R1 (เส้น 50 สูงกว่า) | P1 | V2 |
| TC-R1-4 | S | `kA_f79_d100.jpg` · 60 × 80 | 79 ≤ 79 → **`WARN`** · `conf_pct` = 79 | FR-11 · FR-12 · BR-R1 (เส้น 80 ต่ำกว่า) | P1 | V2 |
| TC-R1-5 | S | `kA_f80_d100.jpg` · 60 × 80 | 80 ≥ 80 → **`OK`** · `conf_pct` = 80 | FR-11 · FR-12 · BR-R1 (เส้น 80 เท่ากับ) | P1 | V2 |
| TC-R1-6 | S | `kA_f81_d100.jpg` · 60 × 80 | 81 ≥ 80 → **`OK`** · `conf_pct` = 81 | FR-11 · FR-12 · BR-R1 (เส้น 80 สูงกว่า) | P1 | V2 |
| TC-R1-7 | S (ชุด 2 ไฟล์) | `kA_f0_d100.jpg` · `kA_f100_d100.jpg` · 60 × 80 | ค่าสุดขั้ว: 0 < 50 → **`ALERT`** (`conf_pct` = 0) · 100 ≥ 80 → **`OK`** (`conf_pct` = 100 จาก logprob 0.0 ไม่เกิน 100) | FR-11 · FR-20 · BR-R1 | P2 | — |
| TC-R2-1 | S | `kA_f90_d19.jpg` · 60 × 80 | L = 19 < 20 → **`WARN`** · `answer.desc_len` = 19 | FR-11 · FR-12 · BR-R2 (เส้น 20 ต่ำกว่า) | P1 | V3 |
| TC-R2-2 | S | `kA_f90_d20.jpg` · 60 × 80 | 20 ≤ L = 20 ≤ 200 → **`OK`** · `desc_len` = 20 | FR-11 · FR-12 · BR-R2 (เส้น 20 เท่ากับ) | P1 | V3 |
| TC-R2-3 | S | `kA_f90_d21.jpg` · 60 × 80 | L = 21 → **`OK`** · `desc_len` = 21 | FR-11 · FR-12 · BR-R2 (เส้น 20 สูงกว่า) | P1 | V3 |
| TC-R2-4 | S | `kA_f90_d199.jpg` · 60 × 80 | L = 199 ≤ 200 → **`OK`** · `desc_len` = 199 | FR-11 · FR-12 · BR-R2 (เส้น 200 ต่ำกว่า) | P1 | V3 |
| TC-R2-5 | S | `kA_f90_d200.jpg` · 60 × 80 | L = 200 ≤ 200 → **`OK`** · `desc_len` = 200 | FR-11 · FR-12 · BR-R2 (เส้น 200 เท่ากับ) | P1 | V3 |
| TC-R2-6 | S | `kA_f90_d201.jpg` · 60 × 80 | L = 201 > 200 → **`WARN`** · `desc_len` = 201 | FR-11 · FR-12 · BR-R2 (เส้น 200 สูงกว่า) | P1 | V3 |
| TC-R3-1 | S | `kP_f90_d100.jpg` · 60 × 80 | `category` = `Personal Care` → อย่างน้อย WARN · R1 (90) = OK → **`WARN`** | FR-12 · BR-R3 | P1 | V4 |
| TC-R3-2 | S | `kA_f90_d100.jpg` · 60 × 80 | `Apparel` ไม่เข้า R3 → **`OK`** | FR-12 · BR-R3 | P1 | V4 · V1 |
| TC-R3-3 | S | `kC_f90_d100.jpg` · 60 × 80 | `Accessories` → **`OK`** | FR-12 · BR-R3 | P1 | V4 |
| TC-R3-4 | S | `kF_f90_d100.jpg` · 60 × 80 | `Footwear` → **`OK`** | FR-12 · BR-R3 | P1 | V4 |
| TC-R4-1 | S | `s49/kA_f90_d100.jpg` · **49 × 80** | S = min(49, 80) = 49 < 50 → **`INVALID`** · `short_side_px` = 49 | FR-07 · FR-12 · BR-R4 (ต่ำกว่า) | P1 | V5 |
| TC-R4-2 | S | `s50/kA_f90_d100.jpg` · **50 × 80** | S = 50 ≥ 50 → **`OK`** · `short_side_px` = 50 | FR-07 · FR-12 · BR-R4 (เท่ากับ) | P1 | V5 |
| TC-R4-3 | S | `s51/kA_f90_d100.jpg` · **51 × 80** | S = 51 → **`OK`** · `short_side_px` = 51 | FR-07 · FR-12 · BR-R4 (สูงกว่า) | P1 | V5 |
| TC-R4-4 | S | `s49w/kA_f90_d100.jpg` · **80 × 49** (แนวนอน) | S = min(80, 49) = 49 < 50 → **`INVALID`** (ใช้ด้านสั้น ไม่ใช่ด้านกว้าง) · `short_side_px` = 49 | FR-07 · FR-12 · BR-R4 | P2 | — |
| TC-PRI-1 | S | `kP_f40_d100.jpg` · 60 × 80 | R1: 40 < 50 → ALERT · R3: WARN · G7: ALERT > WARN → **`ALERT`** | FR-12 · BR-G7 · BR-R1 · BR-R3 | P1 | V6 |
| TC-PRI-2 | S | `kA_f40_d100.jpg` (อยู่ที่ root ของ `<outdir>` ไม่ใช่ `s49/` ตาม `make_fixtures.py`) · **49 × 80** | R4: INVALID · R1: ALERT · G7: INVALID > ALERT → **`INVALID`** | FR-12 · BR-G7 · BR-R4 · BR-R1 | P1 | V6 |
| TC-PRI-3 | S | `kP_f90_d19.jpg` · 60 × 80 | R2: WARN · R3: WARN · สองเงื่อนไข WARN ไม่ยกเป็นระดับสูงกว่า → **`WARN`** | FR-12 · BR-G7 · BR-R2 · BR-R3 | P1 | V6 |
| TC-MOCK-1 | S | `shirt.jpg` · 60 × 80 | ชื่อนอกรูปแบบ → ค่าตั้งต้น `kA_f90_d100` → `Apparel`, 90, 100 → **`OK`** | FR-20 · FR-12 · BR-R1 | P1 | — |
| TC-MOCK-2 | S | `kA_f80_d100_a.jpg` · 60 × 80 | ข้อความต่อท้าย `_a` ไม่กระทบ → 80 → **`OK`** · `conf_pct` = 80 · `data-item` = `kA_f80_d100_a.jpg` | FR-20 · BR-R1 | P2 | — |
| TC-MOCK-3 | S | `kC_f79_d100.png` · PNG 60 × 80 | PNG รับได้ (G2) · `Accessories`, 79 → 50 ≤ 79 ≤ 79 → **`WARN`** | FR-04 · FR-20 · BR-G2 · BR-R1 | P2 | — |
| TC-ANS-1 | S + อ่านข้อความในแถว | `kP_f73_d150.jpg` · 60 × 80 | `answer` = {`category`: `Personal Care`, `gender`: `Unisex`, `colour`: `Black`, `conf_pct`: ⌊exp(ln(73.5 ÷ 100)) × 100⌋ = **73**, `desc_len`: **150**} · R1 WARN + R3 WARN → **`WARN`** · ข้อความใน `result-row` มี `Personal Care` · `Unisex` · `Black` · `73` | FR-11 · FR-12 · BR-R1 · BR-R3 | P2 | — |

### 5.5 หน้าผลและการแก้ผล (3 ข้อ)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-RES-1 | ข-1 → `staff1` ข-3 ชุดละ 30 × 10 แล้ว 1 (รอ ข-4 ทุกชุดเพื่อให้ P < 200) → เปิด `/results` ไม่คลิกเปลี่ยนหน้า → นับ `result-row` · อ่าน `data-id` ไล่บนลงล่าง → ทำซ้ำด้วย `reviewer1` | `kA_f90_d100_r001` … `r301` (301 รายการ) | 30 × 10 + 1 = 301 ≥ 300 → `staff1` เห็น `result-row` = **301** ในหน้าเดียว · `data-id` ลดลงทุกแถวจากบนลงล่าง (ใหม่อยู่บน) · แถวแรก `data-item` = `kA_f90_d100_r301.jpg` · แถวสุดท้าย = `r001` · `reviewer1` เห็น 301 เช่นกัน | FR-13 · BR-G12 | P1 | — |
| TC-G8-1 | ข-1 → `staff1` ข-3 → ข-4 → `reviewer1` `/results` แต่ละแถว: `override-open` → `override-status` = `OK` → `override-reason` → `override-submit` → รีเฟรช → ข-5 | `kA_f79_d100_o1` / `_o2` / `_o3.jpg` (WARN ทั้ง 3) · เหตุผล o1 `" 123456789 "` · o2 `" 1234567890 "` · o3 `" 12345678901 "` | หลัง trim: 9 < 10 → o1 ถูกปฏิเสธ: `override-error` มองเห็น · `data-status` ยัง `WARN` · `override_by` = null · 10 ≥ 10 → o2 รับ: `data-status="OK"` · `data-original-status="WARN"` · แถวแสดง `reviewer1` · API `override_by` = `reviewer1` · `override_reason` = `1234567890` · `override_at` ห่างเวลาทดสอบ ≤ 120 s · 11 → o3 รับ: `OK` / original `WARN` | FR-14 · BR-G8 | P1 | V12 |
| TC-G8-2 | ข-1 → `staff1` ข-3 → ข-4 → `reviewer1` ยิง `POST /api/items/{id}/override` ด้วย `page.request` ตามลำดับ → ข-5 หลังทุกคำขอ | `kA_f79_d100_p1.jpg` · `_p2.jpg` (WARN) · p1: `{"status":"OK","reason":" 123456789 "}` · `" กขคงจฉชซฌ "` (9 code point · 27 ไบต์) · `" แก้ผลแล้ว "` (สระ/วรรณยุกต์ · 9 code point) · `" แก้ผลแล้ว! "` (10 code point) · `"          "` (ช่องว่าง 10) · `" กขคงจฉชซฌญ "` (10 code point) · p2: `{"status":"ALERT","reason":"ตรวจสอบแล้วครับ"}` (15) แล้ว `{"status":"OK","reason":"แก้กลับเป็นปกติแล้ว"}` | ฝั่ง server นับ code point หลัง trim: 9 → `422` · ไทย 9 → `422` (ไม่นับไบต์) · `แก้ผลแล้ว` 9 → `422` (นับ code point ไม่ใช่ grapheme 6 ตัว) · ช่องว่างล้วน → 0 → `422` · ทั้ง 4 ครั้งแรก p1 ยัง `WARN` · ไทย 10 หรือ `แก้ผลแล้ว!` 10 → `200` → p1 `OK` / original `WARN` (ส่งตัวใดตัวหนึ่งเป็นครั้งสำเร็จ อีกตัวส่งหลังจากนั้นได้ `200` เช่นกัน) · p2 → `200` `ALERT` → `200` `OK` · `data-original-status` ของ p2 ยัง **`WARN`** (สถานะเดิมของโมเดล ไม่ถูกเขียนทับเมื่อแก้หลายครั้ง) | FR-14 · BR-G8 | P1 | V12 |

### 5.6 รายงานรายวันและ CSV (7 ข้อ)

สูตร: อัตราปกติ = OK ÷ (OK + WARN + ALERT) × 100 ปัดครึ่งขึ้นทศนิยม 1 ตำแหน่ง · ใช้สถานะหลังแก้ · ไม่นับ INVALID ERROR · ตัวหาร 0 → `NA` · แดงเมื่อค่าที่ปัดแล้ว < 75.0 · `total` = OK + WARN + ALERT + INVALID + ERROR

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-G9-1 | ข-1 → `staff1` ข-3 ชุดแรก → ข-4 → ข-9 → **ดาวน์โหลด CSV รอบแรก (`report-export-csv`)** → ส่ง OK 1 → ข-4 → ข-9 → ส่ง WARN 1 → ข-4 → ข-9 | ชุดแรก: `s49/kA_f90_d100.jpg` (INVALID) + `kA_f90_d100_poison.jpg` (ERROR) · OK: `kA_f90_d100_g1.jpg` · WARN: `kA_f79_d100_g2.jpg` | U1 รอบ 1: ตัวหาร 0 + 0 + 0 = 0 → **`NA`** · `data-alert="none"` [A-1] · `total` = 2 · `n-invalid` 1 · `n-error` 1 · CSV รอบแรกแถว U1 = `D,U1,2,0,0,0,1,1,NA` (ช่อง `ok_rate` = `NA` ตรงกับหน้า) · รอบ 2: 1 ÷ 1 → **`100.0`** `none` · `total` 3 · รอบ 3: 1 ÷ 2 → **`50.0`** · 50.0 < 75.0 → **`red`** · `total` 4 | FR-15 · BR-G9 · BR-G10 | P1 | V13 |
| TC-G9-2 | ข-1 → `staff1` ข-3 ชุดเดียว 18 ไฟล์ → ข-4 → ข-9 | OK 5: `kA_f90_d100_h01`–`h05` · WARN 10: `kA_f79_d100_h01`–`h10` · ALERT 1: `kA_f40_d100_h01` · INVALID 1: `s49/kA_f90_d100.jpg` · ERROR 1: `kA_f90_d100_poison_h.jpg` | U1: `total` = **18** · `n-ok` 5 · `n-warn` 10 · `n-alert` 1 · `n-invalid` 1 · `n-error` 1 · อัตรา = 5 ÷ (5 + 10 + 1) × 100 = 31.25 → ปัดครึ่งขึ้น **`31.3`** · `red` (ถ้าไม่นับ ALERT = 33.3 · ถ้านับ INVALID/ERROR = 27.8 · ถ้าปัดแบบ banker/ตัดทิ้ง = 31.2 → ถือว่าไม่ผ่าน) | FR-15 · BR-G9 · BR-G10 | P1 | V13 |
| TC-G9-3 | ข-1 → `staff1` ข-3 → ข-4 → ข-9 อ่านค่า `report-date` → เปลี่ยน `report-date` เป็นเมื่อวาน (Asia/Bangkok) → อ่าน `report-row` · อ่าน `report_date` ของรายการจาก API | `kA_f90_d100_d1.jpg` · วันนี้คำนวณในสคริปต์ด้วย `Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Bangkok'})` | `report-date` เริ่มต้น = วันนี้ตาม Asia/Bangkok · U1 วันนี้ `total` 1 `100.0` · `report_date` ของรายการ = วันนี้ (Asia/Bangkok) · วันเมื่อวาน: U1 `total` 0 (หรือไม่มีแถว U1) และไม่มีค่าใดนับรายการของวันนี้ | FR-15 · BR-G9 | P2 | — |
| TC-G10-1 | ข-1 → `staff1` ข-3 ชุดละ ≤ 30 จนครบ → ข-4 → ข-9 | OK 146: `kA_f90_d100_a001`–`a146` · WARN 49: `kA_f79_d100_w001`–`w049` (รวม 195 · 7 ชุด) | 146 ÷ 195 × 100 = 74.87 → **`74.9`** · 74.9 < 75.0 → **`red`** · `total` 195 · `n-ok` 146 · `n-warn` 49 | FR-15 · BR-G9 · BR-G10 (ต่ำกว่า) | P1 | V13 |
| TC-G10-2 | ข-1 → `staff1` ข-3 → ข-4 → ข-9 → `reviewer1` แก้ `kA_f90_d100_t1.jpg` เป็น `WARN` ผ่าน `override-*` → ข-9 | OK 3: `kA_f90_d100_t1`–`t3` · WARN 1: `kA_f79_d100_t1` · เหตุผล `"ทดสอบรายงานหลังแก้ผล"` (≥ 10) | ก่อนแก้: 3 ÷ 4 = **`75.0`** · 75.0 < 75.0 ไม่จริง → **`none`** · `total` 4 · หลังแก้ (ใช้สถานะหลังแก้): 2 ÷ 4 = **`50.0`** → **`red`** · `total` ยัง 4 · `n-ok` 2 · `n-warn` 2 | FR-14 · FR-15 · BR-G9 · BR-G10 (เท่ากับ) | P1 | V13 |
| TC-G10-3 | ข-1 → `staff1` ข-3 ชุดละ ≤ 30 จนครบ → ข-4 → ข-9 | OK 148: `kA_f90_d100_a001`–`a148` · WARN 49: `kA_f79_d100_w001`–`w049` (รวม 197) | 148 ÷ 197 × 100 = 75.13 → **`75.1`** → **`none`** · `total` 197 | FR-15 · BR-G9 · BR-G10 (สูงกว่า) | P1 | V13 |
| TC-G11-1 | ข-1 → `staff1` ข-3 → `staff2` ข-3 → ข-4 → ข-9 → คลิก `report-export-csv` รอ `download` → อ่านไฟล์ เทียบกับ `report-row` ทีละช่อง | U1: `kA_f90_d100_c1`, `_c2` (OK) · `kA_f79_d100_c1`, `_c2` (WARN) · U2: `kA_f90_d100_c3` (OK) · `kA_f40_d100_c1` (ALERT) · `s49/kA_f90_d100.jpg` (INVALID) · `kA_f90_d100_poison_c.jpg` (ERROR) | บรรทัดแรก = `date,unit,total,ok,warn,alert,invalid,error,ok_rate` ตรงตัว · ข้อมูล 2 บรรทัด (ลำดับไม่บังคับ): `D,U1,4,2,2,0,0,0,50.0` (2 ÷ 4) · `D,U2,4,1,0,1,1,1,50.0` (1 ÷ 2) · D = วันนี้ Asia/Bangkok · ทุกช่องตรง `data-total` `data-n-ok` `data-n-warn` `data-n-alert` `data-n-invalid` `data-n-error` `data-ok-rate` ของ `report-row` หน่วยเดียวกัน | FR-16 · BR-G11 · BR-G9 | P1 | V13 |

### 5.7 Telemetry · Load balance · Failover · API key (3 ข้อ)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาด (คำนวณ) | FR / BR | P | V |
|---|---|---|---|---|---|---|
| TC-TEL-1 | ข-1 → ข-7 → `staff1` ข-3 30 ไฟล์ → ข-4 (≤ 60 s) → `admin1` `/telemetry` อ่าน `upstream-row` ทุกแถว → ข-5 ทุกแถว → ข-7 | `kA_f90_d100_lb01` … `lb30` | `upstream-row` = **2** แถว · `data-count` > 0 ทั้งคู่ · ผลรวม `data-count` = 30 (ทุกรายการได้คำตอบ 1 ครั้ง · reset ล้างสถิติ) · `data-state="up"` ทั้งคู่ · `data-upstream` ของ 30 รายการอยู่ในชุดของ `upstream-row` และครบทั้ง 2 ค่า · ล็อกเพิ่ม 30 บรรทัด `200` มี `upstream_addr` ต่างกัน **2** ค่า | FR-09 · FR-17 · FR-22 (least_conn) · BR-G12 | P1 | V15 |
| TC-TEL-2 | ข-1 → ส่ง 30 ไฟล์ให้ครบ 2 upstream → อ่าน `data-count` ตั้งต้น · หา IP ของ `mock-ai-1` ด้วย `docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' shopsnap-mock-ai-1-1` → `docker compose -f $REPO_ROOT/hw/app/docker-compose.yml stop mock-ai-1` → รอ 10 s → `staff1` ข-3 20 ไฟล์ → ข-4 (≤ 60 s) → `admin1` `/telemetry` → **finally (ทำเสมอ):** `docker compose … start mock-ai-1` → **รอ ≥ 35 s** (เกิน `fail_timeout=30s` ใน `nginx.conf`) แล้ว probe: ส่งชุด 4 ไฟล์ทิ้ง (`kA_f90_d100_pr1`–`pr4`) วนจน `upstream-row` ของ `${ip}:8000` กลับ `data-state="up"` (ไม่เกิน 90 s) และ `/api/health` = ok · ไม่กลับ = หยุดรอบ (8.1) | `kA_f90_d100_lb01`–`lb30` · `kA_f90_d100_fo01` … `fo20` | 20 / 20 รายการได้สถานะสุดท้ายและ **ไม่มี `ERROR`** (ทั้งหมด `OK`) · แถว `upstream-row` ที่ `data-upstream` = `${ip}:8000` (docker inspect คืนเฉพาะ IP ต้องต่อ `:8000` ก่อนเทียบ): `data-state="down"` · `data-count` เท่าค่าตั้งต้น · อีกแถว `up` และ `data-count` = ตั้งต้น + 20 | FR-17 · BR-G5 · NFR-09 | P1 | V16 |
| TC-SEC-1 | ข-1 → ข-7 → `admin1` เปิด `/telemetry` (Playwright `page` · อ่าน `telemetry-pending` และผลรวม `data-count` ของ `upstream-row` เก็บเป็นค่าตั้งต้น) → รัน `docker compose -f $REPO_ROOT/hw/app/docker-compose.yml exec -T web node -e "<fetch>"` 4 คำขอไป `http://nginx:8080` → รีเฟรช `/telemetry` → เขียนผล status + บรรทัดล็อกลงหน้า (`page.evaluate` เติม `<pre data-testid="sec-evidence">` ใน DOM เพื่อให้ GIF มีเนื้อหา) → ข-7 | (ก) `POST /v1/chat/completions` ไม่มี `Authorization` (ข) `Authorization: Bearer wrong-key` (ค) `GET /v1/models` ไม่มี key (ง) `GET /health` | (ก) `401` (ข) `401` (ค) `401` (ง) `200` · ล็อกที่เพิ่ม = **4 บรรทัด**: `401` × 3 (ก ข ค) และ `200` × 1 (`/health`) · **ทั้ง 4 บรรทัด `upstream_addr` = `-`** (ไม่ส่งต่อถึง mock · แม้ `/health` ก็ไม่มี upstream) · ผลรวม `data-count` และ `telemetry-pending` ของ `/telemetry` ไม่เปลี่ยนจากค่าตั้งต้น (คำขอ 401 ไม่ถูกนับ) · ไม่มีค่า key ใดโผล่ในหน้าหรือล็อก | FR-09 · NFR-10 · US-18 | P1 | — |

**สรุปจำนวน:** 5.1 = 6 · 5.2 = 2 · 5.3 = 12 · 5.4 = 28 · 5.5 = 3 · 5.6 = 7 · 5.7 = 3 · **รวม 61 ข้อ** (P1 = 54 · P2 = 7: TC-SYS-2 · TC-R1-7 · TC-R4-4 · TC-MOCK-2 · TC-MOCK-3 · TC-ANS-1 · TC-G9-3)

---

## 6. การตรวจระดับ Unit (ส่วนเสริม · ไม่นับใน 61 TC)

ค่าที่ทำผ่านเบราว์เซอร์ไม่ได้ (EXPLORATION ส่งต่อ) ตรวจที่ฟังก์ชันใน `hw/app/web/lib/rules.ts` และ `lib/report.ts` ด้วย vitest · **วิธีรัน (ไม่แก้ไฟล์ใน `hw/app/`):** ติดตั้ง `vitest` ใน `hw/test/e2e/package.json` (Entry E-7) แล้วเขียนชุดตรวจ `hw/test/e2e/unit/rules.unit.test.ts` ที่ `import` ฟังก์ชันจาก `../../../app/web/lib/rules` และ `../../../app/web/lib/report` ด้วยพาธสัมพัทธ์ครบ UT-01–UT-11 (ไม่รัน `hw/app/web/tests/rules.test.ts` เพราะ `vitest` ไม่อยู่ใน `package.json` ของเว็บและไม่มี `node_modules`) · สั่งรัน `npx vitest run --root hw/test/e2e` · ผลรวมใน `TEST-REPORT.md` แยกตาราง · ถ้า `lib/*.ts` import โมดูลที่ไม่มีบนเครื่องทดสอบ ให้ใช้ `alias` ใน `vitest.config.ts` ของ `hw/test/e2e/`

| รหัส | ฟังก์ชัน | ข้อมูล → ผลที่คาด | BR |
|---|---|---|---|
| UT-01 | `parseCompletion` | token ของค่า `category` 2 ตัว `"App"` −0.10 · `"arel"` −0.05 → Σ = −0.15 → exp = 0.8607 → `conf_pct` **86** (ไม่นับ token `"` หรือ key) | R1 |
| UT-02 | `parseCompletion` | logprob = ln((c + 0.5) ÷ 100) สำหรับ c = 0 · 49 · 50 · 51 · 79 · 80 · 81 · 99 → ได้ c ตรงทุกค่า · c = 100 ใช้ logprob 0.0 → 100 | R1 |
| UT-03 | `codePointLength` / `parseCompletion` | `"  " + "A"×L + "  "` → `desc_len` = L (L = 19 · 20 · 200 · 201) · `"เสื้อยืด"` → **8** | R2 |
| UT-04 | `parseCompletion` · `isAttemptFailure` | `content` = `{"category": "Apparel"` (ไม่ปิด) → `answer` = null → นับเป็นความล้มเหลว | G5 |
| UT-05 | `isTimeout` · `afterFailure` | 59,000 ms → ไม่ timeout · 60,000 ms → ไม่ timeout · 61,000 ms → timeout · ล้มเหลวครั้งที่ 1 แล้วสำเร็จครั้งที่ 2 → `attempts` = 2 · `afterFailure(1)`, `(2)` = RETRY · `(3)` = ERROR | G5 |
| UT-06 | `wantUrgent` · `nextUrgentStreak` | streak 3 + มีปกติรอ → ด่วน · streak 4 + มีปกติรอ → ปกติ · streak 4 + ไม่มีปกติรอ → ด่วน | G4 |
| UT-07 | `retryAfterSeconds` · `checkQueueCap` | P = 200: n = 1 → 60 · 8 → 60 · 9 → 120 · 16 → 120 · 17 → 180 · P + n = 199 / 200 รับ · ชุดด่วนไม่ถูกปฏิเสธ | G6 |
| UT-08 | `formatOkRate` | ตัวหาร 10,000: OK 5,994 / 5,995 / 5,996 → `59.9` / `60.0` / `60.0` · (0, 0, 0) → `NA` · **OK 7,494 / 10,000 → `74.9` · OK 7,495 / 10,000 → `75.0`** (ปัดครึ่งขึ้นที่เส้นแดง) | G9 |
| UT-09 | `reportAlert` | `74.9` → `red` · `75.0` → `none` · `75.1` → `none` · `NA` → `none` · **ต่อจาก `formatOkRate`: OK 7,494 / 10,000 → `74.9` → `red` · OK 7,495 / 10,000 → `75.0` → `none`** (G10 เทียบค่าหลังปัด ไม่ใช่ค่าดิบ 74.95) | G10 |
| UT-10 | `bangkokDate` | `2026-12-21T16:59:59Z` → `2026-12-21` · `2026-12-21T17:00:00Z` → `2026-12-22` (เที่ยงคืน UTC+7) | G9 |
| UT-11 | `validateOverrideReason` | `" 123456789 "` → ไม่ผ่าน · `" 1234567890 "` → ผ่าน · ไทยมีสระ/วรรณยุกต์: `"แก้ผลแล้ว"` (9 code point · 6 กลุ่มตัวอักษร) → ไม่ผ่าน · `"แก้ผลแล้ว!"` (10 code point) → ผ่าน (นับ code point ไม่ใช่ grapheme) | G8 |

---

## 7. Traceability

### 7.1 Test Case ขั้นต่ำของโจทย์ (PROBLEM.md หัวข้อ 9) → TC ในแผน — ครบ 22 / 22

| ข้อในโจทย์ | ทดสอบ | ผลที่คาดในโจทย์ | TC ในแผน (รหัสเดียวกัน) |
|---|---|---|---|
| TC-R1-1 ถึง TC-R1-6 | `kA_f<conf>_d100` conf = 49 · 50 · 51 · 79 · 80 · 81 | `ALERT` · `WARN` · `WARN` · `WARN` · `OK` · `OK` | TC-R1-1 · TC-R1-2 · TC-R1-3 · TC-R1-4 · TC-R1-5 · TC-R1-6 (6) |
| TC-R2-1 ถึง TC-R2-6 | `kA_f90_d<L>` L = 19 · 20 · 21 · 199 · 200 · 201 | `WARN` · `OK` · `OK` · `OK` · `OK` · `WARN` | TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-R2-4 · TC-R2-5 · TC-R2-6 (6) |
| TC-R3-1 ถึง TC-R3-4 | `kP` · `kA` · `kC` · `kF` `_f90_d100` | `WARN` · `OK` · `OK` · `OK` | TC-R3-1 · TC-R3-2 · TC-R3-3 · TC-R3-4 (4) |
| TC-R4-1 ถึง TC-R4-3 | `kA_f90_d100` ภาพ 49 · 50 · 51 × 80 | `INVALID` · `OK` · `OK` | TC-R4-1 · TC-R4-2 · TC-R4-3 (3) |
| TC-PRI-1 | `kP_f40_d100` | `ALERT` (G7) | TC-PRI-1 (1) |
| TC-PRI-2 | `kA_f40_d100` ภาพ 49 × 80 | `INVALID` (G7) | TC-PRI-2 (1) |
| TC-MOCK-1 | `shirt.jpg` 60 × 80 | `OK` | TC-MOCK-1 (1) |

### 7.2 FR → TC (FR ที่ไม่มี TC = 0 / 22)

| FR | TC | | FR | TC |
|---|---|---|---|---|
| FR-01 | TC-AUTH-1 · TC-AUTH-2 | | FR-12 | TC-R1-1–6 · TC-R2-1–6 · TC-R3-1–4 · TC-R4-1–4 · TC-PRI-1–3 · TC-MOCK-1 · TC-ANS-1 |
| FR-02 | TC-AUTH-3 · TC-G12-1 · TC-G12-2 · TC-G12-3 | | FR-13 | TC-RES-1 · TC-G12-1 |
| FR-03 | TC-G1-2 · TC-G2-1 | | FR-14 | TC-G8-1 · TC-G8-2 · TC-G10-2 · TC-G12-1 · TC-G12-3 |
| FR-04 | TC-G1-1 · TC-G1-2 · TC-G2-1 · TC-G2-2 · TC-MOCK-3 | | FR-15 | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G10-1 · TC-G10-2 · TC-G10-3 |
| FR-05 | TC-G3-1 · TC-G4-1 | | FR-16 | TC-G11-1 |
| FR-06 | TC-G6-1 · TC-G6-2 | | FR-17 | TC-TEL-1 · TC-TEL-2 · TC-G6-1 · TC-G6-2 · TC-G12-2 |
| FR-07 | TC-SYS-1 · TC-G1-1 · TC-G1-2 · TC-G2-1 · TC-G2-2 · TC-G3-1 · TC-G6-1 · TC-R4-1–4 | | FR-18 | TC-SYS-2 |
| FR-08 | TC-G4-1 · TC-G4-2 · TC-G1-2 · TC-SYS-1 | | FR-19 | TC-SYS-1 |
| FR-09 | TC-ERR-2 · TC-TEL-1 · TC-SEC-1 | | FR-20 | TC-MOCK-1 · TC-MOCK-2 · TC-MOCK-3 · TC-R1-7 · TC-G5-1 · TC-ERR-1 · TC-ERR-2 |
| FR-10 | TC-G5-1 · TC-ERR-1 · TC-ERR-2 · UT-04 · UT-05 | | FR-21 | ด้าน `BUG_MODE=0` (กลุ่ม R1–R4 · G3–G6): TC-R1-1–7 · TC-R2-1–6 · TC-R3-1–4 · TC-R4-1–4 · TC-G3-1 · TC-G4-1 · TC-G5-1 · TC-G6-1 · TC-G6-2 (ต้องผ่าน) · ด้าน `BUG_MODE=1`: รันชุดเดียวกันซ้ำใน D5 (X-9) |
| FR-11 | TC-ANS-1 · TC-R1-1–7 · TC-R2-1–6 · UT-01 · UT-02 · UT-03 | | FR-22 | TC-TEL-1 (NGINX `least_conn` กระจาย 2 upstream) · ส่วนเทรน LoRA / vLLM ตรวจจากหลักฐานระยะ M / C (หัวข้อ 2.2) |

### 7.3 BR → TC ที่ค่าขอบ (BR ที่ไม่มี TC = 0 / 16)

| BR | ต่ำกว่าเส้น | เท่ากับเส้น | สูงกว่าเส้น | กรณีเพิ่ม |
|---|---|---|---|---|
| BR-G1 (1–30) | 29 → TC-G1-2 · 0 → TC-G1-1 | 30 → TC-G1-2 | 31 → TC-G1-1 | 1 → TC-G1-2 |
| BR-G2 (5,242,880 B) | 5,242,879 → TC-G2-1 | 5,242,880 → TC-G2-1 | 5,242,881 → TC-G2-2 | `fake.jpg` · `doc.pdf` → TC-G2-2 · PNG → TC-MOCK-3 |
| BR-G3 (ด่วน ≤ 5) | 4 → TC-G3-1 | 5 → TC-G3-1 | 6 → TC-G3-1 | `data-urgent` → TC-G3-1 |
| BR-G4 (4 : 1) | streak 3 → ด่วน: TC-G4-1 (seq 4) · UT-06 | streak 4 → ปกติ: TC-G4-1 (seq 5 · 10) · UT-06 | ไม่มีปกติรอ → ด่วน 5, 6: TC-G4-2 · UT-06 | seq เริ่ม 1 หลัง reset → TC-SYS-1 |
| BR-G5 (≤ 3 ครั้ง) | ล้ม 2 สำเร็จครั้ง 3 → TC-ERR-2 · TC-G5-1 | ล้ม 3 → `ERROR` → TC-ERR-1 · TC-G5-1 | ไม่มีครั้งที่ 4 → TC-ERR-1 (ล็อก) · เวลา 59 / 60 / 61 s → UT-05 | ส่งใหม่ได้ → TC-ERR-1 · Failover ไม่เกิด ERROR → TC-TEL-2 |
| BR-G6 (P + n ≤ 200) | 199 → TC-G6-1 | 200 → TC-G6-1 | 201 → `60` TC-G6-1 · 208 → `60` · 209 → `120` TC-G6-2 · UT-07 | ด่วนไม่นับ → TC-G6-1 · กลับมารับได้ → TC-G6-2 |
| BR-G7 (ลำดับ) | — | — | — | ALERT > WARN → TC-PRI-1 · INVALID > ALERT → TC-PRI-2 · WARN + WARN → TC-PRI-3 |
| BR-G8 (≥ 10 ตัว) | 9 → TC-G8-1 · TC-G8-2 · UT-11 | 10 → TC-G8-1 · TC-G8-2 | 11 → TC-G8-1 | สิทธิ์ → TC-G12-3 · code point ไทย → TC-G8-2 · เก็บสถานะเดิม → TC-G8-2 |
| BR-G9 (ปัดครึ่งขึ้น) | 59.94 → UT-08 | 59.95 → UT-08 · 31.25 → `31.3` TC-G9-2 | 59.96 → UT-08 | `NA` / ไม่นับ INVALID ERROR → TC-G9-1 · TC-G9-2 · หลังแก้ → TC-G10-2 · วันตาม Asia/Bangkok → TC-G9-3 · UT-10 |
| BR-G10 (< 75.0 แดง) | 74.9 → TC-G10-1 | 75.0 → TC-G10-2 | 75.1 → TC-G10-3 | 50.0 → TC-G9-1 · TC-G10-2 |
| BR-G11 (CSV) | — | — | — | TC-G11-1 |
| BR-G12 (สิทธิ์) | — | — | — | TC-AUTH-3 · TC-G12-1 · TC-G12-2 · TC-G12-3 · TC-RES-1 |
| BR-R1 เส้น 50 | 49 → TC-R1-1 | 50 → TC-R1-2 | 51 → TC-R1-3 | 0 → TC-R1-7 |
| BR-R1 เส้น 80 | 79 → TC-R1-4 | 80 → TC-R1-5 | 81 → TC-R1-6 | 100 → TC-R1-7 · 79 PNG → TC-MOCK-3 |
| BR-R2 เส้น 20 | 19 → TC-R2-1 | 20 → TC-R2-2 | 21 → TC-R2-3 | — |
| BR-R2 เส้น 200 | 199 → TC-R2-4 | 200 → TC-R2-5 | 201 → TC-R2-6 | — |
| BR-R3 | `kP` → TC-R3-1 | `kA` → TC-R3-2 | `kC` · `kF` → TC-R3-3 · TC-R3-4 | — |
| BR-R4 (S = 50) | 49 × 80 → TC-R4-1 | 50 × 80 → TC-R4-2 | 51 × 80 → TC-R4-3 | 80 × 49 → TC-R4-4 |

จุดค่าขอบที่มีตัวเลขใน REQUIREMENTS ครอบคลุมครบ: G1 · G2 · G3 · G4 · G5 · G6 · G8 · G9 · G10 · R1 (2 เส้น) · R2 (2 เส้น) · R4 = 14 เส้น × 3 จุด = **42 / 42 จุด** (จุดเวลา G5 และ 59.9x ของ G9 อยู่ที่ระดับ Unit)

### 7.4 User Story → TC

| User Story | TC | | User Story | TC |
|---|---|---|---|---|
| US-01 | TC-AUTH-1 · TC-AUTH-2 · TC-AUTH-3 · TC-G12-1 · TC-G12-2 | | US-10 | TC-R2-1–6 |
| US-02 | TC-G1-1 · TC-G1-2 | | US-11 | TC-R3-1–4 |
| US-03 | TC-G2-1 · TC-G2-2 · TC-MOCK-3 | | US-12 | TC-R4-1–4 |
| US-04 | TC-G3-1 | | US-13 | TC-PRI-1–3 |
| US-05 | TC-G4-1 · TC-G4-2 | | US-14 | TC-G12-1 · TC-RES-1 |
| US-06 | TC-G6-1 · TC-G6-2 | | US-15 | TC-G8-1 · TC-G8-2 · TC-G12-3 |
| US-07 | TC-G5-1 · TC-ERR-1 · TC-ERR-2 | | US-16 | TC-G9-1–3 · TC-G10-1–3 |
| US-08 | TC-ANS-1 · TC-MOCK-1–3 · TC-ERR-2 | | US-17 | TC-G11-1 |
| US-09 | TC-R1-1–7 | | US-18 | TC-TEL-1 · TC-TEL-2 · TC-SYS-1 · TC-SYS-2 · TC-SEC-1 |
| US-19 · US-20 (Should / Could) | นอกขอบเขต Playwright → หลักฐานระยะ M / C | | | |

### 7.5 ชุดตรวจของผู้สอน (V1–V17) → TC

| V | TC | | V | TC |
|---|---|---|---|---|
| V1 | TC-SYS-1 · TC-AUTH-1 · TC-AUTH-2 · TC-R3-2 | | V10 | TC-G5-1 · TC-ERR-1 · TC-ERR-2 |
| V2 | TC-R1-1–6 | | V11 | TC-G6-1 · TC-G6-2 |
| V3 | TC-R2-1–6 | | V12 | TC-G8-1 · TC-G8-2 · TC-G12-3 |
| V4 | TC-R3-1–4 | | V13 | TC-G9-1 · TC-G9-2 · TC-G10-1–3 · TC-G11-1 |
| V5 | TC-R4-1–3 | | V14 | TC-AUTH-3 · TC-G12-1 · TC-G12-2 · TC-G12-3 |
| V6 | TC-PRI-1–3 | | V15 | TC-TEL-1 |
| V7 | TC-G1-1 · TC-G1-2 · TC-G2-1 · TC-G2-2 | | V16 | TC-TEL-2 |
| V8 | TC-G3-1 | | V17 | รันทั้งชุดด้วย `BUG_MODE=1` ในขั้น D5 (X-9) |
| V9 | TC-G4-1 | | | |

### 7.6 ประเด็นจาก EXPLORATION → การจัดการในแผน

| ประเด็น (EXPLORATION) | การจัดการ |
|---|---|
| `result-row` ไม่มี `data-conf` / `data-desc-len` (CH-3 ข้อ 1) | อ่าน `answer.conf_pct` · `answer.desc_len` · `short_side_px` จาก `GET /api/results` (ข-5) |
| console มี 404 `/favicon.ico` (CH-1 ข้อ 1) | ไม่ตั้ง assertion "console error = 0" แบบไม่กรอง · ถ้าจะตรวจ ให้กรอง `/favicon.ico` ออก |
| `build-stamp` แสดง commit เป็น `dev` (CH-1 ข้อ 2) | TC-SYS-2 คาดตาม FR-18 (commit สั้น hex) · ความเสี่ยง Q-1 |
| ป้าย "แก้จาก …" หายเมื่อแก้กลับเป็นสถานะเดิม (CH-4 ข้อ 1) | ไม่ขัด Requirement · TC-G8-2 ตรวจสิ่งที่ Requirement กำหนด (`data-original-status` คงเดิมเมื่อแก้หลายครั้ง) |
| `upstream-row` แสดงเฉพาะ upstream ที่เคยตอบ (CH-4 ข้อ 2) | TC-TEL-1 / TC-TEL-2 ส่ง 30 รายการก่อนอ่าน เพื่อให้ทั้ง 2 upstream มีคำตอบ |
| G5 timeout 59/60/61 s · G4 streak · G6 n = 16/17 · G9 59.94/59.95 · เที่ยงคืน UTC+7 · logprobs หลาย token · JSON เสีย · `desc_len` ไทย | UT-01 – UT-10 (หัวข้อ 6) · ส่วนที่ทำ E2E ได้: TC-G9-2 (ปัดครึ่งขึ้น 31.25) · TC-G9-3 (วัน Asia/Bangkok) |

---

## 8. Entry / Exit Criteria

### 8.1 Entry (เริ่มรอบได้เมื่อครบทุกข้อ)

| # | เกณฑ์ | วิธีตรวจ |
|---|---|---|
| E-1 | `GET {BASE_URL}/api/health` → `200` `{"status":"ok"}` | HTTP |
| E-2 | `docker compose -f hw/app/docker-compose.yml ps` มี 5 service ทำงาน (`web` `db` `nginx` `mock-ai-0` `mock-ai-1`) · `.env` เป็น `AI_MODE=mock` `BUG_MODE=0` `MOCK_DELAY_MS=200` `ENABLE_TEST_API=1` | คำสั่ง docker / อ่าน `.env` |
| E-3 | ข-1 ได้ `200` และ ข-6 = 0 | API |
| E-4 | ไฟล์ทดสอบพร้อม (หัวข้อ 10): `size_under.png` = 5,242,879 · `size_exact.png` = 5,242,880 · `size_over.png` = 5,242,881 ไบต์พอดี · `s49/` `s50/` `s51/` ขนาด 49/50/51 × 80 (`s49/kA_f90_d100.jpg` ฯลฯ) · `<outdir>/kA_f40_d100.jpg` ขนาด 49 × 80 (ใช้ TC-PRI-2) · `s49w/` ขนาด 80 × 49 · `fake.jpg` ขึ้นต้น `not a real jpeg` · `doc.pdf` ขึ้นต้น `%PDF-1.4` | `stat` · อ่าน header ภาพ |
| E-5 | ใช้เว็บแต่เพียงผู้เดียวระหว่างรัน (ไม่มี agent / session อื่นยิง `3431` · ไม่มีใครหยุด mock) เพราะทุก TC reset ข้อมูลและ TC-G5-1 / ERR / TEL / SEC นับบรรทัดล็อก | ตกลงในทีมก่อนรัน |
| E-6 | พาธทุกตัว (`hw/app/docker-compose.yml` · `hw/app/logs/nginx_access.log` · `hw/app/test/fixtures/`) resolve จาก `REPO_ROOT` (หาด้วย `git rev-parse --show-toplevel` หรือ `path.resolve(__dirname, ...)`) ไม่ใช้พาธสัมพัทธ์ตาม `cwd` เพราะรันจาก `hw/test/e2e` · การแปลง GIF: ทุกไฟล์ต้อง 10 fps · กว้าง 960 px · ≤ 3 MB · ยาว ≤ 20 วินาที · รวม ≤ 90 MB · TC ที่วิดีโอยาวเกิน 20 วินาที (TC-RES-1 · TC-G6-1/2 · TC-G10-1/3 · TC-TEL-2 · TC-G9-2) ให้ `ffmpeg` เร่งช่วงรอ (`setpts`) หรือตัดเหลือช่วงสำคัญ (ขั้นส่ง · ผลลัพธ์สุดท้าย) ให้ ≤ 20 วินาที · Playwright ตั้ง `workers: 1` · `fullyParallel: false` · `retries: 0` · `video: 'on'` (แปลงเป็น GIF ต่อ TC) · `timeout` 120 s ต่อ TC (TC-G6-* · TC-G10-* · TC-RES-1 · TC-TEL-2 = 300 s) · `BASE_URL` จาก env | อ่าน `playwright.config.ts` |
| E-7 | ตั้งค่า vitest โดยไม่แตะ `hw/app/`: `hw/test/e2e/package.json` มี `vitest` (+ `typescript`) ใน `devDependencies` · `npm install` ใน `hw/test/e2e/` แล้ว `npx vitest run --root hw/test/e2e` ผ่านได้ | `npx vitest --version` |

เงื่อนไขหยุดกลางคัน: `/api/health` ไม่ ok เกิน 2 นาทีโดยไม่ได้ตั้งใจ · ข-1 ไม่ได้ 200 · `mock-ai-1` เปิดกลับไม่ได้หลัง TC-TEL-2 → หยุดรอบ บันทึกสาเหตุ แล้วเริ่มรอบใหม่จาก E-1

### 8.2 Exit (ส่งมอบได้เมื่อครบทุกข้อ)

| # | เกณฑ์ (ตัวเลข) | ค่าเป้าหมาย |
|---|---|---|
| X-1 | TC ที่รันแล้วในรอบ `BUG_MODE=0` | **61 / 61 = 100%** (ไม่มีข้อ "ไม่ได้รัน") |
| X-2 | อัตราผ่านรวม | **≥ 95%** → ผ่าน ≥ ⌈0.95 × 61⌉ = **58 ข้อ** |
| X-3 | TC P1 (Must · กติกาธุรกิจ สิทธิ์ ข้อ V · NFR-10) ผ่าน | **54 / 54 = 100%** |
| X-4 | Test Case ขั้นต่ำของโจทย์หัวข้อ 9 ผ่าน | **22 / 22 = 100%** |
| X-5 | ความครอบคลุม | FR **22 / 22** และ BR **16 / 16** มี TC ที่รันแล้ว ≥ 1 ข้อ · จุดค่าขอบ **42 / 42** (หัวข้อ 7.3) · UT-01–UT-11 ผ่าน **11 / 11** |
| X-6 | ข้อบกพร่อง | ข้อบกพร่องรุนแรงสูงที่ยังเปิด = **0** (นิยาม: **สูง** = TC P1 ไม่ผ่านด้วยสาเหตุ "เว็บผิด" · **กลาง/ต่ำ** = TC P2 ไม่ผ่านด้วยเว็บผิด เช่น TC-SYS-2 commit=`dev` ซึ่งเป็นการตั้งค่า build) · TC ที่ไม่ผ่านถูกจัดสาเหตุเป็น เว็บผิด / แผนผิด / สคริปต์ผิด **100%** |
| X-7 | ความเสถียร | รันทั้งชุด **2 รอบติดกัน** ผลตรงกันทุกข้อ (flaky = **0**) · เวลารันทั้งชุด 1 รอบ **≤ 30 นาที** |
| X-8 | หลักฐาน | GIF ใน `hw/evidence/gif/TC-*.gif` ครบ **61 / 61** ตามเพดานขนาดของโจทย์ |
| X-9 | ประสิทธิผลของชุดทดสอบ (ขั้น D5 · `BUG_MODE=1`) | ชุดเดียวกันมี TC ที่ **ผ่านใน `BUG_MODE=0` แต่ไม่ผ่านใน `BUG_MODE=1` (regression)** ครอบคลุม **≥ 3 กติกาที่ต่างกัน** ในกลุ่ม R1–R4 / G3–G6 (จับได้ 3 / 3 ข้อตาม FR-21 · V17) · TC ที่ไม่ผ่านอยู่แล้วใน `BUG_MODE=0` (เช่น TC-SYS-2) **ไม่นับ** โดยไม่เปิด `BUGS-SECRET.md` · หลังกลับ `BUG_MODE=0` ผ่านตาม X-2 อีกครั้ง |

---

## 9. ข้อสมมติของแผน และความเสี่ยง

| รหัส | เรื่อง | สิ่งที่แผนถือ | เหตุผล |
|---|---|---|---|
| A-1 | อัตรา `NA` กับสีแดง | `NA` → `data-alert="none"` | G10 นิยามแดงเฉพาะค่าตัวเลข < 75.0 · DESIGN 4 ส่วนที่ 4 |
| A-2 | `data-count` เมื่อเกิด passive failover (`X-Upstream` = `"a, b"`) | นับให้ upstream ที่ตอบสำเร็จจริง (ตัวท้ายในรายการ) | DESIGN 3.4 "จำนวนคำตอบจาก upstream นั้น" |
| A-3 | ชุด 0 ไฟล์ผ่าน UI | UI อาจกันก่อนส่งคำขอ · ถือว่าผ่านเมื่อ `submit-error` ปรากฏและไม่มีแถวใหม่ · ฝั่ง server ตรวจแยกด้วยคำขอ API ตรง (ต้อง `422`) | DESIGN 3.1 ข้อ 2 |
| A-4 | เหตุผล < 10 ตัวผ่าน UI | UI อาจกันก่อนส่ง (EXPLORATION CH-4) · ฝั่ง server ตรวจแยกใน TC-G8-2 | FR-14 · G8 ต้องบังคับที่ server |
| A-5 | "ส่งรายการนั้นใหม่ได้" (G5) | = อัปโหลดไฟล์เดิมเป็นชุดใหม่ ได้รายการใหม่ `attempts` เริ่ม 0 | DESIGN 3.3 |
| A-6 | หน้าแรกหลังล็อกอิน | ไม่บังคับ path · ตรวจว่าออกจาก `/login` และเปิดหน้าที่มีสิทธิ์ได้ | Requirement ไม่ระบุหน้าแรก |
| A-7 | ข้อความ `login-error` | รหัสผิดกับผู้ใช้ไม่มีจริงใช้ข้อความเดียวกัน | ไม่เปิดเผยการมีอยู่ของบัญชี (แนวปฏิบัติความปลอดภัย · CHARTERS CH-1) |
| Q-1 | `build-stamp` commit | EXPLORATION พบ `dev` แทน hash ถ้า build ไม่ส่ง `GIT_COMMIT` → TC-SYS-2 จะไม่ผ่านและจัดเป็น **เว็บผิด (ตั้งค่า build)** · เป็น P2 จึงไม่ขวาง X-3 แต่นับใน X-2 | FR-18 กำหนด "commit สั้น" |
| Q-2 | ใช้เว็บร่วมกับ agent อื่น | ถ้ามีการยิงเว็บพร้อมกัน ผลนับแถว / ล็อก / `data-seq` เพี้ยน → ผลไม่ผ่านต้องตรวจ E-5 ก่อนจัดเป็นเว็บผิด | E-5 |
| Q-3 | TC-TEL-2 หยุด container จริง | ต้องเปิด `mock-ai-1` คืนใน `finally` เสมอ · ถ้าเปิดไม่ได้ → หยุดรอบ (8.1) | กันผลกระทบ TC ถัดไป |

---

## 10. ข้อมูลทดสอบ

| ข้อมูล | ที่มา / วิธีสร้าง | ใช้ใน TC |
|---|---|---|
| ภาพ R1–R3 · G7 · mock (`kA_f49_d100.jpg` … `shirt.jpg` · `kC_f79_d100.png`) · `s49/` `s50/` `s51/` · `size_*.png` · `fake.jpg` · `doc.pdf` · `_01`–`_31` · `_u1`–`_u6` · `_n01`–`_n10` · `_u01`–`_u10` · `_good` `_fail2` `_poison` · `_lb01`–`_lb30` · `_fo01`–`_fo20` | `python3 hw/app/test/fixtures/make_fixtures.py <outdir>` (Pillow · TEST-DATA หัวข้อ 3 · ไฟล์ 5 MB สร้างใหม่ ไม่ commit) | 5.3 · 5.4 · 5.7 |
| ภาพเพิ่มที่ไม่มีใน `make_fixtures.py`: `s49w/kA_f90_d100.jpg` (80 × 49) · `kA_f0_d100.jpg` · `kA_f100_d100.jpg` · `kP_f73_d150.jpg` | สร้างด้วยฟังก์ชัน `jpeg(w, h)` ของ `make_fixtures.py` ในขั้นเตรียมของ `hw/test/e2e/` | TC-R4-4 · TC-R1-7 · TC-ANS-1 |
| ชุดชื่อไฟล์จำนวนมาก (`_q001`–`_q209` · `_qu1`–`_qu5` · `_r001`–`_r301` · `_a001`–`_a148` · `kA_f79_d100_w001`–`w049` · `_h*` · `_t*` · `_c*` · `_o*` · `_p*` · `_z1` · `_s1` `_s2` · `_k1` `_k2` · `_g1` `_g2` · `_d1`) | ใช้ bytes ของภาพ 60 × 80 ภาพเดียว ส่งผ่าน `setInputFiles([{name, mimeType: 'image/jpeg', buffer}])` เปลี่ยนเฉพาะชื่อ · ชื่อที่มี `poison` ใช้ทดสอบ ERROR | TC-G6-* · TC-RES-1 · 5.5 · 5.6 · 5.1 |
| บัญชี 4 บัญชี · รหัส `Hw-test-pass` · รหัสผิด `Wrong-Pass` | DESIGN 4 ส่วนที่ 2 · TEST-DATA หัวข้อ 2 | ทุกกลุ่ม |
| คีย์ API ทดสอบ `hw-test-key` (ค่าโหมดจำลองใน `.env.example`) | DESIGN 4 ส่วนที่ 3 | ข-1 · ข-8 |
| ล็อก NGINX | `hw/app/logs/nginx_access.log` (mount จาก container) | TC-G5-1 · TC-ERR-1/2 · TC-TEL-1 · TC-SEC-1 |

ไม่มี key หรือ token จริงในแผนนี้ · `hw-test-key` และ `Hw-test-pass` เป็นค่าสาธารณะของโหมดจำลองตามโจทย์ · TC-SEC-1 ใช้ key ปลอม `wrong-key` เท่านั้น
