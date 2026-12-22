# Test Report · ShopSnap (ระยะ D4 · โหมดจำลอง `BUG_MODE=0`)

- **รันโดย:** บัญชี yolo4 (Claude Code) บล็อก D08 · **วันที่:** 22 ธ.ค. 2569 (รอบ 1 เริ่ม 2026-12-22T03:34:52Z · รอบ 2 เริ่ม 2026-12-22T03:40:49Z)
- **อ้างอิง:** `hw/test/TEST-PLAN.md` v1.1 (61 TC · Entry/Exit หัวข้อ 8) · สคริปต์ `hw/test/e2e/` (ครึ่งแรก D06 · ครึ่งหลัง D07) · โจทย์ `PROBLEM.md` หัวข้อ 9 · ตาราง D4 ของ `HOMEWORK-README.md`
- **ผลดิบ:** `hw/test/evidence/run/results.json` (reporter `json` ของรอบ 2 = รอบหลักที่ใช้ทำ GIF) · `results-run1.json` (รอบ 1) · `run1-list.log` · `run2-list.log` · `unit-results.json` (Vitest) · `gif_summary.json` · สคริปต์ทำ GIF `make_gifs.py`
- **GIF:** `hw/evidence/gif/TC-*.gif` 61 ไฟล์ (1 TC = 1 GIF)
- ไม่ได้เปิดหรือค้นไฟล์ `BUGS-SECRET.md` · ไม่ได้แก้โค้ดใน `hw/app/` · ไม่มี key/token จริงในไฟล์ใด (`hw-test-key` · `Hw-test-pass` เป็นค่าสาธารณะของโหมดจำลอง)

---

## 1. สรุปผล

> **ผลสุดท้ายหลังแก้เว็บ:** ตัวเลขในหัวข้อนี้และตารางรายข้อเป็นผลของรอบหลักก่อนแก้ · `TC-SYS-2` ล้มเพราะ build-stamp แสดง commit `dev` · แก้ใน commit `7ba0284` แล้วรัน `TC-SYS-2` ซ้ำผ่าน · ผลรวมสุดท้าย **61 / 61 ผ่าน** และไม่มีข้อบกพร่องเปิดค้าง (ดูภาคผนวกท้ายรายงาน)

| รายการ | ค่า |
|---|---|
| TC ที่รัน | **61 / 61** (รัน 2 รอบติดกัน) |
| ผ่าน (รอบหลัก = รอบ 2) | **60 / 61 = 98.4%** |
| ไม่ผ่าน | **1** ข้อ: `TC-SYS-2` (P2 · FR-18) → **เว็บผิด** (ตั้งค่า build: `build-stamp` แสดง commit = `dev`) |
| P1 ผ่าน | **54 / 54 = 100%** |
| P2 ผ่าน | **6 / 7** |
| Test Case ขั้นต่ำของโจทย์ (หัวข้อ 9) ผ่าน | **22 / 22** (★ ในตาราง) |
| Unit Test (ส่วนเสริม) | `UT-01`–`UT-11` ผ่าน **11 / 11** |
| ความเสถียร | รอบ 1 และรอบ 2 ผลตรงกัน **61 / 61** ข้อ · flaky = **0** · เวลา 4 นาที 21.8 วินาที / 4 นาที 22.4 วินาที |
| ข้อบกพร่องที่ยังเปิด | สูง **0** · กลาง **1** (`TC-SYS-2`) |
| สคริปต์ที่แก้ในบล็อกนี้ | **0** ไฟล์ (ไม่มีข้อใดไม่ผ่านเพราะสคริปต์ผิด) |
| ข้อสรุป | ผ่าน Exit Criteria **X-1 – X-8** ครบ (หัวข้อ 6) · **X-9 รอผลขั้น D5** (`BUG_MODE=1`) |

## 2. สภาพแวดล้อมและ Entry Criteria

| # | เกณฑ์ (TEST-PLAN 8.1) | ผลตรวจก่อนรัน | สถานะ |
|---|---|---|---|
| E-1 | `GET /api/health` → `200 {"status":"ok"}` | `{"status":"ok"}` ก่อนรอบ 1 · ก่อนรอบ 2 · หลังรอบ 2 | ✅ |
| E-2 | 5 service ทำงาน · `.env` โหมดจำลอง | `shopsnap-web-1` `db-1` `nginx-1` `mock-ai-0-1` `mock-ai-1-1` สถานะ Up · `hw/app/.env`: `AI_MODE=mock` `BUG_MODE=0` `MOCK_DELAY_MS=200` `ENABLE_TEST_API=1` `WEB_PORT=3431` | ✅ |
| E-3 | ข-1 ได้ `200` และ ข-6 = 0 | ทุก TC เริ่มด้วย reset · `TC-SYS-1` ขั้น (4) ตรวจ `count` = 0 หลัง reset ผ่านทั้ง 2 รอบ | ✅ |
| E-4 | ไฟล์ทดสอบพร้อม | `fixtures/out/` (สร้างด้วย `fixtures/make.py`) 144 ไฟล์ · `size_under.png` 5,242,879 B · `size_exact.png` 5,242,880 B · `size_over.png` 5,242,881 B · `s49/` `s50/` `s51/` = 49/50/51 × 80 · `s49w/` = 80 × 49 · `kA_f40_d100.jpg` (root) = 49 × 80 · `fake.jpg` ขึ้นต้น `not a real jpeg` · `doc.pdf` ขึ้นต้น `%PDF-1.4` | ✅ |
| E-5 | ใช้เว็บ `3431` คนเดียว | บรรทัดสุดท้ายของ `nginx_access.log` เก่ากว่า 77 วินาทีก่อนเริ่มรอบ 1 · ไม่มี agent อื่นรันชุดทดสอบระหว่างรอบ (container `sitegate-*` เป็นโปรเจกต์อื่นที่พอร์ต 3430) | ✅ |
| E-6 | พาธจาก `__dirname` · config | `helpers/env.ts` resolve `REPO_ROOT` จาก `__dirname` · `playwright.config.ts`: `workers: 1` `fullyParallel: false` `retries: 0` `video: 'on'` `timeout` 120 s (TC-G6-1/2 · TC-RES-1 · TC-G10-1/3 · TC-TEL-2 ตั้ง 300 s · TC-G9-2 ตั้ง 180 s ในสคริปต์) | ✅ |
| E-7 | vitest ใน `hw/test/e2e/` | `vitest` 3.2.7 · `npx vitest run` ผ่าน 11 / 11 | ✅ |

