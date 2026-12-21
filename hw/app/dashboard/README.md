# Live Training Dashboard + evidence tools (`app/dashboard/`)

Follows `ref/README.md` → ระบบหลักฐาน ขั้นที่ 4 (timelapse), 6 (GPU GIFs), 7 (backcheck) and the file-size caps.
Everything here runs on **your own machine**. The rented Vast.ai box is reached over SSH only. Your Playwright storage
state never leaves your machine.

| File | What it does |
|---|---|
| `server.mjs` | Dashboard at `http://127.0.0.1:3499/`, sized 1280×720. **1** latest `vast.png` · **2** `nvidia-smi` GPU 0/1 (util, memory, power, temp, 5-min util history) over ssh every `POLL_MS` (default 2 s, max 5 s) · **3** train loss (raw + EMA) · val loss · val_metric from `~/hw/results/train/train-log.csv` and `val-log.csv`, read incrementally over ssh · **4** eval progress: answered/total (from `manifest.csv`), errors, duplicate ids, and answers per upstream for `baseline_predictions.jsonl` and `predictions.jsonl` · **corner**: UTC clock (seconds), nonce, short sha of the latest commit in `~/evidence`, current `phase` (`~/hw/PHASE`). Uses only Node built-ins. |
| `vast_shot.mjs` | Every 20 s: opens `https://cloud.vast.ai/instances/` with `VAST_STATE`, scrolls the row labelled `STUDENT_TAG` into view, **injects the blur CSS/JS before every capture** (e-mail, balance/credit, API keys and long tokens; `$/hr` stays visible), then writes `.out/vast.png` atomically. If any e-mail or key is still visible unblurred, the frame is discarded. |
| `timelapse.mjs` | Every 20 s on a fixed cadence: screenshots the dashboard as JPEG **q70, 1280 px wide, ≤150 KB** (it drops quality only if q70 goes over the cap, and logs that). Files are named `<phase>_0001.jpg`. Each frame is **immediately** `scp`'d to `~/.hw_timelapse_tmp/`, its sha256 is checked on the remote, and it is moved (`mv`) into `~/evidence/evidence/live/timelapse/frames/` so recorder.py only ever hashes complete files. Local copies and `frames.csv` (capture time, size, sha, upload latency) go in `.out/`. |
| `backcheck.mjs` | Records `vast_backcheck.mp4`: Billing (the row for `STUDENT_TAG` is highlighted) → empty Instances, with a UTC clock and nonce overlay on every page and private data blurred. Output is **H.264 1280×720, ≤60 s, ≤10 MB** (crf 28→32→36), checked with ffprobe. |
| `gif.sh` | `webm/mp4 → GIF` at **10 fps, 960 px wide, ≤20 s, ≤3 MB** (palette 256→128→64→32 colours until it fits). |
| `lib/common.mjs` | Env config, ssh/scp options (ControlMaster reuses a single connection), privacy filter, overlay, VAST_STATE guard. |

## Setup (once)

```bash
cd app/dashboard
npm install                      # playwright only (server.mjs itself needs nothing)
npx playwright install chromium  # if the browser is not cached yet
```

**Storage state (ขั้นที่ 1 ข้อ 4).** Log in to Vast.ai yourself once, then save the state **outside the repository**:

```bash
node -e "const {chromium}=require('playwright');(async()=>{const b=await chromium.launch({headless:false});const c=await b.newContext();const p=await c.newPage();await p.goto('https://cloud.vast.ai/');console.log('log in, then press Enter here');process.stdin.once('data',async()=>{await c.storageState({path:process.env.HOME+'/.secrets/vast_state.json'});await b.close();process.exit(0)})})()"
export VAST_STATE=~/.secrets/vast_state.json
```

All scripts refuse to run if `VAST_STATE` is inside `app/`, inside its parent, or inside any git work tree.
`.gitignore` here also ignores `*storage*state*.json`, `vast_state*.json` and `.out/`.
Never `scp` this file to the rented machine.

## Environment

Set these in the shell, or in `app/dashboard/.env` / `app/.env` (both gitignored; shell values win):

