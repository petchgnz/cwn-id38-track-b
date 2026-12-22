# รายงานส่งมอบ · โจทย์ 4 ShopSnap (แทร็ก B · `hw-38b-efupa7`)

- **ระบบ:** เว็บ ShopSnap (Outbox + Dispatcher · NGINX `least_conn`) + `Qwen/Qwen3-VL-2B-Instruct` + LoRA `shopsnap` ให้บริการด้วย vLLM 2 replica
- **ที่มาของตัวเลขทุกตัว:** [TEST-PLAN.md](test/TEST-PLAN.md) · [TEST-REPORT.md](test/TEST-REPORT.md) · [BUG-HUNT.md](test/BUG-HUNT.md) · [PLAN-REVIEW.md](test/PLAN-REVIEW.md) · [SERVING.md](results/serving/SERVING.md) · [summary.json](results/serving/summary.json) · [COMPARE.md](results/train/COMPARE.md) · [model-card.json](results/train/model-card.json) · [E2E.md](results/deploy/E2E.md) · [cost.md](results/cost.md) · [REQUIREMENTS.md](docs/REQUIREMENTS.md) · [USER-STORIES.md](docs/USER-STORIES.md)

## 1. สรุปผู้บริหาร

- **ข้อสรุป: ส่งมอบได้.** ผ่าน Exit Criteria ครบ 9/9 (X-1 – X-9) · ชุดเต็ม 61 TC รันซ้ำบน build `7ba0284` ด้วย `BUG_MODE=0` เมื่อ `2026-12-22T04:29:02Z` ผ่าน 61/61 ([results-final.json](test/evidence/run/results-final.json)) ดูหัวข้อ 5
- **การทดสอบ (โหมดจำลอง `BUG_MODE=0`):** รันครบ 61/61 TC · รอบหลักผ่าน 60/61 (98.4%) · ข้อที่ไม่ผ่านคือ `TC-SYS-2` (P2 · build-stamp แสดง commit `dev`) แก้แล้วที่ commit `7ba0284` · รันชุดเต็มซ้ำบน build ที่แก้ → **61/61 · flaky 0 · ข้อบกพร่องที่ยังเปิด 0** · P1 54/54 · TC ขั้นต่ำของโจทย์ 22/22 · Unit 11/11 · 2 รอบผลตรงกัน flaky 0
- **ประสิทธิผลของชุดทดสอบ (`BUG_MODE=1`):** จับบั๊กที่ฝังไว้ได้ **3/3** (BR-R1 · BR-R4 · BR-G6) จาก regression 5 TC
- **User Story Must 18/18** มี Requirement และ TC ที่ผ่านทุกเรื่อง (หัวข้อ 2)
- **โมเดล:** บน validation 1,000 รายการ (ผ่าน NGINX) `acc_mean` Baseline 73.8 → Trained **88.1** (+14.3 จุด) · ผลบนชุดวัดผลลับรอผู้สอนคำนวณ
- **Serving (2× RTX 4090 · SLO TTFT p95 ≤ 2,000 ms · speed p5 ≥ 15 tok/s · error ≤ 1%):** ความจุ c1 = 8 · c2 = 256 · c3 = 128 · Failover N_f = 64 ผ่าน (error 0 / 2 / 0)
- **ข้อจำกัดที่ต้องแจ้ง:** c3 มีความจุต่ำกว่า c2 เพราะ NGINX พัก upstream ทั้ง 2 ตัวพร้อมกัน ทำให้ `nginx_access.log` มี 66,889 บรรทัดที่ upstream เป็น `vlm` (เสี่ยงธงแดง K8) · `summary.json` ส่วน failover ว่าง · COMPARE §2 ดูภาพแล้ว: trained ผิดจริง 5 / 10 (สีเพี้ยนจากแสง 2 · เอนไปตอบ Accessories 1 · ภาพไม่ชัด 1 · ไม่ระบุ 1) (หัวข้อ 4)
- **ค่าใช้จ่าย:** $1.843 (เช่าเครื่อง 115.0 นาที · train 33.0 นาที) · ลบเครื่องแล้ว `2026-12-22T00:35:48Z`

