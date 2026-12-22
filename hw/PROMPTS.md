# PROMPTS · พรอมต์ที่ใช้จริงทุกขั้น

- ทุกขั้นสั่งงานผ่าน Claude Code (Opus) บนเครื่องพนักงาน · ขั้นที่ใช้ทีม agent รันใน container `devtools` ด้วยสกิล `dag-planner` + `agent-team` บัญชี Claude = `yolo1–5` · Google agy = `ayolo1–5` (โควตา Codex หมดจึงใช้ agy แทนเป็น CLI ค่ายที่สอง)
- คำตอบของ AI แต่ละขั้นอยู่ใน `results/answers/` (ระยะ B และ D: `out/<บล็อก>.md` และข้อความระหว่าง worker/reviewer ใน `msgs/`)

## ระยะ A · A1–A4 (USER-STORIES · REQUIREMENTS · DESIGN · TEST-DATA · BUGS-SECRET)

- ผู้ทำ: subagent ของ Claude Code (Opus) 1 ตัวต่อข้อ · พนักงานสั่งให้ Claude Code อ่านโจทย์และวางแผน แล้ว Claude Code ส่งพรอมต์ด้านล่างให้ subagent · ผลคือไฟล์ใน `docs/` (สรุปที่ [`results/answers/A/README.md`](results/answers/A/README.md))

```text
You are writing the "phase A" design documents (Thai language, Markdown) for a graded final homework. Write ONLY these 5 files under /home/z3p/track4/cwn-id38-track-b/hw/docs/: USER-STORIES.md, REQUIREMENTS.md, DESIGN.md, TEST-DATA.md, BUGS-SECRET.md. Do not touch anything else, do not run git.

Sources to read first (read fully):
- Central spec: /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/README.md (sections: ระบบที่ต้องสร้าง, กติกากลาง G1–G12 incl. conf/logprobs rule, ข้อกำหนดของเว็บเพื่อการตรวจ, การวัด Serving, รูปแบบล็อก NGINX, schema of predictions.jsonl, เกณฑ์คะแนน A1–A4)
- Problem file: /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/problems/04_shopsnap.md (interview 1.1, R1–R4, boundary table, mock filename format, metric acc_mean, SLO, minimum test cases)
- Worked example of the same kind of docs (track B VLM, different problem): /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/example/B_beandoctor/docs/*.md — mirror its structure and depth.
- Optional extra reference: /home/z3p/track4/Teaching_CWN2026/03_week03/03_Agent_Team_End_to_End/02_receipt_desk/docs/*.md

Fixed facts: problem 4 ShopSnap, track B, examinee 38, STUDENT_TAG / machine tag = hw-38b-efupa7, nonce efupa7ainn6r, SEED=2822728898. Base model Qwen/Qwen3-VL-2B-Instruct + LoRA, served by vLLM, 1 replica per GPU: GPU0 127.0.0.1:8001, GPU1 127.0.0.1:8002, NGINX 8080 least_conn, proxy_buffering off. Web port 3430. Mock mode services: web, db, nginx, mock-ai-0, mock-ai-1.

Grading criteria that MUST be met (graded by eye, all-or-nothing):
- A1: USER-STORIES.md ≥ 15 stories (aim 18), each Must/Should/Could, user is one of 3 roles (ร้านค้า=ผู้ส่งงาน staff1 U1/staff2 U2, เจ้าหน้าที่ตรวจรายการสินค้า=reviewer1, เจ้าหน้าที่ไอที=admin1), each quotes the interview line it came from, plus acceptance criteria.
- A2a: BR section with all 16 rules G1–G12 and R1–R4; every numeric rule has 3 boundary points (below/at/above) EXACTLY matching the central README and the problem's boundary table (R1 at 80 and at 50, R2 at 20 and 200, R4 at S=50 with 49/50/51×80 images; G6 199/200/201 Retry-After 60; G8 9/10/11; G10 74.9/75.0/75.1).
- A2b: NFR ≥ 6 incl. SLO TTFT p95 ≤ 2,000 ms, speed p5 ≥ 15.0 tok/s, error < 1%; quality acc_mean ≥ 62.0 and trained − baseline ≥ 3.0; max_tokens 160; /api/health within 600 s; 30-item batch within 60 s.
- A2c: FR list + table User Story → Requirement, every Must story maps to ≥1 requirement.
- A3a: DESIGN.md has 4 Mermaid diagrams (Architecture, ER, Sequence, State of item status) that GitHub renders (quote labels).
- A3b: API contract Dispatcher↔NGINX plus Outbox/Dispatcher design stating exactly how G3, G4 (4:1, data-seq, FOR UPDATE SKIP LOCKED), G5 (≤3 attempts, 60 s timeout, X-Attempt header), G6 (P count, Retry-After = max(60, ceil((P+n−200)/8)×60)) are implemented.
- A3c: full "ข้อกำหนดของเว็บเพื่อการตรวจ" 5 parts.
- A4: TEST-DATA.md data for every boundary of R1–R4 (mock filenames like kA_f80_d100.jpg, images of 49×80/50×80/51×80 px; default 60×80) and G1–G12 data. BUGS-SECRET.md exactly these 3 BUG_MODE=1 bugs with the wrong boundary: (1) R1: conf_pct = 80 gives WARN (OK threshold becomes ≥ 81); (2) R4: S = 50 gives INVALID (uses ≤ 50 instead of < 50); (3) G6: P + n = 201 still accepted (limit becomes 201).

API contract to fix in DESIGN.md (implementation team follows it exactly):
- Dispatcher calls NGINX OpenAI-compatible POST /v1/chat/completions with Authorization: Bearer <AI_API_KEY>, X-Attempt: <1..3>; body {"model": "shopsnap" (trained LoRA) | "Qwen/Qwen3-VL-2B-Instruct" (baseline), "messages": [system prompt from results/train/prompt.md containing labels.json values, user message with image_url data URI (image upscaled to image_size) + text instruction], "temperature": 0, "max_tokens": 160, "logprobs": true, "top_logprobs": 1, "stream": false}. Load test uses stream: true with stream_options include_usage.
- Model output text = one JSON object with keys in order category, gender, colour, description. Web parses it: answer = {category, gender, colour (trimmed), conf_pct = floor(exp(sum logprob of tokens forming the category value)×100), desc_len = code points of trimmed description}. Unparseable JSON → answer null → treated as failure per G5 (ERROR). S = short side of the uploaded image read by the web from the real file (both modes). Status rules R1–R4/G7 computed in the web (lib/rules.ts), same code in mock and gpu.
- Mock servers implement the same OpenAI-compatible endpoint (stream and non-stream) and derive output from filename k<cat>_f<conf_pct>_d<L> (A=Apparel, C=Accessories, F=Footwear, P=Personal Care, gender Unisex, colour Black, default kA_f90_d100), producing a description of exactly L characters and logprobs for the category tokens whose sum gives exactly conf_pct (e.g. a single token with logprob = ln((conf_pct+0.5)/100)); "poison" → 500 always; "fail2" → 500 for attempts 1–2; delay MOCK_DELAY_MS.

Write clear Thai prose like the example. Keep Mermaid valid. When done, reply with a short list of files and line counts and anything you were unsure about.
```

