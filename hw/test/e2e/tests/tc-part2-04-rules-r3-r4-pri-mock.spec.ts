import { expect, test } from '@playwright/test';
import type { FinalStatus } from '../helpers/env';
import { runStandardStatusCase } from '../helpers/api';
import { fixturePath } from '../helpers/fixtures';

test.describe('5.4 สถานะของรายการ (R3 · R4 · G7 ลำดับสถานะ · Mock · Answer)', () => {
  // --- R3: หมวด Personal Care อย่างน้อย WARN ---
  const r3Cases: Array<{
    tc: string;
    desc: string;
    file: string;
    expectedStatus: FinalStatus;
    expectedCategory: string;
  }> = [
    {
      tc: 'TC-R3-1',
      desc: 'R3 หมวด Personal Care → อย่างน้อย WARN',
      file: 'kP_f90_d100.jpg',
      expectedStatus: 'WARN',
      expectedCategory: 'Personal Care',
    },
    {
      tc: 'TC-R3-2',
      desc: 'R3 หมวด Apparel → OK',
      file: 'kA_f90_d100.jpg',
      expectedStatus: 'OK',
      expectedCategory: 'Apparel',
    },
    {
      tc: 'TC-R3-3',
      desc: 'R3 หมวด Accessories → OK',
      file: 'kC_f90_d100.jpg',
      expectedStatus: 'OK',
      expectedCategory: 'Accessories',
    },
    {
      tc: 'TC-R3-4',
      desc: 'R3 หมวด Footwear → OK',
      file: 'kF_f90_d100.jpg',
      expectedStatus: 'OK',
      expectedCategory: 'Footwear',
    },
  ];

  for (const c of r3Cases) {
    test(`${c.tc} ${c.desc}`, async ({ page, request }) => {
      const { rows, apiItems } = await runStandardStatusCase(
        page,
        request,
        [fixturePath(c.file)],
        [c.file],
      );
      expect(rows[c.file].status, `${c.tc}: data-status`).toBe(c.expectedStatus);
      expect(apiItems[c.file].answer?.category, `${c.tc}: answer.category`).toBe(
        c.expectedCategory,
      );
    });
  }

  // --- R4: ด้านสั้น S < 50 px → INVALID ---
  const r4Cases: Array<{
    tc: string;
    desc: string;
    relPath: string;
    basename: string;
    expectedStatus: FinalStatus;
    expectedShortSide: number;
  }> = [
    {
      tc: 'TC-R4-1',
      desc: 'R4 ค่าขอบต่ำกว่า (49×80 → S=49 → INVALID)',
      relPath: 's49/kA_f90_d100.jpg',
      basename: 'kA_f90_d100.jpg',
      expectedStatus: 'INVALID',
      expectedShortSide: 49,
    },
    {
      tc: 'TC-R4-2',
      desc: 'R4 ค่าขอบเท่ากับ (50×80 → S=50 → OK)',
      relPath: 's50/kA_f90_d100.jpg',
      basename: 'kA_f90_d100.jpg',
      expectedStatus: 'OK',
      expectedShortSide: 50,
    },
    {
      tc: 'TC-R4-3',
      desc: 'R4 ค่าขอบสูงกว่า (51×80 → S=51 → OK)',
      relPath: 's51/kA_f90_d100.jpg',
      basename: 'kA_f90_d100.jpg',
      expectedStatus: 'OK',
      expectedShortSide: 51,
    },
    {
      tc: 'TC-R4-4',
      desc: 'R4 แนวนอน 80×49 (ใช้ด้านสั้น S=49 ไม่ใช่ความกว้าง → INVALID)',
      relPath: 's49w/kA_f90_d100.jpg',
      basename: 'kA_f90_d100.jpg',
      expectedStatus: 'INVALID',
      expectedShortSide: 49,
    },
  ];

  for (const c of r4Cases) {
    test(`${c.tc} ${c.desc}`, async ({ page, request }) => {
      const { rows, apiItems } = await runStandardStatusCase(
        page,
        request,
        [fixturePath(c.relPath)],
        [c.basename],
      );
      expect(rows[c.basename].status, `${c.tc}: data-status`).toBe(c.expectedStatus);
      expect(apiItems[c.basename].short_side_px, `${c.tc}: short_side_px`).toBe(
        c.expectedShortSide,
      );
    });
  }

  // --- G7: ลำดับความรุนแรง INVALID > ALERT > WARN > OK ---
  test('TC-PRI-1 G7 ชนกัน R1 ALERT (conf=40) + R3 WARN (Personal Care) → ALERT', async ({
    page,
    request,
  }) => {
    const file = 'kP_f40_d100.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('ALERT');
    expect(apiItems[file].answer?.category).toBe('Personal Care');
    expect(apiItems[file].answer?.conf_pct).toBe(40);
  });

  test('TC-PRI-2 G7 ชนกัน R4 INVALID (49×80) + R1 ALERT (conf=40) → INVALID', async ({
    page,
    request,
  }) => {
    // อยู่ที่ root ของ fixtures/out/ ตาม make_fixtures.py (ไม่ใช่ s49/)
    const file = 'kA_f40_d100.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('INVALID');
    expect(apiItems[file].short_side_px).toBe(49);
    expect(apiItems[file].answer?.conf_pct).toBe(40);
  });

  test('TC-PRI-3 G7 ชนกัน R2 WARN (L=19) + R3 WARN (Personal Care) → ยังเป็น WARN ไม่ยกระดับ', async ({
    page,
    request,
  }) => {
    const file = 'kP_f90_d19.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('WARN');
    expect(apiItems[file].answer?.category).toBe('Personal Care');
    expect(apiItems[file].answer?.desc_len).toBe(19);
  });

  // --- Mock behavior & Answer rendering ---
  test('TC-MOCK-1 ชื่อไฟล์นอกรูปแบบ (shirt.jpg) ใช้ค่าตั้งต้น kA_f90_d100 → OK', async ({
    page,
    request,
  }) => {
    const file = 'shirt.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('OK');
    expect(apiItems[file].answer?.category).toBe('Apparel');
    expect(apiItems[file].answer?.conf_pct).toBe(90);
    expect(apiItems[file].answer?.desc_len).toBe(100);
  });

  test('TC-MOCK-2 ชื่อไฟล์มีข้อความต่อท้าย (_a) ไม่กระทบการแปลงผล → OK (conf=80)', async ({
    page,
    request,
  }) => {
    const file = 'kA_f80_d100_a.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('OK');
    expect(rows[file].item).toBe('kA_f80_d100_a.jpg');
    expect(apiItems[file].answer?.conf_pct).toBe(80);
  });

  test('TC-MOCK-3 ภาพ PNG (kC_f79_d100.png) รับได้ตาม G2 → Accessories, conf=79 → WARN', async ({
    page,
    request,
  }) => {
    const file = 'kC_f79_d100.png';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    expect(rows[file].status).toBe('WARN');
    expect(apiItems[file].answer?.category).toBe('Accessories');
    expect(apiItems[file].answer?.conf_pct).toBe(79);
  });

  test('TC-ANS-1 ตรวจ answer ครบทุกช่อง (Personal Care, Unisex, Black, conf=73, desc_len=150) และแสดงในแถว', async ({
    page,
    request,
  }) => {
    const file = 'kP_f73_d150.jpg';
    const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(file)], [file]);
    const row = rows[file];
    const ans = apiItems[file].answer;

    expect(row.status).toBe('WARN');
    expect(ans?.category).toBe('Personal Care');
    expect(ans?.gender).toBe('Unisex');
    expect(ans?.colour).toBe('Black');
    expect(ans?.conf_pct).toBe(73);
    expect(ans?.desc_len).toBe(150);

    expect(row.text).toContain('Personal Care');
    expect(row.text).toContain('Unisex');
    expect(row.text).toContain('Black');
    expect(row.text).toContain('73');
  });
});
