#!/usr/bin/env node
// Timelapse (README "ระบบหลักฐาน" ขั้นที่ 4 ข้อ 2–3):
// every 20 s screenshot the Live Training Dashboard as JPEG quality 70, 1280 px wide (<= 150 KB),
// name <phase>_0001.jpg, <phase>_0002.jpg, … and copy it IMMEDIATELY to the rented machine:
//   scp -> ~/.hw_timelapse_tmp/<name>  then  mv -> ~/evidence/evidence/live/timelapse/frames/<name>  (atomic, sha256 verified)
// so recorder.py hashes complete files only and no temp file ever lands inside the evidence repo.
//   node timelapse.mjs            auto: follow ~/hw/PHASE (via the dashboard), capture only in train / eval
//   node timelapse.mjs train      force phase name "train" (capture regardless of PHASE)
// Env: DASH_URL, TIMELAPSE_INTERVAL_S (20), TIMELAPSE_PHASES (train,eval), SSH_* (see README), DASH_OUT_DIR.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CFG, run, runRemote, scpArgs, sshTarget, shq, loadPlaywright, log } from './lib/common.mjs';

const INTERVAL = Math.round(Number(process.env.TIMELAPSE_INTERVAL_S || 20) * 1000);
const PHASES = (process.env.TIMELAPSE_PHASES || 'train,eval').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_BYTES = 150 * 1000; // README cap: 150 KB per frame
const QUALITY = 70;
const forced = process.argv.slice(2).find((a) => !a.startsWith('-'));
const noUpload = process.argv.includes('--no-upload');
if (forced && !/^[a-z]+$/.test(forced)) { console.error('phase must be lowercase letters, e.g. train / eval'); process.exit(2); }
if (!CFG.sshHost && !noUpload) log('timelapse', 'SSH_HOST empty: LOCAL mode, frames are "uploaded" with local mv into REMOTE_FRAMES_DIR');

const framesDir = path.join(CFG.outDir, 'frames');
fs.mkdirSync(framesDir, { recursive: true });
const indexCsv = path.join(CFG.outDir, 'frames.csv');
if (!fs.existsSync(indexCsv)) fs.writeFileSync(indexCsv, 'name,captured_utc,bytes,quality,sha256,uploaded_utc,upload_s,upload_ok\n');

// resume numbering from frames already captured locally (per phase)
const counters = {};
for (const f of fs.readdirSync(framesDir)) {
  const m = /^([a-z]+)_(\d{4,})\.jpg$/.exec(f);
  if (m) counters[m[1]] = Math.max(counters[m[1]] || 0, Number(m[2]));
}

// ------------------------------------------------------------- upload (scp + atomic mv on the rented box)
const REMOTE_TMP = '~/.hw_timelapse_tmp';
let remoteReady = false;
async function upload(file, name, sha) {
  const t0 = Date.now();
  const dest = CFG.remoteFrames;
  if (!CFG.sshHost) {
    const d = dest.replace(/^~(?=\/)/, process.env.HOME);
    fs.mkdirSync(d, { recursive: true });
    fs.copyFileSync(file, path.join(d, `.${name}.part`)); fs.renameSync(path.join(d, `.${name}.part`), path.join(d, name));
    return { ok: true, secs: (Date.now() - t0) / 1000 };
  }
  if (!remoteReady) {
    const r = await runRemote(`mkdir -p ${shq(REMOTE_TMP)} ${shq(dest)}\n`, { timeoutMs: 20000 });
    if (r.code !== 0) return { ok: false, secs: (Date.now() - t0) / 1000, err: r.stderr.trim() };
    remoteReady = true;
  }
  const rel = (p) => p.replace(/^~\//, ''); // scp: paths relative to the remote home
  const s = await run('scp', [...scpArgs(), file, `${sshTarget()}:${rel(REMOTE_TMP)}/${name}`], { timeoutMs: 50000 });
  if (s.code !== 0) return { ok: false, secs: (Date.now() - t0) / 1000, err: s.stderr.trim() };
  const mv = await runRemote(
    `set -e; t=${shq(REMOTE_TMP)}/${name}; got=$(sha256sum "$t" | cut -d' ' -f1); [ "$got" = "${sha}" ] || { echo "sha mismatch $got" >&2; exit 3; }; mv -f "$t" ${shq(dest)}/${name}\n`,
    { timeoutMs: 20000 });
  return { ok: mv.code === 0, secs: (Date.now() - t0) / 1000, err: mv.stderr.trim() };
}

// ------------------------------------------------------------- browser
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
async function openDash() {
  await page.goto(CFG.dashUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() => window.__dashReady === true, null, { timeout: 15000 }).catch(() => log('timelapse', 'WARNING: dashboard not ready (no /api/state yet)'));
}
await openDash();

async function currentPhase() {
  if (forced) return forced;
  try {
    const r = await fetch(new URL('/api/state', CFG.dashUrl), { signal: AbortSignal.timeout(3000) });
    const d = await r.json();
    if (d.ageMs == null || d.ageMs > 30000) log('timelapse', `WARNING: dashboard data stale (${d.ageMs} ms): ${d.err || ''}`);
    return d.phase || '';
  } catch (e) { log('timelapse', 'cannot read dashboard state:', e.message); return ''; }
}

async function shoot() {
  let q = QUALITY, buf;
  // dashboard must be live: reload if the page lost its server
  const ready = await page.evaluate(() => window.__dashReady === true).catch(() => false);
  if (!ready) await openDash().catch(() => {});
  for (;;) {
    buf = await page.screenshot({ type: 'jpeg', quality: q, fullPage: false });
    if (buf.length <= MAX_BYTES || q <= 40) break;
    q -= 10; // only if q70 exceeds 150 KB (logged in frames.csv)
  }
  return { buf, q };
}

let stop = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop = true; log('timelapse', 'stopping after current frame'); });