## ระยะ B · B1–B3 (แผน DAG + ทีม agent สร้างเว็บ)

- B1 วางแผน: `dagplan.py dag/plan` จาก `plan/blocks.json` → `plan/PLAN.md` · `dag.png` · `gantt-plan.png` · B2 รันทีม: `dagplan.py run` → `agent-team/` · B3 รายงานแผนเทียบจริง: `plan/REPORT.md` · `gantt-actual.png`
- พรอมต์ของแต่ละบล็อก (ช่อง `detail` ที่ agent-team ส่งให้ worker พร้อมเกณฑ์เสร็จ):

### B01 · โครงโปรเจกต์ docker-compose, .env.example และ Next.js scaffold

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy) · คำตอบ: [`results/answers/B/B01.md`](results/answers/B/B01.md)
- เกณฑ์เสร็จ: docker-compose.yml มี 5 service ชื่อ web db nginx mock-ai-0 mock-ai-1 (web 127.0.0.1:3430, mount ./logs สำหรับ nginx_access.log) · .env.example มี AI_MODE=mock ENABLE_TEST_API=1 TEST_KEY=hw-test-key BUG_MODE=0 MOCK_DELAY_MS=200 STUDENT_TAG=hw-38b-efupa7 AI_BASE_URL AI_API_KEY · web/ มี package.json Dockerfile next.config tsconfig

```text
อ่าน ref/docs/DESIGN.md หัวข้อข้อกำหนดของเว็บเพื่อการตรวจ และดูโครงจาก ref/code_reference/sitesafe_app/ และ ref/example_web/ · สร้างโครง Next.js 15 + TypeScript (App Router) ใน web/ ที่ build ได้ใน Docker (node:20-alpine, output standalone) · ใส่ .gitignore กัน .env node_modules .next · ห้ามใส่ค่าลับจริง · ตอบสั้นว่าสร้างไฟล์อะไร
```

### B02 · โลโก้ ShopSnap (SVG)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy), yolo3 (claude), yolo4 (claude) · คำตอบ: [`results/answers/B/B02.md`](results/answers/B/B02.md)
- เกณฑ์เสร็จ: SVG เดียว viewBox 0 0 64 64 รูปถุงช้อปปิ้งกับป้ายราคา/กล้อง โทนม่วง-ชมพู ไม่มีข้อความยาว ขนาดไฟล์ < 4 KB และเป็น SVG ที่ถูกต้อง

