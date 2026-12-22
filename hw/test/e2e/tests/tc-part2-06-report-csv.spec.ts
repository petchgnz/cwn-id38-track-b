import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  bangkokDateOffset,
  bangkokDateString,
} from '../helpers/env';
import {
  createApiContextForUser,
  getApiResults,
  loginInNewContext,
  loginOnPage,
  readReportRow,
  resetDb,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import {
  makeJpegUpload,
  makeNumberedJpegUploads,
  readFixtureUpload,
  type UploadFilePayload,
} from '../helpers/fixtures';

async function downloadReportCsv(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByTestId('report-export-csv').click(),
  ]);
  const filePath = await download.path();
  expect(filePath, 'ต้องดาวน์โหลดไฟล์ CSV ได้').toBeTruthy();
  return fs.readFileSync(filePath!, 'utf8');
}

async function submitInChunksOf30(
  page: Page,
  files: UploadFilePayload[],
  waitApi = page.request,
): Promise<void> {
  let sent = 0;
  for (let i = 0; i < files.length; i += 30) {
    const chunk = files.slice(i, i + 30);
    const res = await submitBatchViaUi(page, chunk, { urgent: false });
    expect(res.status, `ส่งชุด ${i + 1}–${i + chunk.length} ต้องได้ 201`).toBe(201);
    sent += chunk.length;
  }
  await waitForFinalResults(waitApi, sent, { timeoutMs: 240_000 });
}

