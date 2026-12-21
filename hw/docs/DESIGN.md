# System Design Document · โจทย์ 4 · ShopSnap (แทร็ก B)

> **ป้ายเครื่อง / `STUDENT_TAG`:** `hw-38b-efupa7` · **nonce:** `efupa7ainn6r` · **SEED:** `2822728898`
> **โมเดล:** `Qwen/Qwen3-VL-2B-Instruct` + LoRA (ชื่อใน vLLM: `shopsnap`) · Baseline = โมเดลตั้งต้นไม่มี adapter
> **อ้างอิง:** [REQUIREMENTS.md](REQUIREMENTS.md) · [USER-STORIES.md](USER-STORIES.md) · [TEST-DATA.md](TEST-DATA.md)

---

## 1. แผนภาพสถาปัตยกรรมและการออกแบบ (Mermaid 4 ภาพ)

### 1.1 Architecture Diagram (ระบบ 2 ฝั่ง: เครื่องเรา ↔ เครื่องที่เช่า 1 โหนด × 2 GPU)

ระบบไม่มีโบรกเกอร์ข้อความ · PostgreSQL เป็น Outbox · Dispatcher เป็นฝ่ายเรียก NGINX เสมอ (เครื่องที่เช่าเรียกกลับมาไม่ได้) · กติกาสถานะคิดที่เว็บ

```mermaid
flowchart LR
    subgraph LOCAL["เครื่องเรา (docker compose)"]
        B["เบราว์เซอร์<br/>staff1 · staff2 · reviewer1 · admin1"]
        W["web: Next.js :3430<br/>RBAC · ตรวจ G1-G3, G6<br/>lib/rules.ts (R1-R4, G7)<br/>/results · /report · /telemetry"]
        DB[("db: PostgreSQL<br/>users · batches · items (Outbox)<br/>overrides · dispatcher_state · upstream_stats")]
        D["Dispatcher (worker ในเว็บ)<br/>G4 4:1 · G5 retry x3 · timeout 60 s"]
        subgraph MOCK["โหมดจำลอง AI_MODE=mock"]
            MN["nginx :8080<br/>least_conn + failover"]
            M0["mock-ai-0"]
            M1["mock-ai-1"]
        end
    end
    subgraph VAST["เครื่องที่เช่า Vast.ai · label hw-38b-efupa7 · AI_MODE=gpu"]
        N["NGINX :8080<br/>ตรวจ API key · least_conn<br/>proxy_buffering off<br/>X-Upstream · X-Request-Id"]
        G0["vLLM replica GPU 0<br/>127.0.0.1:8001<br/>CUDA_VISIBLE_DEVICES=0"]
        G1["vLLM replica GPU 1<br/>127.0.0.1:8002<br/>CUDA_VISIBLE_DEVICES=1"]
    end
    B -->|"HTTP"| W
    W -->|"SQL: insert QUEUED"| DB
    D -->|"FOR UPDATE SKIP LOCKED"| DB
    D -->|"POST /v1/chat/completions<br/>Bearer AI_API_KEY · X-Attempt"| N
    D -.->|"mock"| MN
    MN --> M0
    MN --> M1
    N --> G0
    N --> G1
```

| ส่วน | อยู่ที่ | หน้าที่ |
|---|---|---|
| `web` | เครื่องเรา พอร์ต 3430 | หน้าจอทั้งหมด · ตรวจสิทธิ์ · ตรวจชุด G1–G3 · G6 · อ่าน S จากไฟล์จริง · แปลงผลเป็นสถานะ (`lib/rules.ts`) · รายงาน · `/telemetry` · API ทดสอบ |
| Dispatcher | process เดียวกับ `web` (worker loop) | หยิบงานตาม G4 · เรียก NGINX · ลองซ้ำตาม G5 · บันทึกผล |
| `db` | เครื่องเรา | PostgreSQL 16 · Outbox |
| `nginx` (mock) / NGINX (GPU) | เครื่องเรา / เครื่องที่เช่า พอร์ต 8080 | ตรวจ API key · `least_conn` · `proxy_next_upstream error timeout non_idempotent` · `max_fails=1 fail_timeout=30s` · ล็อกรูปแบบ `hw` |
| `mock-ai-0` · `mock-ai-1` | เครื่องเรา | OpenAI-compatible endpoint ที่ตอบจากชื่อไฟล์ |
| vLLM × 2 | GPU 0 `127.0.0.1:8001` · GPU 1 `127.0.0.1:8002` | 1 replica ต่อ GPU · `--enable-lora --lora-modules shopsnap=<adapter>` · `--max-num-seqs 256` · `--gpu-memory-utilization 0.90` |