```text
ตอบเป็นโค้ด SVG ล้วนเพียงก้อนเดียว
```

### B03 · PostgreSQL schema, migration และ seed บัญชีทดสอบ

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo3 (agy) · คำตอบ: [`results/answers/B/B03.md`](results/answers/B/B03.md)
- เกณฑ์เสร็จ: web/db/schema.sql + web/lib/db.ts + web/db/migrate.ts รันตอน start แบบ idempotent: ตาราง users units batches items (status original_status seq attempts urgent submit_date Asia/Bangkok upstream request_id answer raw image_w image_h) overrides dispatcher_state upstream_stats และ seed staff1/staff2/reviewer1/admin1 รหัส Hw-test-pass (bcrypt)

```text
ทำตาม ER diagram ใน ref/docs/DESIGN.md · ดูตัวอย่าง ref/code_reference/sitesafe_app/web/db/ · มี index สำหรับ Outbox (status, urgent, created_at)
```

### B04 · กติกา R1-R4, G1-G12, BUG_MODE=1, RBAC และ unit test

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo3 (agy), ayolo5 (agy), yolo3 (claude), yolo4 (claude) · คำตอบ: [`results/answers/B/B04.md`](results/answers/B/B04.md)
- เกณฑ์เสร็จ: web/lib/rules.ts เป็นที่เดียวของกติกา: evaluateStatus(answer, S) ตาม R1 (conf_pct >=80 OK, 50-79 WARN, <50 ALERT) R2 (L<20 หรือ L>200 อย่างน้อย WARN) R3 (Personal Care อย่างน้อย WARN) R4 (S<50 INVALID) + G7, parseModelOutput(text, logprobs) คืน answer {category gender colour conf_pct=floor(exp(sum logprob ของ token ค่า category)*100) desc_len} หรือ null, ตรวจ G1 G2 G3, G6 Retry-After = max(60, ceil((P+n-200)/8)*60), G8 code point หลัง trim >= 10, G9 ปัดครึ่งขึ้นทศนิยม 1 ด้วยเลขจำนวนเต็ม, G10 < 75.0, BUG_MODE=1 ฝังบั๊ก 3 ข้อตาม ref/docs/BUGS-SECRET.md เท่านั้น · web/lib/auth.ts access.ts report.ts · web/tests/rules.test.ts (vitest) ครอบทุกค่าขอบใน ref/docs/TEST-DATA.md และผ่านทั้งหมด

```text
อ่าน ref/docs/REQUIREMENTS.md ref/docs/TEST-DATA.md ref/docs/BUGS-SECRET.md · ห้ามมีคอมเมนต์หรือชื่อตัวแปรที่บอกใบ้บั๊กในโค้ด (เช่น ไม่เขียนคำว่า bug ข้างเงื่อนไข) · ใช้เลขจำนวนเต็มเทียบค่าขอบร้อยละ
```

### B05 · mock-ai-0/1 และ NGINX โหมดจำลอง

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy) · คำตอบ: [`results/answers/B/B05.md`](results/answers/B/B05.md)
- เกณฑ์เสร็จ: nginx/nginx.conf: upstream least_conn mock-ai-0 mock-ai-1 + proxy_buffering off + proxy_next_upstream error timeout non_idempotent + max_fails=1 fail_timeout=30s + ตรวจ Bearer + log_format hw (ช่องท้าย hw-38b-efupa7) เขียน /var/log/nginx/nginx_access.log + add_header X-Request-Id/X-Upstream + client_max_body_size 32m · mock-ai/server.py + Dockerfile ตอบ GET /health และ POST /v1/chat/completions (stream และไม่ stream, logprobs) ตาม API contract ใน DESIGN.md จากชื่อไฟล์ k<หมวด>_f<conf_pct>_d<L> ค่าตั้งต้น kA_f90_d100 (description ยาว L ตัวอักษรพอดี, logprobs ของ token category รวมแล้วได้ conf_pct พอดี), poison=500 เสมอ, fail2=500 ใน X-Attempt 1-2, หน่วง MOCK_DELAY_MS

```text
อ่าน ref/docs/DESIGN.md (API contract + mock) และ ref/README.md หัวข้อรูปแบบล็อก NGINX · ชื่อไฟล์ส่งมาใน text ของ user message ตาม contract · upstream โหมดจำลองชื่อ mock-ai-0:8000 และ mock-ai-1:8000
```

