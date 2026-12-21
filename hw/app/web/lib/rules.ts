/**
 * ShopSnap · กติกาทั้งหมดของฝั่งเว็บ (ที่เดียว) — DESIGN 2.4 · 3.1 · 3.2 · 3.3 · REQUIREMENTS 2
 *
 *   R1–R4 · G7   classify / evaluateStatus (โหมด mock และ gpu ใช้โค้ดชุดเดียวกัน)
 *   FR-11        parseModelOutput / parseCompletion (แปลงคำตอบโมเดลเป็น answer)
 *   G1 G2 G3     validateBatch และฟังก์ชันย่อย
 *   G4           wantUrgent (ตัวเลือกกลุ่มงาน 4 : 1)
 *   G5           isTimeout / isAttemptFailure / afterFailure
 *   G6           checkQueueCap / retryAfterSeconds
 *   G8           validateOverride / validateOverrideReason
 *   G9 G10       okRateTenths / formatOkRate / reportAlert
 *
 * ไม่มี I/O · ค่าขอบร้อยละและความยาวเทียบด้วยจำนวนเต็มเท่านั้น
 * โหมดอ่านจาก env ทุกครั้งที่เรียก (ชุดทดสอบตั้งค่าได้) หรือสร้างชุดกฎเองด้วย createRules(mode)
 */

// ---------------------------------------------------------------------------
// ชนิดข้อมูล
// ---------------------------------------------------------------------------

export type Status = "OK" | "WARN" | "ALERT" | "INVALID" | "ERROR";
export type RuleStatus = "OK" | "WARN" | "ALERT" | "INVALID";

export const STATUSES: readonly Status[] = ["OK", "WARN", "ALERT", "INVALID", "ERROR"];
export const CATEGORIES = ["Apparel", "Accessories", "Footwear", "Personal Care"] as const;
export const PERSONAL_CARE = "Personal Care";

export interface Answer {
  category: string;
  gender: string;
  colour: string;
  conf_pct: number;
  desc_len: number;
}

export interface TokenLogprob {
  token: string;
  logprob: number;
}

export type LogprobsInput =
  | readonly TokenLogprob[]
  | { content?: readonly TokenLogprob[] | null }
  | null
  | undefined;

export interface ParsedOutput {
  answer: Answer;
  description: string;
  /** token ของค่า category ตามลำดับ (เก็บลง raw.logprobs) */
  tokens: TokenLogprob[];
}

export type Check<E = {}> = { ok: true } | ({ ok: false; status: number; rule: string; message: string } & E);

// ---------------------------------------------------------------------------
// ค่าคงที่
// ---------------------------------------------------------------------------

export const LIMITS = Object.freeze({
  BATCH_MIN: 1, // G1
  BATCH_MAX: 30, // G1
  MAX_FILE_BYTES: 5 * 1024 * 1024, // G2 = 5,242,880
  URGENT_MAX: 5, // G3
  URGENT_STREAK_MAX: 4, // G4
  MAX_ATTEMPTS: 3, // G5
  ATTEMPT_TIMEOUT_MS: 60_000, // G5
  RETRY_AFTER_MIN_S: 60, // G6
  RETRY_AFTER_STEP_ITEMS: 8, // G6
  OVERRIDE_REASON_MIN: 10, // G8
  RED_BELOW_TENTHS: 750, // G10 (75.0)
  CONF_WARN_MIN: 50, // R1
  DESC_MIN: 20, // R2
  DESC_MAX: 200, // R2
});

interface Profile {
  confOkMin: number;
  minSide: number;
  queueCap: number;
}

const PROFILES: Readonly<Record<"0" | "1", Profile>> = Object.freeze({
  "0": Object.freeze({ confOkMin: 80, minSide: 50, queueCap: 200 }),
  "1": Object.freeze({ confOkMin: 81, minSide: 51, queueCap: 201 }),
});

