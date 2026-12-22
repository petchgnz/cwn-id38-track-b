import { expect, test } from '@playwright/test';
import { BASE_URL } from '../helpers/env';
import {
  getApiResults,
  loginInNewContext,
  loginOnPage,
  readResultRow,
  resetDb,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import { makeJpegUpload, makeNumberedJpegUploads } from '../helpers/fixtures';

test.describe('5.5 หน้าผลและการแก้ผล', () => {
  test('TC-RES-1 หน้า /results แสดงครบ 301 รายการในหน้าเดียว เรียงใหม่อยู่บน (staff1 และ reviewer1)', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    await resetDb(request);
    await loginOnPage(page, 'staff1');

    // ส่งชุดละ 30 × 10 ชุด แล้วส่งอีก 1 รายการ = 301 รายการ (รอ ข-4 ทุกชุดเพื่อให้ P < 200)
    for (let batch = 0; batch < 10; batch++) {
      const start = batch * 30 + 1;
      const end = start + 29;
      const files = makeNumberedJpegUploads('kA_f90_d100_r', start, end, 3);
      const res = await submitBatchViaUi(page, files, { urgent: false });
      expect(res.status, `ชุดที่ ${batch + 1} (${start}–${end}) ต้องได้ 201`).toBe(201);
      await waitForFinalResults(page.request, end, { timeoutMs: 60_000 });
    }

    const lastRes = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_r301.jpg')], {
      urgent: false,
    });
    expect(lastRes.status, 'ชุดสุดท้ายรายการที่ 301 ต้องได้ 201').toBe(201);
    await waitForFinalResults(page.request, 301, { timeoutMs: 60_000 });

    const assertAll301NewestFirst = async (targetPage: typeof page, roleLabel: string) => {
      await targetPage.goto('/results', { waitUntil: 'networkidle' });
      const rows = targetPage.locator('[data-testid="result-row"]');
      await expect(rows, `${roleLabel}: ต้องเห็น 301 แถวในหน้าเดียว (ไม่แบ่งหน้า)`).toHaveCount(301);
      await expect(targetPage.getByTestId('results-count')).toHaveText('301');

      const meta = await rows.evaluateAll((els) =>
        els.map((el) => ({
          id: Number(el.getAttribute('data-id')),
          item: el.getAttribute('data-item') ?? '',
        })),
      );
      expect(meta.length).toBe(301);
      for (let i = 0; i < meta.length - 1; i++) {
        expect(
          meta[i].id,
          `${roleLabel}: แถวที่ ${i} (id=${meta[i].id}) ต้องมากกว่าแถวถัดไป (id=${meta[i + 1].id})`,
        ).toBeGreaterThan(meta[i + 1].id);
      }
      expect(meta[0].item, `${roleLabel}: แถวบนสุดต้องเป็นรายการล่าสุด r301`).toBe(
        'kA_f90_d100_r301.jpg',
      );
      expect(meta[300].item, `${roleLabel}: แถวล่างสุดต้องเป็นรายการแรก r001`).toBe(
        'kA_f90_d100_r001.jpg',
      );
    };

    // ตรวจฝั่ง staff1
    await assertAll301NewestFirst(page, 'staff1');

    // ทำซ้ำด้วย reviewer1 ใน context ใหม่
    const reviewer = await loginInNewContext(browser, 'reviewer1');
    try {
      await assertAll301NewestFirst(reviewer.page, 'reviewer1');
    } finally {
      await reviewer.context.close();
    }
  });

  test('TC-G8-1 แก้ผลผ่านหน้า UI ที่ค่าขอบความยาวเหตุผลหลัง trim: 9 ปฏิเสธ · 10 และ 11 รับ', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    // staff1 ส่ง 3 ไฟล์ WARN
    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files = [
        makeJpegUpload('kA_f79_d100_o1.jpg'),
        makeJpegUpload('kA_f79_d100_o2.jpg'),
        makeJpegUpload('kA_f79_d100_o3.jpg'),
      ];
      const submitRes = await submitBatchViaUi(staff.page, files, { urgent: false });
      expect(submitRes.status).toBe(201);
      await waitForFinalResults(staff.page.request, 3);
    } finally {
      await staff.context.close();
    }

    // reviewer1 เปิด /results บน page หลักเพื่อบันทึก GIF ครบขั้นแก้ผล
    await loginOnPage(page, 'reviewer1');
    await page.goto('/results', { waitUntil: 'networkidle' });

    // o1: เหตุผล " 123456789 " (หลัง trim = 9 < 10) → ปฏิเสธ
    const o1Row = page.locator('[data-testid="result-row"][data-item="kA_f79_d100_o1.jpg"]');
    await o1Row.getByTestId('override-open').click();
    await expect(page.locator('[data-override-dialog="open"]')).toBeVisible();
    await page.getByTestId('override-status').selectOption('OK');
    await page.getByTestId('override-reason').fill(' 123456789 ');
    await page.getByTestId('override-submit').click();

    await expect(page.getByTestId('override-error'), 'o1 (9 ตัวหลัง trim): ต้องเห็น override-error').toBeVisible();
    await page.goto('/results', { waitUntil: 'networkidle' });
    const o1After = await readResultRow(page, 'kA_f79_d100_o1.jpg');
    expect(o1After.status, 'o1 ต้องยังเป็น WARN').toBe('WARN');
    expect(o1After.originalStatus).toBe('WARN');

    const apiAfterO1 = await getApiResults(page.request);
    const o1Api = apiAfterO1.items.find((it) => it.filename === 'kA_f79_d100_o1.jpg');
    expect(o1Api?.override_by, 'o1 override_by ต้องเป็น null').toBeNull();

    // o2: เหตุผล " 1234567890 " (หลัง trim = 10 ≥ 10) → รับ
    const o2Row = page.locator('[data-testid="result-row"][data-item="kA_f79_d100_o2.jpg"]');
    await o2Row.getByTestId('override-open').click();
    await expect(page.locator('[data-override-dialog="open"]')).toBeVisible();
    await page.getByTestId('override-status').selectOption('OK');
    await page.getByTestId('override-reason').fill(' 1234567890 ');
    await page.getByTestId('override-submit').click();
    await expect(page.locator('[data-override-dialog="open"]')).toHaveCount(0, { timeout: 15_000 });

    const beforeCheckMs = Date.now();
    await page.reload({ waitUntil: 'networkidle' });
    const o2After = await readResultRow(page, 'kA_f79_d100_o2.jpg');
    expect(o2After.status).toBe('OK');
    expect(o2After.originalStatus).toBe('WARN');
    expect(o2After.text, 'แถว o2 ต้องแสดงชื่อผู้แก้ reviewer1').toContain('reviewer1');

    const apiAfterO2 = await getApiResults(page.request);
    const o2Api = apiAfterO2.items.find((it) => it.filename === 'kA_f79_d100_o2.jpg');
    expect(o2Api?.override_by).toBe('reviewer1');
    expect(o2Api?.override_reason).toBe('1234567890');
    expect(o2Api?.override_at, 'o2 ต้องมี override_at').toBeTruthy();
    const o2AtMs = Date.parse(o2Api!.override_at!);
    expect(Number.isNaN(o2AtMs)).toBe(false);
    expect(Math.abs(beforeCheckMs - o2AtMs)).toBeLessThanOrEqual(120_000);

    // o3: เหตุผล " 12345678901 " (หลัง trim = 11 ≥ 10) → รับ
    const o3Row = page.locator('[data-testid="result-row"][data-item="kA_f79_d100_o3.jpg"]');
    await o3Row.getByTestId('override-open').click();
    await expect(page.locator('[data-override-dialog="open"]')).toBeVisible();
    await page.getByTestId('override-status').selectOption('OK');
    await page.getByTestId('override-reason').fill(' 12345678901 ');
    await page.getByTestId('override-submit').click();
    await expect(page.locator('[data-override-dialog="open"]')).toHaveCount(0, { timeout: 15_000 });

    await page.reload({ waitUntil: 'networkidle' });
    const o3After = await readResultRow(page, 'kA_f79_d100_o3.jpg');
    expect(o3After.status).toBe('OK');
    expect(o3After.originalStatus).toBe('WARN');
    expect(o3After.text).toContain('reviewer1');

    const apiAfterO3 = await getApiResults(page.request);
    const o3Api = apiAfterO3.items.find((it) => it.filename === 'kA_f79_d100_o3.jpg');
    expect(o3Api?.override_by).toBe('reviewer1');
    expect(o3Api?.override_reason).toBe('12345678901');
  });

  test('TC-G8-2 ตรวจ API override ฝั่ง server นับ Unicode code point หลัง trim และคง data-original-status เมื่อแก้ซ้ำ', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    // staff1 ส่ง p1, p2 (WARN)
    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files = [
        makeJpegUpload('kA_f79_d100_p1.jpg'),
        makeJpegUpload('kA_f79_d100_p2.jpg'),
      ];
      const submitRes = await submitBatchViaUi(staff.page, files, { urgent: false });
      expect(submitRes.status).toBe(201);
      await waitForFinalResults(staff.page.request, 2);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/results', { waitUntil: 'networkidle' });

    const initialApi = await getApiResults(page.request);
    const p1 = initialApi.items.find((it) => it.filename === 'kA_f79_d100_p1.jpg');
    const p2 = initialApi.items.find((it) => it.filename === 'kA_f79_d100_p2.jpg');
    expect(p1).toBeTruthy();
    expect(p2).toBeTruthy();

    // 4 กรณีที่ต้องถูกปฏิเสธด้วย 422 (นับ code point หลัง trim)
    const rejectCases: Array<{ label: string; reason: string }> = [
      { label: 'ASCII 9 ตัวหลัง trim', reason: ' 123456789 ' },
      { label: 'ไทย 9 code point (27 ไบต์)', reason: ' กขคงจฉชซฌ ' },
      { label: 'ไทยมีสระ/วรรณยุกต์ 9 code point', reason: ' แก้ผลแล้ว ' },
      { label: 'ช่องว่างล้วน 10 ตัว (trim = 0)', reason: '          ' },
    ];

    for (const tc of rejectCases) {
      const res = await page.request.post(`${BASE_URL}/api/items/${p1!.id}/override`, {
        data: { status: 'OK', reason: tc.reason },
      });
      expect(res.status(), `p1 (${tc.label}) ต้องได้ 422`).toBe(422);

      await page.reload({ waitUntil: 'networkidle' });
      const row = await readResultRow(page, 'kA_f79_d100_p1.jpg');
      expect(row.status, `p1 หลังถูกปฏิเสธ (${tc.label}) ต้องยัง WARN`).toBe('WARN');
      expect(row.originalStatus).toBe('WARN');
    }

    // ไทย 10 code point → 200
    const resThai10 = await page.request.post(`${BASE_URL}/api/items/${p1!.id}/override`, {
      data: { status: 'OK', reason: ' กขคงจฉชซฌญ ' },
    });
    expect(resThai10.status(), 'p1 ไทย 10 code point ต้องได้ 200').toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    const p1After10 = await readResultRow(page, 'kA_f79_d100_p1.jpg');
    expect(p1After10.status).toBe('OK');
    expect(p1After10.originalStatus).toBe('WARN');

    // " แก้ผลแล้ว! " (10 code point) → 200
    const resThaiTone10 = await page.request.post(`${BASE_URL}/api/items/${p1!.id}/override`, {
      data: { status: 'OK', reason: ' แก้ผลแล้ว! ' },
    });
    expect(resThaiTone10.status(), 'p1 " แก้ผลแล้ว! " (10 code point) ต้องได้ 200').toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    const p1AfterTone10 = await readResultRow(page, 'kA_f79_d100_p1.jpg');
    expect(p1AfterTone10.status).toBe('OK');
    expect(p1AfterTone10.originalStatus).toBe('WARN');

    // p2: แก้ครั้งแรกเป็น ALERT (15 code point) → 200
    const p2Alert = await page.request.post(`${BASE_URL}/api/items/${p2!.id}/override`, {
      data: { status: 'ALERT', reason: 'ตรวจสอบแล้วครับ' },
    });
    expect(p2Alert.status(), 'p2 แก้เป็น ALERT ต้องได้ 200').toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    const p2Row1 = await readResultRow(page, 'kA_f79_d100_p2.jpg');
    expect(p2Row1.status).toBe('ALERT');
    expect(p2Row1.originalStatus).toBe('WARN');

    // p2: แก้ครั้งที่สองเป็น OK → 200 และ data-original-status ยังต้องเป็น WARN
    const p2Ok = await page.request.post(`${BASE_URL}/api/items/${p2!.id}/override`, {
      data: { status: 'OK', reason: 'แก้กลับเป็นปกติแล้ว' },
    });
    expect(p2Ok.status(), 'p2 แก้ซ้ำเป็น OK ต้องได้ 200').toBe(200);
    await page.reload({ waitUntil: 'networkidle' });
    const p2Row2 = await readResultRow(page, 'kA_f79_d100_p2.jpg');
    expect(p2Row2.status).toBe('OK');
    expect(p2Row2.originalStatus, 'data-original-status ของ p2 ต้องคง WARN ไม่ถูกเขียนทับ').toBe('WARN');
  });
});
