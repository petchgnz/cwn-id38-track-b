import { expect, test } from '@playwright/test';
import { BASE_URL, REQUEST_ID_RE } from '../helpers/env';
import {
  countAllItemsAsReviewer,
  getApiResults,
  loginInNewContext,
  loginOnPage,
  readResultRow,
  resetDb,
  setDispatcherPaused,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import {
  fixturePath,
  makeJpegUpload,
  makeNumberedJpegUploads,
  readFixtureUpload,
} from '../helpers/fixtures';
import { countNginxLogLines, waitForNewNginxLogEntries } from '../helpers/nginx-log';

test.describe('5.3 ส่งชุด คิว ลองซ้ำ และเพดาน', () => {
  test('TC-G1-1 ขนาดชุดนอกช่วง (0 ไฟล์ผ่าน UI/API และ 31 ไฟล์) ปฏิเสธทั้งชุดและไม่บันทึก', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    await loginOnPage(page, 'staff1');
    await page.goto('/submit', { waitUntil: 'domcontentloaded' });

    // (ก) คลิก submit-send โดยไม่เลือกไฟล์: submit-error มองเห็น และถ้ามี POST /api/batches ต้องได้ 422 [A-3]
    const observedBatchStatuses: number[] = [];
    const onResp = (resp: { url: () => string; request: () => { method: () => string }; status: () => number }) => {
      try {
        if (new URL(resp.url()).pathname === '/api/batches' && resp.request().method() === 'POST') {
          observedBatchStatuses.push(resp.status());
        }
      } catch {
        // ignore
      }
    };
    page.on('response', onResp);
    await page.getByTestId('submit-send').click();
    await expect(page.getByTestId('submit-error')).toBeVisible({ timeout: 10_000 });
    page.off('response', onResp);
    for (const code of observedBatchStatuses) {
      expect(code, '(ก) ถ้ามีการยิง POST /api/batches ด้วย 0 ไฟล์ต้องได้ 422').toBe(422);
    }

    // (ข) ยิง API multipart ไม่มีไฟล์ตรง → 422
    const apiEmptyRes = await page.request.post(`${BASE_URL}/api/batches`, {
      multipart: { urgent: 'false' },
    });
    expect(apiEmptyRes.status(), '(ข) POST /api/batches ไม่มีไฟล์ต้องได้ 422').toBe(422);

    // (ค) ส่ง 31 ไฟล์ → 422 + submit-error
    const files31 = makeNumberedJpegUploads('kA_f90_d100_', 1, 31, 2);
    const res31 = await submitBatchViaUi(page, files31);
    expect(res31.status, '(ค) 31 ไฟล์ต้องได้ 422').toBe(422);
    expect(res31.errorText).toBeTruthy();

    // ข-6: ไม่บันทึกแม้ 30 ไฟล์แรก
    expect(await countAllItemsAsReviewer(), 'ข-6: count ต้องเป็น 0').toBe(0);
  });

  test('TC-G1-2 ขนาดชุดค่าขอบรับได้ (1 · 29 · 30) ครบ 60 รายการ seq 1–60 ไม่ซ้ำไม่ขาด และจบใน 60 s', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    await loginOnPage(page, 'staff1');

    // ชุด 1 ไฟล์
    const r1 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_a', 1, 1, 2));
    expect(r1.status).toBe(201);
    await waitForFinalResults(page.request, 1);

    // ชุด 29 ไฟล์ (รอคิวว่างก่อนจับเวลาชุด 30)
    const r29 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_b', 1, 29, 2));
    expect(r29.status).toBe(201);
    await waitForFinalResults(page.request, 30);

    // ชุด 30 ไฟล์ จับเวลา t0 ตอนได้ 201 (NFR-08: ≤ 60 s)
    const r30 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_c', 1, 30, 2));
    expect(r30.status).toBe(201);
    const t0 = Date.now();

    await waitForFinalResults(page.request, 60, { timeoutMs: 60_000 });
    const elapsedMs = Date.now() - t0;
    expect(elapsedMs, `ชุด 30 รายการต้องจบใน 60 s (ใช้ไป ${elapsedMs} ms)`).toBeLessThanOrEqual(60_000);

    expect(await countAllItemsAsReviewer(), 'ข-6: รวมต้องได้ 60 รายการ').toBe(60);

    await page.goto('/results', { waitUntil: 'networkidle' });
    const rows = page.getByTestId('result-row');
    await expect(rows).toHaveCount(60);

    const seqs: number[] = [];
    for (let i = 0; i < 60; i++) {
      const row = rows.nth(i);
      expect(await row.getAttribute('data-status')).toBe('OK');
      expect(await row.getAttribute('data-attempts')).toBe('1');
      seqs.push(Number(await row.getAttribute('data-seq')));
    }
    seqs.sort((a, b) => a - b);
    const expectedSeqs = Array.from({ length: 60 }, (_, idx) => idx + 1);
    expect(seqs, 'data-seq ทั้ง 60 แถวต้องเป็น {1..60} ไม่ซ้ำไม่ขาด').toEqual(expectedSeqs);
  });

  test('TC-G2-1 ขนาดไฟล์ PNG ค่าขอบรับได้ (5,242,879 และ 5,242,880 ไบต์) ผ่านและอ่าน S=60 ได้จริง', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    await loginOnPage(page, 'staff1');

    // ชุด A: size_under.png + kA_f90_d100_a.jpg
    const resA = await submitBatchViaUi(page, [
      fixturePath('size_under.png'),
      makeJpegUpload('kA_f90_d100_a.jpg'),
    ]);
    expect(resA.status, 'ชุด A (5,242,879 B) ต้องได้ 201').toBe(201);

    // ชุด B: size_exact.png + kA_f90_d100_b.jpg
    const resB = await submitBatchViaUi(page, [
      fixturePath('size_exact.png'),
      makeJpegUpload('kA_f90_d100_b.jpg'),
    ]);
    expect(resB.status, 'ชุด B (5,242,880 B) ต้องได้ 201').toBe(201);

    const items = await waitForFinalResults(page.request, 4);
    expect(await countAllItemsAsReviewer()).toBe(4);

    await page.goto('/results', { waitUntil: 'networkidle' });
    for (const pngName of ['size_under.png', 'size_exact.png']) {
      const row = await readResultRow(page, pngName);
      expect(row.status).toBe('OK');

      const apiItem = items.find((it) => it.filename === pngName);
      expect(apiItem, `API ต้องมี ${pngName}`).toBeTruthy();
      expect(apiItem!.short_side_px, `${pngName}: short_side_px ต้องเป็น 60`).toBe(60);
      expect(apiItem!.answer?.category).toBe('Apparel');
      expect(apiItem!.answer?.conf_pct).toBe(90);
      expect(apiItem!.answer?.desc_len).toBe(100);
    }
  });

  test('TC-G2-2 ไฟล์เกิน 5 MB และไฟล์ผิดชนิด (magic bytes ไม่ใช่ JPG/PNG) ปฏิเสธทั้งชุดและไม่บันทึก', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    await loginOnPage(page, 'staff1');

    const cases = [
      { label: 'ชุด C (5,242,881 B)', badFile: 'size_over.png' },
      { label: 'ชุด D (fake.jpg)', badFile: 'fake.jpg' },
      { label: 'ชุด E (doc.pdf)', badFile: 'doc.pdf' },
    ];

    for (const c of cases) {
      const res = await submitBatchViaUi(page, [
        readFixtureUpload(c.badFile),
        readFixtureUpload('kA_f90_d100.jpg'),
      ]);
      expect(res.status, `${c.label}: ต้องได้ 422`).toBe(422);
      expect(res.errorText, `${c.label}: submit-error ต้องระบุชื่อไฟล์ ${c.badFile}`).toContain(c.badFile);
      expect(await countAllItemsAsReviewer(), `${c.label}: ข-6 ต้องเป็น 0`).toBe(0);
    }
  });

  test('TC-G3-1 งานด่วนค่าขอบ 4 · 5 รับและ 6 ปฏิเสธทั้งชุด พร้อมตรวจ data-urgent', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    await loginOnPage(page, 'staff1');

    // ด่วน 4 → 201
    const u4 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_a', 1, 4, 1), {
      urgent: true,
    });
    expect(u4.status).toBe(201);

    // ด่วน 5 → 201
    const u5 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_b', 1, 5, 1), {
      urgent: true,
    });
    expect(u5.status).toBe(201);

    // ด่วน 6 → 422 + submit-error
    const u6 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_c', 1, 6, 1), {
      urgent: true,
    });
    expect(u6.status).toBe(422);
    expect(u6.errorText).toBeTruthy();

    // ปกติ 1 → 201
    const n1 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_01.jpg')], {
      urgent: false,
    });
    expect(n1.status).toBe(201);

    await waitForFinalResults(page.request, 10);
    expect(await countAllItemsAsReviewer()).toBe(10);

    await page.goto('/results', { waitUntil: 'networkidle' });
    const rows = page.getByTestId('result-row');
    await expect(rows).toHaveCount(10);

    let urgentCount = 0;
    let normalCount = 0;
    for (let i = 0; i < 10; i++) {
      const row = rows.nth(i);
      expect(await row.getAttribute('data-status')).toBe('OK');
      const isUrgent = await row.getAttribute('data-urgent');
      if (isUrgent === 'true') urgentCount++;
      else if (isUrgent === 'false') normalCount++;
    }
    expect(urgentCount, 'ต้องมีแถวด่วน 9 แถว').toBe(9);
    expect(normalCount, 'ต้องมีแถวปกติ 1 แถว').toBe(1);
  });

  test('TC-G4-1 ลำดับการหยิบ 4 : 1 (ปกติ 10 + ด่วน 5 + ด่วน 5) ตรงตาม data-seq 1–20', async ({
    page,
    request,
  }) => {
    try {
      await resetDb(request);
      await setDispatcherPaused(request, true);
      await loginOnPage(page, 'staff1');

      const n10 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_n', 1, 10, 2), {
        urgent: false,
      });
      expect(n10.status).toBe(201);

      const u1 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_u', 1, 5, 2), {
        urgent: true,
      });
      expect(u1.status).toBe(201);

      const u2 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_u', 6, 10, 2), {
        urgent: true,
      });
      expect(u2.status).toBe(201);

      await setDispatcherPaused(request, false);
      await waitForFinalResults(page.request, 20);

      await page.goto('/results', { waitUntil: 'networkidle' });
      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(20);

      const ordered: Array<{ seq: number; item: string; urgent: boolean; status: string }> = [];
      for (let i = 0; i < 20; i++) {
        const r = rows.nth(i);
        ordered.push({
          seq: Number(await r.getAttribute('data-seq')),
          item: (await r.getAttribute('data-item')) ?? '',
          urgent: (await r.getAttribute('data-urgent')) === 'true',
          status: (await r.getAttribute('data-status')) ?? '',
        });
      }
      ordered.sort((a, b) => a.seq - b.seq);

      const expectedOrder = [
        'kA_f90_d100_u01.jpg',
        'kA_f90_d100_u02.jpg',
        'kA_f90_d100_u03.jpg',
        'kA_f90_d100_u04.jpg',
        'kA_f90_d100_n01.jpg',
        'kA_f90_d100_u05.jpg',
        'kA_f90_d100_u06.jpg',
        'kA_f90_d100_u07.jpg',
        'kA_f90_d100_u08.jpg',
        'kA_f90_d100_n02.jpg',
        'kA_f90_d100_u09.jpg',
        'kA_f90_d100_u10.jpg',
        'kA_f90_d100_n03.jpg',
        'kA_f90_d100_n04.jpg',
        'kA_f90_d100_n05.jpg',
        'kA_f90_d100_n06.jpg',
        'kA_f90_d100_n07.jpg',
        'kA_f90_d100_n08.jpg',
        'kA_f90_d100_n09.jpg',
        'kA_f90_d100_n10.jpg',
      ];

      expect(ordered.map((x) => x.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(ordered.map((x) => x.item), 'ลำดับ data-seq 1–20 ต้องตรงตามกติกา 4:1').toEqual(expectedOrder);

      // ตรวจซ้ำแบบกติกา: ไม่มีด่วนติดกัน > 4 ขณะมีปกติรอ และด่วนทั้ง 10 อยู่ก่อน n03 (seq 13)
      let remainingNormal = 10;
      let urgentStreak = 0;
      for (const x of ordered) {
        if (x.urgent) {
          urgentStreak++;
          if (remainingNormal > 0) {
            expect(urgentStreak, `seq ${x.seq}: ห้ามหยิบด่วนติดกันเกิน 4 ขณะมีปกติรอ`).toBeLessThanOrEqual(4);
          }
        } else {
          urgentStreak = 0;
          remainingNormal--;
        }
      }
      const n03Seq = ordered.find((x) => x.item === 'kA_f90_d100_n03.jpg')!.seq;
      const maxUrgentSeq = Math.max(...ordered.filter((x) => x.urgent).map((x) => x.seq));
      expect(maxUrgentSeq).toBeLessThan(n03Seq);
    } finally {
      await setDispatcherPaused(request, false);
    }
  });

  test('TC-G4-2 ไม่มีปกติรอ หยิบด่วนติดกันเกิน 4 ได้ตามลำดับที่รับ (seq 1–6)', async ({
    page,
    request,
  }) => {
    try {
      await resetDb(request);
      await setDispatcherPaused(request, true);
      await loginOnPage(page, 'staff1');

      const u5 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_u', 1, 5, 2), {
        urgent: true,
      });
      expect(u5.status).toBe(201);

      const u1 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_u06.jpg')], {
        urgent: true,
      });
      expect(u1.status).toBe(201);

      await setDispatcherPaused(request, false);
      await waitForFinalResults(page.request, 6);

      await page.goto('/results', { waitUntil: 'networkidle' });
      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(6);

      const ordered: Array<{ seq: number; item: string; urgent: string; status: string }> = [];
      for (let i = 0; i < 6; i++) {
        const r = rows.nth(i);
        ordered.push({
          seq: Number(await r.getAttribute('data-seq')),
          item: (await r.getAttribute('data-item')) ?? '',
          urgent: (await r.getAttribute('data-urgent')) ?? '',
          status: (await r.getAttribute('data-status')) ?? '',
        });
      }
      ordered.sort((a, b) => a.seq - b.seq);

      expect(ordered.map((x) => x.seq)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(ordered.map((x) => x.item)).toEqual([
        'kA_f90_d100_u01.jpg',
        'kA_f90_d100_u02.jpg',
        'kA_f90_d100_u03.jpg',
        'kA_f90_d100_u04.jpg',
        'kA_f90_d100_u05.jpg',
        'kA_f90_d100_u06.jpg',
      ]);
      for (const x of ordered) {
        expect(x.urgent).toBe('true');
        expect(x.status).toBe('OK');
      }
    } finally {
      await setDispatcherPaused(request, false);
    }
  });

  test('TC-G5-1 ลองซ้ำ 3 ครั้ง: good (1), fail2 (3→OK), poison (3→ERROR) และล็อก NGINX เพิ่ม 7 บรรทัด', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    const logStart = countNginxLogLines();

    await loginOnPage(page, 'staff1');
    const sub = await submitBatchViaUi(page, [
      fixturePath('kA_f90_d100_good.jpg'),
      fixturePath('kA_f90_d100_fail2.jpg'),
      fixturePath('kA_f90_d100_poison.jpg'),
    ]);
    expect(sub.status).toBe(201);

    await waitForFinalResults(page.request, 3);
    await page.goto('/results', { waitUntil: 'networkidle' });

    const assertRows = async () => {
      const good = await readResultRow(page, 'kA_f90_d100_good.jpg');
      expect(good.status).toBe('OK');
      expect(good.attempts).toBe('1');

      const fail2 = await readResultRow(page, 'kA_f90_d100_fail2.jpg');
      expect(fail2.status).toBe('OK');
      expect(fail2.attempts).toBe('3');
      expect(fail2.originalStatus).toBe('OK');

      const poison = await readResultRow(page, 'kA_f90_d100_poison.jpg');
      expect(poison.status).toBe('ERROR');
      expect(poison.attempts).toBe('3');
      expect(poison.originalStatus).toBe('ERROR');
    };

    await assertRows();

    // รออีก 5 s แล้วตรวจซ้ำ: attempts ต้องไม่เกิน 3
    await page.waitForTimeout(5_000);
    await page.reload({ waitUntil: 'networkidle' });
    await assertRows();

    // ข-7: ล็อก POST /v1/chat/completions เพิ่ม 1 + 3 + 3 = 7 บรรทัด (200×2, 500×5)
    const entries = await waitForNewNginxLogEntries(
      logStart,
      7,
      (e) => e.method === 'POST' && e.uri === '/v1/chat/completions',
    );
    expect(entries.length, 'ล็อก POST /v1/chat/completions ต้องเพิ่ม 7 บรรทัดพอดี').toBe(7);
    expect(entries.filter((e) => e.status === 200).length, 'status 200 ต้องมี 2 บรรทัด').toBe(2);
    expect(entries.filter((e) => e.status === 500).length, 'status 500 ต้องมี 5 บรรทัด').toBe(5);
  });

  test('TC-ERR-1 รายการ poison หยุดที่ 3 ครั้ง (ไม่มีครั้งที่ 4) และส่งไฟล์เดิมซ้ำเป็นชุดใหม่ได้', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    const logStart = countNginxLogLines();

    await loginOnPage(page, 'staff1');

    // ส่งครั้งที่ 1
    const sub1 = await submitBatchViaUi(page, [fixturePath('kA_f90_d100_poison.jpg')]);
    expect(sub1.status).toBe(201);

    await waitForFinalResults(page.request, 1);
    await page.waitForTimeout(5_000);

    await page.goto('/results', { waitUntil: 'networkidle' });
    const row1 = await readResultRow(page, 'kA_f90_d100_poison.jpg');
    expect(row1.status).toBe('ERROR');
    expect(row1.attempts).toBe('3');
    const id1 = Number(row1.id);
    expect(id1).toBeGreaterThan(0);

    const logsAfter1 = await waitForNewNginxLogEntries(
      logStart,
      3,
      (e) => e.method === 'POST' && e.uri === '/v1/chat/completions',
    );
    expect(logsAfter1.length, 'รอบแรกต้องยิง 3 ครั้งพอดี (ไม่มีครั้งที่ 4)').toBe(3);
    expect(logsAfter1.every((e) => e.status === 500)).toBe(true);

    // ส่งไฟล์เดิมใหม่เป็นชุดที่ 2 [A-5]
    const sub2 = await submitBatchViaUi(page, [fixturePath('kA_f90_d100_poison.jpg')]);
    expect(sub2.status).toBe(201);

    // รอจนมี 2 แถว และแถวที่ data-id > id1 ได้สถานะสุดท้าย
    const allItems = await waitForFinalResults(page.request, 2);
    const secondItem = allItems.find((it) => Number(it.id) > id1);
    expect(secondItem, 'ต้องมีแถวใหม่ที่ id > id1').toBeTruthy();

    expect(await countAllItemsAsReviewer(), 'ข-6: count ต้องเป็น 2').toBe(2);

    await page.goto('/results', { waitUntil: 'networkidle' });
    const row2 = await readResultRow(page, 'kA_f90_d100_poison.jpg', { dataId: secondItem!.id });
    expect(row2.item).toBe('kA_f90_d100_poison.jpg');
    expect(row2.status).toBe('ERROR');
    expect(row2.attempts).toBe('3');

    const logsAfter2 = await waitForNewNginxLogEntries(
      logStart,
      6,
      (e) => e.method === 'POST' && e.uri === '/v1/chat/completions',
    );
    expect(logsAfter2.length, 'ล็อกรวม 2 รอบต้องมี 6 บรรทัด').toBe(6);
    expect(logsAfter2.every((e) => e.status === 500)).toBe(true);
  });

  test('TC-ERR-2 รายการ fail2 สำเร็จครั้งที่ 3 และ data-request-id / data-upstream ตรงกับบรรทัด 200 ใน NGINX log', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    const logStart = countNginxLogLines();

    await loginOnPage(page, 'staff1');
    const sub = await submitBatchViaUi(page, [fixturePath('kA_f90_d100_fail2.jpg')]);
    expect(sub.status).toBe(201);

    const items = await waitForFinalResults(page.request, 1);
    const apiItem = items[0];
    expect(apiItem.answer?.category).toBe('Apparel');
    expect(apiItem.answer?.conf_pct).toBe(90);
    expect(apiItem.answer?.desc_len).toBe(100);

    await page.goto('/results', { waitUntil: 'networkidle' });
    const row = await readResultRow(page, 'kA_f90_d100_fail2.jpg');
    expect(row.status).toBe('OK');
    expect(row.attempts).toBe('3');

    const entries = await waitForNewNginxLogEntries(
      logStart,
      3,
      (e) => e.method === 'POST' && e.uri === '/v1/chat/completions',
    );
    expect(entries.length, 'fail2 ต้องมีล็อก 3 บรรทัด').toBe(3);

    const sorted = [...entries].sort((a, b) => a.msec - b.msec);
    expect(sorted.map((e) => e.status), 'ลำดับสถานะในล็อกต้องเป็น 500 → 500 → 200').toEqual([500, 500, 200]);

    const okEntry = sorted[2];
    expect(row.requestId, 'data-request-id ต้องเป็น 32 hex').toMatch(REQUEST_ID_RE);
    expect(row.requestId, 'data-request-id ต้องตรงกับบรรทัด 200 ในล็อก NGINX').toBe(okEntry.requestId);
    expect(row.upstream, 'data-upstream ต้องตรงกับ upstream_addr ของบรรทัด 200 ในล็อก NGINX').toBe(
      okEntry.upstreamAddr,
    );
  });

  test('TC-G6-1 เพดานคิว 200: 199/200 รับ · 201 ได้ 429 Retry-After 60 · ด่วนไม่นับใน P · นับรวมทั้ง U1+U2', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    try {
      await resetDb(request);
      await setDispatcherPaused(request, true);
      await loginOnPage(page, 'staff1');

      // ปกติ 30 × 6 = 180
      for (let b = 0; b < 6; b++) {
        const start = b * 30 + 1;
        const end = start + 29;
        const res = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', start, end, 3));
        expect(res.status, `ชุดปกติ ${start}–${end} ต้องได้ 201`).toBe(201);
      }

      // ปกติ 19 → P + n = 199 ≤ 200 → 201
      const r199 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', 181, 199, 3));
      expect(r199.status, 'P+n=199 ต้องได้ 201').toBe(201);

      // ปกติ 1 → P + n = 200 ≤ 200 → 201
      const r200 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_q200.jpg')]);
      expect(r200.status, 'P+n=200 ต้องได้ 201').toBe(201);

      // ปกติ 1 → P + n = 201 > 200 → 429 + Retry-After: 60 + submit-error
      const r201 = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_q201.jpg')]);
      expect(r201.status, 'P+n=201 ต้องได้ 429').toBe(429);
      expect(r201.retryAfter, 'P+n=201: Retry-After ต้องเป็น 60').toBe('60');
      expect(r201.errorText).toBeTruthy();

      // ด่วน 5 ไม่นับใน P → 201
      const rUrgent = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_qu', 1, 5, 1), {
        urgent: true,
      });
      expect(rUrgent.status, 'ชุดด่วน 5 ตอน P=200 ต้องได้ 201').toBe(201);

      // admin1 ดู /telemetry → telemetry-pending = 200
      const admin = await loginInNewContext(browser, 'admin1');
      try {
        await admin.page.goto('/telemetry', { waitUntil: 'networkidle' });
        await expect(admin.page.getByTestId('telemetry-pending')).toHaveText('200');
      } finally {
        await admin.context.close();
      }

      // staff2 (ร้าน U2) ส่งปกติ 1 ไฟล์ตอน P=200 → ต้องได้ 429 Retry-After 60 (P นับรวมทั้งระบบ U1+U2)
      const staff2 = await loginInNewContext(browser, 'staff2');
      try {
        const rStaff2 = await submitBatchViaUi(staff2.page, [makeJpegUpload('kA_f90_d100_x1.jpg')]);
        expect(rStaff2.status, 'staff2 ปกติ 1 ตอน P=200 ต้องได้ 429').toBe(429);
        expect(rStaff2.retryAfter, 'staff2: Retry-After ต้องเป็น 60').toBe('60');
      } finally {
        await staff2.context.close();
      }

      // staff1 ส่งปกติ 1 อีกครั้ง → ยัง 429 Retry-After 60 (ด่วนไม่เพิ่ม P)
      const r201Again = await submitBatchViaUi(page, [makeJpegUpload('kA_f90_d100_q201.jpg')]);
      expect(r201Again.status).toBe(429);
      expect(r201Again.retryAfter).toBe('60');

      // ข-6: 200 + 5 = 205
      expect(await countAllItemsAsReviewer(), 'ข-6: count ต้องเป็น 205').toBe(205);
    } finally {
      await setDispatcherPaused(request, false);
    }
  });

  test('TC-G6-2 ค่าขอบ Retry-After (208→60 · 209→120) และกลับมารับได้เมื่อเปิด Dispatcher จนคิวว่าง', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    try {
      await resetDb(request);
      await setDispatcherPaused(request, true);
      await loginOnPage(page, 'staff1');

      // เติม P = 200 (30×6 + 20)
      for (let b = 0; b < 6; b++) {
        const start = b * 30 + 1;
        const end = start + 29;
        const res = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', start, end, 3));
        expect(res.status).toBe(201);
      }
      const rTail = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', 181, 200, 3));
      expect(rTail.status).toBe(201);

      // ปกติ 8 → 208 → 429 Retry-After: 60
      const r208 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', 201, 208, 3));
      expect(r208.status, '200+8=208 ต้องได้ 429').toBe(429);
      expect(r208.retryAfter, 'ceil(8/8)*60 = 60').toBe('60');

      // ปกติ 9 → 209 → 429 Retry-After: 120
      const r209 = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', 201, 209, 3));
      expect(r209.status, '200+9=209 ต้องได้ 429').toBe(429);
      expect(r209.retryAfter, 'ceil(9/8)*60 = 120').toBe('120');

      expect(await countAllItemsAsReviewer(), 'ข-6: ก่อนเปิด Dispatcher count คง 200').toBe(200);

      // เปิด Dispatcher แล้วรอจน telemetry-pending = 0 (≤ 120 s)
      await setDispatcherPaused(request, false);
      const admin = await loginInNewContext(browser, 'admin1');
      try {
        await admin.page.goto('/telemetry', { waitUntil: 'networkidle' });
        await expect(admin.page.getByTestId('telemetry-pending')).toHaveText('0', { timeout: 120_000 });
      } finally {
        await admin.context.close();
      }

      // ส่งปกติ 9 อีกครั้ง → 201, ข-6 = 209
      const rAfter = await submitBatchViaUi(page, makeNumberedJpegUploads('kA_f90_d100_q', 201, 209, 3));
      expect(rAfter.status, 'หลังคิวว่าง 0+9 ≤ 200 ต้องได้ 201').toBe(201);

      const finalApi = await getApiResults(page.request);
      expect(finalApi.count, 'จำนวนรายการของ staff1 ต้องเป็น 209').toBe(209);
      expect(await countAllItemsAsReviewer(), 'ข-6: count ต้องเป็น 209').toBe(209);
    } finally {
      await setDispatcherPaused(request, false);
    }
  });
});