## 2. ตาราง User Story → Requirement → Test Case → ผล

ผลเป็นผลสุดท้ายหลังแก้ `TC-SYS-2` · GIF 1 ไฟล์ต่อ 1 TC อยู่ที่ `evidence/gif/` · ผลรายข้ออยู่ใน [TEST-REPORT.md](test/TEST-REPORT.md) §4 และภาคผนวก

| User Story (Must) | Requirement (FR / BR / NFR) | Test Case + GIF | ผล |
|---|---|---|---|
| US-01 เข้าสู่ระบบ เห็นเฉพาะร้านตน | FR-01 · FR-02 · FR-13 / BR-G12 | [TC-AUTH-1](evidence/gif/TC-AUTH-1.gif) · [TC-AUTH-2](evidence/gif/TC-AUTH-2.gif) · [TC-AUTH-3](evidence/gif/TC-AUTH-3.gif) · [TC-G12-1](evidence/gif/TC-G12-1.gif) · [TC-G12-2](evidence/gif/TC-G12-2.gif) | ✅ 5/5 |
| US-02 อัปโหลดชุด 1–30 รูป | FR-03 · FR-04 · FR-07 / BR-G1 / NFR-08 | [TC-G1-1](evidence/gif/TC-G1-1.gif) · [TC-G1-2](evidence/gif/TC-G1-2.gif) | ✅ 2/2 |
| US-03 ตรวจ JPG/PNG ≤ 5 MB | FR-04 / BR-G2 | [TC-G2-1](evidence/gif/TC-G2-1.gif) · [TC-G2-2](evidence/gif/TC-G2-2.gif) · [TC-MOCK-3](evidence/gif/TC-MOCK-3.gif) | ✅ 3/3 |
| US-04 งานด่วน ≤ 5 รูป | FR-05 · FR-07 / BR-G3 | [TC-G3-1](evidence/gif/TC-G3-1.gif) | ✅ 1/1 |
| US-05 ลำดับ 4 : 1 | FR-08 / BR-G4 | [TC-G4-1](evidence/gif/TC-G4-1.gif) · [TC-G4-2](evidence/gif/TC-G4-2.gif) | ✅ 2/2 |
| US-06 เพดาน 200 + 429 | FR-06 · FR-17 / BR-G6 | [TC-G6-1](evidence/gif/TC-G6-1.gif) · [TC-G6-2](evidence/gif/TC-G6-2.gif) | ✅ 2/2 |
| US-07 ลองซ้ำ 3 ครั้ง | FR-09 · FR-10 · FR-20 / BR-G5 | [TC-G5-1](evidence/gif/TC-G5-1.gif) · [TC-ERR-1](evidence/gif/TC-ERR-1.gif) · [TC-ERR-2](evidence/gif/TC-ERR-2.gif) | ✅ 3/3 |
| US-08 หมวด/เพศ/สี/คำบรรยาย | FR-09 · FR-11 · FR-22 / BR-R1 · BR-R2 / NFR-06 | [TC-ANS-1](evidence/gif/TC-ANS-1.gif) · [TC-MOCK-1](evidence/gif/TC-MOCK-1.gif) · [TC-MOCK-2](evidence/gif/TC-MOCK-2.gif) · [TC-MOCK-3](evidence/gif/TC-MOCK-3.gif) · [TC-ERR-2](evidence/gif/TC-ERR-2.gif) | ✅ 5/5 · FR-22 ดู [model-card.json](results/train/model-card.json) (LoRA rank 16 · train 1926.8 s) และ [E2E.md](results/deploy/E2E.md) (vLLM 2 replica) · NFR-06 ตรวจโค้ด (TEST-REPORT §8) ✅ |
| US-09 ความมั่นใจ 80 / 50 | FR-11 · FR-12 / BR-R1 | [TC-R1-1](evidence/gif/TC-R1-1.gif) · [TC-R1-2](evidence/gif/TC-R1-2.gif) · [TC-R1-3](evidence/gif/TC-R1-3.gif) · [TC-R1-4](evidence/gif/TC-R1-4.gif) · [TC-R1-5](evidence/gif/TC-R1-5.gif) · [TC-R1-6](evidence/gif/TC-R1-6.gif) · [TC-R1-7](evidence/gif/TC-R1-7.gif) | ✅ 7/7 |
| US-10 คำบรรยาย 20–200 | FR-11 · FR-12 / BR-R2 | [TC-R2-1](evidence/gif/TC-R2-1.gif) · [TC-R2-2](evidence/gif/TC-R2-2.gif) · [TC-R2-3](evidence/gif/TC-R2-3.gif) · [TC-R2-4](evidence/gif/TC-R2-4.gif) · [TC-R2-5](evidence/gif/TC-R2-5.gif) · [TC-R2-6](evidence/gif/TC-R2-6.gif) | ✅ 6/6 |
| US-11 Personal Care | FR-12 / BR-R3 | [TC-R3-1](evidence/gif/TC-R3-1.gif) · [TC-R3-2](evidence/gif/TC-R3-2.gif) · [TC-R3-3](evidence/gif/TC-R3-3.gif) · [TC-R3-4](evidence/gif/TC-R3-4.gif) | ✅ 4/4 |
| US-12 ด้านสั้น < 50 | FR-07 · FR-12 / BR-R4 | [TC-R4-1](evidence/gif/TC-R4-1.gif) · [TC-R4-2](evidence/gif/TC-R4-2.gif) · [TC-R4-3](evidence/gif/TC-R4-3.gif) · [TC-R4-4](evidence/gif/TC-R4-4.gif) | ✅ 4/4 |
| US-13 ยึดสถานะที่หนักสุด | FR-12 / BR-G7 | [TC-PRI-1](evidence/gif/TC-PRI-1.gif) · [TC-PRI-2](evidence/gif/TC-PRI-2.gif) · [TC-PRI-3](evidence/gif/TC-PRI-3.gif) | ✅ 3/3 |
| US-14 ดูทุกร้านหน้าเดียว | FR-02 · FR-13 / BR-G12 | [TC-G12-1](evidence/gif/TC-G12-1.gif) · [TC-RES-1](evidence/gif/TC-RES-1.gif) | ✅ 2/2 |
| US-15 แก้ผล + ประวัติ | FR-14 / BR-G8 · BR-G12 | [TC-G8-1](evidence/gif/TC-G8-1.gif) · [TC-G8-2](evidence/gif/TC-G8-2.gif) · [TC-G12-3](evidence/gif/TC-G12-3.gif) | ✅ 3/3 |
| US-16 รายงานรายวัน + แดง | FR-15 / BR-G9 · BR-G10 | [TC-G9-1](evidence/gif/TC-G9-1.gif) · [TC-G9-2](evidence/gif/TC-G9-2.gif) · [TC-G9-3](evidence/gif/TC-G9-3.gif) · [TC-G10-1](evidence/gif/TC-G10-1.gif) · [TC-G10-2](evidence/gif/TC-G10-2.gif) · [TC-G10-3](evidence/gif/TC-G10-3.gif) | ✅ 6/6 |
| US-17 ส่งออก CSV | FR-16 / BR-G11 | [TC-G11-1](evidence/gif/TC-G11-1.gif) | ✅ 1/1 |
| US-18 `/telemetry` + Failover | FR-17 · FR-18 · FR-19 · FR-22 / BR-G12 / NFR-09 · NFR-10 | [TC-TEL-1](evidence/gif/TC-TEL-1.gif) · [TC-TEL-2](evidence/gif/TC-TEL-2.gif) · [TC-SYS-1](evidence/gif/TC-SYS-1.gif) · [TC-SYS-2](evidence/gif/TC-SYS-2.gif) · [TC-SEC-1](evidence/gif/TC-SEC-1.gif) | ✅ 5/5 หลังแก้ (`TC-SYS-2` ❌ ในรอบหลัก → แก้ที่ commit `7ba0284` → รันซ้ำ ✅) · Failover บน GPU ✅ ([SERVING.md](results/serving/SERVING.md) §4) |

