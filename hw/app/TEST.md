# ShopSnap · Integration & Smoke Test Report (V1–V17)

- **Project:** ShopSnap (Problem 4 · Track B)
- **Tag / Nonce / Seed:** `hw-38b-efupa7` · `efupa7ainn6r` · `2822728898`
- **Test Date (UTC):** `2026-12-21T14:21:19Z` (`2026-12-21 21:21 +07:00`)
- **Mode Tested:** `AI_MODE=mock`, `ENABLE_TEST_API=1`, `MOCK_DELAY_MS=200`, `BUG_MODE=0` (plus `BUG_MODE=1` for V17)
- **Target URL:** `http://127.0.0.1:3430`

---

## 1. Integration Summary (Block B13)

Files added/updated under `/workspace/plans/shopsnap/app/` to integrate all prior blocks (B01–B12):

- **Dispatcher wiring:** Added `web/instrumentation.ts` calling `startDispatcher()` under `NEXT_RUNTIME === 'nodejs'`; added `sharp` to `serverExternalPackages` in `web/next.config.mjs`.
- **Healthcheck readiness:** Updated `web/app/api/health/route.ts` to run `ensureDbReady()` + `SELECT 1` so `200 {"status":"ok"}` guarantees schema migration and seeded accounts are ready.
- **API routes added:**
  - `web/app/api/auth/{login,logout,me}/route.ts`
  - `web/app/api/batches/route.ts` (alias to `POST /api/submit` per `DESIGN.md` §3.1)
  - `web/app/api/results/route.ts`
  - `web/app/api/items/[id]/override/route.ts` and `web/app/api/overrides/route.ts` (`web/lib/override-handler.ts`)
  - `web/app/api/report/route.ts` and `web/app/api/report/csv/route.ts` (`web/lib/report-query.ts`)
  - `web/app/api/telemetry/route.ts` (`web/lib/telemetry.ts`)
  - `web/app/api/test/{reset,dispatcher}/route.ts`
- **Pages & shared UI components added/updated:**
  - `web/components/{BuildStamp,AppHeader,AutoRefresh}.tsx`
  - `web/app/login/{page,LoginForm}.tsx`
  - `web/app/submit/{page,SubmitForm}.tsx`
  - `web/app/report/{page,DatePicker}.tsx`
  - `web/app/telemetry/page.tsx`
  - Updated `web/app/results/page.tsx` to use shared `BuildStamp` (falling back to `GIT_SHA`), Next.js App Router `AutoRefresh` (`router.refresh()`), and `LEFT JOIN LATERAL` on `overrides` to show `override_by` and `override_at`.
- **Docker Compose:** Set `name: shopsnap` and passed `GIT_COMMIT` in `docker-compose.yml` to isolate volumes/networks cleanly.

---

## 2. Startup & Build Verification (3-Command Boot)

Commands executed inside `/workspace/plans/shopsnap/app`:

```bash
cp .env.example .env
docker compose up -d --build
```

- **Cold build + startup to `GET http://127.0.0.1:3430/api/health` → `200 {"status":"ok"}`:** **73 s** (threshold ≤ 600 s) — **PASS**
- **Running services (`docker compose ps`):** all 5 healthy/up (`shopsnap-web-1`, `shopsnap-db-1`, `shopsnap-nginx-1`, `shopsnap-mock-ai-0-1`, `shopsnap-mock-ai-1-1`).
- **Dispatcher startup log (`docker compose logs web`):**
  ```
  [dispatcher] เริ่ม concurrency=8 AI_BASE_URL=http://nginx:8080 mode=mock model=shopsnap prompt=embedded image_size=320
  ```

### Static & Unit Test Checks

| Suite | Command | Result |
|---|---|---|
| TypeScript check | `cd web && npm run typecheck` | PASS (`tsc --noEmit` exit 0) |
| Web rules unit tests | `cd web && npx vitest run` | PASS (`145/145` tests) |
| Next.js standalone build | `cd web && npm run build` | PASS (incl. `instrumentation.js`) |
| Loadgen/summarize unit tests | `python3 -m unittest discover -s ai/loadgen/tests -v` | PASS (`14/14` tests) |
| Dashboard syntax check | `node --check dashboard/server.mjs` | PASS |

---

## 3. Automated Smoke Test Suite (`test/smoke.py`)

### วิธีรันซ้ำจากสถานะสะอาด

```bash
cd /workspace/plans/shopsnap/app
docker compose down -v
cp .env.example .env
docker compose up -d --build
python3 test/smoke.py
```