test.describe('5.6 รายงานรายวันและ CSV', () => {
  test('TC-G9-1 อัตราปกติ NA (ตัวหาร 0 + CSV) → 100.0 none → 50.0 red', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);
    const today = bangkokDateString();

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      await loginOnPage(page, 'reviewer1');

      // รอบ 1: 1 INVALID (49×80) + 1 ERROR (poison) → ตัวหาร = 0 → NA, none
      const r1 = await submitBatchViaUi(
        staff.page,
        [
          readFixtureUpload('s49/kA_f90_d100.jpg'),
          makeJpegUpload('kA_f90_d100_poison.jpg'),
        ],
        { urgent: false },
      );
      expect(r1.status).toBe(201);
      await waitForFinalResults(page.request, 2);

      await page.goto('/report', { waitUntil: 'networkidle' });
      const u1Round1 = await readReportRow(page, 'U1');
      expect(u1Round1.total).toBe('2');
      expect(u1Round1.nOk).toBe('0');
      expect(u1Round1.nWarn).toBe('0');
      expect(u1Round1.nAlert).toBe('0');
      expect(u1Round1.nInvalid).toBe('1');
      expect(u1Round1.nError).toBe('1');
      expect(u1Round1.okRate).toBe('NA');
      expect(u1Round1.alert).toBe('none');

      // ดาวน์โหลด CSV รอบแรก: แถว U1 ต้องตรง D,U1,2,0,0,0,1,1,NA
      const csvText = await downloadReportCsv(page);
      const csvLines = csvText.trim().split(/\r?\n/);
      expect(csvLines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
      expect(csvLines).toContain(`${today},U1,2,0,0,0,1,1,NA`);

      // รอบ 2: เพิ่ม OK 1 → 1/1 = 100.0, none, total = 3
      const r2 = await submitBatchViaUi(staff.page, [makeJpegUpload('kA_f90_d100_g1.jpg')], {
        urgent: false,
      });
      expect(r2.status).toBe(201);
      await waitForFinalResults(page.request, 3);

      await page.reload({ waitUntil: 'networkidle' });
      const u1Round2 = await readReportRow(page, 'U1');
      expect(u1Round2.total).toBe('3');
      expect(u1Round2.nOk).toBe('1');
      expect(u1Round2.nInvalid).toBe('1');
      expect(u1Round2.nError).toBe('1');
      expect(u1Round2.okRate).toBe('100.0');
      expect(u1Round2.alert).toBe('none');

      // รอบ 3: เพิ่ม WARN 1 → 1/2 = 50.0, red, total = 4
      const r3 = await submitBatchViaUi(staff.page, [makeJpegUpload('kA_f79_d100_g2.jpg')], {
        urgent: false,
      });
      expect(r3.status).toBe(201);
      await waitForFinalResults(page.request, 4);

      await page.reload({ waitUntil: 'networkidle' });
      const u1Round3 = await readReportRow(page, 'U1');
      expect(u1Round3.total).toBe('4');
      expect(u1Round3.nOk).toBe('1');
      expect(u1Round3.nWarn).toBe('1');
      expect(u1Round3.nAlert).toBe('0');
      expect(u1Round3.nInvalid).toBe('1');
      expect(u1Round3.nError).toBe('1');
      expect(u1Round3.okRate).toBe('50.0');
      expect(u1Round3.alert).toBe('red');
    } finally {
      await staff.context.close();
    }
  });

  test('TC-G9-2 สูตรอัตราปกติรวม ALERT ไม่นับ INVALID/ERROR และปัดครึ่งขึ้น 31.25 → 31.3', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    await resetDb(request);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files: UploadFilePayload[] = [
        ...makeNumberedJpegUploads('kA_f90_d100_h', 1, 5, 2),
        ...makeNumberedJpegUploads('kA_f79_d100_h', 1, 10, 2),
        makeJpegUpload('kA_f40_d100_h01.jpg'),
        readFixtureUpload('s49/kA_f90_d100.jpg'),
        makeJpegUpload('kA_f90_d100_poison_h.jpg'),
      ];
      expect(files.length).toBe(18);
      const res = await submitBatchViaUi(staff.page, files, { urgent: false });
      expect(res.status).toBe(201);
      await waitForFinalResults(staff.page.request, 18);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    const u1 = await readReportRow(page, 'U1');
    expect(u1.total).toBe('18');
    expect(u1.nOk).toBe('5');
    expect(u1.nWarn).toBe('10');
    expect(u1.nAlert).toBe('1');
    expect(u1.nInvalid).toBe('1');
    expect(u1.nError).toBe('1');
    expect(u1.okRate, '5 ÷ (5 + 10 + 1) × 100 = 31.25 → ปัดครึ่งขึ้น 31.3').toBe('31.3');
    expect(u1.alert).toBe('red');
  });

  test('TC-G9-3 วันเริ่มต้นของ /report และ report_date ตาม Asia/Bangkok และเลือกเมื่อวานไม่นับวันนี้', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);
    const today = bangkokDateString();
    const yesterday = bangkokDateOffset(-1);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const res = await submitBatchViaUi(staff.page, [makeJpegUpload('kA_f90_d100_d1.jpg')], {
        urgent: false,
      });
      expect(res.status).toBe(201);
      await waitForFinalResults(staff.page.request, 1);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    // ตรวจค่าเริ่มต้นของ report-date = วันนี้ Asia/Bangkok
    const dateInput = page.getByTestId('report-date');
    await expect(dateInput).toHaveValue(today);

    const u1Today = await readReportRow(page, 'U1');
    expect(u1Today.total).toBe('1');
    expect(u1Today.okRate).toBe('100.0');

    // ตรวจ report_date ของรายการจาก API
    const apiData = await getApiResults(page.request);
    const d1 = apiData.items.find((it) => it.filename === 'kA_f90_d100_d1.jpg');
    expect(d1?.report_date, 'report_date จาก API ต้องตรงวันนี้ตาม Asia/Bangkok').toBe(today);

    // เปลี่ยน report-date เป็นเมื่อวาน → ไม่นับรายการของวันนี้
    await dateInput.fill(yesterday);
    await page.waitForURL(
      (url) => url.pathname === '/report' && url.searchParams.get('date') === yesterday,
      { timeout: 15_000 },
    );
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('report-date')).toHaveValue(yesterday);

    const rowsYesterday = page.locator('[data-testid="report-row"]');
    const rowCount = await rowsYesterday.count();
    for (let i = 0; i < rowCount; i++) {
      const totalAttr = await rowsYesterday.nth(i).getAttribute('data-total');
      expect(totalAttr, 'วันเมื่อวานต้องไม่มีรายการของวันนี้').toBe('0');
    }
  });

  test('TC-G10-1 เส้นแดงค่าขอบต่ำกว่า: 146 OK / 49 WARN (146/195 = 74.9) → red', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    await resetDb(request);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files: UploadFilePayload[] = [
        ...makeNumberedJpegUploads('kA_f90_d100_a', 1, 146, 3),
        ...makeNumberedJpegUploads('kA_f79_d100_w', 1, 49, 3),
      ];
      expect(files.length).toBe(195);
      await submitInChunksOf30(staff.page, files);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    const u1 = await readReportRow(page, 'U1');
    expect(u1.total).toBe('195');
    expect(u1.nOk).toBe('146');
    expect(u1.nWarn).toBe('49');
    expect(u1.okRate).toBe('74.9');
    expect(u1.alert).toBe('red');
  });

  test('TC-G10-2 เส้นแดงค่าขอบเท่ากับ 75.0 none และเปลี่ยนเป็น 50.0 red หลังผู้ตรวจทานแก้ผล', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files: UploadFilePayload[] = [
        makeJpegUpload('kA_f90_d100_t1.jpg'),
        makeJpegUpload('kA_f90_d100_t2.jpg'),
        makeJpegUpload('kA_f90_d100_t3.jpg'),
        makeJpegUpload('kA_f79_d100_t1.jpg'),
      ];
      const res = await submitBatchViaUi(staff.page, files, { urgent: false });
      expect(res.status).toBe(201);
      await waitForFinalResults(staff.page.request, 4);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    // ก่อนแก้: 3/4 = 75.0 → none
    const before = await readReportRow(page, 'U1');
    expect(before.total).toBe('4');
    expect(before.nOk).toBe('3');
    expect(before.nWarn).toBe('1');
    expect(before.okRate).toBe('75.0');
    expect(before.alert).toBe('none');

    // แก้ kA_f90_d100_t1.jpg เป็น WARN ผ่าน UI
    await page.goto('/results', { waitUntil: 'networkidle' });
    const row = page.locator('[data-testid="result-row"][data-item="kA_f90_d100_t1.jpg"]');
    await row.getByTestId('override-open').click();
    await expect(page.locator('[data-override-dialog="open"]')).toBeVisible();
    await page.getByTestId('override-status').selectOption('WARN');
    await page.getByTestId('override-reason').fill('ทดสอบรายงานหลังแก้ผล');
    await page.getByTestId('override-submit').click();
    await expect(page.locator('[data-override-dialog="open"]')).toHaveCount(0, { timeout: 15_000 });

    // หลังแก้: 2/4 = 50.0 → red, total ยัง 4
    await page.goto('/report', { waitUntil: 'networkidle' });
    const after = await readReportRow(page, 'U1');
    expect(after.total).toBe('4');
    expect(after.nOk).toBe('2');
    expect(after.nWarn).toBe('2');
    expect(after.okRate).toBe('50.0');
    expect(after.alert).toBe('red');
  });

  test('TC-G10-3 เส้นแดงค่าขอบสูงกว่า: 148 OK / 49 WARN (148/197 = 75.1) → none', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    await resetDb(request);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      const files: UploadFilePayload[] = [
        ...makeNumberedJpegUploads('kA_f90_d100_a', 1, 148, 3),
        ...makeNumberedJpegUploads('kA_f79_d100_w', 1, 49, 3),
      ];
      expect(files.length).toBe(197);
      await submitInChunksOf30(staff.page, files);
    } finally {
      await staff.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    const u1 = await readReportRow(page, 'U1');
    expect(u1.total).toBe('197');
    expect(u1.nOk).toBe('148');
    expect(u1.nWarn).toBe('49');
    expect(u1.okRate).toBe('75.1');
    expect(u1.alert).toBe('none');
  });

  test('TC-G11-1 ส่งออก CSV ครบหัวคอลัมน์และตัวเลขตรง report-row ทั้ง U1 และ U2', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);
    const today = bangkokDateString();

    const s1 = await loginInNewContext(browser, 'staff1');
    const s2 = await loginInNewContext(browser, 'staff2');
    const reviewerApi = await createApiContextForUser('reviewer1');
    try {
      // U1: OK 2 + WARN 2
      const r1 = await submitBatchViaUi(
        s1.page,
        [
          makeJpegUpload('kA_f90_d100_c1.jpg'),
          makeJpegUpload('kA_f90_d100_c2.jpg'),
          makeJpegUpload('kA_f79_d100_c1.jpg'),
          makeJpegUpload('kA_f79_d100_c2.jpg'),
        ],
        { urgent: false },
      );
      expect(r1.status).toBe(201);

      // U2: OK 1 + ALERT 1 + INVALID 1 + ERROR 1
      const r2 = await submitBatchViaUi(
        s2.page,
        [
          makeJpegUpload('kA_f90_d100_c3.jpg'),
          makeJpegUpload('kA_f40_d100_c1.jpg'),
          readFixtureUpload('s49/kA_f90_d100.jpg'),
          makeJpegUpload('kA_f90_d100_poison_c.jpg'),
        ],
        { urgent: false },
      );
      expect(r2.status).toBe(201);

      await waitForFinalResults(reviewerApi, 8);
    } finally {
      await reviewerApi.dispose();
      await s1.context.close();
      await s2.context.close();
    }

    await loginOnPage(page, 'reviewer1');
    await page.goto('/report', { waitUntil: 'networkidle' });

    const u1 = await readReportRow(page, 'U1');
    const u2 = await readReportRow(page, 'U2');

    const csvText = await downloadReportCsv(page);
    const lines = csvText.trim().split(/\r?\n/);
    expect(lines[0], 'บรรทัดแรก CSV ต้องตรงตาม BR-G11').toBe(
      'date,unit,total,ok,warn,alert,invalid,error,ok_rate',
    );
    expect(lines.length, 'CSV ต้องมีหัว 1 บรรทัด + ข้อมูล 2 บรรทัด (U1, U2)').toBe(3);

    const dataLines = lines.slice(1);
    const expectedU1 = `${today},U1,4,2,2,0,0,0,50.0`;
    const expectedU2 = `${today},U2,4,1,0,1,1,1,50.0`;
    expect(dataLines).toContain(expectedU1);
    expect(dataLines).toContain(expectedU2);

    // เทียบทุกช่องของ CSV กับ report-row ของหน่วยเดียวกัน
    const rowByUnit = { U1: u1, U2: u2 };
    for (const line of dataLines) {
      const [dateCol, unit, total, ok, warn, alert, invalid, error, okRate] = line.split(',');
      expect(dateCol).toBe(today);
      const dom = rowByUnit[unit as 'U1' | 'U2'];
      expect(dom, `ต้องมี report-row ของ ${unit}`).toBeTruthy();
      expect(total).toBe(dom.total);
      expect(ok).toBe(dom.nOk);
      expect(warn).toBe(dom.nWarn);
      expect(alert).toBe(dom.nAlert);
      expect(invalid).toBe(dom.nInvalid);
      expect(error).toBe(dom.nError);
      expect(okRate).toBe(dom.okRate);
    }
  });
});