**Requirement ที่ไม่ได้ผูกกับ User Story ใน REQUIREMENTS §4 และเรื่อง Should/Could**

| รายการ | ตรวจด้วย | ผล |
|---|---|---|
| FR-21 `BUG_MODE=1` เปิดบั๊กค่าขอบ 3 ข้อ · `BUG_MODE=0` ถูกทั้งหมด | ฝั่ง `BUG_MODE=0`: TC กลุ่ม R1–R4 · G3–G6 ผ่านครบ · ฝั่ง `BUG_MODE=1`: [BUG-HUNT.md](test/BUG-HUNT.md) | ✅ จับได้ 3/3 (`TC-R1-5` · `TC-MOCK-2` · `TC-R4-2` · `TC-G6-1` · `TC-G6-2` ไม่ผ่านใน `BUG_MODE=1`) |
| NFR-07 เปิดระบบได้ภายใน 600 วินาที | [app/TEST.md](app/TEST.md) (cold build → `/api/health` 200) · ตรวจ fresh clone ซ้ำที่ commit `cc9267e` ด้วย `.env.example` | ✅ 73 s ([app/TEST.md](app/TEST.md)) · fresh clone `cc9267e`: `/api/health` 200 ภายใน 12 s · smoke test 166/166 |
| US-19 คุณภาพโมเดล (Should) · NFR-04 · NFR-05 | [COMPARE.md](results/train/COMPARE.md) · [model-card.json](results/train/model-card.json) | ⏳ บน validation: Baseline 73.8 · Trained 88.1 (+14.3) · ผลบนชุดวัดผลลับ 200 ภาพรอผู้สอนคำนวณจาก `predictions.jsonl` |
| US-20 ความเร็วตาม SLO (Could) · NFR-01 – NFR-03 | [summary.json](results/serving/summary.json) | ✅ ทุกแบบมีระดับ N ที่ผ่าน SLO (หัวข้อ 3) |