เครื่องมือ: `@playwright/test` 1.66.1 (Chromium · viewport 1280 × 720) · Vitest 3.2.7 · ffmpeg 6.1.1 · `BASE_URL` = `http://127.0.0.1:3431`

## 3. วิธีรันซ้ำ

```bash
cd hw/test/e2e
npm ci && npx playwright install chromium && npm run fixtures      # ครั้งแรก
# รอบ 1 และรอบ 2 (เขียนผลแยกโฟลเดอร์ ไม่ทับกัน)
PLAYWRIGHT_JSON_OUTPUT_FILE=test-results/run1-results.json npx playwright test --reporter=list,json --output=test-results/run1
PLAYWRIGHT_JSON_OUTPUT_FILE=test-results/run2-results.json npx playwright test --reporter=list,json --output=test-results/run2
npx vitest run --reporter=default --reporter=json --outputFile.json=../evidence/run/unit-results.json
# GIF รายข้อจากวิดีโอของรอบ 2 (เรียก hw/app/dashboard/gif.sh <mp4> <gif> 0 20 ต่อข้อ)
python3 ../evidence/run/make_gifs.py test-results/run2-results.json ../../evidence/gif ../../app/dashboard/gif.sh test-results/giftmp2 run2
```

`test-results/` · `playwright-report/` · `node_modules/` · `fixtures/out/` อยู่ใน `.gitignore` ของ `hw/test/e2e/` (ไม่ commit) · ผลดิบที่ต้องเก็บคัดลอกไว้ที่ `hw/test/evidence/run/`

## 4. ผลรายข้อ (61 TC)

★ = Test Case ขั้นต่ำของโจทย์หัวข้อ 9 (22 ข้อ) · เวลาในวงเล็บ = เวลารันของ test · GIF มาจากวิดีโอรอบ 2 · "เร่ง" = วิดีโอยาวเกิน 18 วินาทีจึงเร่งด้วย `setpts` ให้ GIF ≤ 20 วินาที (TEST-PLAN E-6)

