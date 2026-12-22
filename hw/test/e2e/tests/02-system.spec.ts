import { expect, test } from '@playwright/test';
import { BASE_URL, STUDENT_TAG } from '../helpers/env';
import {
  countAllItemsAsReviewer,
  loginInNewContext,
  loginOnPage,
  readResultRow,
  resetDb,
  setDispatcherPaused,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import { makeJpegUpload } from '../helpers/fixtures';

test.describe('5.2 ระบบและ API ทดสอบ', () => {
  test('TC-SYS-1 ตรวจ /api/health, ความปลอดภัย API ทดสอบ, reset และหยุด/เปิด Dispatcher', async ({
    page,
    request,
  }) => {
    try {
      // (1) GET /api/health → 200 + {"status": "ok"}
      const healthRes = await request.get(`${BASE_URL}/api/health`);
      expect(healthRes.status()).toBe(200);
      const healthJson = (await healthRes.json()) as { status?: string };
      expect(healthJson.status).toBe('ok');

      // (2) ข-1 → staff1 ส่ง k1 → รอจบ OK
      await resetDb(request);
      await loginOnPage(page, 'staff1');
      const s1 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_k1.jpg')]);
      expect(s1.status).toBe(201);
      const items1 = await waitForFinalResults(page.request, 1);
      expect(items1[0].status).toBe('OK');

      // (3) API ทดสอบไม่มี header หรือ header ผิด → 403 ทั้ง 3 คำขอ, ข-6 ยัง 1
      const noHdrReset = await request.post(`${BASE_URL}/api/test/reset`);
      expect(noHdrReset.status(), 'reset ไม่มี header → 403').toBe(403);

      const badHdrReset = await request.post(`${BASE_URL}/api/test/reset`, {
        headers: { 'X-Test-Key': 'wrong-key' },
      });
      expect(badHdrReset.status(), 'reset header ผิด → 403').toBe(403);

      const noHdrDisp = await request.post(`${BASE_URL}/api/test/dispatcher`, {
        data: { paused: true },
      });
      expect(noHdrDisp.status(), 'dispatcher ไม่มี header → 403').toBe(403);

      expect(await countAllItemsAsReviewer(), 'ข-6: ข้อมูลต้องไม่ถูกล้างเมื่อ key ผิด').toBe(1);

      // (4) ข-1 ด้วย key ถูก → 200 และ ข-6 = 0
      await resetDb(request);
      expect(await countAllItemsAsReviewer(), 'ข-6: หลัง reset count ต้องเป็น 0').toBe(0);

      // (5) หยุด Dispatcher → ส่ง k2 → รอ 5 s → ต้องยัง QUEUED, seq="", attempts="0", urgent="false"
      await setDispatcherPaused(request, true);
      const s2 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_k2.jpg')]);
      expect(s2.status).toBe(201);

      await page.waitForTimeout(5_000);
      await page.goto('/results', { waitUntil: 'networkidle' });
      const rowQueued = await readResultRow(page, 'kA_f90_d100_k2.jpg');
      expect(rowQueued.status).toBe('QUEUED');
      expect(rowQueued.seq).toBe('');
      expect(rowQueued.attempts).toBe('0');
      expect(rowQueued.urgent).toBe('false');

      // (6) เปิด Dispatcher → รอ ≤ 10 s → k2 ได้ OK, seq="1", attempts="1"
      await setDispatcherPaused(request, false);
      await waitForFinalResults(page.request, 1, { timeoutMs: 10_000 });
      await page.reload({ waitUntil: 'networkidle' });
      const rowDone = await readResultRow(page, 'kA_f90_d100_k2.jpg');
      expect(rowDone.status).toBe('OK');
      expect(rowDone.seq).toBe('1');
      expect(rowDone.attempts).toBe('1');
    } finally {
      await setDispatcherPaused(request, false);
    }
  });

  test('TC-SYS-2 ตรวจ build-stamp ครบทั้ง 5 หน้า (tag, mode, commit hex, เวลา UTC ≤ 300 s)', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    const assertStamp = async (targetPage: typeof page, label: string) => {
      const stamp = targetPage.getByTestId('build-stamp');
      await expect(stamp, `${label}: ต้องเห็น build-stamp`).toBeVisible();
      const text = ((await stamp.textContent()) ?? '').trim();
      const nowMs = Date.now();

      expect(text, `${label}: ต้องมี STUDENT_TAG (${STUDENT_TAG})`).toContain(STUDENT_TAG);
      expect(text, `${label}: ต้องมี mode mock`).toContain('mock');

      // เวลา UTC ตาม FR-18 และห่างจากเวลาเครื่องทดสอบ ≤ 300 วินาที
      const timeMatch = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z/);
      expect(timeMatch, `${label}: ต้องมีเวลา UTC รูปแบบ ISO-8601`).not.toBeNull();
      const stampMs = Date.parse(timeMatch![0]);
      expect(Number.isNaN(stampMs), `${label}: เวลา UTC ต้องแปลงได้`).toBe(false);
      expect(
        Math.abs(nowMs - stampMs),
        `${label}: เวลา UTC (${timeMatch![0]}) ห่างเวลาเครื่องเกิน 300 วินาที`,
      ).toBeLessThanOrEqual(300_000);

      // commit สั้นต้องเป็นเลขฐานสิบหก 7–12 ตัวตาม FR-18 (ดูความเสี่ยง Q-1 ใน TEST-PLAN)
      // ใช้ expect.soft เพื่อตรวจครบทั้ง 5 หน้าและเก็บภาพครบในวิดีโอก่อนสรุปผลไม่ผ่าน
      const withoutTagAndTime = text.replace(STUDENT_TAG, '').replace(timeMatch![0], '');
      expect
        .soft(
          withoutTagAndTime,
          `${label}: commit สั้นต้องตรง /[0-9a-f]{7,12}/ (ข้อความจริง: "${text}")`,
        )
        .toMatch(/\b[0-9a-f]{7,12}\b/);
    };

    // 1. /login (ไม่ล็อกอิน)
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await assertStamp(page, '/login');

    // 2–3. /submit และ /results (staff1)
    await loginOnPage(page, 'staff1');
    await page.goto('/submit', { waitUntil: 'domcontentloaded' });
    await assertStamp(page, '/submit');
    await page.goto('/results', { waitUntil: 'domcontentloaded' });
    await assertStamp(page, '/results');

    // 4. /report (reviewer1)
    const reviewer = await loginInNewContext(browser, 'reviewer1');
    try {
      await reviewer.page.goto('/report', { waitUntil: 'domcontentloaded' });
      await assertStamp(reviewer.page, '/report');
    } finally {
      await reviewer.context.close();
    }

    // 5. /telemetry (admin1)
    const admin = await loginInNewContext(browser, 'admin1');
    try {
      await admin.page.goto('/telemetry', { waitUntil: 'domcontentloaded' });
      await assertStamp(admin.page, '/telemetry');
    } finally {
      await admin.context.close();
    }
  });
});
