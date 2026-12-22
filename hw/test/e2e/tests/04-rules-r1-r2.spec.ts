import { expect, test } from '@playwright/test';
import { runStandardStatusCase } from '../helpers/api';
import { fixturePath } from '../helpers/fixtures';
import type { FinalStatus } from '../helpers/env';

test.describe('5.4 สถานะของรายการ (R1 และ R2)', () => {
  const r1SingleCases: Array<{
    tc: string;
    desc: string;
    file: string;
    expectedStatus: FinalStatus;
    expectedConf: number;
  }> = [
    { tc: 'TC-R1-1', desc: 'R1 เส้น 50 ต่ำกว่า (conf=49 → ALERT)', file: 'kA_f49_d100.jpg', expectedStatus: 'ALERT', expectedConf: 49 },
    { tc: 'TC-R1-2', desc: 'R1 เส้น 50 เท่ากับ (conf=50 → WARN)', file: 'kA_f50_d100.jpg', expectedStatus: 'WARN', expectedConf: 50 },
    { tc: 'TC-R1-3', desc: 'R1 เส้น 50 สูงกว่า (conf=51 → WARN)', file: 'kA_f51_d100.jpg', expectedStatus: 'WARN', expectedConf: 51 },
    { tc: 'TC-R1-4', desc: 'R1 เส้น 80 ต่ำกว่า (conf=79 → WARN)', file: 'kA_f79_d100.jpg', expectedStatus: 'WARN', expectedConf: 79 },
    { tc: 'TC-R1-5', desc: 'R1 เส้น 80 เท่ากับ (conf=80 → OK)', file: 'kA_f80_d100.jpg', expectedStatus: 'OK', expectedConf: 80 },
    { tc: 'TC-R1-6', desc: 'R1 เส้น 80 สูงกว่า (conf=81 → OK)', file: 'kA_f81_d100.jpg', expectedStatus: 'OK', expectedConf: 81 },
  ];

  for (const c of r1SingleCases) {
    test(`${c.tc} ${c.desc}`, async ({ page, request }) => {
      const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(c.file)], [c.file]);
      expect(rows[c.file].status, `${c.tc}: data-status`).toBe(c.expectedStatus);
      expect(apiItems[c.file].answer?.conf_pct, `${c.tc}: answer.conf_pct`).toBe(c.expectedConf);
    });
  }

  test('TC-R1-7 R1 ค่าสุดขั้ว (conf=0 → ALERT และ conf=100 → OK)', async ({ page, request }) => {
    const f0 = 'kA_f0_d100.jpg';
    const f100 = 'kA_f100_d100.jpg';
    const { rows, apiItems } = await runStandardStatusCase(
      page,
      request,
      [fixturePath(f0), fixturePath(f100)],
      [f0, f100],
    );

    expect(rows[f0].status, 'conf=0 ต้องได้ ALERT').toBe('ALERT');
    expect(apiItems[f0].answer?.conf_pct).toBe(0);

    expect(rows[f100].status, 'conf=100 ต้องได้ OK').toBe('OK');
    expect(apiItems[f100].answer?.conf_pct).toBe(100);
  });

  const r2SingleCases: Array<{
    tc: string;
    desc: string;
    file: string;
    expectedStatus: FinalStatus;
    expectedDescLen: number;
  }> = [
    { tc: 'TC-R2-1', desc: 'R2 เส้น 20 ต่ำกว่า (L=19 → WARN)', file: 'kA_f90_d19.jpg', expectedStatus: 'WARN', expectedDescLen: 19 },
    { tc: 'TC-R2-2', desc: 'R2 เส้น 20 เท่ากับ (L=20 → OK)', file: 'kA_f90_d20.jpg', expectedStatus: 'OK', expectedDescLen: 20 },
    { tc: 'TC-R2-3', desc: 'R2 เส้น 20 สูงกว่า (L=21 → OK)', file: 'kA_f90_d21.jpg', expectedStatus: 'OK', expectedDescLen: 21 },
    { tc: 'TC-R2-4', desc: 'R2 เส้น 200 ต่ำกว่า (L=199 → OK)', file: 'kA_f90_d199.jpg', expectedStatus: 'OK', expectedDescLen: 199 },
    { tc: 'TC-R2-5', desc: 'R2 เส้น 200 เท่ากับ (L=200 → OK)', file: 'kA_f90_d200.jpg', expectedStatus: 'OK', expectedDescLen: 200 },
    { tc: 'TC-R2-6', desc: 'R2 เส้น 200 สูงกว่า (L=201 → WARN)', file: 'kA_f90_d201.jpg', expectedStatus: 'WARN', expectedDescLen: 201 },
  ];

  for (const c of r2SingleCases) {
    test(`${c.tc} ${c.desc}`, async ({ page, request }) => {
      const { rows, apiItems } = await runStandardStatusCase(page, request, [fixturePath(c.file)], [c.file]);
      expect(rows[c.file].status, `${c.tc}: data-status`).toBe(c.expectedStatus);
      expect(apiItems[c.file].answer?.desc_len, `${c.tc}: answer.desc_len`).toBe(c.expectedDescLen);
    });
  }
});