### B06 · Outbox Dispatcher (G4 4:1, G5 ลองซ้ำ 3 ครั้ง, telemetry)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy), yolo4 (claude) · คำตอบ: [`results/answers/B/B06.md`](results/answers/B/B06.md)
- เกณฑ์เสร็จ: web/dispatcher/index.ts รันเป็น loop ใน container web: หยิบด้วย FOR UPDATE SKIP LOCKED ตาม G4 (ด่วนก่อน ด่วนติดกันไม่เกิน 4 เมื่อมีปกติรอ), ตั้ง data-seq ครั้งแรกเท่านั้น, อ่านขนาดภาพจริง (S = ด้านสั้น) แล้วส่ง POST /v1/chat/completions ผ่าน AI_BASE_URL พร้อม Bearer + X-Attempt ด้วย system prompt จาก ai/train/prompt.md, temperature 0, max_tokens 160, logprobs true, top_logprobs 1, model shopsnap, timeout 60 s, ลองซ้ำรวมไม่เกิน 3 ครั้งแล้ว ERROR, บันทึก X-Request-Id X-Upstream raw (text logprobs completion_tokens) แปลงด้วย parseModelOutput (null = ล้มเหลวตาม G5) แล้วคิดสถานะด้วย rules.ts, อัปเดต upstream_stats (count, last_ok, last_fail) ต่อ upstream โดยแยกค่า X-Upstream ที่มีจุลภาค, หยุด/เปิดได้ด้วย dispatcher_state, งานพร้อมกันได้หลายรายการ (concurrency 8) แต่ลำดับการหยิบยังถูก G4 และชุด 30 รายการเสร็จใน 60 s

```text
อ่าน ref/docs/DESIGN.md หัวข้อ Outbox/Dispatcher · ดู ref/code_reference/receipt_app/
```

### B07 · Next.js API routes (auth, submit, results, override, report, CSV, telemetry, health, test API)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo4 (claude) · คำตอบ: [`results/answers/B/B07.md`](results/answers/B/B07.md)
- เกณฑ์เสร็จ: API ครบตาม DESIGN.md: /api/health {status:ok}, login/logout (cookie session), POST /api/submit (G1 G2 G3 G6 อ่านขนาดภาพจริงเก็บ image_w image_h, ปฏิเสธทั้งชุดไม่บันทึกอะไร, 429 + Retry-After), GET results ตามสิทธิ์ G12, POST override (G8), report + CSV คอลัมน์ date,unit,total,ok,warn,alert,invalid,error,ok_rate, telemetry (เฉพาะ admin1), POST /api/test/reset และ /api/test/dispatcher ต้องมี X-Test-Key และ ENABLE_TEST_API=1, ผู้ไม่มีสิทธิ์ได้ 403

```text
อ่าน ref/docs/DESIGN.md และ ref/docs/REQUIREMENTS.md · reset ต้องล้างรายการ ผล รายงาน คงบัญชี ตั้ง seq กลับ 0 และเปิด dispatcher
```

### B08 · หน้าเว็บทุกเส้นทางพร้อม data-testid และ build-stamp

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo4 (claude) · คำตอบ: [`results/answers/B/B08.md`](results/answers/B/B08.md)
- เกณฑ์เสร็จ: หน้า /login /submit /results (+กล่อง override) /report /telemetry มี data-testid และ data-* ครบตามตารางใน DESIGN.md, /results ไม่แบ่งหน้า (>=300 แถว) ใหม่อยู่บนและรีเฟรชเองทุก 2 s, /report เปิดเป็นวันนี้ Asia/Bangkok มี data-alert red/none (เกณฑ์ 75.0), build-stamp ท้ายทุกหน้าแสดง STUDENT_TAG AI_MODE commit สั้น (GIT_COMMIT env) เวลา UTC และ VAST_INSTANCE_ID เมื่อโหมด gpu, ผู้ไม่มีสิทธิ์ถูกพาไป /login

```text
ใช้ logo.svg จาก web/public/ (ถ้ายังไม่มีให้ใช้ไฟล์ที่ B02 ตอบไว้ใน {{file:B02}}) · UI เรียบ อ่านง่าย ภาษาไทย
```

### B09 · ชุดเทรน YOLO11s: ดาวน์โหลด, split.json, DATA-CARD, train พร้อมล็อกทุก step, baseline epoch 3, เลือก conf_threshold, val_predictions

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo3 (claude) · คำตอบ: [`results/answers/B/B09.md`](results/answers/B/B09.md)
- เกณฑ์เสร็จ: ai/train/ มี download.py (Roboflow construction-site-safety v28 YOLO ด้วย ROBOFLOW_API_KEY ใช้ train 2605 + valid 114 ห้ามแตะ test) make_split.py (split.json {train,val:[{id,sha256}]} + DATA-CARD.md นับภาพ/กรอบต่อคลาส + คัดลอก data.yaml) train.py (yolo11s.pt, seed=SEED, epochs ตั้งได้ >=10, imgsz 640, ห้ามใช้ time=, callback เขียน ~/hw/results/train/train-log.csv ทุก batch tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb และ val-log.csv ทุก epoch tag,ts_utc,epoch,step,val_loss,val_metric(mAP50) ขณะรัน, คัดลอก weights epoch 3 เป็น baseline.pt, จบแล้วคัดลอก best.pt baseline.pt ไป ~/hw/results/train/weights/, เขียน train-config.json model-card.json curves.png) val_eval.py (เลือก conf_threshold ค่าเดียวบน validation ให้ f1_no_hardhat สูงสุด, เขียน val_predictions.jsonl ตาม schema พร้อม truth ของทั้ง baseline และ trained และ val_summary.json ตามสูตรโจทย์ ปัดตามโจทย์) · ทดสอบ train.py --smoke (2 epoch ภาพ 16 ภาพ CPU) ผ่าน