function currentMode(): "0" | "1" {
  return process.env.BUG_MODE === "1" ? "1" : "0";
}

// ---------------------------------------------------------------------------
// G7 · ลำดับความสำคัญของสถานะ
// ---------------------------------------------------------------------------

export const SEVERITY: Readonly<Record<Status, number>> = Object.freeze({
  OK: 0,
  WARN: 1,
  ALERT: 2,
  INVALID: 3,
  ERROR: 4,
});

export function maxBySeverity<T extends Status>(hits: readonly T[]): T {
  let best = hits[0];
  for (const h of hits) if (SEVERITY[h] > SEVERITY[best]) best = h;
  return best;
}

export function isStatus(v: unknown): v is Status {
  return typeof v === "string" && (STATUSES as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// G6 · สูตร Retry-After (จำนวนเต็มล้วน)
// ---------------------------------------------------------------------------

function retryAfterFor(over: number): number {
  const steps = Math.floor((over + LIMITS.RETRY_AFTER_STEP_ITEMS - 1) / LIMITS.RETRY_AFTER_STEP_ITEMS);
  return Math.max(LIMITS.RETRY_AFTER_MIN_S, steps * 60);
}

/** Retry-After = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) วินาที */
export function retryAfterSeconds(P: number, n: number): number {
  return retryAfterFor(P + n - 200);
}

// ---------------------------------------------------------------------------
// ชุดกฎที่ขึ้นกับโหมด
// ---------------------------------------------------------------------------

export interface Rules {
  classify(a: Answer, S: number): RuleStatus;
  evaluateStatus(a: Answer, S: number): RuleStatus;
  checkQueueCap(P: number, n: number, urgent?: boolean): Check<{ retryAfter: number }>;
}

export function createRules(mode: "0" | "1" | boolean = "0"): Rules {
  const key: "0" | "1" = mode === true || mode === "1" ? "1" : "0";
  const p = PROFILES[key];

  function classify(a: Answer, S: number): RuleStatus {
    const hits: RuleStatus[] = ["OK"];
    if (!Number.isFinite(S) || S < p.minSide) hits.push("INVALID"); // R4
    const c = Math.trunc(a.conf_pct);
    if (c < LIMITS.CONF_WARN_MIN) hits.push("ALERT"); // R1
    else if (c < p.confOkMin) hits.push("WARN"); // R1
    if (a.desc_len < LIMITS.DESC_MIN || a.desc_len > LIMITS.DESC_MAX) hits.push("WARN"); // R2
    if (a.category === PERSONAL_CARE) hits.push("WARN"); // R3
    return maxBySeverity(hits); // G7
  }

  function checkQueueCap(P: number, n: number, urgent = false): Check<{ retryAfter: number }> {
    if (urgent) return { ok: true };
    const total = P + n;
    if (total <= p.queueCap) return { ok: true };
    return {
      ok: false,
      status: 429,
      rule: "G6",
      retryAfter: retryAfterFor(total - p.queueCap),
      message: `คิวงานปกติเต็ม (ค้าง ${P} + ส่ง ${n} เกิน 200) กรุณาลองใหม่ภายหลัง`,
    };
  }

  return { classify, evaluateStatus: classify, checkQueueCap };
}

const activeRules = (): Rules => createRules(currentMode());

/** R1–R4 + G7 → OK | WARN | ALERT | INVALID */
export function classify(a: Answer, S: number): RuleStatus {
  return activeRules().classify(a, S);
}

export const evaluateStatus = classify;

/** G6 · ชุดปกติ P + n ≤ 200 → รับ · เกิน → 429 + Retry-After · ชุดด่วนไม่ตรวจ */
export function checkQueueCap(P: number, n: number, urgent = false): Check<{ retryAfter: number }> {
  return activeRules().checkQueueCap(P, n, urgent);
}

// ---------------------------------------------------------------------------
// FR-11 · แปลงคำตอบของโมเดลเป็น answer (DESIGN 2.4)
// ---------------------------------------------------------------------------

export function codePointLength(s: string): number {
  return [...s.trim()].length;
}

function stripFence(text: string): { body: string; offset: number } {
  const m = /^\s*```[A-Za-z0-9_-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*```\s*$/.exec(text);
  if (!m) return { body: text, offset: 0 };
  const inner = m[1];
  return { body: inner, offset: text.indexOf(inner, text.indexOf("```") + 3) };
}

/** ตำแหน่ง [start, end) ของค่า string ของ key ระดับบนสุด (ไม่รวมเครื่องหมายคำพูด) */
function topLevelValueSpan(json: string, wanted: string): [number, number] | null {
  let depth = 0;
  let expectKey = false;
  let lastKey: string | null = null;
  let i = 0;
  while (i < json.length) {
    const ch = json[i];
    if (ch === '"') {
      const start = i;
      i++;
      while (i < json.length && json[i] !== '"') i += json[i] === "\\" ? 2 : 1;
      const end = i; // ตำแหน่งเครื่องหมายคำพูดปิด
      if (depth === 1) {
        if (expectKey) {
          try {
            lastKey = JSON.parse(json.slice(start, end + 1)) as string;
          } catch {
            lastKey = null;
          }
        } else if (lastKey === wanted) {
          return [start + 1, end];
        }
      }
      i++;
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth++;
      if (depth === 1 && ch === "{") expectKey = true;
    } else if (ch === "}" || ch === "]") {
      depth--;
    } else if (depth === 1) {
      if (ch === ",") expectKey = true;
      else if (ch === ":") expectKey = false;
    }
    i++;
  }
  return null;
}

function tokenList(lp: LogprobsInput): TokenLogprob[] {
  if (!lp) return [];
  const arr = Array.isArray(lp) ? lp : (lp as { content?: readonly TokenLogprob[] | null }).content;
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((t) => t && typeof t.token === "string" && typeof t.logprob === "number" && Number.isFinite(t.logprob))
    .map((t) => ({ token: t.token, logprob: t.logprob }));
}

function categoryTokens(text: string, span: [number, number], value: string, toks: TokenLogprob[]): TokenLogprob[] {
  const joined = toks.map((t) => t.token).join("");
  const base = text.length > 0 ? joined.indexOf(text) : -1;
  if (base >= 0) {
    // logprobs ครอบข้อความทั้งหมด (อาจมี special token นำหน้า/ต่อท้าย เช่น <|im_end|>)
    const from = base + span[0];
    const to = base + span[1];
    const out: TokenLogprob[] = [];
    let pos = 0;
    for (const t of toks) {
      const s = pos;
      const e = pos + t.token.length;
      pos = e;
      if (s < to && e > from) out.push(t);
    }
    return out;
  }
  // logprobs ไม่ครอบข้อความทั้งหมด: หาลำดับ token ติดกันที่ประกอบเป็นค่า category
  const target = value.trim();
  if (!target) return [];
  for (let i = 0; i < toks.length; i++) {
    let acc = "";
    for (let j = i; j < toks.length; j++) {
      acc += toks[j].token;
      const core = acc.replace(/^[\s":]+|[\s",}]+$/g, "");
      if (j === i && core.length === 0) break;
      if (core === target) return toks.slice(i, j + 1);
      if (!target.startsWith(core)) break;
    }
  }
  return [];
}

/**
 * แปลง content ของโมเดล + logprobs → answer หรือ null (แปลงไม่ได้ = ครั้งนั้นล้มเหลวตาม G5)
 * conf_pct = ⌊exp(Σ logprob ของ token ค่า category) × 100⌋ จำกัด 0–100
 */
export function parseModelOutputDetailed(text: unknown, logprobs?: LogprobsInput): ParsedOutput | null {
  if (typeof text !== "string") return null;
  const { body, offset } = stripFence(text);
  let obj: unknown;
  try {
    obj = JSON.parse(body);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  for (const k of ["category", "gender", "colour", "description"]) {
    if (typeof o[k] !== "string") return null;
  }
  const category = (o.category as string).trim();
  const rel = topLevelValueSpan(body, "category");
  if (!rel) return null;
  const span: [number, number] = [rel[0] + offset, rel[1] + offset];
  const toks = categoryTokens(text, span, o.category as string, tokenList(logprobs));
  if (toks.length === 0) return null;
  let sum = 0;
  for (const t of toks) sum += t.logprob;
  const conf = Math.min(100, Math.max(0, Math.floor(Math.exp(sum) * 100)));
  if (!Number.isFinite(conf)) return null;
  const description = o.description as string;
  return {
    answer: {
      category,
      gender: (o.gender as string).trim(),
      colour: (o.colour as string).trim(),
      conf_pct: conf,
      desc_len: codePointLength(description),
    },
    description: description.trim(),
    tokens: toks,
  };
}

export function parseModelOutput(text: unknown, logprobs?: LogprobsInput): Answer | null {
  return parseModelOutputDetailed(text, logprobs)?.answer ?? null;
}

export const parseAnswer = parseModelOutput;

/** รับ body ของ /v1/chat/completions (non-stream) ทั้งก้อน */
export function parseCompletion(body: unknown): ParsedOutput | null {
  try {
    const choice = (body as { choices?: Array<Record<string, any>> })?.choices?.[0];
    if (!choice) return null;
    return parseModelOutputDetailed(choice.message?.content, choice.logprobs);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// G1 · G2 · G3 · ตรวจชุดก่อนบันทึก (ผิดข้อใดปฏิเสธทั้งชุด)
// ---------------------------------------------------------------------------

export type ImageKind = "jpeg" | "png";

export function detectImageType(head: Uint8Array | ArrayLike<number>): ImageKind | null {
  const b = head;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return "png";
  return null;
}

export function checkBatchSize(n: number): Check {
  if (Number.isInteger(n) && n >= LIMITS.BATCH_MIN && n <= LIMITS.BATCH_MAX) return { ok: true };
  return { ok: false, status: 422, rule: "G1", message: `ต้องส่งชุดละ 1–30 ไฟล์ (ส่งมา ${n})` };
}

export function checkFileSize(bytes: number): boolean {
  return Number.isInteger(bytes) && bytes >= 0 && bytes <= LIMITS.MAX_FILE_BYTES;
}

export function checkUrgentSize(n: number, urgent: boolean): Check {
  if (!urgent || n <= LIMITS.URGENT_MAX) return { ok: true };
  return { ok: false, status: 422, rule: "G3", message: `ชุดด่วนส่งได้ไม่เกิน 5 ไฟล์ (ส่งมา ${n})` };
}

export interface BatchFile {
  name: string;
  size: number;
  head: Uint8Array | ArrayLike<number>;
}

export function validateFile(f: BatchFile): Check {
  if (!checkFileSize(f.size)) {
    return { ok: false, status: 422, rule: "G2", message: `ไฟล์ ${f.name} ใหญ่เกิน 5 MB (${f.size} ไบต์)` };
  }
  if (!detectImageType(f.head)) {
    return { ok: false, status: 422, rule: "G2", message: `ไฟล์ ${f.name} ไม่ใช่ภาพ JPG หรือ PNG` };
  }
  return { ok: true };
}

/** G1 → G2 → G3 ตามลำดับ DESIGN 3.1 (G6 ตรวจต่อในทรานแซกชันด้วย checkQueueCap) */
export function validateBatch(files: readonly BatchFile[], urgent: boolean): Check {
  const size = checkBatchSize(files.length);
  if (!size.ok) return size;
  for (const f of files) {
    const r = validateFile(f);
    if (!r.ok) return r;
  }
  return checkUrgentSize(files.length, urgent);
}

// ---------------------------------------------------------------------------
// G4 · เลือกกลุ่มงานถัดไป
// ---------------------------------------------------------------------------

/** want_urgent = (urgent_streak < 4) OR NOT normal_waiting */
export function wantUrgent(urgentStreak: number, normalWaiting: boolean): boolean {
  return urgentStreak < LIMITS.URGENT_STREAK_MAX || !normalWaiting;
}

export function nextUrgentStreak(streak: number, pickedUrgent: boolean): number {
  return pickedUrgent ? streak + 1 : 0;
}

// ---------------------------------------------------------------------------
// G5 · ลองซ้ำไม่เกิน 3 ครั้ง · timeout 60 วินาที
// ---------------------------------------------------------------------------

/** 60.000 s ยังรับ · เกินกว่านั้น = timeout */
export function isTimeout(elapsedMs: number): boolean {
  return elapsedMs > LIMITS.ATTEMPT_TIMEOUT_MS;
}

/** ล้มเหลว = ไม่ใช่ HTTP 200 (รวม status 0) · เกิน 60 s · answer แปลงไม่ได้ */
export function isAttemptFailure(httpStatus: number, elapsedMs: number, answer: Answer | null): boolean {
  return httpStatus !== 200 || isTimeout(elapsedMs) || answer === null;
}

/** attempts = จำนวนครั้งที่ลองไปแล้ว (รวมครั้งที่เพิ่งล้มเหลว) */
export function afterFailure(attempts: number): "RETRY" | "ERROR" {
  return attempts < LIMITS.MAX_ATTEMPTS ? "RETRY" : "ERROR";
}

// ---------------------------------------------------------------------------
// G8 · การแก้ผล
// ---------------------------------------------------------------------------

export function validateOverrideReason(reason: unknown): Check {
  if (typeof reason === "string" && codePointLength(reason) >= LIMITS.OVERRIDE_REASON_MIN) return { ok: true };
  return { ok: false, status: 422, rule: "G8", message: "เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร" };
}

export function validateOverride(newStatus: unknown, reason: unknown): Check {
  if (!isStatus(newStatus)) {
    return { ok: false, status: 422, rule: "G8", message: "สถานะต้องเป็น OK/WARN/ALERT/INVALID/ERROR" };
  }
  return validateOverrideReason(reason);
}

// ---------------------------------------------------------------------------
// G9 · G10 · อัตราปกติรายวันและสีแดง
// ---------------------------------------------------------------------------

/** OK ÷ (OK + WARN + ALERT) × 100 เป็นหน่วย 0.1 ปัดครึ่งขึ้น · ตัวหาร 0 → null */
export function okRateTenths(ok: number, warn: number, alert: number): number | null {
  const den = ok + warn + alert;
  if (den <= 0) return null;
  return Math.floor((2 * ok * 1000 + den) / (2 * den));
}

export function formatTenths(t: number | null): string {
  if (t === null) return "NA";
  return `${Math.floor(t / 10)}.${t % 10}`;
}

export function formatOkRate(ok: number, warn: number, alert: number): string {
  return formatTenths(okRateTenths(ok, warn, alert));
}

function parseTenths(rate: string | number | null): number | null {
  if (rate === null) return null;
  if (typeof rate === "number") return Number.isInteger(rate) ? rate : null;
  const m = /^(\d+)\.(\d)$/.exec(rate.trim());
  return m ? Number(m[1]) * 10 + Number(m[2]) : null;
}

/** อัตราปกติ (ปัดแล้ว) ต่ำกว่า 75.0 → red · NA → none · รับสตริง "74.9" หรือจำนวนเต็มหน่วย 0.1 */
export function reportAlert(rate: string | number | null): "red" | "none" {
  const t = parseTenths(rate);
  return t !== null && t < LIMITS.RED_BELOW_TENTHS ? "red" : "none";
}