ตัวเลือกเพิ่มเติม:
- รันเฉพาะบางหมวด: `python3 test/smoke.py --only V9 V10`
- ข้ามหมวดที่หยุด container หรือสลับ `BUG_MODE`: `python3 test/smoke.py --skip V16 V17`
- สร้างไฟล์ fixture ลงดิสก์เพื่อตรวจด้วยมือ: `python3 test/fixtures/make_fixtures.py [outdir]`
- ไฟล์สคริปต์และผลลัพธ์: `test/smoke.py`, `test/fixtures/make_fixtures.py`, `test/smoke-results.json`

### ผลรันล่าสุด (`2026-12-21T14:21:19Z`, exit code `0`, รวม **166/166 PASS** ใน **84.4 s**)

| Code | Scope / Rule | Checks | Test Cases & Observed Results | Status |
|---|---|---|---|---|
| **V1** | Health, 4 logins, wrong password, basic item | `18/18` | `/api/health` → `200 {"status":"ok"}`; `staff1`, `staff2`, `reviewer1`, `admin1` login (`Hw-test-pass`) → `200` + redirects + HttpOnly/SameSite=Lax; `Wrong-Pass` & `nobody` → `401`; `/login`, `/submit`, `/results`, `/report`, `/telemetry` have required `data-testid` & `build-stamp` (`hw-38b-efupa7 · mock · UTC`); `kA_f90_d100.jpg` (60×80) → `OK` (`S=60`, 32-hex `request_id`, `upstream`) | **PASS** |
| **V2** | **R1** confidence boundaries | `7/7` | `kA_f49_d100.jpg` → `ALERT`, `f50` → `WARN`, `f51` → `WARN`, `f79` → `WARN`, `f80` → `OK`, `f81` → `OK` | **PASS** |
| **V3** | **R2** description length boundaries | `7/7` | `kA_f90_d19.jpg` → `WARN`, `d20` → `OK`, `d21` → `OK`, `d199` → `OK`, `d200` → `OK`, `d201` → `WARN` | **PASS** |
| **V4** | **R3** category rule | `5/5` | `kP_f90_d100.jpg` (`Personal Care`) → `WARN`; `kA`, `kC`, `kF` → `OK` | **PASS** |
| **V5** | **R4** image short side `S` (real image headers) | `4/4` | Real JPEG `kA_f90_d100.jpg` at `49×80` → `INVALID` (`S=49`), `50×80` → `OK` (`S=50`), `51×80` → `OK` (`S=51`) | **PASS** |
| **V6** | **G7** severity & Mock behavior | `7/7` | `kP_f40_d100.jpg` → `ALERT`; `kA_f40_d100.jpg` (49×80) → `INVALID`; `kP_f90_d19.jpg` → `WARN`; `shirt.jpg` → `OK`; `kA_f80_d100_a.jpg` → `OK`; `kC_f79_d100.png` (PNG) → `WARN` | **PASS** |
| **V7** | **G1** batch size & **G2** magic bytes / 5 MB | `12/12` | G1: `0` & `31` → `422` (0 rows); `1`, `29`, `30` → `201`; 30-item batch finishes in 1.74 s (≤ 60 s). G2: PNG `5,242,879` B & `5,242,880` B → `201`; `5,242,881` B, `fake.jpg`, `doc.pdf` paired with valid JPG → `422` atomic reject (0 rows) | **PASS** |
| **V8** | **G3** urgent batch limit | `5/5` | Urgent `4` → `201`, `5` → `201`, `6` → `422` (0 rows); normal `6` → `201`; `/results` HTML renders `data-urgent="true"` (9) & `"false"` (6) | **PASS** |
| **V9** | **G4** 4:1 priority & `data-seq` | `8/8` | Paused → normal 10 + urgent 5 + urgent 5 → resumed → `data-seq` 1–20 exact pattern **`UUUUNUUUUNUUNNNNNNNN`** with FIFO in both groups; urgent 5 + 1 with no normal waiting → `data-seq` 1–6 all urgent FIFO | **PASS** |
| **V10** | **G5** retries (max 3) | `8/8` | `good` → `OK` (`attempts=1`); `fail2` → `OK` (`attempts=3`); `poison` → `ERROR` (`attempts=3`, no 4th attempt after 2 s); `attempts` table has 3×HTTP 500 rows; `logs/nginx_access.log` delta = 7 calls (1+3+3); resubmitting `poison` accepted (`201`) | **PASS** |
| **V11** | **G6** queue cap 200 + `429 Retry-After` | `11/11` | Paused → `180` + `19` (`199`) + `1` (`200`) → `201`; `+1` (`201`) & `+8` (`208`) → `429 Retry-After: 60`; `+9` (`209`) & `+16` (`216`) → `429 Retry-After: 120`; `+17` (`217`) → `429 Retry-After: 180`; `/telemetry` `telemetry-pending = 200`; urgent 5 → `201` (pending stays `200`); all 205 drain to `OK` after resume | **PASS** |
| **V12** | **G8** override & permissions | `10/10` | Reason `" 123456789 "` (9) → `422` (stays `WARN`); `" 1234567890 "` (10) → `200` (`status=OK`, `original_status=WARN`, `override_by=reviewer1`); 11 chars & Thai `"ตรวจสอบแล้วครับ"` → `200` (`original_status` stays `WARN`); `overrides` table records history; `staff1` & `admin1` API → `403`; `override-open` hidden from `staff1`; dialog has `override-status/reason/submit/error` | **PASS** |
| **V13** | **G9** rate, **G10** red alert, **G11** CSV | `10/10` | INVALID+ERROR → `NA` (`total=2`, `none`) → +OK `100.0` (`total=3`) → +WARN `50.0` (`total=4`, `red`). Boundaries: `(146,49)` → `74.9 / red`; `(148,49)` → `75.1 / none`; `(3,1)` → `75.0 / none` (override 1 OK→WARN → `50.0 / red`, `total=4`). CSV header `date,unit,total,ok,warn,alert,invalid,error,ok_rate` matches `/report` `report-row` for both `U1` & `U2` | **PASS** |
| **V14** | **G12** RBAC isolation | `37/37` | `staff1` sees only `U1`, `staff2` sees only `U2` (no `data-unit="U1"`), `reviewer1` sees `U1` & `U2`; unauthorized pages redirect `307` → `/login`; unauthorized APIs return `401` (anon) / `403` (wrong role); `/api/test/{reset,dispatcher}` without/wrong `X-Test-Key` → `403` | **PASS** |
| **V15** | Load balancing & NGINX logs | `6/6` | 30 items completed in 1.32 s; `/telemetry` has 2 `upstream-row` entries with balanced counts (`15` & `15`, both `up`); `logs/nginx_access.log` records 30 lines in 9-field `hw` format ending with `hw-38b-efupa7` across 2 upstreams; NGINX without Bearer key returns `401` | **PASS** |
| **V16** | Passive failover | `4/4` | `docker compose stop mock-ai-1` → wait 10 s → 20 items (`fo01..fo20`) → **20/20 `OK` (0 `ERROR`)**; `/telemetry` shows 1 `down` & 1 `up`; `mock-ai-1` started and `nginx` restarted afterward | **PASS** |
| **V17** | `BUG_MODE=1` (3 boundary bugs) | `7/7` | Recreated `web` with `BUG_MODE=1`: **(1) R1** `f80` → `WARN` (`f79=WARN`, `f81=OK`); **(2) R4** `50×80` → `INVALID` (`49=INVALID`, `51=OK`); **(3) G6** `P+n=201` → `201 Created` (`202` → `429 Retry-After: 60`). Restored `BUG_MODE=0` and re-verified `f80=OK`, `50×80=OK`, `P+n=201` → `429 Retry-After: 60` | **PASS** |
| **Total** | **V1–V17** | **`166/166`** | Clean boot (`docker compose down -v` + 3 commands) → `python3 test/smoke.py` exit `0` | **PASS** |