| # | TC | สิ่งที่ตรวจ | P | FR / BR | รอบ 1 | รอบ 2 (หลัก) | GIF |
|---|---|---|---|---|---|---|---|
| 1 | `TC-AUTH-1` | ล็อกอิน 4 บัญชี เปิดหน้าที่มีสิทธิ์ และออกจากระบบได้ทุกบทบาท | P1 | FR-01 · BR-G12 | ✅ ผ่าน (2.6 s) | ✅ ผ่าน (2.2 s) | [TC-AUTH-1.gif](../evidence/gif/TC-AUTH-1.gif) · 0.33 MB |
| 2 | `TC-AUTH-2` | รหัสผ่านผิดและผู้ใช้ไม่มีจริงเข้าไม่ได้และได้ข้อความ error เดียวกัน | P1 | FR-01 · BR-G12 | ✅ ผ่าน (0.5 s) | ✅ ผ่าน (0.5 s) | [TC-AUTH-2.gif](../evidence/gif/TC-AUTH-2.gif) · 0.18 MB |
| 3 | `TC-AUTH-3` | ไม่ล็อกอินเข้า 4 หน้าและยิง API 6 เส้นทางไม่ได้ ไม่มีรายการถูกบันทึก | P1 | FR-02 · BR-G12 | ✅ ผ่าน (0.4 s) | ✅ ผ่าน (0.4 s) | [TC-AUTH-3.gif](../evidence/gif/TC-AUTH-3.gif) · 0.14 MB |
| 4 | `TC-G12-1` | แยกข้อมูลตามร้าน (staff1/staff2) และผู้ตรวจทานเห็นทุกร้านพร้อมปุ่มแก้ผล | P1 | FR-02 · FR-13 · FR-14 · BR-G12 | ✅ ผ่าน (3.6 s) | ✅ ผ่าน (3.7 s) | [TC-G12-1.gif](../evidence/gif/TC-G12-1.gif) · 0.56 MB |
| 5 | `TC-G12-2` | ตารางสิทธิ์ 4 บัญชี × 4 หน้า (16 ช่อง) ตรงตามบทบาททุกช่อง | P1 | FR-02 · FR-17 · BR-G12 | ✅ ผ่าน (2.0 s) | ✅ ผ่าน (2.0 s) | [TC-G12-2.gif](../evidence/gif/TC-G12-2.gif) · 0.23 MB |
| 6 | `TC-G12-3` | สิทธิ์ระดับ API ทุกบทบาท (403 เมื่อไม่มีสิทธิ์ · 200 สำหรับตัวควบคุม) | P1 | FR-02 · FR-14 · BR-G8 · BR-G12 | ✅ ผ่าน (1.8 s) | ✅ ผ่าน (1.7 s) | [TC-G12-3.gif](../evidence/gif/TC-G12-3.gif) · 0.43 MB |
| 7 | `TC-SYS-1` | ตรวจ /api/health, ความปลอดภัย API ทดสอบ, reset และหยุด/เปิด Dispatcher | P1 | FR-19 · FR-07 · FR-08 · BR-G4 | ✅ ผ่าน (8.1 s) | ✅ ผ่าน (7.9 s) | [TC-SYS-1.gif](../evidence/gif/TC-SYS-1.gif) · 0.74 MB |
| 8 | `TC-SYS-2` | ตรวจ build-stamp ครบทั้ง 5 หน้า (tag, mode, commit hex, เวลา UTC ≤ 300 s) | P2 | FR-18 | ❌ ไม่ผ่าน (2.2 s) | ❌ ไม่ผ่าน (1.5 s) | [TC-SYS-2.gif](../evidence/gif/TC-SYS-2.gif) · 0.35 MB |
| 9 | `TC-G1-1` | ขนาดชุดนอกช่วง (0 ไฟล์ผ่าน UI/API และ 31 ไฟล์) ปฏิเสธทั้งชุดและไม่บันทึก | P1 | FR-04 · FR-07 · BR-G1 | ✅ ผ่าน (1.7 s) | ✅ ผ่าน (0.7 s) | [TC-G1-1.gif](../evidence/gif/TC-G1-1.gif) · 0.36 MB |
| 10 | `TC-G1-2` | ขนาดชุดค่าขอบรับได้ (1 · 29 · 30) ครบ 60 รายการ seq 1–60 ไม่ซ้ำไม่ขาด และจบใน 60 s | P1 | FR-03 · FR-04 · FR-07 · FR-08 · BR-G1 | ✅ ผ่าน (8.0 s) | ✅ ผ่าน (5.7 s) | [TC-G1-2.gif](../evidence/gif/TC-G1-2.gif) · 0.80 MB |
| 11 | `TC-G2-1` | ขนาดไฟล์ PNG ค่าขอบรับได้ (5,242,879 และ 5,242,880 ไบต์) ผ่านและอ่าน S=60 ได้จริง | P1 | FR-03 · FR-04 · FR-07 · BR-G2 | ✅ ผ่าน (3.1 s) | ✅ ผ่าน (2.5 s) | [TC-G2-1.gif](../evidence/gif/TC-G2-1.gif) · 0.63 MB |
| 12 | `TC-G2-2` | ไฟล์เกิน 5 MB และไฟล์ผิดชนิด (magic bytes ไม่ใช่ JPG/PNG) ปฏิเสธทั้งชุดและไม่บันทึก | P1 | FR-04 · FR-07 · BR-G2 | ✅ ผ่าน (1.2 s) | ✅ ผ่าน (1.3 s) | [TC-G2-2.gif](../evidence/gif/TC-G2-2.gif) · 0.32 MB |
| 13 | `TC-G3-1` | งานด่วนค่าขอบ 4 · 5 รับและ 6 ปฏิเสธทั้งชุด พร้อมตรวจ data-urgent | P1 | FR-05 · FR-07 · BR-G3 | ✅ ผ่าน (2.0 s) | ✅ ผ่าน (2.2 s) | [TC-G3-1.gif](../evidence/gif/TC-G3-1.gif) · 0.88 MB |
| 14 | `TC-G4-1` | ลำดับการหยิบ 4 : 1 (ปกติ 10 + ด่วน 5 + ด่วน 5) ตรงตาม data-seq 1–20 | P1 | FR-05 · FR-08 · BR-G4 | ✅ ผ่าน (3.0 s) | ✅ ผ่าน (3.1 s) | [TC-G4-1.gif](../evidence/gif/TC-G4-1.gif) · 0.98 MB |
| 15 | `TC-G4-2` | ไม่มีปกติรอ หยิบด่วนติดกันเกิน 4 ได้ตามลำดับที่รับ (seq 1–6) | P1 | FR-08 · BR-G4 | ✅ ผ่าน (1.7 s) | ✅ ผ่าน (1.8 s) | [TC-G4-2.gif](../evidence/gif/TC-G4-2.gif) · 0.81 MB |
| 16 | `TC-G5-1` | ลองซ้ำ 3 ครั้ง: good (1), fail2 (3→OK), poison (3→ERROR) และล็อก NGINX เพิ่ม 7 บรรทัด | P1 | FR-10 · FR-20 · BR-G5 | ✅ ผ่าน (9.9 s) | ✅ ผ่าน (9.9 s) | [TC-G5-1.gif](../evidence/gif/TC-G5-1.gif) · 0.89 MB |
| 17 | `TC-ERR-1` | รายการ poison หยุดที่ 3 ครั้ง (ไม่มีครั้งที่ 4) และส่งไฟล์เดิมซ้ำเป็นชุดใหม่ได้ | P1 | FR-10 · FR-20 · BR-G5 | ✅ ผ่าน (12.7 s) | ✅ ผ่าน (12.8 s) | [TC-ERR-1.gif](../evidence/gif/TC-ERR-1.gif) · 1.00 MB |
| 18 | `TC-ERR-2` | รายการ fail2 สำเร็จครั้งที่ 3 และ data-request-id / data-upstream ตรงกับบรรทัด 200 ใน NGINX log | P1 | FR-09 · FR-10 · FR-20 · BR-G5 | ✅ ผ่าน (4.0 s) | ✅ ผ่าน (4.1 s) | [TC-ERR-2.gif](../evidence/gif/TC-ERR-2.gif) · 0.62 MB |
| 19 | `TC-G6-1` | เพดานคิว 200: 199/200 รับ · 201 ได้ 429 Retry-After 60 · ด่วนไม่นับใน P · นับรวมทั้ง U1+U2 | P1 | FR-06 · FR-07 · FR-17 · BR-G6 | ✅ ผ่าน (2.8 s) | ✅ ผ่าน (3.1 s) | [TC-G6-1.gif](../evidence/gif/TC-G6-1.gif) · 0.48 MB |
| 20 | `TC-G6-2` | ค่าขอบ Retry-After (208→60 · 209→120) และกลับมารับได้เมื่อเปิด Dispatcher จนคิวว่าง | P1 | FR-06 · FR-17 · BR-G6 | ✅ ผ่าน (8.2 s) | ✅ ผ่าน (8.5 s) | [TC-G6-2.gif](../evidence/gif/TC-G6-2.gif) · 0.76 MB |
| 21 | `TC-R1-1` ★ | R1 เส้น 50 ต่ำกว่า (conf=49 → ALERT) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 50 ต่ำกว่า) | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.6 s) | [TC-R1-1.gif](../evidence/gif/TC-R1-1.gif) · 0.37 MB |
| 22 | `TC-R1-2` ★ | R1 เส้น 50 เท่ากับ (conf=50 → WARN) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 50 เท่ากับ) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R1-2.gif](../evidence/gif/TC-R1-2.gif) · 0.34 MB |
| 23 | `TC-R1-3` ★ | R1 เส้น 50 สูงกว่า (conf=51 → WARN) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 50 สูงกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R1-3.gif](../evidence/gif/TC-R1-3.gif) · 0.34 MB |
| 24 | `TC-R1-4` ★ | R1 เส้น 80 ต่ำกว่า (conf=79 → WARN) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 80 ต่ำกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R1-4.gif](../evidence/gif/TC-R1-4.gif) · 0.38 MB |
| 25 | `TC-R1-5` ★ | R1 เส้น 80 เท่ากับ (conf=80 → OK) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 80 เท่ากับ) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.5 s) | [TC-R1-5.gif](../evidence/gif/TC-R1-5.gif) · 0.39 MB |
| 26 | `TC-R1-6` ★ | R1 เส้น 80 สูงกว่า (conf=81 → OK) | P1 | FR-11 · FR-12 · BR-R1 (เส้น 80 สูงกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.7 s) | [TC-R1-6.gif](../evidence/gif/TC-R1-6.gif) · 0.49 MB |
| 27 | `TC-R1-7` | R1 ค่าสุดขั้ว (conf=0 → ALERT และ conf=100 → OK) | P2 | FR-11 · FR-20 · BR-R1 | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.6 s) | [TC-R1-7.gif](../evidence/gif/TC-R1-7.gif) · 0.42 MB |
| 28 | `TC-R2-1` ★ | R2 เส้น 20 ต่ำกว่า (L=19 → WARN) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 20 ต่ำกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R2-1.gif](../evidence/gif/TC-R2-1.gif) · 0.40 MB |
| 29 | `TC-R2-2` ★ | R2 เส้น 20 เท่ากับ (L=20 → OK) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 20 เท่ากับ) | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.6 s) | [TC-R2-2.gif](../evidence/gif/TC-R2-2.gif) · 0.38 MB |
| 30 | `TC-R2-3` ★ | R2 เส้น 20 สูงกว่า (L=21 → OK) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 20 สูงกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R2-3.gif](../evidence/gif/TC-R2-3.gif) · 0.38 MB |
| 31 | `TC-R2-4` ★ | R2 เส้น 200 ต่ำกว่า (L=199 → OK) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 200 ต่ำกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.5 s) | [TC-R2-4.gif](../evidence/gif/TC-R2-4.gif) · 0.38 MB |
| 32 | `TC-R2-5` ★ | R2 เส้น 200 เท่ากับ (L=200 → OK) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 200 เท่ากับ) | ✅ ผ่าน (1.7 s) | ✅ ผ่าน (1.5 s) | [TC-R2-5.gif](../evidence/gif/TC-R2-5.gif) · 0.41 MB |
| 33 | `TC-R2-6` ★ | R2 เส้น 200 สูงกว่า (L=201 → WARN) | P1 | FR-11 · FR-12 · BR-R2 (เส้น 200 สูงกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R2-6.gif](../evidence/gif/TC-R2-6.gif) · 0.37 MB |
| 34 | `TC-R3-1` ★ | R3 หมวด Personal Care → อย่างน้อย WARN | P1 | FR-12 · BR-R3 | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.6 s) | [TC-R3-1.gif](../evidence/gif/TC-R3-1.gif) · 0.44 MB |
| 35 | `TC-R3-2` ★ | R3 หมวด Apparel → OK | P1 | FR-12 · BR-R3 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R3-2.gif](../evidence/gif/TC-R3-2.gif) · 0.42 MB |
| 36 | `TC-R3-3` ★ | R3 หมวด Accessories → OK | P1 | FR-12 · BR-R3 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.7 s) | [TC-R3-3.gif](../evidence/gif/TC-R3-3.gif) · 0.48 MB |
| 37 | `TC-R3-4` ★ | R3 หมวด Footwear → OK | P1 | FR-12 · BR-R3 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R3-4.gif](../evidence/gif/TC-R3-4.gif) · 0.47 MB |
| 38 | `TC-R4-1` ★ | R4 ค่าขอบต่ำกว่า (49×80 → S=49 → INVALID) | P1 | FR-07 · FR-12 · BR-R4 (ต่ำกว่า) | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.7 s) | [TC-R4-1.gif](../evidence/gif/TC-R4-1.gif) · 0.41 MB |
| 39 | `TC-R4-2` ★ | R4 ค่าขอบเท่ากับ (50×80 → S=50 → OK) | P1 | FR-07 · FR-12 · BR-R4 (เท่ากับ) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R4-2.gif](../evidence/gif/TC-R4-2.gif) · 0.42 MB |
| 40 | `TC-R4-3` ★ | R4 ค่าขอบสูงกว่า (51×80 → S=51 → OK) | P1 | FR-07 · FR-12 · BR-R4 (สูงกว่า) | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.7 s) | [TC-R4-3.gif](../evidence/gif/TC-R4-3.gif) · 0.42 MB |
| 41 | `TC-R4-4` | R4 แนวนอน 80×49 (ใช้ด้านสั้น S=49 ไม่ใช่ความกว้าง → INVALID) | P2 | FR-07 · FR-12 · BR-R4 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-R4-4.gif](../evidence/gif/TC-R4-4.gif) · 0.42 MB |
| 42 | `TC-PRI-1` ★ | G7 ชนกัน R1 ALERT (conf=40) + R3 WARN (Personal Care) → ALERT | P1 | FR-12 · BR-G7 · BR-R1 · BR-R3 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-PRI-1.gif](../evidence/gif/TC-PRI-1.gif) · 0.40 MB |
| 43 | `TC-PRI-2` ★ | G7 ชนกัน R4 INVALID (49×80) + R1 ALERT (conf=40) → INVALID | P1 | FR-12 · BR-G7 · BR-R4 · BR-R1 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-PRI-2.gif](../evidence/gif/TC-PRI-2.gif) · 0.40 MB |
| 44 | `TC-PRI-3` | G7 ชนกัน R2 WARN (L=19) + R3 WARN (Personal Care) → ยังเป็น WARN ไม่ยกระดับ | P1 | FR-12 · BR-G7 · BR-R2 · BR-R3 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-PRI-3.gif](../evidence/gif/TC-PRI-3.gif) · 0.38 MB |
| 45 | `TC-MOCK-1` ★ | ชื่อไฟล์นอกรูปแบบ (shirt.jpg) ใช้ค่าตั้งต้น kA_f90_d100 → OK | P1 | FR-20 · FR-12 · BR-R1 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.7 s) | [TC-MOCK-1.gif](../evidence/gif/TC-MOCK-1.gif) · 0.42 MB |
| 46 | `TC-MOCK-2` | ชื่อไฟล์มีข้อความต่อท้าย (_a) ไม่กระทบการแปลงผล → OK (conf=80) | P2 | FR-20 · BR-R1 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-MOCK-2.gif](../evidence/gif/TC-MOCK-2.gif) · 0.43 MB |
| 47 | `TC-MOCK-3` | ภาพ PNG (kC_f79_d100.png) รับได้ตาม G2 → Accessories, conf=79 → WARN | P2 | FR-04 · FR-20 · BR-G2 · BR-R1 | ✅ ผ่าน (1.5 s) | ✅ ผ่าน (1.6 s) | [TC-MOCK-3.gif](../evidence/gif/TC-MOCK-3.gif) · 0.40 MB |
| 48 | `TC-ANS-1` | ตรวจ answer ครบทุกช่อง (Personal Care, Unisex, Black, conf=73, desc_len=150) และแสดงในแถว | P2 | FR-11 · FR-12 · BR-R1 · BR-R3 | ✅ ผ่าน (1.6 s) | ✅ ผ่าน (1.6 s) | [TC-ANS-1.gif](../evidence/gif/TC-ANS-1.gif) · 0.39 MB |
| 49 | `TC-RES-1` | หน้า /results แสดงครบ 301 รายการในหน้าเดียว เรียงใหม่อยู่บน (staff1 และ reviewer1) | P1 | FR-13 · BR-G12 | ✅ ผ่าน (17.3 s) | ✅ ผ่าน (17.4 s) | [TC-RES-1.gif](../evidence/gif/TC-RES-1.gif) · 1.40 MB · เร่ง x1.06 |
| 50 | `TC-G8-1` | แก้ผลผ่านหน้า UI ที่ค่าขอบความยาวเหตุผลหลัง trim: 9 ปฏิเสธ · 10 และ 11 รับ | P1 | FR-14 · BR-G8 | ✅ ผ่าน (4.7 s) | ✅ ผ่าน (4.2 s) | [TC-G8-1.gif](../evidence/gif/TC-G8-1.gif) · 1.04 MB |
| 51 | `TC-G8-2` | ตรวจ API override ฝั่ง server นับ Unicode code point หลัง trim และคง data-original-status เมื่อแก้ซ้ำ | P1 | FR-14 · BR-G8 | ✅ ผ่าน (7.2 s) | ✅ ผ่าน (7.0 s) | [TC-G8-2.gif](../evidence/gif/TC-G8-2.gif) · 0.80 MB |
| 52 | `TC-G9-1` | อัตราปกติ NA (ตัวหาร 0 + CSV) → 100.0 none → 50.0 red | P1 | FR-15 · BR-G9 · BR-G10 | ✅ ผ่าน (6.6 s) | ✅ ผ่าน (6.6 s) | [TC-G9-1.gif](../evidence/gif/TC-G9-1.gif) · 0.69 MB |
| 53 | `TC-G9-2` | สูตรอัตราปกติรวม ALERT ไม่นับ INVALID/ERROR และปัดครึ่งขึ้น 31.25 → 31.3 | P1 | FR-15 · BR-G9 · BR-G10 | ✅ ผ่าน (4.9 s) | ✅ ผ่าน (4.8 s) | [TC-G9-2.gif](../evidence/gif/TC-G9-2.gif) · 0.28 MB |
| 54 | `TC-G9-3` | วันเริ่มต้นของ /report และ report_date ตาม Asia/Bangkok และเลือกเมื่อวานไม่นับวันนี้ | P2 | FR-15 · BR-G9 | ✅ ผ่าน (1.9 s) | ✅ ผ่าน (1.9 s) | [TC-G9-3.gif](../evidence/gif/TC-G9-3.gif) · 0.25 MB |
| 55 | `TC-G10-1` | เส้นแดงค่าขอบต่ำกว่า: 146 OK / 49 WARN (146/195 = 74.9) → red | P1 | FR-15 · BR-G9 · BR-G10 (ต่ำกว่า) | ✅ ผ่าน (7.4 s) | ✅ ผ่าน (7.3 s) | [TC-G10-1.gif](../evidence/gif/TC-G10-1.gif) · 0.40 MB |
| 56 | `TC-G10-2` | เส้นแดงค่าขอบเท่ากับ 75.0 none และเปลี่ยนเป็น 50.0 red หลังผู้ตรวจทานแก้ผล | P1 | FR-14 · FR-15 · BR-G9 · BR-G10 (เท่ากับ) | ✅ ผ่าน (3.4 s) | ✅ ผ่าน (3.2 s) | [TC-G10-2.gif](../evidence/gif/TC-G10-2.gif) · 0.69 MB |
| 57 | `TC-G10-3` | เส้นแดงค่าขอบสูงกว่า: 148 OK / 49 WARN (148/197 = 75.1) → none | P1 | FR-15 · BR-G9 · BR-G10 (สูงกว่า) | ✅ ผ่าน (7.8 s) | ✅ ผ่าน (10.0 s) | [TC-G10-3.gif](../evidence/gif/TC-G10-3.gif) · 0.45 MB |
| 58 | `TC-G11-1` | ส่งออก CSV ครบหัวคอลัมน์และตัวเลขตรง report-row ทั้ง U1 และ U2 | P1 | FR-16 · BR-G11 · BR-G9 | ✅ ผ่าน (4.9 s) | ✅ ผ่าน (5.4 s) | [TC-G11-1.gif](../evidence/gif/TC-G11-1.gif) · 0.32 MB |
| 59 | `TC-TEL-1` | ส่ง 30 รายการกระจาย 2 upstream (least_conn) ตรงทั้ง /telemetry, /results และ nginx_access.log | P1 | FR-09 · FR-17 · FR-22 (least_conn) · BR-G12 | ✅ ผ่าน (3.4 s) | ✅ ผ่าน (3.4 s) | [TC-TEL-1.gif](../evidence/gif/TC-TEL-1.gif) · 0.22 MB |
| 60 | `TC-TEL-2` | หยุด mock-ai-1 แล้วส่ง 20 รายการต้อง failover ไม่เกิด ERROR และเปิดคืนจน state=up ใน finally | P1 | FR-17 · BR-G5 · NFR-09 | ✅ ผ่าน (64.8 s) | ✅ ผ่าน (65.8 s) | [TC-TEL-2.gif](../evidence/gif/TC-TEL-2.gif) · 0.89 MB · เร่ง x3.73 |
| 61 | `TC-SEC-1` | NGINX ปฏิเสธคำขอไม่มี/ผิด API key ด้วย 401 ไม่ส่งต่อ upstream และไม่กระทบ /telemetry | P1 | FR-09 · NFR-10 · US-18 | ✅ ผ่าน (2.6 s) | ✅ ผ่าน (2.7 s) | [TC-SEC-1.gif](../evidence/gif/TC-SEC-1.gif) · 0.49 MB |