## 3. ผล Serving

ตัวเลขจาก [summary.json](results/serving/summary.json) และ [SERVING.md](results/serving/SERVING.md) · Vast.ai instance `67210075` · 2× RTX 4090 · ภาพด้านยาว 320 px · `temperature=0` · `max_tokens=160`

| แบบ | ตั้งค่า | ความจุ (N สูงสุดที่ผ่าน SLO) | req/s ที่ความจุ | TTFT p95 ที่ความจุ (ms) | speed p5 ที่ความจุ (tok/s) | error ที่ความจุ | req/s สูงสุดที่วัดได้ |
|---|---|---:|---:|---:|---:|---:|---|
| `c1` | GPU 0 · `--max-num-seqs 1` | **8** | 4.45 | 1676.0 | 183.78 | 0.0% | 4.467 (N=16 · ไม่ผ่าน SLO) |
| `c2` | GPU 0 · `--max-num-seqs 256` | **256** | 128.783 | 1936.0 | 74.07 | 0.0% | 133.267 (N=128 · ผ่าน) |
| `c3` | GPU 0 + GPU 1 · NGINX `least_conn` | **128** | 239.25 | 314.0 | 98.84 | 0.0% | 255.95 (N=256 · **ไม่ผ่าน** error 13.046%) |

- อัตราส่วนความจุ: `c2 ÷ c1` = **32.00×** · `c3 ÷ c2` = **0.50×** · `c3 ÷ c1` = **16.00×** · c3 ที่ N=256 ไม่ผ่านเพราะ error (HTTP 502) ไม่ใช่เพราะช้า
- **Failover (N_f = floor(128 × 0.5) = 64 · 90 s):** หยุด GPU 1 (`127.0.0.1:8002`) ที่ +30.008 s · error ช่วง 0–30 s = 0 · 30–40 s = 2 (stream ที่ค้างบน GPU 1 ตอนถูกหยุด) · 40–90 s = 0 · ช่วง 40–90 s คำขอทั้งหมด 5,969 รายการไปที่ GPU 0 → **ผ่าน** (SERVING §4 · `failover.py` `pass=True` · ภาพ [gpu-failover.gif](evidence/gif/gpu-failover.gif))
- **E2E โหมด GPU:** 10 รายการแรกของ `ORDER` ได้สถานะครบ (`OK` 9 · `WARN` 1) · GPU 0 / GPU 1 อย่างละ 5 · `request_id` พบใน `nginx_access.log` ครบ 10/10 ([E2E.md](results/deploy/E2E.md) · [gpu-e2e.gif](evidence/gif/gpu-e2e.gif))
- **ส่วนแบ่งคำขอในแบบที่ 3 (ทุกระดับรวม warm-up · SERVING §2):** GPU 0 34,201 (24.6%) · GPU 1 37,853 (27.2%) · HTTP 502 ไม่มี upstream ที่ใช้ได้ 66,890 (48.1%)
- **ช่วง eval:** `predictions.jsonl` 200/200 ได้ HTTP 200 (GPU 0 100 · GPU 1 100) · `baseline_predictions.jsonl` 200/200 (GPU 0 101 · GPU 1 99) → แต่ละกลุ่ม GPU ≥ 20%

