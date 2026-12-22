import { expect, test, type Page } from '@playwright/test';
import {
  BASE_URL,
  PASSWORD,
  WRONG_PASSWORD,
  type TestUsername,
} from '../helpers/env';
import {
  countAllItemsAsReviewer,
  createApiContextForUser,
  getApiResults,
  loginInNewContext,
  loginOnPage,
  readResultRow,
  resetDb,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import { makeJpegUpload, readFixtureUpload } from '../helpers/fixtures';

test.describe('5.1 เข้าสู่ระบบและสิทธิ์', () => {
  test('TC-AUTH-1 ล็อกอิน 4 บัญชี เปิดหน้าที่มีสิทธิ์ และออกจากระบบได้ทุกบทบาท', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    const accounts: Array<{
      username: TestUsername;
      checks: Array<{ path: string; testid: string }>;
      useMainPage?: boolean;
    }> = [
      {
        username: 'staff1',
        checks: [{ path: '/submit', testid: 'submit-files' }],
        useMainPage: true,
      },
      {
        username: 'staff2',
        checks: [{ path: '/submit', testid: 'submit-files' }],
      },
      {
        username: 'reviewer1',
        checks: [
          { path: '/results', testid: 'results-table' },
          { path: '/report', testid: 'report-date' },
        ],
      },
      {
        username: 'admin1',
        checks: [{ path: '/telemetry', testid: 'telemetry-pending' }],
      },
    ];

    for (const acc of accounts) {
      const ctx = acc.useMainPage
        ? null
        : await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });
      const activePage: Page = acc.useMainPage ? page : await ctx!.newPage();

      try {
        await loginOnPage(activePage, acc.username, PASSWORD);
        expect(new URL(activePage.url()).pathname, `${acc.username}: ต้องออกจาก /login`).not.toBe('/login');
        await expect(activePage.getByTestId('login-error')).toHaveCount(0);

        for (const chk of acc.checks) {
          await activePage.goto(chk.path, { waitUntil: 'domcontentloaded' });
          expect(new URL(activePage.url()).pathname, `${acc.username}: เปิด ${chk.path}`).toBe(chk.path);
          await expect(activePage.getByTestId(chk.testid)).toBeVisible();
        }

        // ออกจากระบบแล้วเปิดหน้าเดิมซ้ำต้องจบที่ /login และ /api/auth/me ได้ 401
        const logoutBtn = activePage.getByRole('button', { name: 'ออกจากระบบ' });
        await expect(logoutBtn).toBeVisible();
        await logoutBtn.click();
        await activePage.waitForURL((u) => u.pathname === '/login', { timeout: 15_000 });

        await activePage.goto(acc.checks[0].path, { waitUntil: 'domcontentloaded' });
        expect(
          new URL(activePage.url()).pathname,
          `${acc.username}: หลัง logout เปิด ${acc.checks[0].path} ต้องกลับ /login`,
        ).toBe('/login');

        const meRes = await activePage.request.get(`${BASE_URL}/api/auth/me`);
        expect(meRes.status(), `${acc.username}: GET /api/auth/me หลัง logout ต้องได้ 401`).toBe(401);
      } finally {
        if (ctx) await ctx.close();
      }
    }
  });

  test('TC-AUTH-2 รหัสผ่านผิดและผู้ใช้ไม่มีจริงเข้าไม่ได้และได้ข้อความ error เดียวกัน', async ({
    page,
    request,
  }) => {
    await resetDb(request);

    // (ก) staff1 / Wrong-Pass
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('login-username').fill('staff1');
    await page.getByTestId('login-password').fill(WRONG_PASSWORD);
    await page.getByTestId('login-submit').click();

    const errEl = page.getByTestId('login-error');
    await expect(errEl).toBeVisible();
    const errWrongPass = ((await errEl.textContent()) ?? '').trim();
    expect(errWrongPass.length, '(ก) login-error ต้องไม่ว่าง').toBeGreaterThan(0);
    expect(new URL(page.url()).pathname, '(ก) URL ยังต้องเป็น /login').toBe('/login');

    // (ข) nobody / Hw-test-pass
    await page.getByTestId('login-username').fill('nobody');
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();

    await expect(errEl).toBeVisible();
    const errNobody = ((await errEl.textContent()) ?? '').trim();
    expect(errNobody.length, '(ข) login-error ต้องไม่ว่าง').toBeGreaterThan(0);
    expect(new URL(page.url()).pathname, '(ข) URL ยังต้องเป็น /login').toBe('/login');

    // ข้อความ (ก) = (ข) (ไม่เปิดเผยการมีอยู่ของบัญชี [A-7])
    expect(errNobody, 'ข้อความ error ของรหัสผิดกับผู้ใช้ไม่มีจริงต้องเหมือนกัน').toBe(errWrongPass);

    const meRes = await page.request.get(`${BASE_URL}/api/auth/me`);
    expect(meRes.status(), 'GET /api/auth/me โดยไม่มี session ต้องได้ 401').toBe(401);
  });

  test('TC-AUTH-3 ไม่ล็อกอินเข้า 4 หน้าและยิง API 6 เส้นทางไม่ได้ ไม่มีรายการถูกบันทึก', async ({
    page,
    request,
  }) => {
    await resetDb(request);

    // 4 หน้าต้องพากลับ /login
    for (const path of ['/submit', '/results', '/report', '/telemetry']) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(new URL(page.url()).pathname, `ไม่ล็อกอินเปิด ${path} ต้องจบที่ /login`).toBe('/login');
    }

    // 6 API ต้องได้ 401 หรือ 403 และไม่มี items ในคำตอบ
    const getChecks = ['/api/results', '/api/report', '/api/telemetry', '/api/report/csv'];
    for (const ep of getChecks) {
      const res = await page.request.get(`${BASE_URL}${ep}`);
      expect([401, 403], `GET ${ep} ต้องได้ 401 หรือ 403`).toContain(res.status());
      const text = await res.text();
      expect(text, `GET ${ep} ต้องไม่มี items`).not.toContain('"items"');
    }

    const file = readFixtureUpload('kA_f90_d100.jpg');
    const batchRes = await page.request.post(`${BASE_URL}/api/batches`, {
      multipart: {
        files: { name: file.name, mimeType: file.mimeType, buffer: file.buffer },
      },
    });
    expect([401, 403], 'POST /api/batches ไม่ล็อกอินต้องได้ 401 หรือ 403').toContain(batchRes.status());

    const overrideRes = await page.request.post(`${BASE_URL}/api/items/1/override`, {
      data: { status: 'OK', reason: 'ทดสอบไม่ล็อกอิน' },
    });
    expect([401, 403], 'POST /api/items/1/override ไม่ล็อกอินต้องได้ 401 หรือ 403').toContain(overrideRes.status());

    const totalCount = await countAllItemsAsReviewer();
    expect(totalCount, 'ข-6: count ต้องเป็น 0').toBe(0);
  });

  test('TC-G12-1 แยกข้อมูลตามร้าน (staff1/staff2) และผู้ตรวจทานเห็นทุกร้านพร้อมปุ่มแก้ผล', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    // staff1 ส่ง kA_f90_d100_s1.jpg
    await loginOnPage(page, 'staff1');
    const r1 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_s1.jpg')]);
    expect(r1.status).toBe(201);

    // staff2 ส่ง kA_f79_d100_s2.jpg
    const staff2 = await loginInNewContext(browser, 'staff2');
    const reviewer = await loginInNewContext(browser, 'reviewer1');
    try {
      const r2 = await submitBatchViaUi(staff2.page, [makeJpegUpload('kA_f79_d100_s2.jpg')]);
      expect(r2.status).toBe(201);

      // รอทั้ง 2 รายการจบสถานะสุดท้าย
      await waitForFinalResults(reviewer.page.request, 2);

      // staff1 เปิด /results
      await page.goto('/results', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('result-row')).toHaveCount(1);
      const s1Row = await readResultRow(page, 'kA_f90_d100_s1.jpg');
      expect(s1Row.unit).toBe('U1');
      await expect(page.getByTestId('override-open')).toHaveCount(0);

      // staff2 เปิด /results + GET /api/results
      await staff2.page.goto('/results', { waitUntil: 'networkidle' });
      await expect(staff2.page.getByTestId('result-row')).toHaveCount(1);
      const s2Row = await readResultRow(staff2.page, 'kA_f79_d100_s2.jpg');
      expect(s2Row.unit).toBe('U2');
      await expect(staff2.page.locator('[data-testid="result-row"][data-item="kA_f90_d100_s1.jpg"]')).toHaveCount(0);
      await expect(staff2.page.getByTestId('override-open')).toHaveCount(0);

      const s2Api = await getApiResults(staff2.page.request);
      expect(s2Api.count).toBe(1);
      expect(s2Api.items.some((it) => it.unit === 'U1')).toBe(false);

      // reviewer1 เปิด /results เห็น 2 แถว (U1 + U2) และมี override-open แถวละ 1 ปุ่ม
      await reviewer.page.goto('/results', { waitUntil: 'networkidle' });
      await expect(reviewer.page.getByTestId('result-row')).toHaveCount(2);
      const revU1 = await readResultRow(reviewer.page, 'kA_f90_d100_s1.jpg');
      const revU2 = await readResultRow(reviewer.page, 'kA_f79_d100_s2.jpg');
      expect(revU1.unit).toBe('U1');
      expect(revU2.unit).toBe('U2');
      await expect(reviewer.page.getByTestId('override-open')).toHaveCount(2);
    } finally {
      await staff2.context.close();
      await reviewer.context.close();
    }
  });

  test('TC-G12-2 ตารางสิทธิ์ 4 บัญชี × 4 หน้า (16 ช่อง) ตรงตามบทบาททุกช่อง', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);

    const matrix: Array<{
      username: TestUsername;
      useMainPage?: boolean;
      pages: Array<{ path: string; allowed: boolean; testid: string }>;
    }> = [
      {
        username: 'staff1',
        useMainPage: true,
        pages: [
          { path: '/submit', allowed: true, testid: 'submit-files' },
          { path: '/results', allowed: true, testid: 'results-table' },
          { path: '/report', allowed: false, testid: 'report-date' },
          { path: '/telemetry', allowed: false, testid: 'telemetry-pending' },
        ],
      },
      {
        username: 'staff2',
        pages: [
          { path: '/submit', allowed: true, testid: 'submit-files' },
          { path: '/results', allowed: true, testid: 'results-table' },
          { path: '/report', allowed: false, testid: 'report-date' },
          { path: '/telemetry', allowed: false, testid: 'telemetry-pending' },
        ],
      },
      {
        username: 'reviewer1',
        pages: [
          { path: '/submit', allowed: false, testid: 'submit-files' },
          { path: '/results', allowed: true, testid: 'results-table' },
          { path: '/report', allowed: true, testid: 'report-date' },
          { path: '/telemetry', allowed: false, testid: 'telemetry-pending' },
        ],
      },
      {
        username: 'admin1',
        pages: [
          { path: '/submit', allowed: false, testid: 'submit-files' },
          { path: '/results', allowed: false, testid: 'results-table' },
          { path: '/report', allowed: false, testid: 'report-date' },
          { path: '/telemetry', allowed: true, testid: 'telemetry-pending' },
        ],
      },
    ];

    for (const row of matrix) {
      const ctx = row.useMainPage
        ? null
        : await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });
      const activePage = row.useMainPage ? page : await ctx!.newPage();

      try {
        await loginOnPage(activePage, row.username);
        for (const cell of row.pages) {
          const resp = await activePage.goto(cell.path, { waitUntil: 'domcontentloaded' });
          const finalPath = new URL(activePage.url()).pathname;
          if (cell.allowed) {
            expect(finalPath, `${row.username} เปิด ${cell.path} ต้องเข้าได้`).toBe(cell.path);
            await expect(activePage.getByTestId(cell.testid)).toBeVisible();
          } else {
            const blocked = finalPath === '/login' || resp?.status() === 403;
            expect(
              blocked,
              `${row.username} เปิด ${cell.path} ต้องถูกกัน (จบที่ /login หรือ 403, ได้ path=${finalPath} status=${resp?.status()})`,
            ).toBe(true);
          }
        }
      } finally {
        if (ctx) await ctx.close();
      }
    }
  });

  test('TC-G12-3 สิทธิ์ระดับ API ทุกบทบาท (403 เมื่อไม่มีสิทธิ์ · 200 สำหรับตัวควบคุม)', async ({
    page,
    request,
  }) => {
    await resetDb(request);

    // staff1 ส่งรายการ WARN แล้วรอจบ เพื่อเก็บ id
    await loginOnPage(page, 'staff1');
    const upload = makeJpegUpload('kA_f79_d100_z1.jpg');
    const sub = await submitBatchViaUi(page, [upload]);
    expect(sub.status).toBe(201);

    const items = await waitForFinalResults(page.request, 1);
    const target = items[0];
    expect(target.status).toBe('WARN');
    const itemId = target.id;

    const staff2Api = await createApiContextForUser('staff2');
    const reviewerApi = await createApiContextForUser('reviewer1');
    const adminApi = await createApiContextForUser('admin1');

    const overrideBody = { status: 'OK', reason: 'ทดสอบสิทธิ์ร้านค้า' };
    const extraFile = makeJpegUpload('kA_f90_d100_forbidden.jpg');

    try {
      // staff1 ห้าม override / report / csv / telemetry
      expect(
        (await page.request.post(`${BASE_URL}/api/items/${itemId}/override`, { data: overrideBody })).status(),
        'staff1 POST override → 403',
      ).toBe(403);
      expect((await page.request.get(`${BASE_URL}/api/report`)).status(), 'staff1 GET /api/report → 403').toBe(403);
      expect((await page.request.get(`${BASE_URL}/api/report/csv`)).status(), 'staff1 GET /api/report/csv → 403').toBe(
        403,
      );
      expect((await page.request.get(`${BASE_URL}/api/telemetry`)).status(), 'staff1 GET /api/telemetry → 403').toBe(
        403,
      );

      // staff2 ห้าม override รายการของ U1
      expect(
        (await staff2Api.post(`/api/items/${itemId}/override`, { data: overrideBody })).status(),
        'staff2 POST override → 403',
      ).toBe(403);

      // admin1 ห้าม override / batches / results / report / csv · ตัวควบคุม telemetry → 200
      expect(
        (await adminApi.post(`/api/items/${itemId}/override`, { data: overrideBody })).status(),
        'admin1 POST override → 403',
      ).toBe(403);
      expect(
        (
          await adminApi.post('/api/batches', {
            multipart: { files: extraFile },
          })
        ).status(),
        'admin1 POST /api/batches → 403',
      ).toBe(403);
      expect((await adminApi.get('/api/results')).status(), 'admin1 GET /api/results → 403').toBe(403);
      expect((await adminApi.get('/api/report')).status(), 'admin1 GET /api/report → 403').toBe(403);
      expect((await adminApi.get('/api/report/csv')).status(), 'admin1 GET /api/report/csv → 403').toBe(403);
      expect((await adminApi.get('/api/telemetry')).status(), 'admin1 GET /api/telemetry → 200').toBe(200);

      // reviewer1 ห้าม batches / telemetry · ตัวควบคุม report & csv → 200
      expect(
        (
          await reviewerApi.post('/api/batches', {
            multipart: { files: extraFile },
          })
        ).status(),
        'reviewer1 POST /api/batches → 403',
      ).toBe(403);
      expect((await reviewerApi.get('/api/telemetry')).status(), 'reviewer1 GET /api/telemetry → 403').toBe(403);
      expect((await reviewerApi.get('/api/report')).status(), 'reviewer1 GET /api/report → 200').toBe(200);
      expect((await reviewerApi.get('/api/report/csv')).status(), 'reviewer1 GET /api/report/csv → 200').toBe(200);

      // ตรวจ ข-5 และ ข-6: รายการเดิมยัง WARN, override_by = null, count = 1
      await page.goto('/results', { waitUntil: 'networkidle' });
      const row = await readResultRow(page, 'kA_f79_d100_z1.jpg');
      expect(row.status).toBe('WARN');

      const allAfter = await getApiResults(reviewerApi);
      expect(allAfter.count, 'ข-6: count ยังต้องเป็น 1').toBe(1);
      expect(allAfter.items[0].override_by, 'override_by ต้องยังเป็น null').toBeNull();
    } finally {
      await staff2Api.dispose();
      await reviewerApi.dispose();
      await adminApi.dispose();
    }
  });
});