**รวมรายกลุ่ม (รอบ 2):** 5.1 เข้าสู่ระบบและสิทธิ์ 6 / 6 · 5.2 ระบบ 1 / 2 · 5.3 ส่งชุด คิว ลองซ้ำ เพดาน 12 / 12 · 5.4 สถานะ R1–R4 · G7 · mock 28 / 28 · 5.5 หน้าผลและแก้ผล 3 / 3 · 5.6 รายงานและ CSV 7 / 7 · 5.7 Telemetry · Failover · API key 3 / 3 → **60 / 61**

## 5. ข้อที่ไม่ผ่านและการจัดสาเหตุ

| TC | P | ผลที่คาด (TEST-PLAN) | ผลจริง (ทั้ง 2 รอบ) | สาเหตุ | เหตุผล | ความรุนแรง (X-6) |
|---|---|---|---|---|---|---|
| `TC-SYS-2` | P2 | 5 / 5 หน้ามี `build-stamp` ที่มี `hw-38b-efupa7` · `mock` · **commit สั้นเป็นเลขฐานสิบหก 7–12 ตัว** · เวลา UTC ห่างเครื่องทดสอบ ≤ 300 s (FR-18) | 5 / 5 หน้าแสดง `hw-38b-efupa7 · mock · dev · 2026-12-22T03:41:07Z UTC` (รอบ 2 · เวลา 03:41:07Z–03:41:09Z) · ตรวจ tag · mode · รูปแบบเวลา UTC · ห่าง ≤ 300 s **ผ่านทั้ง 5 หน้า** (`expect.soft`) · ช่อง commit = **`dev`** ไม่ใช่ hex ทั้ง 5 หน้า → `/login` `/submit` `/results` `/report` `/telemetry` ไม่ผ่าน 5 assertion | **เว็บผิด** (การตั้งค่า build / deploy) | `hw/app/docker-compose.yml:41` ตั้ง `GIT_COMMIT: ${GIT_COMMIT:-${GIT_SHA:-dev}}` และ `hw/app/web/components/BuildStamp.tsx:6` ใช้ `'dev'` เมื่อไม่มีค่า · `docker exec shopsnap-web-1 printenv GIT_COMMIT` = `dev` คือเว็บที่เปิดอยู่ไม่ได้รับ commit จริง จึงไม่ตรง FR-18 ("commit สั้น") · **ไม่ใช่แผนผิด** เพราะผลที่คาดคำนวณจาก FR-18 ตรงตัว (ความเสี่ยง Q-1 ในแผนคาดไว้แล้ว) · **ไม่ใช่สคริปต์ผิด** เพราะสคริปต์ตัด tag และเวลาออกก่อนแล้วหา `\b[0-9a-f]{7,12}\b` ในข้อความที่เหลือ `" · mock · dev ·  UTC"` ซึ่งไม่มี hex จริง และ assertion อื่นในข้อเดียวกันผ่าน | **กลาง** (P2 ไม่ผ่านด้วยเว็บผิด · ไม่ขวาง X-3) |