## 4. สิ่งที่ยังไม่ผ่าน / ข้อจำกัด

| # | เรื่อง | รายละเอียด | ผลกระทบ |
|---|---|---|---|
| 1 | `summary.json` ส่วน `failover` ว่าง | `n_users: 0` · `pass: false` เพราะ `summarize.py` รันจบช่วง `load` ก่อนเริ่ม failover และแก้ไฟล์ผลภายหลังไม่ได้ (ต้องตรงกับ heartbeat) · ผลจริงอยู่ใน SERVING §4 ซึ่งนับจาก `loadgen_raw.jsonl.gz` (แถว `config=failover`) และเวลาใน `failover_timeline.json` (N_f 64) → **ผ่าน** | ผู้ตรวจที่อ่านเฉพาะ `summary.json` จะเห็น failover เป็นไม่ผ่าน |
| 2 | บรรทัด upstream `vlm` ใน `nginx_access.log` (เสี่ยง K8) | ช่วง 00:24:13–00:24:44 UTC vLLM ทั้ง 2 replica ตัดการเชื่อมต่อ keepalive (`104: Connection reset by peer`) เมื่อตั้ง `max_fails=1 fail_timeout=30s` NGINX จึงพักทั้ง 2 upstream และตอบ `no live upstreams` เอง · มี **66,889 บรรทัด** ที่ `$upstream_addr` = `vlm` และ 1 บรรทัดเป็น `127.0.0.1:8001, vlm` ทั้งหมดเป็น HTTP 502 ที่ NGINX ตอบเอง ไม่มีคำขอใดออกนอกเครื่อง · ช่วง `eval` และ `failover` ไม่มีบรรทัดแบบนี้ | K8 กำหนดให้ทุกบรรทัดเป็น `127.0.0.1` จึงอาจถูกตั้งธงแดงในส่วน `load` (C3c) |
| 3 | ความจุ c3 (128) ต่ำกว่า c2 (256) | เกิดจากเหตุในข้อ 2 · ทางแก้ที่เสนอ: `max_fails=3` หรือเพิ่ม `http_502` ใน `proxy_next_upstream` หรือลด `keepalive_timeout` ฝั่ง NGINX ให้ต่ำกว่า vLLM · ยังไม่ได้วัดซ้ำเพราะลบเครื่องแล้ว | 2 GPU ยังไม่ได้ความจุมากกว่า 1 GPU |
| 4 | COMPARE §2 · ข้อผิดพลาดที่ดูด้วยตา | พนักงานดูภาพ 10 รายการผู้สมัครบนเครื่องตัวเอง: trained ตอบ Accessories ทั้ง 10 รายการด้วยความมั่นใจสูง ผิดจริง 5 รายการ (สีเพี้ยนจากแสง / พื้นหลัง 2 · เอนไปตอบ Accessories 1 · ภาพเล็ก / ไม่ชัด 1 · ไม่ระบุ 1) และถูก 5 รายการที่ baseline ผิด · ความมั่นใจจึงใช้คัดรายการผิดไม่ได้ | เพิ่มภาพที่แสงและพื้นหลังหลากหลายในการเทรนรอบหน้า |
| 5 | คุณภาพบนชุดวัดผลลับ (NFR-04 · NFR-05) | ยังไม่มีคะแนน ต้องรอผู้สอนคำนวณจาก `predictions.jsonl` · ตัวเลข 88.1 / 73.8 เป็นของ validation | ยังยืนยันเป้า `acc_mean` ≥ 62.0 และส่วนต่าง ≥ 3.0 ไม่ได้ |
| 6 | Overfitting เล็กน้อย | val_loss ต่ำสุดที่ epoch 3 (0.3881) แต่เลือก checkpoint epoch 4 ตาม val_metric สูงสุด (88.4 · val_loss 0.4071) | ควรพิจารณา early stopping ในรอบถัดไป |
| 7 | `TC-SYS-2` | ไม่ผ่านในรอบหลักทั้ง 2 รอบ (commit `dev`) · แก้ที่ `7ba0284` (อ่าน commit จาก `.git` ที่ mount แบบอ่านอย่างเดียว) · รันซ้ำเฉพาะข้อนี้ `2026-12-22T04:08:29Z` ผ่าน · แล้วรันชุดเต็ม 61 TC บน build `7ba0284` เมื่อ `2026-12-22T04:29:02Z` ผ่าน 61/61 | ปิดแล้ว (ไม่เหลือผลกระทบ) |