```text
อ่าน ref/README.md (ค่าที่ได้จาก nonce, schema ของไฟล์ผล, ข้อควรระวัง Ultralytics) ref/PROBLEM.md และดู ref/code_reference/lab1/ · ทุกสคริปต์อ่าน NONCE STUDENT_TAG SEED จาก env · ทุกบรรทัดมีช่อง tag · คลาสยึดตามชื่อใน data.yaml
```

### B10 · GPU serving: vLLM 2 replica + LoRA, cluster.sh c1/c2/c3, nginx GPU และ run_eval.py

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy), ayolo5 (agy) · คำตอบ: [`results/answers/B/B10.md`](results/answers/B/B10.md)
- เกณฑ์เสร็จ: ai/serve/cluster.sh {c1|c2|c3|stop|stop-gpu1} เปิด vLLM Qwen/Qwen3-VL-2B-Instruct --enable-lora --lora-modules shopsnap=<adapter> --max-logprobs 20 ด้วย CUDA_VISIBLE_DEVICES 0 พอร์ต 8001 และ 1 พอร์ต 8002 (c1 --max-num-seqs 1 GPU0, c2 --max-num-seqs 256 GPU0, c3 ทั้ง 2 GPU 256 --gpu-memory-utilization 0.90) รอ /health และตรวจ GPU ว่างก่อนเปิด (ฆ่า VLLM::EngineCore ค้าง) · ai/serve/nginx.conf nginx_c1.conf nginx_c2.conf (least_conn proxy_buffering off proxy_next_upstream error timeout non_idempotent max_fails=1 fail_timeout=30s log ไป /root/hw/results/serving/ key จากไฟล์ include ที่ไม่ commit) · ai/eval/run_eval.py ยิงชุดลับตาม ORDER ผ่าน 127.0.0.1:8080 พร้อมกัน 4 คำขอ model baseline หรือ shopsnap ใช้ prompt.md เดียวกัน temperature 0 max_tokens 160 logprobs เขียน predictions.jsonl ตาม schema (raw.text raw.logprobs ของ token ค่า category raw.completion_tokens) อ่าน X-Request-Id X-Upstream จาก header ห้ามสร้างเอง error บันทึก answer null

```text
อ่าน ref/README.md (2 แทร็ก, การวัดคุณภาพบนชุดลับ, schema, รูปแบบล็อก NGINX) และดู ref/code_reference/lab7/ ref/code_reference/receipt_lb/ · ไม่มี GPU ตอนนี้ ทดสอบ run_eval กับ mock-ai ได้
```

### B11 · loadgen, failover, summarize (คำนวณ summary.json ตามนิยาม hw_checker)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy) · คำตอบ: [`results/answers/B/B11.md`](results/answers/B/B11.md)
- เกณฑ์เสร็จ: ai/loadgen/loadgen.py closed-loop think 0 stream true temperature 0 max_tokens 160 stream_options include_usage ขั้น N 1,2,4,8,16,32,64,128,256,512 warm-up 10 s + วัด 60 s หยุดเมื่อไม่ผ่าน SLO (ttft p95<=2000ms, speed p5>=15.0 tok/s, error<1%) 2 ขั้นติดกัน ผู้ใช้ u ครั้ง j ใช้ ORDER[(u+j)%len] เขียน loadgen_raw.jsonl ครบทุกช่อง (tag request_id x_upstream status error config n run user item_id level_start t_start t_first(chunk แรกที่มีข้อความ) t_end completion_tokens stream_broken) error = non-200/timeout 60s/สตรีมขาดก่อน [DONE]/completion_tokens<2 · failover.py N_f=max(1,floor(cap_c3*0.5)) 90 s หยุด 8002 ที่วินาที 30 ด้วย cluster.sh stop-gpu1 เขียน failover_timeline.json · summarize.py คำนวณ summary.json (nearest-rank, นับตาม t_start ใน [start+10,start+70), รอบแรก, ttft_p95_ms speed_p5_tps tokens_per_s, failover 3 ช่วง + stream_broken) · tests/test_summarize.py ผ่าน

```text
อ่าน ref/README.md หัวข้อการวัด Serving และ schema ของ loadgen_raw/summary/failover_timeline · ดู ref/code_reference/lab7/loadgen.py
```

