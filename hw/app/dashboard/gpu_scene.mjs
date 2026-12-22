// ฉาก GPU สำหรับ evidence/gif (ขั้นที่ 6): อัดวิดีโอเว็บบนเครื่องเรา (โหมด GPU) ด้วย Playwright แล้วแปลงเป็น GIF ด้วย gif.sh
//   node gpu_scene.mjs e2e  <out.webm> <img1> ... <img10>   staff1 ส่ง 10 รายการ → /results จนได้สถานะ → admin1 เปิด /telemetry
//   node gpu_scene.mjs telemetry <out.webm> <seconds>       admin1 เปิด /telemetry ค้างไว้ (ระหว่าง load / failover)
// env: WEB_URL (default http://127.0.0.1:3430) · PASS (default Hw-test-pass)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const [mode, out, ...rest] = process.argv.slice(2);
const WEB = process.env.WEB_URL || 'http://127.0.0.1:3430';
const PASS = process.env.PASS || 'Hw-test-pass';
if (!mode || !out) { console.error('usage: gpu_scene.mjs e2e|telemetry <out.webm> ...'); process.exit(2); }

const vdir = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.vid-'));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: vdir, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
const t0 = Date.now();
const log = (...a) => console.log(`[scene +${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

async function login(user) {
  await page.goto(`${WEB}/login`);
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(PASS);
  await page.getByTestId('login-submit').click();
  await page.waitForLoadState('networkidle');
}

if (mode === 'e2e') {
  const files = rest;
  await login('staff1');
  await page.goto(`${WEB}/submit`);
  await page.getByTestId('submit-files').setInputFiles(files);
  await page.getByTestId('submit-send').click();
  await page.getByTestId('submit-success').waitFor({ timeout: 30000 });
  log('submitted', files.length);
  await page.goto(`${WEB}/results`);
  const names = files.map((f) => path.basename(f));
  for (let i = 0; i < 60; i++) {
    const done = await page.evaluate((names) => {
      const rows = [...document.querySelectorAll('[data-testid="result-row"]')];
      const mine = rows.filter((r) => names.some((n) => r.textContent.includes(n)));
      return mine.filter((r) => /^(OK|WARN|ALERT|INVALID|ERROR)$/.test(r.getAttribute('data-status') || '')).length;
    }, names);
    if (done >= names.length) { log('all done', done); break; }
    await page.waitForTimeout(1000);
    await page.reload();
  }
  await page.waitForTimeout(2500);
  const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="result-row"]')].slice(0, 10).map((r) => ({
    status: r.getAttribute('data-status'), request_id: r.getAttribute('data-request-id'), upstream: r.getAttribute('data-upstream'), text: r.textContent.slice(0, 80) })));
  fs.writeFileSync(out.replace(/\.webm$/, '.rows.json'), JSON.stringify(rows, null, 1));
  await ctx.clearCookies();
  await login('admin1');
  await page.goto(`${WEB}/telemetry`);
  await page.waitForTimeout(6000);
} else if (mode === 'telemetry') {
  const secs = Number(rest[0] || 30);
  await login('admin1');
  await page.goto(`${WEB}/telemetry`);
  log('telemetry open');
  await page.waitForTimeout(secs * 1000);
} else { console.error('unknown mode', mode); process.exit(2); }

const video = page.video();
await ctx.close();
await browser.close();
fs.renameSync(await video.path(), out);
fs.rmSync(vdir, { recursive: true, force: true });
log('saved', out);
