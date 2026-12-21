#!/usr/bin/env node
// vast_backcheck.mp4 (README "ระบบหลักฐาน" ขั้นที่ 7 ลำดับ 4) — run on YOUR machine within 60 min after destroying the instance.
// One continuous Playwright recording (<= 60 s): Billing page showing the row of this exam's instance (label = STUDENT_TAG:
// start, end, amount) -> Instances page that is empty. Every page gets a UTC clock (seconds) + nonce overlay in the corner,
// and e-mail / account balance / API keys are blurred (same privacy filter as vast_shot.mjs).
// Output: MP4 H.264 1280x720 <= 10 MB <= 60 s  (default app/dashboard/.out/vast_backcheck.mp4, BACKCHECK_OUT to override)
//   node backcheck.mjs [--headed]
// Env: VAST_STATE (required, outside the repo), NONCE, STUDENT_TAG, VAST_BILLING_URL, VAST_INSTANCES_URL,
//      BILLING_HOLD_S (22), INSTANCES_HOLD_S (14)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { CFG, requireVastState, privacyScript, overlayScript, loadPlaywright, run, log, die } from './lib/common.mjs';

const MAX_SECONDS = 60;
const MAX_BYTES = 10 * 1000 * 1000;
const out = path.resolve(process.env.BACKCHECK_OUT || path.join(CFG.outDir, 'vast_backcheck.mp4'));
const billingHold = Number(process.env.BILLING_HOLD_S || 22) * 1000;
const instancesHold = Number(process.env.INSTANCES_HOLD_S || 14) * 1000;
const headed = process.argv.includes('--headed');

const statePath = requireVastState();
const { chromium } = await loadPlaywright();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-backcheck-'));
fs.mkdirSync(path.dirname(out), { recursive: true });

const browser = await chromium.launch({ headless: !headed });
const ctx = await browser.newContext({
  storageState: statePath, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC',
  recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
});
await ctx.addInitScript(privacyScript());
await ctx.addInitScript(overlayScript({ label: 'vast backcheck' }));
const page = await ctx.newPage();
const t0 = Date.now();
const deadline = t0 + (MAX_SECONDS - 4) * 1000; // keep total recording < 60 s
const notes = [];

async function settle() {
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(800);
  if (/login|signin|sign-in|auth/i.test(new URL(page.url()).pathname)) throw new Error(`redirected to ${page.url()} — VAST_STATE expired`);
  const leaks = await page.evaluate(() => window.__hwPrivacyLeaks && window.__hwPrivacyLeaks()).catch(() => null);
  if (leaks) notes.push(`WARNING: ${leaks} unblurred e-mail/key text node(s) seen on ${page.url()} — review the video before committing`);
}
// find visible text nodes containing the label, ignoring our own overlay; optionally highlight the first row
const findLabel = (highlight) => page.evaluate(([tag, hl]) => {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n, hits = 0, first = null;
  while ((n = w.nextNode())) {
    const el = n.parentElement;
    if (!el || el.closest('#__hw_overlay') || !n.nodeValue.includes(tag) || !el.getClientRects().length) continue;
    hits++; if (!first) first = el;
  }
  if (first && hl) {
    first.scrollIntoView({ block: 'center' });
    const tr = first.closest('tr,[role=row],li') || first;
    tr.style.outline = '3px solid #fbb315'; tr.style.outlineOffset = '2px';
  }
  return hits;
}, [CFG.tag, !!highlight]);
const hold = async (ms) => { const until = Math.min(Date.now() + ms, deadline); while (Date.now() < until) await page.waitForTimeout(Math.min(500, until - Date.now())); };

let failed = null;
try {
  // 1) Billing: find the row of this instance (label) and highlight it
  await page.goto(CFG.vastBillingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle();
  if (await findLabel(true)) {
    log('backcheck', `billing: row with ${CFG.tag} found`);
  } else notes.push(`WARNING: label ${CFG.tag} not visible on Billing page (${page.url()}) — bill may not be posted yet, or set VAST_BILLING_URL to the invoices/charges view`);
  await hold(billingHold);

  // 2) Instances: must be empty
  await page.goto(CFG.vastInstancesUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle();
  const still = await findLabel(false);
  if (still) notes.push(`WARNING: label ${CFG.tag} still visible on Instances page — instance not destroyed?`);
  else log('backcheck', 'instances: no instance with this label');
  await hold(instancesHold);
} catch (e) { failed = e; }

const video = page.video();
await ctx.close();
await browser.close();
if (failed) die(`recording aborted: ${failed.message}`);
const webm = await video.path();
log('backcheck', `raw recording ${webm} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// 3) webm -> mp4 H.264 1280x720, <= 60 s, <= 10 MB (crf 28 -> 32 -> 36)
async function probe(f) {
  const r = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', f]);
  const j = JSON.parse(r.stdout.toString() || '{}');
  return { codec: j.streams?.[0]?.codec_name, w: j.streams?.[0]?.width, h: j.streams?.[0]?.height, dur: Number(j.format?.duration) };
}
let ok = false;
for (const crf of [28, 32, 36]) {
  const r = await run('ffmpeg', ['-y', '-v', 'error', '-i', webm, '-t', String(MAX_SECONDS), '-an',
    '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=25',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { timeoutMs: 300000 });
  if (r.code !== 0) die(`ffmpeg failed: ${r.stderr}`);
  const size = fs.statSync(out).size;
  const p = await probe(out);
  log('backcheck', `crf ${crf}: ${(size / 1e6).toFixed(2)} MB · ${p.codec} ${p.w}x${p.h} · ${p.dur.toFixed(1)} s`);
  if (size <= MAX_BYTES && p.dur <= MAX_SECONDS && p.codec === 'h264' && p.w === 1280 && p.h === 720) { ok = true; break; }
}
fs.rmSync(tmpDir, { recursive: true, force: true });
for (const n of notes) log('backcheck', n);
if (!ok) die(`${out} does not meet the cap (H.264 1280x720, <= 60 s, <= 10 MB)`);
log('backcheck', `OK -> ${out}  (copy to evidence-live: evidence/live/vast_backcheck.mp4)`);