### B12 · Live Training Dashboard และเครื่องมือหลักฐาน (Vast screenshot, timelapse, backcheck, GIF)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy), ayolo3 (agy), yolo3 (claude), yolo4 (claude) · คำตอบ: [`results/answers/B/B12.md`](results/answers/B/B12.md)
- เกณฑ์เสร็จ: dashboard/server.mjs หน้า 1280x720 4 ช่อง (1 ภาพล่าสุด vast.png, 2 nvidia-smi GPU 0/1 ผ่าน ssh ทุก <=5 s, 3 กราฟ train/val loss + val_metric จาก train-log.csv val-log.csv ที่ดึงผ่าน ssh, 4 eval progress นับบรรทัด/error/ต่อ upstream ของ baseline_predictions predictions) มุมจอ นาฬิกา UTC วินาที nonce sha สั้นของ ~/evidence phase · dashboard/vast_shot.mjs (Playwright storageState จาก VAST_STATE นอก repo ฉีด CSS เบลออีเมล ยอดเงิน API key ทุกภาพ) · dashboard/timelapse.mjs (ทุก 20 s JPEG q70 1280px ≤150KB ชื่อ <phase>_0001.jpg แล้ว scp ไป ~/evidence/evidence/live/timelapse/frames/ ทันที) · dashboard/backcheck.mjs (วิดีโอ ≤60 s Billing → Instances ว่าง มีนาฬิกา UTC + nonce เบลอข้อมูลส่วนตัว แปลงเป็น mp4 h264 1280x720 ≤10MB) · dashboard/gif.sh (webm→gif 10fps กว้าง 960 ≤20s ≤3MB) · README.md วิธีใช้

```text
อ่าน ref/README.md หัวข้อระบบหลักฐาน ขั้นที่ 4 6 7 และเพดานขนาดไฟล์ · ค่า SSH host/port/key, NONCE, VAST_STATE อ่านจาก env · ห้าม commit storage state
```

### B13 · รวมระบบ เปิดโหมดจำลองด้วย 3 คำสั่ง และ smoke test V1-V17

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo3 (agy) · คำตอบ: [`results/answers/B/B13.md`](results/answers/B/B13.md)
- เกณฑ์เสร็จ: cp .env.example .env && docker compose up -d --build แล้ว /api/health ตอบ 200 ภายใน 600 s · ทดสอบด้วย curl/สคริปต์: ล็อกอิน 4 บัญชี ค่าขอบ R1-R4 ทุกจุดตาม TEST-DATA (รวมภาพ 49x80 50x80 51x80) ได้สถานะถูก, G1 30/31, G3 5/6, G4 data-seq, G5 fail2/poison attempts=3, G6 200/201 + Retry-After 60, G8 9/10/11, report+CSV, สิทธิ์ G12, upstream 2 แถว และ nginx_access.log มี 2 upstream, docker compose stop mock-ai-1 แล้ว 20 รายการไม่ ERROR, BUG_MODE=1 ทำให้ผิด 3 กติกา · บันทึกผลใน TEST.md · แก้ไฟล์ของบล็อกอื่นได้

```text
ถ้าเจอ docker ใน container ให้รันจริง · แก้ปัญหาจน smoke ผ่านทั้งหมด
```

## ระยะ M และ C · บนเครื่องที่เช่า

- ผู้ทำ: Claude Code (Opus) ในบทสนทนาหลัก ตามคำสั่งพนักงาน “start container ใหม่และเริ่มทำการเช่าเครื่องได้เลย” · ไม่ได้ส่งข้อมูลชุดวัดผลลับให้ AI ภายนอก (รันบนเครื่องเช่าเท่านั้น)
- สคริปต์ที่ใช้จริงอยู่ใน `app/ai/vast/` (`remote_recorder.sh` · `remote_setup.sh` · `remote_train.sh` · `remote_eval.sh`/`remote_load.sh`) และฉากเว็บใน `app/dashboard/gpu_scene.mjs` · `web_feeder.py` · ผลและคำอธิบายอยู่ใน `results/` (`train/` · `quality/` · `serving/SERVING.md` · `deploy/E2E.md`) สรุปที่ [`results/answers/MC/README.md`](results/answers/MC/README.md)

## ระยะ D · D1–D5 (ทดสอบ)

- รันด้วย `dagplan.py` + `agent-team` (แผน `plan/phase-d/`) · ผู้เขียน Test Plan = Claude (`yolo`) · ผู้ตรวจไขว้ = Google agy (`ayolo`) ต่างค่ายตาม D3

### D01 · Test Charter ≥ 4 ใบ

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo3 (claude) · คำตอบ: [`results/answers/D/D01.md`](results/answers/D/D01.md)
- เกณฑ์เสร็จ: hw/test/CHARTERS.md มี Charter ≥ 4 ใบ แต่ละใบมี ภารกิจ (Explore … With … To discover …) · ขอบเขต · เวลา · ความเสี่ยงที่มุ่งหา · ผูกกับ FR/BR