- **วิธีแก้ที่เสนอ (ไม่ได้ทำในบล็อกนี้ เพราะห้ามแก้เว็บและห้ามรบกวนเว็บที่ทีมใช้ร่วม):** เปิดระบบด้วย `GIT_COMMIT=$(git rev-parse --short HEAD) docker compose -f hw/app/docker-compose.yml up -d --build web` แล้วรัน `npx playwright test -g "TC-SYS-2"` ซ้ำ
- **การแก้สคริปต์ในบล็อกนี้:** ไม่มี · ทั้ง 61 ข้อรันด้วยไฟล์ของ D06/D07 ตามที่ส่งมอบ (ไม่มีข้อใดจัดเป็น "สคริปต์ผิด" หรือ "แผนผิด")
- **จำนวนตามสาเหตุ:** เว็บผิด 1 · แผนผิด 0 · สคริปต์ผิด 0 → จัดสาเหตุครบ **1 / 1 = 100%**

## 6. เทียบ Exit Criteria (TEST-PLAN 8.2)

| # | เกณฑ์ | ค่าเป้าหมาย | ผลจริง | สถานะ |
|---|---|---|---|---|
| X-1 | TC ที่รันในรอบ `BUG_MODE=0` | 61 / 61 = 100% | **61 / 61 = 100%** (ไม่มี skipped) ทั้ง 2 รอบ | ✅ |
| X-2 | อัตราผ่านรวม | ≥ 95% (≥ 58 ข้อ) | **60 / 61 = 98.4%** | ✅ |
| X-3 | P1 ผ่าน | 54 / 54 = 100% | **54 / 54 = 100%** | ✅ |
| X-4 | Test Case ขั้นต่ำของโจทย์ผ่าน | 22 / 22 | **22 / 22** (R1 6 · R2 6 · R3 4 · R4 3 · PRI-1 · PRI-2 · MOCK-1) | ✅ |
| X-5 | ความครอบคลุม | FR 22 / 22 · BR 16 / 16 มี TC ที่รันแล้ว · ค่าขอบ 42 / 42 · UT 11 / 11 | FR **22 / 22** มี TC ที่รันแล้ว (FR-21 ด้าน `BUG_MODE=0` ผ่านกลุ่ม R1–R4 / G3–G6 ตามแผน 7.2) · FR ที่มี TC **ผ่าน** ≥ 1 ข้อ = 21 / 22 (FR-18 มีเฉพาะ `TC-SYS-2` ที่ไม่ผ่าน) · BR **16 / 16** รันและผ่าน · จุดค่าขอบ **42 / 42** อยู่ใน TC ที่ผ่านทั้งหมด · UT **11 / 11** | ✅ |
| X-6 | ข้อบกพร่อง | สูงที่ยังเปิด = 0 · จัดสาเหตุ 100% | สูง **0** · กลาง 1 (`TC-SYS-2` เว็บผิด) · จัดสาเหตุ **1 / 1 = 100%** | ✅ |
| X-7 | ความเสถียร | 2 รอบติดกันผลตรงกัน · flaky 0 · ≤ 30 นาที/รอบ | ผลตรงกัน **61 / 61** · flaky **0** (reporter `stats.flaky` = 0 ทั้ง 2 รอบ · `retries: 0`) · รอบ 1 **4 นาที 21.8 วินาที** · รอบ 2 **4 นาที 22.4 วินาที** | ✅ |
| X-8 | GIF | 61 / 61 ตามเพดาน | **61 / 61** · ทุกไฟล์กว้าง 960 px · 10 fps · ≤ 3 MB (ใหญ่สุด 1.40 MB `TC-RES-1`) · ≤ 20 s (ยาวสุด 19.6 s) · รวม TC 30.77 MB + ฉาก GPU 3 ไฟล์ 7.68 MB = **38.45 MB ≤ 90 MB** | ✅ |
| X-9 | ประสิทธิผล (`BUG_MODE=1`) | regression ≥ 3 กติกาใน R1–R4 / G3–G6 | **รอขั้น D5** (`hw/test/BUG-HUNT.md`) · ฐานเทียบจากรอบนี้: TC กลุ่ม R1–R4 / G3–G6 ผ่านครบใน `BUG_MODE=0` · `TC-SYS-2` ไม่ผ่านอยู่แล้วจึงไม่นับใน X-9 | ⏳ |