| Var | Default | Meaning |
|---|---|---|
| `SSH_HOST` · `SSH_PORT` · `SSH_USER` · `SSH_KEY` | — · `22` · `root` · — | Vast SSH endpoint (`ssh -p PORT root@sshN.vast.ai`). If `SSH_HOST` is empty, the tools run in **local mode**: probes run with local bash (useful for testing with fixture files). |
| `NONCE` | `efupa7ainn6r` | Shown in the dashboard corner and the backcheck overlay. |
| `STUDENT_TAG` | `hw-38b-efupa7` | Machine label (Vast instance label). |
| `REMOTE_HW` · `REMOTE_EVIDENCE` | `~/hw` · `~/evidence` | Remote paths (`PHASE`, `results/…`, evidence clone). |
| `REMOTE_FRAMES_DIR` | `~/evidence/evidence/live/timelapse/frames` | Where timelapse frames go. |
| `EVAL_MANIFEST` · `EVAL_TOTAL` | auto · — | The eval total comes from `~/hw/results/quality/manifest.csv` (or `~/hw/hidden_eval/manifest.csv`); either variable overrides that. |
| `DASH_PORT` · `DASH_URL` · `POLL_MS` | `3499` · `http://127.0.0.1:3499/` · `2000` | Dashboard port, the URL `timelapse.mjs` captures, and the ssh poll interval (clamped to 1–5 s). |
| `VAST_STATE` | — (required for vast_shot/backcheck) | Playwright storageState JSON kept outside the repo. |
| `VAST_INTERVAL_S` · `VAST_VIEWPORT` · `VAST_BLUR_SELECTORS` | `20` · `1100x500` · — | Screenshot interval, viewport, and extra CSS selectors to blur (comma-separated). |
| `VAST_INSTANCES_URL` · `VAST_BILLING_URL` | `https://cloud.vast.ai/instances/` · `https://cloud.vast.ai/billing/` | Pages to capture. |
| `TIMELAPSE_INTERVAL_S` · `TIMELAPSE_PHASES` | `20` · `train,eval` | Capture interval, and the phases captured in auto mode. |
| `BILLING_HOLD_S` · `INSTANCES_HOLD_S` · `BACKCHECK_OUT` | `22` · `14` · `.out/vast_backcheck.mp4` | Backcheck timing and output path. |
| `DASH_OUT_DIR` · `VAST_PNG` | `.out/` · `.out/vast.png` | Local outputs. |

## ขั้นที่ 4 · timelapse during `train` and `eval`

Use 3 terminals on your machine. The recorder must already be running on the rented box.

```bash
export SSH_HOST=ssh5.vast.ai SSH_PORT=12345 SSH_KEY=~/.ssh/id_ed25519 NONCE=efupa7ainn6r VAST_STATE=~/.secrets/vast_state.json
node server.mjs          # 1) dashboard: open http://127.0.0.1:3499/ and check all 4 panels are live
node vast_shot.mjs       # 2) panel 1 feeder (every 20 s)
node timelapse.mjs       # 3) auto: captures only while ~/hw/PHASE is train or eval -> train_0001.jpg…, eval_0001.jpg…
```

- Start `timelapse.mjs` **before** `echo train > ~/hw/PHASE`, so the first frame lands within 20 s of the phase change. To force a phase name, use `node timelapse.mjs train`.
- Numbering resumes from the frames already in `.out/frames/` if you restart the script. Do not delete that folder mid-phase.
- Watch the log for `UPLOAD FAILED` and `>60 s after capture`: frames that arrive more than 60 s late are out of the chain (K15).
- Before `teardown`, build the videos **on the rented box** (README ขั้นที่ 4 ข้อ 5):

```bash
cd ~/evidence/evidence/live/timelapse
ffmpeg -framerate 1 -i frames/train_%04d.jpg -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p train.mp4
ffmpeg -framerate 1 -i frames/eval_%04d.jpg  -vf scale=1280:-2 -c:v libx264 -crf 28 -preset slow -pix_fmt yuv420p eval.mp4
ls -l *.mp4   # each <= 10 MB, <= 3 min; if bigger use -crf 32 or scale=960:-2
```

## ขั้นที่ 6 / D4 · GIFs

Record a Playwright video (`recordVideo`) or a screen capture of `/telemetry` and the C1 flow, then:

```bash
./gif.sh run.webm ../../evidence/gif/gpu-e2e.gif            # first 20 s
./gif.sh run.webm ../../evidence/gif/gpu-failover.gif 25 20 # seconds 25–45 of the failover run
```

## ขั้นที่ 7 ลำดับ 4 · `vast_backcheck.mp4` (within 60 min after destroying the instance)

```bash
NONCE=efupa7ainn6r VAST_STATE=~/.secrets/vast_state.json node backcheck.mjs
# -> .out/vast_backcheck.mp4 ; watch it once (check the blur), then copy to evidence-live: evidence/live/vast_backcheck.mp4
```

If the Billing row for the label is not visible yet (Vast bills post late), the script prints a WARNING. In that case,
set `VAST_BILLING_URL` to the invoices/charges view that lists the instance and re-run it, still inside the 60-minute window.

## Local test (no GPU, no Vast)

```bash
SSH_HOST= REMOTE_HW=/tmp/fixture/hw REMOTE_EVIDENCE=/tmp/fixture/ev node server.mjs
node timelapse.mjs train --no-upload
```

In local mode, a fake `nvidia-smi` on `PATH` and fixture `train-log.csv` / `val-log.csv` / `*predictions.jsonl` files
drive every panel.