```text
เขียน hw/test/CHARTERS.md ≥ 4 ใบ ครอบคลุม: สิทธิ์ 3 บทบาทและการเข้าถึงหน้า · การส่งงาน/ชุดด่วนและคิว · ค่าขอบของกติกาสถานะ R1–R4 และ G-rules · หน้าผลลัพธ์/override/report/telemetry · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D02 · สำรวจเว็บด้วย playwright-cli ตาม Charter

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy) · คำตอบ: [`results/answers/D/D02.md`](results/answers/D/D02.md)
- เกณฑ์เสร็จ: hw/test/EXPLORATION.md มีหัวข้อของทุก Charter และแต่ละข้อเขียน 'ผลที่คาด' ก่อน 'ผลที่พบ' พร้อมคำสั่ง playwright-cli ที่ใช้จริง และสิ่งผิดปกติที่พบ (ถ้ามี)

```text
ติดตั้งถ้ายังไม่มี: npm install -g @playwright/cli@latest · ใช้ session ของตัวเอง (playwright-cli -s=<charter> open <url>) สำรวจตามทุก Charter ใน hw/test/CHARTERS.md · ห้ามรัน npx playwright test · บันทึกลง hw/test/EXPLORATION.md รูปแบบ ผลที่คาด → ผลที่พบ → สรุป · ลบโฟลเดอร์ .playwright-cli/ เมื่อเสร็จ · สั่ง playwright-cli close-all · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D03 · Test Plan ≥ 30 Test Case + Traceability + Exit Criteria

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo4 (claude) · คำตอบ: [`results/answers/D/D03.md`](results/answers/D/D03.md)
- เกณฑ์เสร็จ: hw/test/TEST-PLAN.md มี Test Case รหัส TC-xx ≥ 30 ข้อ (แต่ละข้อ: ขั้นตอน · ข้อมูล · ผลที่คาด · FR/BR ที่ผูก) · มีทุก Test Case ขั้นต่ำของหัวข้อ 9 ในโจทย์ (ระบุว่า TC ไหนตรงข้อไหน) · ตาราง Traceability ที่ทุก FR และทุก BR (G1–G12, R1–R4) มี TC ≥ 1 · Exit Criteria เป็นตัวเลข ≥ 2 ข้อ (เช่น ผ่าน ≥ 95% และ Must ผ่าน 100%)

```text
อ่าน CHARTERS.md, EXPLORATION.md และเอกสาร hw/docs แล้วเขียน hw/test/TEST-PLAN.md · Test Case ต้องรันอัตโนมัติด้วย Playwright ได้จริงกับเว็บโหมดจำลอง (ใช้ data-testid ที่มีจริง) · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D04 · ตรวจไขว้ Test Plan โดย CLI อีกค่าย

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo5 (agy) · คำตอบ: [`results/answers/D/D04.md`](results/answers/D/D04.md)
- เกณฑ์เสร็จ: hw/test/PLAN-REVIEW.md ระบุผู้ตรวจ (บัญชี ayolo · CLI agy · ค่าย Google) และผู้เขียน Test Plan (Claude) · ตารางข้อค้นพบ แต่ละข้อมี รหัส · ความรุนแรง (สูง/กลาง/ต่ำ) · TC/ส่วนที่เกี่ยว · ข้อเสนอแก้ · คอลัมน์ 'ผลการแก้' เว้นว่างไว้ให้ผู้เขียนเติม

```text
ตรวจ hw/test/TEST-PLAN.md เทียบกับโจทย์หัวข้อ 9, REQUIREMENTS.md (FR/BR ครบไหม · ค่าขอบตรงไหม) และ Exit Criteria · ห้ามแก้ TEST-PLAN.md เอง · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D05 · แก้ Test Plan ตามข้อรุนแรงสูง

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo3 (claude) · คำตอบ: [`results/answers/D/D05.md`](results/answers/D/D05.md)
- เกณฑ์เสร็จ: ทุกข้อความรุนแรงสูงใน PLAN-REVIEW.md มีผลการแก้ (แก้แล้วที่ TC ไหน หรือเหตุผลที่ไม่แก้) และ TEST-PLAN.md ถูกแก้ตามนั้น · ข้อกลาง/ต่ำแก้ตามเหมาะสม