---

## 4. Sample `logs/nginx_access.log` Evidence

```text
68770dd30273758ff4537b478f185913|1797861019.003|172.20.0.4:8000|0.201|0.201|200|POST|/v1/chat/completions|hw-38b-efupa7
704a89d7acc24bd0a3e81c09911a9268|1797861019.022|172.20.0.2:8000|0.202|0.202|200|POST|/v1/chat/completions|hw-38b-efupa7
1737f0e06c03833a30ceb4849c01ca6c|1797861019.025|172.20.0.4:8000|0.202|0.202|200|POST|/v1/chat/completions|hw-38b-efupa7
a5153c03eb56e67ef009c5edfa237398|1797861019.026|172.20.0.4:8000|0.201|0.201|200|POST|/v1/chat/completions|hw-38b-efupa7
7a6933148d918fae42bd231c8ff43052|1797861019.034|172.20.0.2:8000|0.202|0.202|200|POST|/v1/chat/completions|hw-38b-efupa7
```

---

## 5. Final State

- Stack left running cleanly in `BUG_MODE=0`, `AI_MODE=mock` on `http://127.0.0.1:3430` with all 5 containers up/healthy and database reset via `POST /api/test/reset`.
- **Overall Result:** **ALL PASS (V1–V17: `166/166` via `python3 test/smoke.py` + 145/145 web unit tests + 14/14 loadgen unit tests)**