**ข้อสรุป:** ผ่าน Exit Criteria **8 / 8 ข้อ** ที่วัดได้ในระยะ D4 (X-1 – X-8) · ข้อบกพร่องที่เหลือ 1 ข้อเป็นระดับกลาง (`TC-SYS-2` commit = `dev`) ไม่ขวางการส่งมอบตาม X-2 / X-3 / X-6 · การตัดสินส่งมอบขั้นสุดท้ายต้องรอ X-9 จาก D5

## 7. Unit Test (ส่วนเสริม · ไม่นับใน 61 TC)

รัน `npx vitest run` ใน `hw/test/e2e/` (import `hw/app/web/lib/rules.ts` · `lib/report.ts` ด้วยพาธสัมพัทธ์ ไม่แก้ `hw/app/`) · ผลดิบ `hw/test/evidence/run/unit-results.json`

| รหัส | สิ่งที่ตรวจ | BR | ผล |
|---|---|---|---|
| UT-01 | `parseCompletion` รวม logprob หลาย token ของ `category` → `conf_pct` 86 | R1 | ✅ |
| UT-02 | `conf_pct` จาก logprob ที่ c = 0 · 49 · 50 · 51 · 79 · 80 · 81 · 99 · 100 | R1 | ✅ |
| UT-03 | `desc_len` นับ code point หลัง trim (19 · 20 · 200 · 201 · `เสื้อยืด` = 8) | R2 | ✅ |
| UT-04 | JSON ไม่ครบ → `answer` = null → นับเป็นความล้มเหลว | G5 | ✅ |
| UT-05 | timeout 59 / 60 / 61 s · `afterFailure` 1, 2 = RETRY · 3 = ERROR | G5 | ✅ |
| UT-06 | `wantUrgent` · `nextUrgentStreak` ที่ streak 3 / 4 · มี/ไม่มีปกติรอ | G4 | ✅ |
| UT-07 | `retryAfterSeconds` n = 1 · 8 · 9 · 16 · 17 · `checkQueueCap` 199 / 200 | G6 | ✅ |
| UT-08 | `formatOkRate` 5,994 / 5,995 / 5,996 ÷ 10,000 · 7,494 / 7,495 · `NA` | G9 | ✅ |
| UT-09 | `reportAlert` 74.9 red · 75.0 / 75.1 / `NA` none · ต่อจากค่าหลังปัด | G10 | ✅ |
| UT-10 | `bangkokDate` ข้ามเที่ยงคืน UTC+7 | G9 | ✅ |
| UT-11 | `validateOverrideReason` 9 / 10 ตัว · ไทย 9 / 10 code point | G8 | ✅ |