```text
แก้ hw/test/TEST-PLAN.md ตาม hw/test/PLAN-REVIEW.md แล้วเติมคอลัมน์ผลการแก้ใน PLAN-REVIEW.md · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D06 · Playwright spec ครึ่งแรกของ Test Case

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy) · คำตอบ: [`results/answers/D/D06.md`](results/answers/D/D06.md)
- เกณฑ์เสร็จ: hw/test/e2e/ มี package.json · playwright.config.ts (baseURL จาก env BASE_URL ค่าเริ่มต้น http://127.0.0.1:3431 · video: 'on' · workers 1 · outputDir test-results) และไฟล์ spec ของ TC ครึ่งแรกตามลำดับรหัส ชื่อ test ขึ้นต้นด้วยรหัส TC-xx · รันแล้วอย่างน้อยไม่ error จาก syntax

```text
เขียน spec ของ TC ครึ่งแรก (เช่น TC-01 ถึงกลาง) ใน hw/test/e2e/ ตาม TEST-PLAN.md · reset ข้อมูลก่อนแต่ละ test ด้วย /api/test/reset · ใช้ data-testid · หนึ่ง test ต่อหนึ่ง TC และใส่รหัส TC ในชื่อ test · ติดตั้ง npm i -D @playwright/test แล้ว npx playwright install chromium · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D07 · Playwright spec ครึ่งหลังของ Test Case

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo5 (agy) · คำตอบ: [`results/answers/D/D07.md`](results/answers/D/D07.md)
- เกณฑ์เสร็จ: hw/test/e2e/ มีไฟล์ spec ของ TC ครึ่งหลังทั้งหมด ชื่อ test ขึ้นต้นด้วยรหัส TC-xx · ไม่ชนกับไฟล์ของครึ่งแรก (ตั้งชื่อไฟล์ tc-part2-*.spec.ts)

```text
เขียน spec ของ TC ครึ่งหลังใน hw/test/e2e/ (ไฟล์ชื่อ tc-part2-*.spec.ts · ถ้ายังไม่มี playwright.config.ts ให้รอใช้ของครึ่งแรก อย่าสร้างซ้ำ) · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D08 · รันทุก Test Case · GIF รายข้อ · TEST-REPORT

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo4 (claude) · คำตอบ: [`results/answers/D/D08.md`](results/answers/D/D08.md)
- เกณฑ์เสร็จ: รัน npx playwright test ครบทุก TC กับเว็บโหมดจำลอง (BUG_MODE=0) · hw/evidence/gif/TC-xx.gif ครบทุก TC (สร้างจากวิดีโอของ test ด้วย bash hw/app/dashboard/gif.sh <video.webm> <out.gif> 0 20 → 10 fps กว้าง 960 ≤ 3 MB ≤ 20 s) · hw/test/TEST-REPORT.md มีตารางผลรายข้อของทุก TC (ผ่าน/ไม่ผ่าน · GIF) และทุกข้อที่ไม่ผ่านจัดเป็น เว็บผิด/แผนผิด/สคริปต์ผิด พร้อมเหตุผล · สรุปเทียบ Exit Criteria เป็นตัวเลข · บันทึกผลดิบ JSON (reporter json) ไว้ที่ hw/test/evidence/run/results.json

```text
แก้ spec ที่ผิดเพราะสคริปต์ได้ (บันทึกว่าแก้อะไร) แต่ห้ามแก้เว็บ · ffmpeg ใช้ได้ถ้ามี ถ้าไม่มีให้ติดตั้ง (apt-get install -y ffmpeg) · ห้าม commit โฟลเดอร์ test-results/ node_modules/ · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D09 · Bug hunt กับ BUG_MODE=1

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy) · คำตอบ: [`results/answers/D/D09.md`](results/answers/D/D09.md)
- เกณฑ์เสร็จ: รันชุดทดสอบเดิมทั้งหมดกับเว็บที่เปิด BUG_MODE=1 · เก็บผลดิบใน hw/test/evidence/bughunt/ (results.json และ log) · hw/test/BUG-HUNT.md ระบุว่าจับได้กี่ข้อจาก 3 พร้อมรหัส TC ที่ fail เพิ่มขึ้นเมื่อเทียบกับ BUG_MODE=0 และอธิบายบั๊กที่สงสัยจากอาการ · ข้อที่คิดว่ายังจับไม่ได้ให้เสนอ TC ที่ควรเพิ่ม · เสร็จแล้วคืนเว็บเป็น BUG_MODE=0

```text
สลับเว็บ: cd hw/app && BUG_MODE=1 docker compose up -d web (รอ /api/health 200) แล้วรัน npx playwright test ใน hw/test/e2e ด้วย reporter json → hw/test/evidence/bughunt/results.json · เทียบกับ hw/test/evidence/run/results.json · จากนั้น BUG_MODE=0 docker compose up -d web · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3431 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/shopsnap-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/shopsnap-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/shopsnap-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

## ระยะ E · ปิดงาน

- Claude Code (Opus) ในบทสนทนาหลัก: ลบเครื่อง · อัด `vast_backcheck.mp4` · export `vast_billing.csv` · เขียน `results/cost.md` · ตรวจรายการก่อนส่ง · เขียน `DELIVERY.md` · ออก Release `hw-final`
