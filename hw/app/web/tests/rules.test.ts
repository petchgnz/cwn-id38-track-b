// @ts-nocheck
import { afterEach, describe, expect, it } from "vitest";
import {
  afterFailure,
  checkBatchSize,
  checkFileSize,
  checkQueueCap,
  checkUrgentSize,
  classify,
  codePointLength,
  createRules,
  detectImageType,
  evaluateStatus,
  formatOkRate,
  isAttemptFailure,
  isTimeout,
  maxBySeverity,
  nextUrgentStreak,
  okRateTenths,
  parseCompletion,
  parseModelOutput,
  parseModelOutputDetailed,
  reportAlert,
  retryAfterSeconds,
  validateBatch,
  validateOverride,
  validateOverrideReason,
  wantUrgent,
} from "../lib/rules";
import { apiStatus, canAccessPage, canOverride, canSubmit, pageRedirect, unitFilterSql, visibleUnits } from "../lib/access";
import { readSessionCookie, SEED_USERS } from "../lib/auth";
import { bangkokDate, buildDailyReport, CSV_HEADER, rowsFromGrouped, toCsv } from "../lib/report";

const CAT = { A: "Apparel", C: "Accessories", F: "Footwear", P: "Personal Care" };
const ans = (k, f, d) => ({ category: CAT[k], gender: "Unisex", colour: "Black", conf_pct: f, desc_len: d });

/** จำลองคำตอบของ mock: token ของ content ทั้งหมด โดยค่า category เป็น token เดียว */
function mockCompletion(k, c, L) {
  const category = CAT[k];
  const description = L === 0 ? "" : "A" + "a".repeat(L - 1);
  const lp = c === 100 ? 0 : Math.log((c + 0.5) / 100);
  const pre = '{"category": "';
  const post = `", "gender": "Unisex", "colour": "Black", "description": ${JSON.stringify(description)}}`;
  return {
    content: pre + category + post,
    logprobs: {
      content: [
        { token: '{"', logprob: -0.0001 },
        { token: 'category": "', logprob: -0.0002 },
        { token: category, logprob: lp },
        { token: post, logprob: -0.0003 },
      ],
    },
  };
}

const ORIGINAL_BUG_MODE = process.env.BUG_MODE;
afterEach(() => {
  if (ORIGINAL_BUG_MODE === undefined) delete process.env.BUG_MODE;
  else process.env.BUG_MODE = ORIGINAL_BUG_MODE;
});

// ---------------------------------------------------------------------------
// TEST-DATA 1 · R1–R4 · G7 · mock (BUG_MODE=0)
// ---------------------------------------------------------------------------

const S60 = 60;
const ROWS = [
  ["TC-R1-1", ans("A", 49, 100), S60, "ALERT"],
  ["TC-R1-2", ans("A", 50, 100), S60, "WARN"],
  ["TC-R1-3", ans("A", 51, 100), S60, "WARN"],
  ["TC-R1-4", ans("A", 79, 100), S60, "WARN"],
  ["TC-R1-5", ans("A", 80, 100), S60, "OK"],
  ["TC-R1-6", ans("A", 81, 100), S60, "OK"],
  ["TC-R2-1", ans("A", 90, 19), S60, "WARN"],
  ["TC-R2-2", ans("A", 90, 20), S60, "OK"],
  ["TC-R2-3", ans("A", 90, 21), S60, "OK"],
  ["TC-R2-4", ans("A", 90, 199), S60, "OK"],
  ["TC-R2-5", ans("A", 90, 200), S60, "OK"],
  ["TC-R2-6", ans("A", 90, 201), S60, "WARN"],
  ["TC-R3-1", ans("P", 90, 100), S60, "WARN"],
  ["TC-R3-2", ans("A", 90, 100), S60, "OK"],
  ["TC-R3-3", ans("C", 90, 100), S60, "OK"],
  ["TC-R3-4", ans("F", 90, 100), S60, "OK"],
  ["TC-R4-1", ans("A", 90, 100), 49, "INVALID"],
  ["TC-R4-2", ans("A", 90, 100), 50, "OK"],
  ["TC-R4-3", ans("A", 90, 100), 51, "OK"],
  ["TC-PRI-1", ans("P", 40, 100), S60, "ALERT"],
  ["TC-PRI-2", ans("A", 40, 100), 49, "INVALID"],
  ["TC-PRI-3", ans("P", 90, 19), S60, "WARN"],
  ["TC-MOCK-1", ans("A", 90, 100), S60, "OK"],
  ["TC-MOCK-2", ans("A", 80, 100), S60, "OK"],
  ["TC-MOCK-3", ans("C", 79, 100), S60, "WARN"],
];

