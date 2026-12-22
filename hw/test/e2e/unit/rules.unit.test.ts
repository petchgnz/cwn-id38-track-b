import { describe, expect, it } from 'vitest';
import {
  afterFailure,
  checkQueueCap,
  codePointLength,
  formatOkRate,
  isAttemptFailure,
  isTimeout,
  nextUrgentStreak,
  parseCompletion,
  reportAlert,
  retryAfterSeconds,
  validateOverrideReason,
  wantUrgent,
  type TokenLogprob,
} from '../../../app/web/lib/rules';
import { bangkokDate } from '../../../app/web/lib/report';

function makeCompletionBody(content: string, tokens: TokenLogprob[]) {
  return {
    choices: [
      {
        message: { content },
        logprobs: { content: tokens },
      },
    ],
  };
}

describe('ShopSnap Unit Tests (UT-01 ถึง UT-11)', () => {
  it('UT-01 parseCompletion รวม logprob หลาย token ของค่า category ไม่นับเครื่องหมายคำพูดหรือ key', () => {
    const content =
      '{"category":"Apparel","gender":"Unisex","colour":"Black","description":"' +
      'A'.repeat(100) +
      '"}';
    const tokens: TokenLogprob[] = [
      { token: '{"', logprob: -0.9 },
      { token: 'category', logprob: -0.9 },
      { token: '":"', logprob: -0.9 },
      { token: 'App', logprob: -0.1 },
      { token: 'arel', logprob: -0.05 },
      { token: '","', logprob: -0.9 },
      { token: 'gender":"Unisex","colour":"Black","description":"' + 'A'.repeat(100) + '"}', logprob: 0 },
    ];
    const parsed = parseCompletion(makeCompletionBody(content, tokens));
    expect(parsed).not.toBeNull();
    // sum = -0.15 → exp(-0.15) ≈ 0.86070797 → floor(86.07) = 86
    expect(parsed!.answer.category).toBe('Apparel');
    expect(parsed!.answer.conf_pct).toBe(86);
  });

  it('UT-02 parseCompletion คำนวณ conf_pct จาก logprob ของ mock ตรงทุกค่าขอบ (0..100)', () => {
    const targets = [0, 49, 50, 51, 79, 80, 81, 99, 100];
    for (const c of targets) {
      const lp = c === 100 ? 0.0 : Math.log((c + 0.5) / 100);
      const content =
        '{"category":"Apparel","gender":"Unisex","colour":"Black","description":"' +
        'A'.repeat(100) +
        '"}';
      const tokens: TokenLogprob[] = [
        { token: '{"category":"', logprob: 0 },
        { token: 'Apparel', logprob: lp },
        { token: '","gender":"Unisex","colour":"Black","description":"' + 'A'.repeat(100) + '"}', logprob: 0 },
      ];
      const parsed = parseCompletion(makeCompletionBody(content, tokens));
      expect(parsed, `c=${c}`).not.toBeNull();
      expect(parsed!.answer.conf_pct, `c=${c}`).toBe(c);
    }
  });

  it('UT-03 codePointLength / parseCompletion นับ desc_len หลัง trim และนับ Unicode code point ไทย', () => {
    for (const L of [19, 20, 200, 201]) {
      const padded = `  ${'A'.repeat(L)}  `;
      const content = JSON.stringify({
        category: 'Apparel',
        gender: 'Unisex',
        colour: 'Black',
        description: padded,
      });
      const parsed = parseCompletion(
        makeCompletionBody(content, [
          { token: '{"category":"', logprob: 0 },
          { token: 'Apparel', logprob: Math.log(0.905) },
        ]),
      );
      expect(parsed).not.toBeNull();
      expect(parsed!.answer.desc_len, `L=${L}`).toBe(L);
    }
    expect(codePointLength('เสื้อยืด')).toBe(8);
    expect(codePointLength('  เสื้อยืด  '.trim())).toBe(8);
  });

  it('UT-04 parseCompletion และ isAttemptFailure จัดการ JSON เสีย → answer=null และนับเป็นความล้มเหลว', () => {
    const broken = makeCompletionBody('{"category": "Apparel"', []);
    const parsed = parseCompletion(broken);
    expect(parsed).toBeNull();
    expect(isAttemptFailure(200, 500, null)).toBe(true);
  });

  it('UT-05 isTimeout และ afterFailure ที่ค่าขอบ 59s / 60s / 61s และการลองซ้ำไม่เกิน 3 ครั้ง', () => {
    expect(isTimeout(59_000)).toBe(false);
    expect(isTimeout(60_000)).toBe(false);
    expect(isTimeout(61_000)).toBe(true);

    const okAns = { category: 'Apparel', gender: 'Unisex', colour: 'Black', conf_pct: 90, desc_len: 100 };
    expect(isAttemptFailure(200, 59_000, okAns)).toBe(false);
    expect(isAttemptFailure(200, 60_000, okAns)).toBe(false);
    expect(isAttemptFailure(200, 61_000, okAns)).toBe(true);

    // ล้มเหลวครั้งที่ 1 → RETRY, ครั้งที่ 2 → RETRY (ถ้าครั้งที่ 2 สำเร็จ attempts = 2), ครั้งที่ 3 → ERROR
    expect(afterFailure(1)).toBe('RETRY');
    expect(afterFailure(2)).toBe('RETRY');
    expect(afterFailure(3)).toBe('ERROR');
  });

  it('UT-06 wantUrgent และ nextUrgentStreak ตามลำดับ G4 (4 : 1)', () => {
    expect(wantUrgent(3, true)).toBe(true);
    expect(wantUrgent(4, true)).toBe(false);
    expect(wantUrgent(4, false)).toBe(true);

    expect(nextUrgentStreak(3, true)).toBe(4);
    expect(nextUrgentStreak(4, false)).toBe(0);
    expect(nextUrgentStreak(4, true)).toBe(5);
  });

  it('UT-07 retryAfterSeconds และ checkQueueCap ตามสูตร G6 ที่ P = 200', () => {
    expect(retryAfterSeconds(200, 1)).toBe(60);
    expect(retryAfterSeconds(200, 8)).toBe(60);
    expect(retryAfterSeconds(200, 9)).toBe(120);
    expect(retryAfterSeconds(200, 16)).toBe(120);
    expect(retryAfterSeconds(200, 17)).toBe(180);

    expect(checkQueueCap(198, 1, false).ok).toBe(true); // P + n = 199
    expect(checkQueueCap(199, 1, false).ok).toBe(true); // P + n = 200
    const over1 = checkQueueCap(200, 1, false);
    expect(over1.ok).toBe(false);
    if (!over1.ok) {
      expect(over1.status).toBe(429);
      expect(over1.retryAfter).toBe(60);
    }
    const over9 = checkQueueCap(200, 9, false);
    expect(over9.ok).toBe(false);
    if (!over9.ok) {
      expect(over9.status).toBe(429);
      expect(over9.retryAfter).toBe(120);
    }
    // ชุดด่วนไม่ถูกปฏิเสธด้วย G6
    expect(checkQueueCap(200, 5, true).ok).toBe(true);
  });

  it('UT-08 formatOkRate ปัดครึ่งขึ้นทศนิยม 1 ตำแหน่งที่ตัวหาร 10,000 และกรณี NA', () => {
    expect(formatOkRate(5994, 4006, 0)).toBe('59.9');
    expect(formatOkRate(5995, 4005, 0)).toBe('60.0');
    expect(formatOkRate(5996, 4004, 0)).toBe('60.0');
    expect(formatOkRate(0, 0, 0)).toBe('NA');
    // เส้นแดง: 74.94% → 74.9, 74.95% → 75.0
    expect(formatOkRate(7494, 2506, 0)).toBe('74.9');
    expect(formatOkRate(7495, 2505, 0)).toBe('75.0');
  });

  it('UT-09 reportAlert เทียบค่าหลังปัด (< 75.0 แดง · NA ปกติ)', () => {
    expect(reportAlert('74.9')).toBe('red');
    expect(reportAlert('75.0')).toBe('none');
    expect(reportAlert('75.1')).toBe('none');
    expect(reportAlert('NA')).toBe('none');

    // ต่อจาก formatOkRate: 74.95% ปัดเป็น 75.0 → none (ไม่ใช่ red จากค่าดิบ)
    expect(reportAlert(formatOkRate(7494, 2506, 0))).toBe('red');
    expect(reportAlert(formatOkRate(7495, 2505, 0))).toBe('none');
  });

  it('UT-10 bangkokDate ข้ามเที่ยงคืนเวลา Asia/Bangkok (UTC+7)', () => {
    expect(bangkokDate('2026-12-21T16:59:59Z')).toBe('2026-12-21');
    expect(bangkokDate('2026-12-21T17:00:00Z')).toBe('2026-12-22');
  });

  it('UT-11 validateOverrideReason นับ Unicode code point หลัง trim (≥ 10)', () => {
    expect(validateOverrideReason(' 123456789 ').ok).toBe(false);
    expect(validateOverrideReason(' 1234567890 ').ok).toBe(true);
    // ไทยมีสระ/วรรณยุกต์: "แก้ผลแล้ว" = 9 code points (6 grapheme clusters) → ไม่ผ่าน
    expect(codePointLength('แก้ผลแล้ว')).toBe(9);
    expect(validateOverrideReason('แก้ผลแล้ว').ok).toBe(false);
    // "แก้ผลแล้ว!" = 10 code points → ผ่าน
    expect(codePointLength('แก้ผลแล้ว!')).toBe(10);
    expect(validateOverrideReason('แก้ผลแล้ว!').ok).toBe(true);
  });
});
