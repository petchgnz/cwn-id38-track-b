#!/usr/bin/env node
// Panel 1 feeder: screenshot https://cloud.vast.ai/instances/ with YOUR Playwright storage state (VAST_STATE, kept outside
// the repo, never copied to the rented machine). Private data (e-mail, balance/credit, API keys) is blurred by injected
// CSS/JS before EVERY capture; a capture with any visible unblurred e-mail/key is discarded, never written.
// Output: $VAST_PNG (default app/dashboard/.out/vast.png), written atomically, read by server.mjs.
//   node vast_shot.mjs            loop every VAST_INTERVAL_S (default 20 s)
//   node vast_shot.mjs --once     single capture (exit code 0 = written)
import fs from 'node:fs';
import path from 'node:path';
import { CFG, requireVastState, privacyScript, loadPlaywright, log } from './lib/common.mjs';

const once = process.argv.includes('--once');
const headed = process.argv.includes('--headed');
const intervalMs = Math.max(10, Number(process.env.VAST_INTERVAL_S || 20)) * 1000;
const [vw, vh] = (process.env.VAST_VIEWPORT || '1100x500').split('x').map(Number);

const statePath = requireVastState();
const { chromium } = await loadPlaywright();
fs.mkdirSync(path.dirname(CFG.vastPng), { recursive: true });

const browser = await chromium.launch({ headless: !headed });
const ctx = await browser.newContext({ storageState: statePath, viewport: { width: vw, height: vh }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' });
await ctx.addInitScript(privacyScript());
const page = await ctx.newPage();

async function captureOnce() {
  await page.goto(CFG.vastInstancesUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const url = page.url();
  if (/login|signin|sign-in|auth/i.test(new URL(url).pathname)) throw new Error(`redirected to ${url} — VAST_STATE expired, log in again and re-save storage state`);
  // bring this exam's instance (label = STUDENT_TAG) into view
  const tagEl = page.getByText(CFG.tag, { exact: false }).first();
  const found = await tagEl.count().then((n) => n > 0).catch(() => false);
  if (found) await tagEl.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
  // inject/refresh blur right before the shot, then verify nothing private is visible
  await page.evaluate(privacyScript()); // no-op if the init script already ran; installs it otherwise
  await page.evaluate(() => window.__hwPrivacyScan());
  let leaks = await page.evaluate(() => window.__hwPrivacyLeaks());
  if (leaks) { await page.waitForTimeout(500); leaks = await page.evaluate(() => window.__hwPrivacyLeaks()); }
  if (leaks) throw new Error(`${leaks} visible e-mail/API-key text node(s) not blurred — frame discarded (add selectors via VAST_BLUR_SELECTORS)`);
  await page.waitForTimeout(150); // let the blur filter paint
  const tmp = CFG.vastPng + '.tmp.png';
  await page.screenshot({ path: tmp, type: 'png' });
  fs.renameSync(tmp, CFG.vastPng);
  log('vast', `wrote ${CFG.vastPng} (${found ? `label ${CFG.tag} visible` : `WARNING: label ${CFG.tag} not found on page`})`);
  return found;
}

let stop = false;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop = true; });
let failures = 0;
do {
  const t0 = Date.now();
  try { await captureOnce(); failures = 0; } catch (e) {
    failures++; log('vast', 'capture failed:', e.message);
    if (once) { await browser.close(); process.exit(1); }
  }
  if (once) break;
  const wait = Math.max(1000, intervalMs - (Date.now() - t0)) * (failures > 3 ? 2 : 1);
  for (let w = 0; w < wait && !stop; w += 250) await new Promise((r) => setTimeout(r, 250));
} while (!stop);
await browser.close();
