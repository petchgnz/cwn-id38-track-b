# ShopSnap · Integration & Smoke Test Report (V1–V17)

- **Project:** ShopSnap (Problem 4 · Track B)
- **Tag / Nonce / Seed:** `hw-38b-efupa7` · `efupa7ainn6r` · `2822728898`
- **Test Date (UTC):** `2026-12-21T13:51Z` (`2026-12-21 20:51 +07:00`)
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

## 3. Smoke Test Results (V1–V17)

All tests were executed against the live Docker Compose stack at `http://127.0.0.1:3430`.

| Code | Scope / Rule | Test Cases & Observed Results | Duration | Status |
|---|---|---|---|---|
| **V1** | Health, 4 logins, wrong password, basic item | `/api/health` → `200 {"status":"ok"}`; `staff1`, `staff2`, `reviewer1`, `admin1` login (`Hw-test-pass`) → `200` + expected role redirects; `Wrong-Pass` → `401`; `/login` has `login-*` & `build-stamp` (`hw-38b-efupa7 · mock · UTC`); `kA_f90_d100.jpg` (60×80) → `OK` (`short_side_px=60`, `upstream`, `request_id` saved) | 0.89 s | **PASS** |
| **V2** | **R1** confidence boundaries | `kA_f49_d100.jpg` → `ALERT`, `f50` → `WARN`, `f51` → `WARN`, `f79` → `WARN`, `f80` → `OK`, `f81` → `OK` | 2.51 s (V2–V6) | **PASS** |
| **V3** | **R2** description length boundaries | `kA_f90_d19.jpg` → `WARN`, `d20` → `OK`, `d21` → `OK`, `d199` → `OK`, `d200` → `OK`, `d201` → `WARN` | (incl. above) | **PASS** |
| **V4** | **R3** category rule | `kP_f90_d100.jpg` (`Personal Care`) → `WARN`; `kA`, `kC`, `kF` → `OK` | (incl. above) | **PASS** |
| **V5** | **R4** image short side `S` (real image headers) | Real JPEG `49×80` → `INVALID` (`short_side_px=49`), `50×80` → `OK` (`short_side_px=50`), `51×80` → `OK` (`short_side_px=51`) tested both with distinct names and exact `kA_f90_d100.jpg` | (incl. above) | **PASS** |
| **V6** | **G7** severity & Mock behavior | `kP_f40_d100.jpg` → `ALERT`; `kA_f40_d100.jpg` (49×80) → `INVALID`; `kP_f90_d19.jpg` → `WARN`; `shirt.jpg` → `OK`; `kA_f80_d100_a.jpg` → `OK`; `kC_f79_d100.png` (PNG) → `WARN` | (incl. above) | **PASS** |
| **V7** | **G1** batch size & **G2** magic bytes / 5 MB | G1: `0` and `31` files → `422` (0 rows saved); `1`, `29`, `30` → `201`; 30-item batch finished in **1.27 s** (≤ 60 s). G2: PNG `5,242,879` B & `5,242,880` B → `201`; `5,242,881` B, `fake.jpg`, `doc.pdf` paired with valid JPG → `422` atomic reject (0 rows added) | 3.59 s | **PASS** |
| **V8** | **G3** urgent batch limit | Urgent `4` → `201`, `5` → `201`, `6` → `422` (0 rows added); `/results` HTML renders `data-urgent="true"` on all 9 rows | 0.80 s | **PASS** |
| **V9** | **G4** 4:1 priority & `data-seq` | Paused → normal 10 + urgent 5 + urgent 5 → resumed → `data-seq` 1–20 exact pattern **`UUUUNUUUUNUUNNNNNNNN`** with FIFO within both groups; urgent 5 + urgent 1 with no normal waiting → `data-seq` 1–6 all urgent | 1.88 s | **PASS** |
| **V10** | **G5** retries (max 3) | `good` → `OK` (`attempts=1`); `fail2` → `OK` (`attempts=3`); `poison` → `ERROR` (`attempts=3`); `logs/nginx_access.log` delta = exactly `7` requests (1+3+3), no 4th attempt after extra 2 s wait | 5.22 s | **PASS** |
| **V11** | **G6** queue cap 200 + `429 Retry-After` | Paused → 199 accepted, +1 (`200`) accepted (`201`); +1 (`201`) → `429`, `Retry-After: 60`; +8 (`208`) → `429`, `Retry-After: 60`; +9 (`209`) → `429`, `Retry-After: 120`; `/telemetry` shows `telemetry-pending = 200`; urgent 5 → `201` (does not change `P`) | 0.49 s | **PASS** |
| **V12** | **G8** override & permissions | Reason `" 123456789 "` (9) → `422` (stays `WARN`); `" 1234567890 "` (10) → `200` (`data-status="OK"`, `data-original-status="WARN"`, `data-override-by="reviewer1"`); 11 chars & Thai `"ตรวจสอบแล้วครับ"` → `200`; `staff1` & `admin1` override API → `403`; `override-open` hidden from `staff1`; dialog has `override-status`, `override-reason`, `override-submit`, `override-error` | 0.64 s | **PASS** |
| **V13** | **G9** rate, **G10** red alert, **G11** CSV | INVALID+ERROR → `NA` (`total=2`, `none`) → +OK `100.0` (`total=3`) → +WARN `50.0` (`total=4`, `red`). Boundaries: `(146,49)` → `74.9 / red`; `(3,1)` → `75.0 / none` (override 1 OK→WARN → `50.0 / red`, `total=4`); `(148,49)` → `75.1 / none`. CSV header `date,unit,total,ok,warn,alert,invalid,error,ok_rate` matches `/report` `report-row` for both `U1` & `U2` | 16.49 s | **PASS** |
| **V14** | **G12** RBAC isolation | `staff2` sees only `U2` (no `data-unit="U1"`); `reviewer1` sees `U1` & `U2`; unauthorized pages redirect `307` → `/login`; unauthorized APIs return `401` (anon) / `403` (wrong role); `/api/test/reset` without/wrong `X-Test-Key` → `403` | 1.20 s | **PASS** |
| **V15** | Load balancing & NGINX logs | 30 items completed in **1.26 s**; `/telemetry` has 2 `upstream-row` entries with balanced counts (`172.20.0.2:8000` = 15 `up`, `172.20.0.4:8000` = 15 `up`); `logs/nginx_access.log` records 2 distinct upstreams in 9-field `hw` format ending with `hw-38b-efupa7`; NGINX without Bearer key returns `401` | 1.67 s | **PASS** |
| **V16** | Passive failover | `docker compose stop mock-ai-1` → wait 10 s → 20 items (`kA_f90_d100_fo01..20.jpg`) → **20/20 `OK` (0 `ERROR`)**; `/telemetry` reports `172.20.0.2:8000` = `down` (15), `172.20.0.4:8000` = `up` (35); `mock-ai-1` restarted afterward | 26.11 s | **PASS** |
| **V17** | `BUG_MODE=1` (3 boundary bugs) | Restarted `web` with `BUG_MODE=1`: **(1) R1** `kA_f80_d100.jpg` → `WARN` (79=`WARN`, 81=`OK`); **(2) R4** `50×80` → `INVALID` (49=`INVALID`, 51=`OK`); **(3) G6** `P+n=201` → `201 Created` (`202` → `429 Retry-After: 60`). Restored `BUG_MODE=0` and re-verified `f80` → `OK`, `50×80` → `OK` | 4.73 s | **PASS** |
| **Extra** | Single-page `/results` ≥ 300 rows | Submitted 305 items, verified `/results` renders all **305** `result-row` elements on a single page with newest first (`kA_f90_d100_last_4.jpg`), then reset cleanly | 11.0 s | **PASS** |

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
- **Overall Result:** **ALL PASS (V1–V17 + 145/145 web unit tests + 14/14 loadgen unit tests)**