describe("R1–R4 · G7 · classify (BUG_MODE=0)", () => {
  it.each(ROWS)("%s", (_id, a, S, expected) => {
    delete process.env.BUG_MODE;
    expect(classify(a, S)).toBe(expected);
    expect(evaluateStatus(a, S)).toBe(expected);
    expect(createRules("0").classify(a, S)).toBe(expected);
  });

  it("BUG_MODE=0 explicitly gives the same results", () => {
    process.env.BUG_MODE = "0";
    for (const [, a, S, expected] of ROWS) expect(classify(a, S)).toBe(expected);
  });

  it("R1 all integers 0–100", () => {
    for (let c = 0; c <= 100; c++) {
      const want = c >= 80 ? "OK" : c >= 50 ? "WARN" : "ALERT";
      expect(classify(ans("A", c, 100), 60)).toBe(want);
    }
  });

  it("R2 extremes: L = 0 and L = 1000 → WARN", () => {
    expect(classify(ans("A", 90, 0), 60)).toBe("WARN");
    expect(classify(ans("A", 90, 1000), 60)).toBe("WARN");
  });

  it("G7 severity: INVALID > ALERT > WARN > OK", () => {
    expect(maxBySeverity(["OK", "WARN", "ALERT", "INVALID"])).toBe("INVALID");
    expect(maxBySeverity(["OK", "WARN", "ALERT"])).toBe("ALERT");
    expect(maxBySeverity(["OK", "WARN", "WARN"])).toBe("WARN");
    expect(maxBySeverity(["OK"])).toBe("OK");
    expect(classify(ans("P", 40, 5), 10)).toBe("INVALID");
  });
});

// ---------------------------------------------------------------------------
// BUG_MODE=1 (3 จุดเท่านั้น)
// ---------------------------------------------------------------------------