## 5. ข้อสรุปส่งมอบตาม Exit Criteria ([TEST-PLAN.md](test/TEST-PLAN.md) §8.2)

| # | เกณฑ์ | ค่าเป้าหมาย | ผลจริง | ผ่าน/ไม่ผ่าน |
|---|---|---|---|---|
| X-1 | TC ที่รันในรอบ `BUG_MODE=0` | 61/61 | 61/61 ทั้ง 2 รอบ · ไม่มี skipped | ✅ ผ่าน |
| X-2 | อัตราผ่านรวม | ≥ 95% (≥ 58 ข้อ) | รอบหลัก 60/61 = 98.4% · หลังแก้ `TC-SYS-2` รวม 61/61 = 100% | ✅ ผ่าน |
| X-3 | TC P1 ผ่าน | 54/54 | 54/54 | ✅ ผ่าน |
| X-4 | TC ขั้นต่ำของโจทย์ผ่าน | 22/22 | 22/22 | ✅ ผ่าน |
| X-5 | ความครอบคลุม | FR 22/22 · BR 16/16 · ค่าขอบ 42/42 · UT 11/11 | FR 22/22 · BR 16/16 · 42/42 · UT 11/11 | ✅ ผ่าน |
| X-6 | ข้อบกพร่อง | รุนแรงสูงที่เปิด = 0 · จัดสาเหตุ 100% | สูง 0 · กลาง 1 (`TC-SYS-2` เว็บผิด) จัดสาเหตุ 1/1 → แก้แล้ว เหลือเปิด 0 | ✅ ผ่าน |
| X-7 | ความเสถียร | 2 รอบผลตรงกัน · flaky 0 · ≤ 30 นาที/รอบ | ก่อนแก้: 2 รอบตรงกัน 61/61 · flaky 0 · 4 นาที 21.8 วินาที / 4 นาที 22.4 วินาที · หลังแก้ (build `7ba0284`): ชุดเต็ม 61/61 · flaky 0 · 260 s ([results-final.json](test/evidence/run/results-final.json)) | ✅ ผ่าน |
| X-8 | GIF | 61/61 ตามเพดาน | 61/61 · ใหญ่สุด 1.40 MB · ยาวสุด 19.6 s · รวม 38.45 MB ≤ 90 MB | ✅ ผ่าน |
| X-9 | ประสิทธิผล `BUG_MODE=1` | regression ≥ 3 กติกาใน R1–R4 / G3–G6 · หลังคืน `BUG_MODE=0` ผ่านตาม X-2 อีกครั้ง | จับได้ 3/3 กติกา (BR-R1 · BR-R4 · BR-G6) จาก 5 regression TC · หลังคืน `BUG_MODE=0`: ตรวจ 5 regression TC ผ่าน 5/5 ([restore-check.log](test/evidence/bughunt/restore-check.log)) และรันชุดเต็มบน build `7ba0284` ผ่าน **61/61** (≥ 58 ตาม X-2) | ✅ ผ่าน |