**รวม 11 / 11 ผ่าน**

## 8. รายการตรวจโค้ด (เรื่องที่ไม่อยู่ใน TC ตาม TEST-PLAN 2.2)

| เรื่อง | ค่าที่ต้องเป็น | หลักฐานที่ตรวจ | ผล |
|---|---|---|---|
| NFR-06 ค่าคงที่ของการเรียกโมเดล | `max_tokens` = 160 · `temperature` = 0 · `logprobs` = true · `top_logprobs` = 1 | `hw/app/web/dispatcher/index.ts:51` (`MAX_TOKENS = 160`) และ `:241`–`:244` · `hw/results/train/prompt.md:4` และ `:59`–`:62` ตรงกันทั้ง 4 ค่า | ✅ |
| NFR-07 ส่วนเปิดระบบภายใน 600 s | `docker compose up -d --build` → health ok ≤ 600 s | ระบบเปิดอยู่แล้วก่อนบล็อกนี้ ไม่ได้จับเวลาในบล็อก D08 · ส่วน `/api/health` ตรวจใน `TC-SYS-1` ผ่าน | — (นอกขอบเขต D08) |
| FR-21 ด้าน `BUG_MODE=1` | ชุดเดียวกันจับ regression ได้ | ขั้น D5 | ⏳ |

