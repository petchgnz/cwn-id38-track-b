# REPORT · shopsnap

**run:** `shopsnap-20261221-144817` · `/workspace/.agent-team/shopsnap-20261221-144817` · โจทย์: สร้างระบบ ShopSnap (โจทย์ 4 แทร็ก B · ป้ายเครื่อง hw-38b-efupa7 · NONCE efupa7ainn6r · SEED 2822728898) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher พอร์ต 3430 โหมดจำลอง (NGINX least_conn + mock-ai-0/1 แบบ OpenAI-compatible) และโหมด GPU, ชุด AI เทรน LoRA Qwen/Qwen3-VL-2B-Instruct (DDP 2 GPU, baseline = โมเดลฐานไม่มี adapter), GPU Serving vLLM 1 replica ต่อ GPU ที่ 8001/8002 หลัง NGINX 8080 (c1/c2/c3, proxy_buffering off), สคริปต์วัดชุดลับ loadgen(stream) failover summarize และ Live Training Dashboard + เครื่องมือหลักฐาน · สเปกอยู่ใน /workspace/plans/shopsnap/ref/ (README.md = โจทย์กลาง, PROBLEM.md = โจทย์ข้อ 4, docs/ = REQUIREMENTS/DESIGN/TEST-DATA/BUGS-SECRET) ต้องทำตาม docs/DESIGN.md ตรงตัว

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | ✨ ayolo | ayolo2(ทำ) | ayolo2(ทำ) | 2.50 | 2.75 | 59,568 | 1 | ok | ✅ docker-compose.yml |
| B02 | 🏆 best_of | yolo3(ตอบ), yolo4(ตอบ), ayolo3(ตัดสิน) | yolo4(ตอบ), yolo3(ตอบ), ayolo2(ตัดสิน) | 3.23 | 0.38 | 50,336 | 3 | ok | ✅ web/public/logo.svg |
| **B03** | ✨ ayolo | ayolo2(ทำ) | ayolo3(ทำ) | 6.25 | 2.80 | 77,916 | 1 | ok | ✅ web/db/schema.sql |
| B04 | 🔍 review | yolo4(ทำ), ayolo3(ตรวจ) | yolo4(ทำ), ayolo3(ตรวจ), yolo3(ทำ), ayolo2(ตรวจ), ayolo5(ตรวจ) | 9.36 | 1.92 | 508,061 | 6 | ok | ✅ web/lib/rules.ts |
| B05 | ✨ ayolo | ayolo3(ทำ) | ayolo2(ทำ) | 2.50 | 2.30 | 79,450 | 1 | ok | ✅ nginx/nginx.conf |
| B06 | 🔍 review | yolo4(ทำ), ayolo3(ตรวจ) | yolo4(ทำ), ayolo2(ตรวจ) | 18.71 | 11.20 | 274,653 | 2 | ok | ✅ web/dispatcher/index.ts |
| **B07** | 🧠 yolo | yolo3(ทำ) | yolo4(ทำ) | 12.70 | 2.10 | 69,294 | 1 | ok | ✅ web/app/api/submit/route.ts |
| **B08** | 🧠 yolo | yolo4(ทำ) | yolo4(ทำ) | 12.70 | 3.12 | 74,715 | 1 | ok | ✅ web/app/results/page.tsx |
| B09 | 🧠 yolo | yolo3(ทำ) | yolo3(ทำ) | 12.70 | 23.72 | 170,174 | 1 | ok | ✅ ai/train/train.py |
| B10 | 🔍 review | ayolo2(ทำ), yolo3(ตรวจ) | ayolo3(ทำ), ayolo5(ทำ), ayolo1(ทำ), ayolo4(ทำ), ayolo5(ตรวจ) | 10.81 | 5.60 | 838,926 | 5 | ok | ✅ ai/serve/cluster.sh |
| B11 | 🧠 yolo | yolo3(ทำ) | ayolo2(ทำ) | 6.35 | 6.72 | 239,558 | 1 | ok | ✅ ai/loadgen/loadgen.py |
| B12 | 🔍 review | yolo4(ทำ), ayolo2(ตรวจ) | yolo3(ทำ), ayolo2(ตรวจ), yolo4(ทำ), ayolo3(ตรวจ) | 9.36 | 16.70 | 427,979 | 4 | ok | ✅ dashboard/server.mjs |
| **B13** | 🧠 yolo | yolo3(ทำ) | ayolo3(ทำ) | 6.35 | 11.62 | 265,658 | 1 | ok | ✅ TEST.md |

- tokens รวมของบล็อก **3,136,288** = ผลรวมจาก ledger ของ run (28 การเรียก) **3,136,288** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 22 ครั้ง · 144,101 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 44.3 นาที · จริง 363.7 นาที
- บล็อกเสร็จ 13/13

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B02: แผน yolo3(ตอบ), yolo4(ตอบ), ayolo3(ตัดสิน) → จริง yolo4(ตอบ), yolo3(ตอบ), ayolo2(ตัดสิน)
- B03: แผน ayolo2(ทำ) → จริง ayolo3(ทำ)
- B04: แผน yolo4(ทำ), ayolo3(ตรวจ) → จริง yolo4(ทำ), ayolo3(ตรวจ), yolo3(ทำ), ayolo2(ตรวจ), ayolo5(ตรวจ)
- B05: แผน ayolo3(ทำ) → จริง ayolo2(ทำ)
- B06: แผน yolo4(ทำ), ayolo3(ตรวจ) → จริง yolo4(ทำ), ayolo2(ตรวจ)
- B07: แผน yolo3(ทำ) → จริง yolo4(ทำ)
- B10: แผน ayolo2(ทำ), yolo3(ตรวจ) → จริง ayolo3(ทำ), ayolo5(ทำ), ayolo1(ทำ), ayolo4(ทำ), ayolo5(ตรวจ)
- B11: แผน yolo3(ทำ) → จริง ayolo2(ทำ)
- B12: แผน yolo4(ทำ), ayolo2(ตรวจ) → จริง yolo3(ทำ), ayolo2(ตรวจ), yolo4(ทำ), ayolo3(ตรวจ)
- B13: แผน yolo3(ทำ) → จริง ayolo3(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"ayolo": 0.2665, "best_of": 0.055, "review": 0.3946, "yolo": 0.4727}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น