### 1.2 Entity-Relationship Diagram (PostgreSQL Schema)

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "has"
    USERS ||--o{ BATCHES : "submits"
    USERS ||--o{ OVERRIDES : "makes"
    BATCHES ||--|{ ITEMS : "contains"
    ITEMS ||--o{ OVERRIDES : "has_history"
    ITEMS ||--o{ ATTEMPTS : "has"

    USERS {
        uuid id PK
        text username UK
        text password_hash
        text role "staff | reviewer | admin"
        text unit "U1 | U2 | null"
    }
    SESSIONS {
        text token PK
        uuid user_id FK
        timestamptz expires_at
    }
    BATCHES {
        uuid id PK
        uuid submitted_by FK
        text unit "U1 | U2"
        boolean urgent
        int item_count "1-30"
        timestamptz created_at
    }
    ITEMS {
        bigserial id PK
        uuid batch_id FK
        text unit "U1 | U2"
        boolean urgent
        text filename "data-item"
        text file_path
        int bytes
        int width_px
        int height_px
        int short_side_px "S"
        text status "QUEUED | PROCESSING | OK | WARN | ALERT | INVALID | ERROR"
        text original_status "สถานะจากระบบก่อนแก้"
        int seq "data-seq ตั้งตอนหยิบครั้งแรก"
        int attempts "0-3"
        text upstream "X-Upstream"
        text request_id "X-Request-Id"
        jsonb raw "text + logprobs + completion_tokens"
        jsonb answer "category gender colour conf_pct desc_len"
        text error
        timestamptz created_at
        timestamptz next_attempt_at
        timestamptz finished_at
        date report_date "วันที่ส่งตาม Asia/Bangkok"
    }
    ATTEMPTS {
        bigserial id PK
        bigint item_id FK
        int attempt_no "1-3"
        int http_status "0 = timeout"
        text upstream
        text request_id
        int duration_ms
        text error
        timestamptz at
    }
    OVERRIDES {
        bigserial id PK
        bigint item_id FK
        text old_status
        text new_status
        text reason "trim >= 10 code points"
        uuid by_user FK
        timestamptz at
    }
    DISPATCHER_STATE {
        int id PK "แถวเดียว = 1"
        boolean paused
        int seq_counter
        int urgent_streak "0-4"
    }
    UPSTREAM_STATS {
        text upstream PK "127.0.0.1:8001 ..."
        int count "คำตอบตั้งแต่ reset"
        boolean last_ok
        timestamptz last_response_at
    }
```

ดัชนีหลัก: `items (status, urgent, created_at, id)` สำหรับการหยิบงาน · `items (unit, report_date)` สำหรับรายงาน

### 1.3 Sequence Diagram (ชุดรูป 1 ชุด ตั้งแต่ส่งจนดูผล)

```mermaid
sequenceDiagram
    actor S as ร้านค้า (staff1)
    participant W as web :3430
    participant DB as PostgreSQL (Outbox)
    participant D as Dispatcher
    participant N as NGINX :8080
    participant V as vLLM GPU0 / GPU1
    actor R as ผู้ตรวจทาน (reviewer1)

    S->>W: POST /api/batches (ไฟล์ 1-30 รูป, urgent)
    W->>W: ตรวจ G1 จำนวน, G2 magic bytes + ขนาด, G3 ด่วน <= 5, อ่าน S
    W->>DB: BEGIN, advisory lock, นับ P (ปกติ QUEUED + PROCESSING)
    alt ผิด G1-G3
        W-->>S: 422 + submit-error (ไม่บันทึก)
    else ชุดปกติและ P + n > 200
        W-->>S: 429 + Retry-After (ไม่บันทึก)
    else ผ่าน
        W->>DB: INSERT items สถานะ QUEUED, COMMIT
        W-->>S: 201 รับแล้ว
    end
    loop จนคิวว่าง
        D->>DB: เลือกรายการถัดไปตาม G4 (FOR UPDATE SKIP LOCKED) ตั้ง PROCESSING, seq, attempts+1
        D->>N: POST /v1/chat/completions (Bearer key, X-Attempt)
        N->>V: least_conn
        V-->>N: choices[0].message.content + logprobs
        N-->>D: 200 + X-Upstream + X-Request-Id
        alt 200 และ JSON แปลงได้
            D->>W: parseAnswer() แล้ว rules.ts (R1-R4, G7)
            D->>DB: บันทึก raw, answer, status, original_status
        else ไม่ใช่ 200 / เกิน 60 s / JSON เสีย
            D->>DB: attempts < 3 กลับเป็น QUEUED, ครบ 3 เป็น ERROR
        end
    end
    S->>W: GET /results (เฉพาะ U1)
    R->>W: แก้สถานะ + เหตุผล >= 10 ตัวอักษร
    W->>DB: INSERT overrides, UPDATE items.status
    R->>W: GET /report และดาวน์โหลด CSV
```

### 1.4 State Diagram (วงจรสถานะของ 1 รายการ)

```mermaid
stateDiagram-v2
    [*] --> QUEUED: ชุดผ่าน G1-G3 และ G6
    QUEUED --> PROCESSING: Dispatcher หยิบตาม G4
    PROCESSING --> QUEUED: ล้มเหลว และ attempts ยังไม่ครบ 3
    PROCESSING --> ERROR: ล้มเหลวครั้งที่ 3
    PROCESSING --> INVALID: S ต่ำกว่า 50 px
    PROCESSING --> ALERT: conf_pct ต่ำกว่า 50
    PROCESSING --> WARN: conf 50-79 หรือ L นอก 20-200 หรือ Personal Care
    PROCESSING --> OK: ไม่เข้าเงื่อนไขใด
    OK --> WARN: reviewer แก้ผล
    WARN --> OK: reviewer แก้ผล
    WARN --> ALERT: reviewer แก้ผล
    ALERT --> WARN: reviewer แก้ผล
    ALERT --> OK: reviewer แก้ผล
    OK --> ALERT: reviewer แก้ผล
    INVALID --> [*]
    ERROR --> [*]: ร้านค้าส่งไฟล์ใหม่เป็นรายการใหม่
    OK --> [*]
    WARN --> [*]
    ALERT --> [*]
```

> ผู้ตรวจทานแก้ได้ระหว่างสถานะสุดท้ายใดก็ได้ (`OK` · `WARN` · `ALERT` · `INVALID` · `ERROR`) ภาพแสดงเฉพาะเส้นที่พบบ่อย · `original_status` เก็บสถานะที่ระบบคิดครั้งแรก ไม่เปลี่ยนเมื่อแก้ซ้ำ

---

## 2. API Contract ระหว่าง Dispatcher ↔ NGINX

### 2.1 Endpoints ที่ NGINX เปิดบนพอร์ต `8080`

| Method | Path | ใช้โดย | หมายเหตุ |
|---|---|---|---|
| `POST` | `/v1/chat/completions` | Dispatcher · สคริปต์ eval · `loadgen` | ส่งต่อไป upstream ด้วย `least_conn` |
| `GET` | `/v1/models` | ตรวจว่า `shopsnap` และโมเดลตั้งต้นพร้อม | ต้องมี API key |
| `GET` | `/health` | ตรวจ NGINX | ไม่ต้องมี key ไม่ส่งต่อ upstream |

NGINX ตรวจ `Authorization: Bearer <AI_API_KEY>` ทุกคำขอ (ค่าอยู่ในไฟล์ `include` ที่ไม่ commit) · ผิดหรือไม่มี → `401` โดยไม่ส่งต่อ · ทุกคำตอบมี header `X-Request-Id` (32 hex) และ `X-Upstream`

### 2.2 Request Contract (`POST /v1/chat/completions`)

Headers

| Header | ค่า |
|---|---|
| `Authorization` | `Bearer <AI_API_KEY>` (จาก `.env`) |
| `Content-Type` | `application/json` |
| `X-Attempt` | `1` · `2` · `3` (ครั้งที่ของรายการนี้ ตาม G5) |

Body (Dispatcher · eval ใช้ `stream: false`)

```json
{
  "model": "shopsnap",
  "messages": [
    {"role": "system", "content": "<system prompt จาก results/train/prompt.md ที่มีรายการค่าจาก labels.json>"},
    {"role": "user", "content": [
      {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,<ภาพที่ขยายเป็น image_size>"}},
      {"type": "text", "text": "Return one JSON object with keys category, gender, colour, description."}
    ]}
  ],
  "temperature": 0,
  "max_tokens": 160,
  "logprobs": true,
  "top_logprobs": 1,
  "stream": false
}
```

- `model` = `"shopsnap"` (LoRA ที่เทรน) หรือ `"Qwen/Qwen3-VL-2B-Instruct"` (Baseline) · ใช้ system prompt · `image_size` · `temperature` · `max_tokens` ชุดเดียวกันทั้งสองแบบ
- ภาพถูกขยายเป็น `image_size` (จาก `train-config.json`) ก่อนเข้ารหัส base64 · ค่า S คิดจากไฟล์ต้นฉบับก่อนขยาย
- `loadgen` ใช้ body เดียวกันแต่ `"stream": true` และ `"stream_options": {"include_usage": true}` เพื่อวัด `ttft_ms` (chunk แรกที่มี `content` ไม่ว่าง) และ `completion_tokens`

### 2.3 Response Contract

`200 OK` (non-stream)

```json
{
  "id": "chatcmpl-...",
  "model": "shopsnap",
  "choices": [{
    "index": 0,
    "message": {"role": "assistant", "content": "{\"category\": \"Apparel\", \"gender\": \"Men\", \"colour\": \"Navy Blue\", \"description\": \"Men navy blue cotton round neck t-shirt.\"}"},
    "logprobs": {"content": [
      {"token": "{\"", "logprob": -0.0001, "top_logprobs": [ ... ]},
      {"token": "App", "logprob": -0.0102, "top_logprobs": [ ... ]},
      {"token": "arel", "logprob": -0.0003, "top_logprobs": [ ... ]}
    ]},
    "finish_reason": "stop"
  }],
  "usage": {"prompt_tokens": 412, "completion_tokens": 38, "total_tokens": 450}
}
```

| สถานการณ์ | HTTP | การจัดการของ Dispatcher |
|---|---|---|
| สำเร็จ และ `content` แปลงเป็น JSON ที่มีครบ 4 ช่องได้ | 200 | บันทึกผล คิดสถานะ |
| สำเร็จ แต่ JSON แปลงไม่ได้ / ขาดช่อง | 200 | `answer = null` · นับเป็นความล้มเหลวของครั้งนั้น (G5) |
| API key ผิด | 401 | ล้มเหลว (ลองซ้ำตาม G5) |
| upstream ล่ม / ทั้งสองตัวล่ม | 502 · 503 · 504 | ล้มเหลว |
| mock `poison` · `fail2` | 500 | ล้มเหลว |
| ไม่ตอบภายใน 60 วินาที | — (`status` = 0) | ยกเลิกคำขอ (AbortController) · ล้มเหลว |

### 2.4 การแปลงคำตอบเป็น `answer` (เว็บ · `lib/parse.ts`)

1. `text = choices[0].message.content` → ตัด code fence ถ้ามี → `JSON.parse` · ต้องได้ object ที่มี `category` · `gender` · `colour` · `description` เป็น string
2. หาตำแหน่งตัวอักษรของ **ค่า** `category` ใน `text` (ภายในเครื่องหมายคำพูดหลัง `"category":`) แล้วเลือก token ใน `logprobs.content` ที่ช่วงตัวอักษรซ้อนกับค่านั้น (ไม่รวมเครื่องหมายคำพูด)
3. `conf_pct = floor(exp(Σ logprob ของ token เหล่านั้น) × 100)` จำกัดในช่วง 0–100 · `raw.logprobs` เก็บเฉพาะ token เหล่านั้นตามลำดับ `[{token, logprob}]`
4. `answer = {category: trim, gender: trim, colour: trim, conf_pct, desc_len: จำนวน code point ของ description หลัง trim}` (`[...s.trim()].length`)
5. แปลงไม่ได้ข้อใด → `answer = null` → ล้มเหลวตาม G5 (ครบ 3 ครั้ง → `ERROR`)
6. `S` = min(width, height) อ่านจาก header ของไฟล์ที่อัปโหลดจริง (`image-size`) ทั้งโหมด mock และ gpu
7. `status = classify(answer, S)` ใน `lib/rules.ts` — โค้ดชุดเดียวกันทั้งสองโหมด:

```ts
// lib/rules.ts  (BUG_MODE=0)
export function classify(a: Answer, S: number): Status {
  const hits: Status[] = ["OK"];
  if (S < 50) hits.push("INVALID");                          // R4
  if (a.conf_pct < 50) hits.push("ALERT");                   // R1
  else if (a.conf_pct < 80) hits.push("WARN");               // R1 (50-79)
  if (a.desc_len < 20 || a.desc_len > 200) hits.push("WARN"); // R2
  if (a.category === "Personal Care") hits.push("WARN");     // R3
  return maxBySeverity(hits);                                // G7: INVALID > ALERT > WARN > OK
}
```

### 2.5 รูปแบบล็อก NGINX (ทั้งโหมด GPU และโหมดจำลอง)

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-38b-efupa7';
access_log /root/hw/results/serving/nginx_access.log hw;   # โหมดจำลอง: hw/app/logs/nginx_access.log
error_log  /root/hw/results/serving/nginx_error.log warn;
add_header X-Request-Id $request_id always;
add_header X-Upstream   $upstream_addr always;
client_max_body_size 32m;

upstream vlm {
    least_conn;
    server 127.0.0.1:8001 max_fails=1 fail_timeout=30s;   # GPU 0
    server 127.0.0.1:8002 max_fails=1 fail_timeout=30s;   # GPU 1
}
# location /v1/: proxy_pass http://vlm; proxy_buffering off; proxy_read_timeout 70s;
#                proxy_next_upstream error timeout non_idempotent;
#                proxy_set_header X-Request-Id $request_id;
```

Dispatcher เก็บ `X-Request-Id` และ `X-Upstream` ตามที่ได้รับลง `items.request_id` · `items.upstream` (ไม่สร้างเอง)

### 2.6 ตัวประมวลผลจำลอง (`mock-ai-0` · `mock-ai-1`)

- เปิด endpoint เดียวกัน `POST /v1/chat/completions` (รองรับ `stream: false` และ `stream: true` + `include_usage`) · ตรวจ key แบบเดียวกัน
- ได้ชื่อไฟล์จากข้อความใน message (Dispatcher แนบ `"filename: <ชื่อไฟล์>"` ในส่วน text เฉพาะเมื่อ `AI_MODE=mock`)
- รูปแบบ `^k([ACFP])_f(\d{1,3})_d(\d{1,4})` (ต่อท้ายได้ เช่น `_a`) · `A` = Apparel · `C` = Accessories · `F` = Footwear · `P` = Personal Care · `gender` = `Unisex` · `colour` = `Black` · ไม่ตรงรูปแบบ = `kA_f90_d100`
- `description` = ข้อความยาว **L ตัวอักษรพอดี** (เช่น `"A" + "a"×(L−1)`, L = 0 → `""`)
- `logprobs.content` ของค่า `category` เป็น token เดียว (ข้อความหมวดทั้งคำ) ที่ `logprob = ln((conf_pct + 0.5) / 100)` เพื่อให้ ⌊exp(logprob) × 100⌋ = `conf_pct` พอดี · กรณี `conf_pct = 100` ใช้ `logprob = 0.0`
- ชื่อไฟล์มี `poison` → HTTP 500 ทุกครั้ง · มี `fail2` → HTTP 500 เมื่อ `X-Attempt` = 1 หรือ 2 แล้วตอบปกติครั้งที่ 3
- หน่วงเวลา `MOCK_DELAY_MS` (ค่าเริ่มต้น 200) ต่อคำขอ

---

## 3. การออกแบบ Outbox และ Dispatcher สำหรับ G3 · G4 · G5 · G6

### 3.1 การรับชุดงานแบบ Atomic (G1 · G2 · G3 · G6) — `POST /api/batches`

1. ตรวจสิทธิ์: ต้องเป็น `staff` (มี `unit`) มิฉะนั้น 403
2. **G1:** n = จำนวนไฟล์ · n < 1 หรือ n > 30 → 422
3. **G2:** ทุกไฟล์ต้องมี magic bytes JPG (`FF D8 FF`) หรือ PNG (`89 50 4E 47 0D 0A 1A 0A`) และ `bytes ≤ 5,242,880` · ผิดไฟล์ใด → 422 ทั้งชุด · อ่าน width/height → S
4. **G3:** `urgent = true` และ n > 5 → 422 ทั้งชุด (ชุดด่วน 1–5 รับ)
5. **G6:** (เฉพาะชุดปกติ) ใน `BEGIN` เดียวกัน เรียก `pg_advisory_xact_lock(6)` เพื่อกันชุดที่ส่งพร้อมกันนับ P ซ้อนกัน แล้ว
   `P = SELECT count(*) FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`
   - `P + n ≤ 200` → รับ
   - `P + n > 200` → `ROLLBACK` · ตอบ **HTTP 429** + header `Retry-After = max(60, ceil((P + n − 200) / 8) × 60)` (เช่น 201 → 60 · 208 → 60 · 209 → 120 · 216 → 120 · 217 → 180)
   - ชุดด่วนข้ามขั้นนี้ (ไม่นับและไม่ถูกปฏิเสธด้วย G6)
6. `INSERT` batch + items (`status='QUEUED'`, `attempts=0`, `seq=NULL`) แล้ว `COMMIT` → 201 · ทุกการปฏิเสธไม่บันทึกแถวใด และหน้า `/submit` แสดง `submit-error`

### 3.2 การหยิบงานจาก Outbox ตามลำดับ 4 : 1 (G4)

`dispatcher_state` (แถวเดียว) เก็บ `paused` · `seq_counter` · `urgent_streak` · Dispatcher มี worker หลายตัว (concurrency 8) แต่การ **เลือก** รายการทำในทรานแซกชันที่ล็อก `dispatcher_state FOR UPDATE` เพื่อให้ `urgent_streak` และ `seq` ถูกต้องเสมอ:

```sql
BEGIN;
SELECT paused, seq_counter, urgent_streak FROM dispatcher_state WHERE id = 1 FOR UPDATE;
-- ถ้า paused → COMMIT แล้วรอ
-- normal_waiting = EXISTS(SELECT 1 FROM items WHERE urgent=false AND status='QUEUED' AND next_attempt_at <= now())
-- want_urgent = (urgent_streak < 4) OR NOT normal_waiting
SELECT * FROM items
 WHERE status = 'QUEUED' AND next_attempt_at <= now()
 ORDER BY (urgent = :want_urgent) DESC, created_at, id
 LIMIT 1
 FOR UPDATE SKIP LOCKED;
UPDATE items SET status='PROCESSING', attempts = attempts + 1,
       seq = COALESCE(seq, :seq_counter + 1) WHERE id = :id;
UPDATE dispatcher_state SET
       seq_counter   = seq_counter + (CASE WHEN :first_pick THEN 1 ELSE 0 END),
       urgent_streak = CASE WHEN :picked_urgent THEN urgent_streak + 1 ELSE 0 END;
COMMIT;
```

- หยิบด่วนติดกัน 3 → `urgent_streak = 3` → ถัดไปยังเป็นด่วนได้ · ครบ 4 → ถ้ามีปกติรอ ต้องหยิบปกติ (streak กลับเป็น 0) · ไม่มีปกติรอ → หยิบด่วนต่อได้ไม่จำกัด
- ในกลุ่มเดียวกันเรียง `created_at, id` (ลำดับที่รับ) · `seq` ตั้งเฉพาะการหยิบครั้งแรก (ลองซ้ำไม่เปลี่ยน) เพิ่มทีละ 1 ทั้งระบบ · `POST /api/test/reset` ตั้ง `seq_counter = 0`, `urgent_streak = 0`, `paused = false`
- `POST /api/test/dispatcher {"paused": true|false}` แก้ `dispatcher_state.paused`

### 3.3 การลองซ้ำ 3 ครั้ง (G5)

- แต่ละครั้งส่ง header `X-Attempt: <attempts>` · timeout **60 วินาที** ด้วย `AbortController` (60.000 s ยังรับ เกินกว่านั้นยกเลิก)
- ล้มเหลว = HTTP ไม่ใช่ 200 · timeout/เชื่อมต่อไม่ได้ (`status` = 0) · JSON แปลงไม่ได้ (`answer = null`) · ทุกครั้งบันทึกแถวใน `attempts`
- ล้มเหลวและ `attempts < 3` → `status='QUEUED'`, `next_attempt_at = now() + 1 s` (กลับเข้าคิวกลุ่มเดิม เก็บ `seq` เดิม)
- ล้มเหลวและ `attempts = 3` → `status='ERROR'`, `original_status='ERROR'`, `error=<สาเหตุ>` · **ไม่มีครั้งที่ 4** (`data-attempts` ≤ 3)
- สำเร็จ → `raw`, `answer`, `status = classify()`, `original_status = status`, `upstream`, `request_id`, `finished_at`
- ร้านค้าส่งรายการ `ERROR` ใหม่ = อัปโหลดไฟล์เดิมเป็นชุดใหม่ (ได้รายการใหม่ attempts เริ่ม 0)
- ตอนเริ่ม process: รายการที่ค้าง `PROCESSING` (process ล่มกลางทาง) ถูกคืนเป็น `QUEUED` ถ้า `attempts < 3` มิฉะนั้น `ERROR`

### 3.4 Telemetry: นิยาม `up` / `down`

- `telemetry-pending` = P (ปกติ `QUEUED` + `PROCESSING`) ค่าเดียวกับที่ใช้ใน G6
- `upstream-row` 1 แถวต่อ upstream (`127.0.0.1:8001` · `127.0.0.1:8002` หรือที่อยู่ของ `mock-ai-0` · `mock-ai-1` ตามที่ `X-Upstream` ส่งมา)
- `data-count` = จำนวนคำตอบจาก upstream นั้นตั้งแต่ reset
- `data-state = down` เมื่อคำขอล่าสุดไป upstream นั้นล้มเหลว **หรือ** ไม่มีคำตอบจาก upstream นั้นใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี · อื่น ๆ = `up`

---

## 4. ข้อกำหนดของเว็บเพื่อการตรวจ (ครบทั้ง 5 ส่วน)

### ส่วนที่ 1 · การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ 200 พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด (เว็บรัน migration และ seed บัญชีเองตอนเริ่ม)
- `.env.example` (โหมดจำลอง):

```dotenv
AI_MODE=mock
ENABLE_TEST_API=1
TEST_KEY=hw-test-key
BUG_MODE=0
MOCK_DELAY_MS=200
STUDENT_TAG=hw-38b-efupa7
AI_BASE_URL=http://nginx:8080
AI_API_KEY=mock-key
```

- service ใน `docker-compose.yml`: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`
- NGINX โหมดจำลองใช้ `least_conn` + Failover และรูปแบบล็อก `hw` (หัวข้อ 2.5) เขียนที่ `hw/app/logs/nginx_access.log` (mount ออกนอก container)
- ชุด 30 รายการได้สถานะสุดท้ายครบภายใน **60 วินาที**

### ส่วนที่ 2 · บัญชีทดสอบ

รหัสผ่านทุกบัญชี `Hw-test-pass` (เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน | ในเรื่องนี้ |
|---|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` | ร้านค้า A |
| `staff2` | ผู้ส่งงาน | `U2` | ร้านค้า B |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน | เจ้าหน้าที่ตรวจรายการสินค้า |
| `admin1` | ผู้ดูแลระบบ | — | เจ้าหน้าที่ไอที |

### ส่วนที่ 3 · ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU (หัวข้อ 2) · ผลมาจาก **ชื่อไฟล์** `k<หมวด>_f<conf_pct>_d<L>` (หัวข้อ 2.6) · ใช้เวลา `MOCK_DELAY_MS` ต่อรายการ
- ชื่อไฟล์มีข้อความต่อท้ายได้ เช่น `kA_f90_d100_a.jpg` · S ไม่อยู่ในชื่อไฟล์ เว็บอ่านจากภาพจริง
- ชื่อไฟล์มี `poison` → HTTP 500 ทุกครั้ง · มี `fail2` → HTTP 500 ใน 2 ครั้งแรก แล้วตอบปกติครั้งที่ 3
- API ทดสอบ (เมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key` ไม่มี/ผิด → 403)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้างรายการ ผล ประวัติการแก้ และสถิติ upstream ทั้งหมด คงบัญชีผู้ใช้ · ตั้ง Dispatcher เป็นทำงาน · ตั้ง `data-seq` กลับเป็น 0 |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher (ใช้ทดสอบ G4 และ G6) |

### ส่วนที่ 4 · หน้าเว็บ `data-testid` และ `data-*`

| หน้า | เส้นทาง | `data-testid` | ผู้เข้าได้ |
|---|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` | ทุกคน |
| ส่งงาน | `/submit` | `submit-files` (input type=file multiple accept JPG/PNG) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` | `staff1` · `staff2` |
| ผล | `/results` | `result-row` · ปุ่ม `override-open` ในแถว (เฉพาะ `reviewer1`) | `staff1` · `staff2` (ร้านตน) · `reviewer1` (ทุกร้าน) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select: OK/WARN/ALERT/INVALID/ERROR) · `override-reason` · `override-submit` · `override-error` | `reviewer1` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อร้าน) · `report-export-csv` | `reviewer1` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` · `upstream-row` | `admin1` |
| ทุกหน้า | — | `build-stamp`: `STUDENT_TAG` (`hw-38b-efupa7`) · `AI_MODE` · commit สั้น · เวลา UTC ของเซิร์ฟเวอร์ (โหมด GPU แสดง instance id ของ Vast.ai) | — |

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` · แสดง `category` `gender` `colour` `conf_pct` คำบรรยาย |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` · `data-state` (`up`/`down`) · `data-count` |

- `/results` แสดงทุกรายการที่มีสิทธิ์ในหน้าเดียว **ไม่แบ่งหน้า** (≥ 300 แถว) รายการใหม่อยู่บน · รีเฟรชอัตโนมัติทุก 2 วินาที
- `/report` เปิดมาเป็นวันนี้ตาม Asia/Bangkok · `total` = OK + WARN + ALERT + INVALID + ERROR (สถานะสุดท้ายแล้ว) · `data-alert="red"` เมื่ออัตราปกติ < 75.0 · CSV คอลัมน์ `date,unit,total,ok,warn,alert,invalid,error,ok_rate`
- คำขอที่ถูกปฏิเสธแสดงข้อความใน `submit-error` หรือ `override-error` และ **ไม่บันทึกรายการใดในชุดนั้น** · G6 ตอบ HTTP 429 + `Retry-After` ที่ API ส่งชุด
- ผู้ไม่มีสิทธิ์เข้าหน้าใด ถูกพากลับ `/login` (หน้า) หรือได้ 403 (API)

### ส่วนที่ 5 · สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14)

| รหัส | ทดสอบอะไร | กติกา | คะแนน | ในระบบนี้ |
|---|---|---|---|---|
| V1 | เปิดระบบ · `/api/health` · ล็อกอิน 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 | `kA_f90_d100.jpg` 60 × 80 → `OK` |
| V2 | R1 ที่ค่าขอบ 3 จุด | R1 | 2 | `kA_f79/80/81_d100` → WARN/OK/OK |
| V3 | R2 ที่ค่าขอบ 3 จุด | R2 | 2 | `kA_f90_d19/20/21` · `d199/200/201` |
| V4 | R3 | R3 | 2 | `kP_f90_d100` → WARN |
| V5 | R4 ที่ค่าขอบ 3 จุด | R4 | 2 | ภาพ 49/50/51 × 80 → INVALID/OK/OK |
| V6 | หลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 | `kP_f40_d100` → ALERT |
| V7 | ขนาดชุด 30 / 31 · ขนาดไฟล์พอดีและเกิน | G1 · G2 | 1 | 5,242,880 / 5,242,881 ไบต์ |
| V8 | ชุดด่วน 5 รับ · 6 ปฏิเสธ · `data-urgent` | G3 | 1 | — |
| V9 | หยุด → ปกติ 10 + ด่วน 5 + 5 → เปิด → `data-seq` | G4 | 1 | หัวข้อ 3.2 |
| V10 | `fail2` ผลปกติ attempts 3 · `poison` ERROR attempts 3 | G5 | 1 | หัวข้อ 3.3 |
| V11 | ค้าง 200 รับ · 201 → 429 + `Retry-After: 60` · ด่วนยังรับ | G6 | 1 | หัวข้อ 3.1 |
| V12 | แก้ผล: สิทธิ์ · เหตุผล 9/10/11 · สถานะเดิมยังอยู่ | G8 | 1 | — |
| V13 | อัตราปกติ/สีแดงค่าขอบ 3 จุด (74.9/75.0/75.1) · ไม่นับ INVALID · ตามการแก้ผล · CSV | G9 · G10 · G11 | 2 | — |
| V14 | `staff2` ไม่เห็น `U1` · `admin1` ส่ง/แก้ไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 | — |
| V15 | ส่ง 30 → `upstream-row` 2 แถว `data-count` > 0 · log มี 2 upstream | — | 1 | `least_conn` |
| V16 | `docker compose stop mock-ai-1` → รอ 10 s → ส่ง 20 → ไม่มี ERROR | — | 1 | `proxy_next_upstream` + `max_fails=1` |
| V17 | `BUG_MODE=1` ทำให้ชุดทดสอบไม่ผ่าน ≥ 3 กติกา (R1–R4 · G3–G6) | — | 1 | [BUGS-SECRET.md](BUGS-SECRET.md): R1 · R4 · G6 |