const pending = new Set();
const start = Date.now();
log('timelapse', `every ${INTERVAL / 1000}s · ${forced ? `forced phase ${forced}` : `auto phases ${PHASES.join('/')}`} · local ${framesDir} · remote ${CFG.sshHost ? sshTarget() + ':' : ''}${CFG.remoteFrames}`);
for (let k = 0; !stop; k++) {
  const due = start + k * INTERVAL; // fixed cadence, no drift (K15: 20 s ± 5 s)
  const now = Date.now();
  if (due < now - INTERVAL / 2) continue; // skip slots we overslept
  await new Promise((r) => setTimeout(r, Math.max(0, due - now)));
  if (stop) break;
  const phase = await currentPhase();
  if (!forced && !PHASES.includes(phase)) { if (k % 15 === 0) log('timelapse', `phase "${phase || '?'}" — idle (capturing only in ${PHASES.join('/')})`); continue; }

  const capturedAt = new Date();
  let shot;
  try { shot = await shoot(); } catch (e) { log('timelapse', 'screenshot failed:', e.message); continue; }
  const n = (counters[phase] = (counters[phase] || 0) + 1);
  const name = `${phase}_${String(n).padStart(4, '0')}.jpg`;
  const file = path.join(framesDir, name);
  fs.writeFileSync(file, shot.buf);
  const sha = crypto.createHash('sha256').update(shot.buf).digest('hex');
  const kb = (shot.buf.length / 1000).toFixed(1);
  if (shot.buf.length > MAX_BYTES) log('timelapse', `WARNING ${name} is ${kb} KB > 150 KB even at q${shot.q}`);

  if (noUpload) {
    fs.appendFileSync(indexCsv, `${name},${capturedAt.toISOString()},${shot.buf.length},${shot.q},${sha},,,skipped\n`);
    log('timelapse', `${name} ${kb} KB q${shot.q} (upload skipped)`);
    continue;
  }
  const p = upload(file, name, sha).then((u) => {
    const lateBy = (Date.now() - capturedAt.getTime()) / 1000;
    fs.appendFileSync(indexCsv, `${name},${capturedAt.toISOString()},${shot.buf.length},${shot.q},${sha},${new Date().toISOString()},${u.secs.toFixed(1)},${u.ok}\n`);
    if (!u.ok) log('timelapse', `UPLOAD FAILED ${name}: ${u.err}`);
    else log('timelapse', `${name} ${kb} KB q${shot.q} uploaded in ${u.secs.toFixed(1)} s${lateBy > 60 ? '  WARNING: >60 s after capture — frame is outside the chain' : ''}`);
  });
  pending.add(p); p.finally(() => pending.delete(p));
}
await Promise.allSettled([...pending]);
await browser.close();
log('timelapse', 'done', JSON.stringify(counters));