describe("BUG_MODE=1", () => {
  const expectedMode1 = {
    "TC-R1-5": "WARN", // kA_f80_d100
    "TC-R4-2": "INVALID", // 50 × 80
    "TC-MOCK-2": "WARN", // kA_f80_d100_a
  };

  it.each(ROWS)("%s", (id, a, S, expected) => {
    process.env.BUG_MODE = "1";
    const want = expectedMode1[id] ?? expected;
    expect(classify(a, S)).toBe(want);
    expect(createRules("1").classify(a, S)).toBe(want);
  });

  it("G6 cap moves: 201 accepted, 202 → 429", () => {
    process.env.BUG_MODE = "1";
    expect(checkQueueCap(199, 1).ok).toBe(true);
    expect(checkQueueCap(199, 2).ok).toBe(true);
    expect(checkQueueCap(200, 1).ok).toBe(true);
    const r = checkQueueCap(200, 2);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(429);
    expect(r.retryAfter).toBe(60);
  });

  it("other rules unchanged", () => {
    process.env.BUG_MODE = "1";
    expect(classify(ans("A", 79, 100), 60)).toBe("WARN");
    expect(classify(ans("A", 81, 100), 60)).toBe("OK");
    expect(classify(ans("A", 49, 100), 60)).toBe("ALERT");
    expect(classify(ans("A", 50, 100), 60)).toBe("WARN");
    expect(classify(ans("A", 90, 100), 49)).toBe("INVALID");
    expect(classify(ans("A", 90, 100), 51)).toBe("OK");
    expect(classify(ans("A", 90, 19), 60)).toBe("WARN");
    expect(classify(ans("A", 90, 201), 60)).toBe("WARN");
    expect(classify(ans("P", 90, 100), 60)).toBe("WARN");
    expect(checkBatchSize(31).ok).toBe(false);
    expect(checkUrgentSize(6, true).ok).toBe(false);
    expect(wantUrgent(4, true)).toBe(false);
    expect(afterFailure(3)).toBe("ERROR");
  });

  it("only exact '1' enables it", () => {
    process.env.BUG_MODE = "true";
    expect(classify(ans("A", 80, 100), 60)).toBe("OK");
    expect(checkQueueCap(200, 1).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FR-11 · parseModelOutput
// ---------------------------------------------------------------------------

describe("parseModelOutput · conf_pct จาก logprobs", () => {
  it.each([0, 49, 50, 51, 79, 80, 81, 99, 100])("c = %i", (c) => {
    const m = mockCompletion("A", c, 100);
    const a = parseModelOutput(m.content, m.logprobs);
    expect(a).toEqual({ category: "Apparel", gender: "Unisex", colour: "Black", conf_pct: c, desc_len: 100 });
  });

  it("multi-token category: App −0.10 + arel −0.05 → 86 (quotes and key not counted)", () => {
    const content = '{"category": "Apparel", "gender": "Men", "colour": "Navy Blue", "description": "Men navy blue cotton round neck t-shirt."}';
    const toks = [
      { token: '{"', logprob: -1 },
      { token: "category", logprob: -1 },
      { token: '":', logprob: -1 },
      { token: ' "', logprob: -1 },
      { token: "App", logprob: -0.1 },
      { token: "arel", logprob: -0.05 },
      { token: '",', logprob: -1 },
      { token: content.slice(content.indexOf('", ') + 2), logprob: -1 },
    ];
    expect(toks.map((t) => t.token).join("")).toBe(content);
    const r = parseModelOutputDetailed(content, { content: toks });
    expect(r.answer.conf_pct).toBe(86);
    expect(r.tokens).toEqual([
      { token: "App", logprob: -0.1 },
      { token: "arel", logprob: -0.05 },
    ]);
    expect(r.answer.desc_len).toBe(40);
  });

  it("logprobs as plain array and tokens covering only the category value", () => {
    const content = '{"category": "Footwear", "gender": "Women", "colour": "White", "description": "White sneakers for daily wear."}';
    const a = parseModelOutput(content, [{ token: "Footwear", logprob: Math.log(0.795) }]);
    expect(a.category).toBe("Footwear");
    expect(a.conf_pct).toBe(79);
  });

  it("key 'category' text inside description does not confuse the value span", () => {
    const content = '{"description": "the \\"category\\": \\"Footwear\\" text", "category": "Accessories", "gender": "Unisex", "colour": "Black"}';
    const idx = content.lastIndexOf("Accessories");
    const toks = [
      { token: content.slice(0, idx), logprob: -5 },
      { token: "Access", logprob: -0.01 },
      { token: "ories", logprob: -0.01 },
      { token: content.slice(idx + "Accessories".length), logprob: -5 },
    ];
    const a = parseModelOutput(content, { content: toks });
    expect(a.category).toBe("Accessories");
    expect(a.conf_pct).toBe(98);
  });

  it("logprobs.content has a trailing <|im_end|> token (vLLM): only the category value tokens count", () => {
    const content = '{"category": "Apparel", "gender": "Men", "colour": "Blue", "description": "Blue cotton shirt for men."}';
    const idx = content.indexOf("Apparel");
    const toks = [
      { token: '{"', logprob: -0.3 },
      { token: "category", logprob: -0.4 },
      { token: '":', logprob: -0.5 },
      { token: ' "', logprob: -0.6 },
      { token: "App", logprob: -0.1 },
      { token: "arel", logprob: -0.05 },
      { token: content.slice(idx + 7), logprob: -2 },
      { token: "<|im_end|>", logprob: -0.2 },
    ];
    expect(toks.slice(0, 4).map((t) => t.token).join("")).toBe(content.slice(0, idx));
    const a = parseModelOutput(content, { content: toks });
    expect(a.category).toBe("Apparel");
    expect(a.conf_pct).toBe(86);
    const r = parseModelOutputDetailed(content, { content: toks });
    expect(r.tokens.map((t: { token: string }) => t.token)).toEqual(["App", "arel"]);
  });

  it("partial logprobs with leading quote/colon tokens: those tokens are not counted", () => {
    const content = '{"category": "Apparel", "gender": "Men", "colour": "Blue", "description": "Blue cotton shirt for men."}';
    const toks = [
      { token: '":', logprob: -0.5 },
      { token: ' "', logprob: -0.6 },
      { token: "App", logprob: -0.1 },
      { token: "arel", logprob: -0.05 },
      { token: '",', logprob: -0.7 },
    ];
    expect(parseModelOutput(content, toks).conf_pct).toBe(86);
    expect(parseModelOutput(content, [{ token: ' "', logprob: -0.6 }, { token: "Apparel", logprob: -0.1 }]).conf_pct).toBe(90);
  });

  it("code fence is stripped", () => {
    const inner = '{"category": "Personal Care", "gender": "Unisex", "colour": "Black", "description": "Lotion bottle for skin."}';
    const content = "```json\n" + inner + "\n```";
    const idx = content.indexOf("Personal Care");
    const toks = [
      { token: content.slice(0, idx), logprob: -3 },
      { token: "Personal", logprob: -0.05 },
      { token: " Care", logprob: -0.05 },
      { token: content.slice(idx + 13), logprob: -3 },
    ];
    const a = parseModelOutput(content, { content: toks });
    expect(a).toEqual({ category: "Personal Care", gender: "Unisex", colour: "Black", conf_pct: 90, desc_len: 23 });
  });

  it("desc_len = code points after trim", () => {
    for (const L of [0, 1, 19, 20, 200, 201]) {
      const content = JSON.stringify({ category: "Apparel", gender: "Unisex", colour: "Black", description: "  " + "A".repeat(L) + "  " });
      expect(parseModelOutput(content, [{ token: "Apparel", logprob: 0 }]).desc_len).toBe(L);
    }
    const thai = JSON.stringify({ category: "Apparel", gender: "Unisex", colour: "Black", description: " เสื้อยืด " });
    expect(parseModelOutput(thai, [{ token: "Apparel", logprob: 0 }]).desc_len).toBe(8);
    expect(codePointLength("😀😀")).toBe(2);
  });

  it("broken / incomplete JSON → null", () => {
    expect(parseModelOutput('{"category": "Apparel"', [{ token: "Apparel", logprob: 0 }])).toBeNull();
    expect(parseModelOutput("not json", [])).toBeNull();
    expect(parseModelOutput(null, [])).toBeNull();
    expect(parseModelOutput("[1,2]", [])).toBeNull();
  });

  it("missing field or non-string field → null", () => {
    expect(parseModelOutput('{"category": "Apparel", "gender": "Unisex", "colour": "Black"}', [{ token: "Apparel", logprob: 0 }])).toBeNull();
    expect(parseModelOutput('{"category": "Apparel", "gender": 1, "colour": "Black", "description": "x"}', [{ token: "Apparel", logprob: 0 }])).toBeNull();
  });

  it("no logprobs for the category value → null", () => {
    const content = '{"category": "Apparel", "gender": "Unisex", "colour": "Black", "description": "A shirt for everyday wear."}';
    expect(parseModelOutput(content, null)).toBeNull();
    expect(parseModelOutput(content, { content: [] })).toBeNull();
  });

  it("conf_pct clamped to 0–100", () => {
    const content = '{"category": "Apparel", "gender": "Unisex", "colour": "Black", "description": "A shirt for everyday wear."}';
    expect(parseModelOutput(content, [{ token: "Apparel", logprob: 0.5 }]).conf_pct).toBe(100);
    expect(parseModelOutput(content, [{ token: "Apparel", logprob: -50 }]).conf_pct).toBe(0);
  });

  it("parseCompletion reads choices[0]", () => {
    const m = mockCompletion("P", 79, 19);
    const r = parseCompletion({ choices: [{ message: { content: m.content }, logprobs: m.logprobs }] });
    expect(r.answer).toEqual(ans("P", 79, 19));
    expect(classify(r.answer, 60)).toBe("WARN");
    expect(parseCompletion({})).toBeNull();
  });

  it("mock filename defaults kA_f90_d100 → OK end to end", () => {
    const m = mockCompletion("A", 90, 100);
    expect(classify(parseModelOutput(m.content, m.logprobs), 60)).toBe("OK");
  });
});

// ---------------------------------------------------------------------------
// TEST-DATA 2 · G1–G12
// ---------------------------------------------------------------------------

const JPG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const file = (name, size = 1000, head = JPG) => ({ name, size, head: Uint8Array.from(head) });
const files = (n, head = JPG) => Array.from({ length: n }, (_, i) => file(`kA_f90_d100_${i}.jpg`, 1000, head));

describe("G1 batch size", () => {
  it.each([
    [0, false],
    [1, true],
    [29, true],
    [30, true],
    [31, false],
  ])("n = %i → %s", (n, ok) => {
    expect(checkBatchSize(n).ok).toBe(ok);
    expect(validateBatch(files(n), false).ok).toBe(ok);
  });
  it("rejection is 422 with rule G1", () => {
    expect(validateBatch(files(31), false)).toMatchObject({ ok: false, status: 422, rule: "G1" });
  });
});

describe("G2 file size and type", () => {
  it.each([
    [5_242_879, true],
    [5_242_880, true],
    [5_242_881, false],
  ])("%i bytes → %s", (size, ok) => {
    expect(checkFileSize(size)).toBe(ok);
    expect(validateBatch([file("size.png", size, PNG), file("kA_f90_d100.jpg")], false).ok).toBe(ok);
  });
  it("magic bytes", () => {
    expect(detectImageType(Uint8Array.from(JPG))).toBe("jpeg");
    expect(detectImageType(Uint8Array.from(PNG))).toBe("png");
    expect(detectImageType(new TextEncoder().encode("not a real jpeg"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("%PDF-1.4"))).toBeNull();
    expect(detectImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
  it("fake.jpg / doc.pdf reject whole batch", () => {
    const fake = file("fake.jpg", 15, [...new TextEncoder().encode("not a real jpeg")]);
    const pdf = file("doc.pdf", 8, [...new TextEncoder().encode("%PDF-1.4")]);
    expect(validateBatch([fake, file("kA_f90_d100.jpg")], false)).toMatchObject({ ok: false, status: 422, rule: "G2" });
    expect(validateBatch([file("kA_f90_d100.jpg"), pdf], false)).toMatchObject({ ok: false, rule: "G2" });
  });
});

describe("G3 urgent batch", () => {
  it.each([
    [4, true],
    [5, true],
    [6, false],
  ])("urgent n = %i → %s", (n, ok) => {
    expect(checkUrgentSize(n, true).ok).toBe(ok);
    expect(validateBatch(files(n), true).ok).toBe(ok);
  });
  it("non-urgent 6 is fine, urgent 6 is 422 G3", () => {
    expect(validateBatch(files(6), false).ok).toBe(true);
    expect(validateBatch(files(6), true)).toMatchObject({ ok: false, status: 422, rule: "G3" });
  });
});

describe("G4 picker 4 : 1", () => {
  it("streak 3 with normal waiting → urgent", () => expect(wantUrgent(3, true)).toBe(true));
  it("streak 4 with normal waiting → normal", () => expect(wantUrgent(4, true)).toBe(false));
  it("streak 4 without normal waiting → urgent", () => expect(wantUrgent(4, false)).toBe(true));
  it("streak update", () => {
    expect(nextUrgentStreak(3, true)).toBe(4);
    expect(nextUrgentStreak(4, false)).toBe(0);
  });
  it("simulation: 10 normal + 10 urgent queued gives TEST-DATA data-seq order", () => {
    const normal = Array.from({ length: 10 }, (_, i) => `n${String(i + 1).padStart(2, "0")}`);
    const urgent = Array.from({ length: 10 }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
    const order = [];
    let streak = 0;
    while (normal.length || urgent.length) {
      const pickU = urgent.length > 0 && wantUrgent(streak, normal.length > 0);
      order.push(pickU ? urgent.shift() : normal.shift());
      streak = nextUrgentStreak(streak, pickU);
    }
    expect(order.slice(0, 13)).toEqual(["u01", "u02", "u03", "u04", "n01", "u05", "u06", "u07", "u08", "n02", "u09", "u10", "n03"]);
  });
});

describe("G5 retry", () => {
  it("timeout boundary 59 / 60 / 61 s", () => {
    expect(isTimeout(59_000)).toBe(false);
    expect(isTimeout(60_000)).toBe(false);
    expect(isTimeout(61_000)).toBe(true);
    expect(isTimeout(60_001)).toBe(true);
  });
  it("failure definition", () => {
    const a = ans("A", 90, 100);
    expect(isAttemptFailure(200, 1000, a)).toBe(false);
    expect(isAttemptFailure(200, 60_000, a)).toBe(false);
    expect(isAttemptFailure(200, 61_000, a)).toBe(true);
    expect(isAttemptFailure(500, 100, a)).toBe(true);
    expect(isAttemptFailure(0, 100, a)).toBe(true);
    expect(isAttemptFailure(200, 100, null)).toBe(true);
  });
  it("no 4th attempt", () => {
    expect(afterFailure(1)).toBe("RETRY");
    expect(afterFailure(2)).toBe("RETRY");
    expect(afterFailure(3)).toBe("ERROR");
  });
});

describe("G6 queue cap and Retry-After", () => {
  it("P + n = 199 / 200 → accepted · 201 → 429 + 60", () => {
    delete process.env.BUG_MODE;
    expect(checkQueueCap(198, 1).ok).toBe(true);
    expect(checkQueueCap(199, 1).ok).toBe(true);
    expect(checkQueueCap(200, 1)).toMatchObject({ ok: false, status: 429, rule: "G6", retryAfter: 60 });
    expect(checkQueueCap(199, 2)).toMatchObject({ ok: false, status: 429, retryAfter: 60 });
  });
  it.each([
    [1, 60],
    [8, 60],
    [9, 120],
    [16, 120],
    [17, 180],
  ])("P = 200, n = %i → Retry-After %i", (n, s) => {
    delete process.env.BUG_MODE;
    expect(retryAfterSeconds(200, n)).toBe(s);
    expect(checkQueueCap(200, n).retryAfter).toBe(s);
  });
  it("urgent batch is never rejected by G6", () => {
    expect(checkQueueCap(200, 5, true).ok).toBe(true);
    expect(checkQueueCap(500, 5, true).ok).toBe(true);
  });
});

describe("G8 override reason", () => {
  it.each([
    [" 123456789 ", false],
    [" 1234567890 ", true],
    [" 12345678901 ", true],
    ["ตรวจสอบแล้วครับ", true],
    ["ตรวจสอบแล้ว", true],
    ["ตรวจแล้วครับ", true],
    ["ตรวจแล้วคร", true],
    ["ตรวจแล้วค", false],
    ["", false],
    [null, false],
  ])("%j → %s", (reason, ok) => {
    expect(validateOverrideReason(reason).ok).toBe(ok);
  });
  it("status must be valid", () => {
    expect(validateOverride("OK", "1234567890").ok).toBe(true);
    expect(validateOverride("ERROR", "1234567890").ok).toBe(true);
    expect(validateOverride("QUEUED", "1234567890").ok).toBe(false);
    expect(validateOverride("OK", "123456789")).toMatchObject({ ok: false, status: 422, rule: "G8" });
  });
});

describe("G9 ok rate (round half up, integers)", () => {
  it.each([
    [5994, "59.9"],
    [5995, "60.0"],
    [5996, "60.0"],
  ])("OK %i / 10000 → %s", (ok, s) => {
    expect(formatOkRate(ok, 10_000 - ok, 0)).toBe(s);
  });
  it("divisor 0 → NA", () => {
    expect(formatOkRate(0, 0, 0)).toBe("NA");
    expect(okRateTenths(0, 0, 0)).toBeNull();
  });
  it("report steps NA → 100.0 → 50.0", () => {
    expect(formatOkRate(1, 0, 0)).toBe("100.0");
    expect(formatOkRate(1, 1, 0)).toBe("50.0");
    expect(formatOkRate(0, 1, 1)).toBe("0.0");
    expect(formatOkRate(2, 1, 0)).toBe("66.7");
    expect(formatOkRate(1, 2, 0)).toBe("33.3");
  });
});

describe("G10 red below 75.0", () => {
  it.each([
    [146, 49, "74.9", "red"],
    [3, 1, "75.0", "none"],
    [148, 49, "75.1", "none"],
    [1, 1, "50.0", "red"],
  ])("(%i, %i) → %s / %s", (ok, warn, rate, alert) => {
    const r = formatOkRate(ok, warn, 0);
    expect(r).toBe(rate);
    expect(reportAlert(r)).toBe(alert);
  });
  it("NA is not red", () => expect(reportAlert("NA")).toBe("none"));
  it("tenths input", () => {
    expect(reportAlert(749)).toBe("red");
    expect(reportAlert(750)).toBe("none");
  });
});

describe("G9 · G10 · G11 report", () => {
  const at = (d, hhmm = "12:00") => `${d}T${hhmm}:00+07:00`;
  it("Bangkok date boundary", () => {
    expect(bangkokDate("2026-12-20T16:59:59Z")).toBe("2026-12-20");
    expect(bangkokDate("2026-12-20T17:00:00Z")).toBe("2026-12-21");
  });
  it("counts per unit, total includes INVALID and ERROR, ok_rate excludes them", () => {
    const d = "2026-12-21";
    const items = [
      { unit: "U1", status: "INVALID", created_at: at(d) },
      { unit: "U1", status: "ERROR", created_at: at(d) },
      { unit: "U1", status: "OK", created_at: at(d) },
      { unit: "U1", status: "WARN", created_at: at(d) },
      { unit: "U1", status: "QUEUED", created_at: at(d) },
      { unit: "U2", status: "ALERT", created_at: at(d, "00:00") },
      { unit: "U2", status: "OK", created_at: at("2026-12-20", "23:59") },
    ];
    const rows = buildDailyReport(items, d);
    expect(rows).toEqual([
      { date: d, unit: "U1", total: 4, ok: 1, warn: 1, alert: 0, invalid: 1, error: 1, ok_rate: "50.0", red: "red" },
      { date: d, unit: "U2", total: 1, ok: 0, warn: 0, alert: 1, invalid: 0, error: 0, ok_rate: "0.0", red: "red" },
    ]);
    const csv = toCsv(rows).split("\n");
    expect(csv[0]).toBe(CSV_HEADER);
    expect(CSV_HEADER).toBe("date,unit,total,ok,warn,alert,invalid,error,ok_rate");
    expect(csv[1]).toBe(`${d},U1,4,1,1,0,1,1,50.0`);
    expect(csv[2]).toBe(`${d},U2,1,0,0,1,0,0,0.0`);
  });
  it("units without items → NA / none", () => {
    const rows = buildDailyReport([], "2026-12-21");
    expect(rows.map((r) => [r.unit, r.total, r.ok_rate, r.red])).toEqual([
      ["U1", 0, "NA", "none"],
      ["U2", 0, "NA", "none"],
    ]);
  });
  it("grouped SQL rows", () => {
    const rows = rowsFromGrouped(
      [
        { unit: "U1", status: "OK", n: "146" },
        { unit: "U1", status: "WARN", n: 49 },
      ],
      "2026-12-21",
    );
    expect(rows[0]).toMatchObject({ unit: "U1", total: 195, ok_rate: "74.9", red: "red" });
  });
});

describe("G12 RBAC", () => {
  const staff1 = { username: "staff1", role: "staff", unit: "U1" };
  const staff2 = { username: "staff2", role: "staff", unit: "U2" };
  const reviewer1 = { username: "reviewer1", role: "reviewer", unit: null };
  const admin1 = { username: "admin1", role: "admin", unit: null };

  it("seed users match DESIGN", () => {
    expect(SEED_USERS.map((u) => [u.username, u.role, u.unit])).toEqual([
      ["staff1", "staff", "U1"],
      ["staff2", "staff", "U2"],
      ["reviewer1", "reviewer", null],
      ["admin1", "admin", null],
    ]);
  });

  it.each([
    ["staff1", staff1, { "/submit": true, "/results": true, "/report": false, "/telemetry": false }],
    ["staff2", staff2, { "/submit": true, "/results": true, "/report": false, "/telemetry": false }],
    ["reviewer1", reviewer1, { "/submit": false, "/results": true, "/report": true, "/telemetry": false }],
    ["admin1", admin1, { "/submit": false, "/results": false, "/report": false, "/telemetry": true }],
    ["anonymous", null, { "/submit": false, "/results": false, "/report": false, "/telemetry": false }],
  ])("%s pages", (_n, user, table) => {
    for (const [page, ok] of Object.entries(table)) {
      expect(canAccessPage(user, page)).toBe(ok);
      expect(pageRedirect(user, page)).toBe(ok ? null : "/login");
    }
    expect(canAccessPage(user, "/login")).toBe(true);
  });

  it("visible units", () => {
    expect(visibleUnits(staff1)).toEqual(["U1"]);
    expect(visibleUnits(staff2)).toEqual(["U2"]);
    expect(visibleUnits(reviewer1)).toBeNull();
    expect(visibleUnits(admin1)).toEqual([]);
    expect(unitFilterSql(staff2, "i.unit", 3)).toEqual({ sql: "i.unit = $3", params: ["U2"] });
    expect(unitFilterSql(reviewer1)).toEqual({ sql: "TRUE", params: [] });
    expect(unitFilterSql(admin1)).toEqual({ sql: "FALSE", params: [] });
  });

  it("override only reviewer · staff/admin get 403 · anonymous 401", () => {
    expect(canOverride(reviewer1)).toBe(true);
    expect(canOverride(staff1)).toBe(false);
    expect(canOverride(admin1)).toBe(false);
    expect(apiStatus(staff1, "override:write")).toBe(403);
    expect(apiStatus(admin1, "override:write")).toBe(403);
    expect(apiStatus(null, "override:write")).toBe(401);
    expect(apiStatus(reviewer1, "report:csv")).toBe(200);
    expect(apiStatus(staff1, "report:read")).toBe(403);
    expect(apiStatus(admin1, "telemetry:read")).toBe(200);
    expect(apiStatus(reviewer1, "telemetry:read")).toBe(403);
  });

  it("submit only staff with unit", () => {
    expect(canSubmit(staff1)).toBe(true);
    expect(canSubmit(reviewer1)).toBe(false);
    expect(canSubmit(admin1)).toBe(false);
    expect(canSubmit({ username: "x", role: "staff", unit: null })).toBe(false);
  });

  it("session cookie parsing", () => {
    expect(readSessionCookie("a=1; ss_session=abc; b=2")).toBe("abc");
    expect(readSessionCookie("a=1")).toBeNull();
    expect(readSessionCookie(null)).toBeNull();
    expect(readSessionCookie("ss_session=%E0%A4%A")).toBeNull();
  });
});