> **หมายเหตุ X-9:** TEST-PLAN §8.2 กำหนดให้หลังคืน `BUG_MODE=0` ต้อง "ผ่านตาม X-2 อีกครั้ง" (≥ 58/61) · `restore-check.log` รันเพียง 5 TC จึงยังไม่พอ · เกณฑ์ข้อนี้ปิดด้วยการรันชุดเต็ม 61 TC เมื่อ `2026-12-22T04:29:02Z` (`BUG_MODE=0` · build `7ba0284` · 61/61 · flaky 0 · 260 s) ซึ่งบันทึกไว้ในภาคผนวกของ [TEST-REPORT.md](test/TEST-REPORT.md) ด้วย

Serving ไม่อยู่ใน Exit Criteria ของแผน (TEST-PLAN §2.2 ให้ตรวจจากหลักฐานระยะ M / C) · SLO NFR-01 – NFR-03 มีระดับที่ผ่านครบทั้ง 3 แบบ และ failover ผ่าน · ข้อจำกัดในหัวข้อ 4 จึงเป็นเรื่องที่ต้องแจ้งผู้รับมอบ ไม่ใช่เงื่อนไขที่ขวางการส่งมอบ

**ข้อสรุป: ส่งมอบได้.** ผ่าน Exit Criteria ครบ 9/9 ข้อ ผลการทดสอบสุดท้าย 61/61 บน build ที่แก้แล้ว ข้อบกพร่องเปิดค้าง 0 และจับบั๊ก `BUG_MODE=1` ได้ 3/3 ตรงกับ [TEST-REPORT.md](test/TEST-REPORT.md) และ [BUG-HUNT.md](test/BUG-HUNT.md) · ผล Serving ใน [summary.json](results/serving/summary.json) มีระดับที่ผ่าน SLO ครบทั้ง 3 แบบ

**เรื่องที่ต้องแจ้งผู้รับมอบ (ไม่ใช่ Exit Criteria · ไม่ขวางการส่งมอบ):** ข้อ 1–6 ของหัวข้อ 4 ได้แก่ `summary.json` ส่วน failover ว่าง · ความเสี่ยง K8 จากบรรทัด `vlm` · ความจุ c3 < c2 · ข้อผิดพลาดของโมเดลจากการดูภาพ (COMPARE §2) · คะแนนชุดวัดผลลับยังรอผู้สอน · Overfitting เล็กน้อย