## 9. หลักฐาน GIF และข้อจำกัด

- **วิธีทำ:** `make_gifs.py` อ่าน `results.json` → วิดีโอ `video.webm` ของแต่ละ test → ปรับเป็น 960 × 540 · ติดป้ายมุมขวาบน `TC-ID PASS/FAIL run2` (เขียว = ผ่าน · แดง = ไม่ผ่าน) · ค้างภาพสุดท้าย 1.5 s ให้เห็นผลสุดท้าย · วิดีโอยาวเกิน 18 s เร่งด้วย `setpts` (มี 2 ข้อ: `TC-TEL-2` x3.73 จาก 67.1 s · `TC-RES-1` x1.06 จาก 19.2 s) → แปลงด้วย `bash hw/app/dashboard/gif.sh <mp4> <gif> 0 20` (ได้ 256 สีทุกไฟล์ไม่ต้องลดสี)
- **ตรวจเพดาน:** `ffprobe` ทุกไฟล์ = กว้าง 960 · `r_frame_rate` 10/1 · ยาว 2.9–19.6 s · ขนาด 0.14–1.40 MB · ไม่มีไฟล์ใดเกินเพดาน
- **ข้อจำกัด:** Playwright 1.66 อัดวิดีโอเฉพาะ context ของ `page` fixture · context ที่สคริปต์สร้างเองด้วย `browser.newContext()` (เช่น `staff2` · `reviewer1` · `admin1` ในกลุ่ม 5.1–5.3 และ `staff1` ผู้ส่งงานในกลุ่ม 5.5–5.7) ไม่มีวิดีโอ (ตรวจในรอบ 2 โดยคัดลอก `.playwright-artifacts-*` ระหว่างรัน ได้ 61 ไฟล์ ซึ่งเป็นสำเนาวิดีโอของ `page` fixture ทั้งหมด) · GIF จึงแสดงบทบาทหลักของแต่ละข้อ ส่วน assertion ของ context อื่นมีผลอยู่ใน `results.json` · ไม่ได้แก้สคริปต์ของ D06/D07 เพื่ออัดเพิ่ม เพราะไม่ใช่ข้อผิดของสคริปต์
- **ตัวอย่างสิ่งที่เห็นใน GIF:** `TC-SYS-2` เห็น `build-stamp` = `hw-38b-efupa7 · mock · dev · … UTC` · `TC-G6-1` เห็น `submit-error` "คิวงานปกติเต็ม … ลองใหม่ใน 60 วินาที" · `TC-SEC-1` เห็นกล่อง `sec-evidence` สถานะ 401 × 3 + 200 และล็อก 4 บรรทัด `upstream_addr` = `-` · `TC-G9-2` เห็นแถว U1 `31.3%` สีแดง · `TC-TEL-2` เห็น `/telemetry` upstream ทั้ง 2 กลับเป็น `up` หลังเปิด `mock-ai-1` คืน

## 10. ข้อสังเกตระหว่างรัน (ไม่ใช่ข้อบกพร่อง)

- `TC-TEL-2` หยุดและเปิด `mock-ai-1` จริงทั้ง 2 รอบ · `finally` รอ 36 s แล้ว probe จน upstream กลับ `up` · หลังจบรอบ 2 `shopsnap-mock-ai-1-1` สถานะ Up และ `/api/health` = ok (พร้อมให้ D5 ใช้ต่อ)
- ไฟล์ทั้ง 61 ข้อรันจบใน ~4.4 นาทีต่อรอบ · ข้อที่ช้าที่สุดคือ `TC-TEL-2` (≈ 65 s · รวมรอ `fail_timeout=30s`) และ `TC-RES-1` (≈ 17 s · 301 รายการ)
- เวลาใน `build-stamp` เป็นเวลาที่ server render หน้า (ไม่เดินเอง) · อยู่ในเกณฑ์ ≤ 300 s ทุกหน้า

## ภาคผนวก · แก้เว็บและทดสอบซ้ำ `TC-SYS-2` (หลังจบระยะ D)

- **ข้อบกพร่อง:** build-stamp แสดง commit = `dev` เมื่อเปิดเว็บด้วย `.env.example` (ไม่มี `GIT_COMMIT`) · จัดเป็น **เว็บผิด** ตามรอบหลักข้างบน
- **การแก้:** commit `7ba0284` เพิ่ม `web/lib/git-commit.ts` ให้ build-stamp อ่านรหัส commit จาก `.git` ของ repo ที่ mount แบบอ่านอย่างเดียว (`../../.git:/repo-git:ro` ใน `docker-compose.yml`) เมื่อไม่ได้ตั้ง `GIT_COMMIT`
- **ทดสอบซ้ำ:** 2026-12-22T04:08:29Z รัน `npx playwright test -g "TC-SYS-2"` กับเว็บที่ build ใหม่ (build-stamp แสดง `7ba0284`) → **ผ่าน** (expected 1 · unexpected 0) · ผลดิบ `test/evidence/run/rerun-TC-SYS-2.json` · GIF `evidence/gif/TC-SYS-2.gif` สร้างใหม่จากรอบนี้
- **ผลรวมหลังแก้:** ผ่าน **61 / 61 = 100%** · ข้อบกพร่องที่ยังเปิด **0** · Exit Criteria X-1 – X-8 ผ่าน และ X-9 ผ่านตาม `BUG-HUNT.md` (จับได้ 3 / 3)
- **รันชุดเต็มซ้ำบน build ที่แก้แล้ว (ปิด X-9 ข้อคืน `BUG_MODE=0`):** 2026-12-22T04:29:02Z รัน Playwright ครบ 61 TC ด้วย `BUG_MODE=0` บน commit `7ba0284` → **ผ่าน 61 / 61** · flaky 0 · ใช้เวลา 260 s · ผลดิบ `test/evidence/run/results-final.json`
