/**
 * ShopSnap · Outbox Dispatcher (worker loop ใน process เดียวกับ web) — DESIGN 1.3 · 2 · 3.2 · 3.3 · 3.4
 *
 *   G4  เลือกงานในทรานแซกชันที่ล็อก dispatcher_state FOR UPDATE + items FOR UPDATE SKIP LOCKED
 *       ด่วนก่อน · ด่วนติดกันไม่เกิน 4 เมื่อมีปกติรอ · ในกลุ่มเดียวกันเรียง created_at, id
 *       seq ตั้งเฉพาะการหยิบครั้งแรก (ลองซ้ำไม่เปลี่ยน) · seq_counter เพิ่มทีละ 1 ทั้งระบบ
 *   G5  POST {AI_BASE_URL}/v1/chat/completions · Bearer AI_API_KEY · X-Attempt 1..3 · timeout 60 s (AbortController)
 *       ล้มเหลว = ไม่ใช่ 200 · timeout/เชื่อมต่อไม่ได้ (status 0) · answer = null → ลองซ้ำหลัง 1 s · ครบ 3 → ERROR
 *   telemetry  upstream_stats (count · last_ok · last_response_at) ต่อ upstream จาก X-Upstream (แยกจุลภาค)
 *
 * การเริ่ม:
 *   - ใน Next.js: `web/instrumentation.ts` → `if (process.env.NEXT_RUNTIME === 'nodejs') (await import('./dispatcher')).startDispatcher()`
 *   - รันแยก: `npx tsx dispatcher/index.ts`
 *
 * env: AI_BASE_URL · AI_API_KEY · AI_MODEL (shopsnap) · AI_MODE (mock|gpu) · UPLOAD_DIR · PROMPT_PATH
 *      DISPATCHER_CONCURRENCY (8) · DISPATCHER_POLL_MS (200) · DISPATCHER_DISABLED=1 · AI_IMAGE_SIZE (ทับค่าจาก prompt.json)
 */
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sizeOf from 'image-size';
import type { PoolClient } from 'pg';
import { ensureDbReady, getPool } from '../lib/db';
import {
  LIMITS,
  afterFailure,
  classify,
  isAttemptFailure,
  parseModelOutputDetailed,
  wantUrgent,
  type Answer,
  type TokenLogprob,
} from '../lib/rules';

// ---------------------------------------------------------------------------
// ค่าตั้งต้น
// ---------------------------------------------------------------------------

const DEFAULT_USER_TEXT = 'Return one JSON object with keys category, gender, colour, description.';
const DEFAULT_SYSTEM_PROMPT =
  'You are ShopSnap, a product tagging assistant for an online fashion marketplace.\n' +
  'Look at the product photo and reply with exactly one JSON object and nothing else, ' +
  'with the keys in this order: category, gender, colour, description.\n' +
  '- category: exactly one of: Apparel, Accessories, Footwear, Personal Care\n' +
  '- gender: exactly one of: Men, Women, Boys, Girls, Unisex\n' +
  '- colour: the main colour of the product as a common colour name\n' +
  '- description: one short English sentence that names the product (brand, colour and type).\n' +
  'Copy the label values exactly as written above.';

const MAX_TOKENS = 160;
const JPEG_QUALITY = 95;
const RETRY_DELAY_S = 1;
/**
 * DESIGN 3.3: 60.000 s ยังรับ เกินกว่านั้นยกเลิก · ตัวจับเวลา abort ให้เผื่อเวลาเครือข่าย/คิว event loop
 * เล็กน้อย (ค่าเริ่ม 250 ms) เพื่อไม่ให้คำตอบที่เซิร์ฟเวอร์ส่งตรง 60 s ถูกตัดทิ้งเพราะ overhead ของ TCP
 */
const TIMEOUT_GRACE_MS = envInt('DISPATCHER_TIMEOUT_GRACE_MS', 250, 0, 5_000);

function envInt(name: string, dflt: number, min: number, max: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= min && v <= max ? Math.trunc(v) : dflt;
}

function log(...args: unknown[]): void {
  console.log('[dispatcher]', ...args);
}

function warn(...args: unknown[]): void {
  console.warn('[dispatcher]', ...args);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Prompt (ai/train/prompt.md · prompt.json) — ใช้ชุดเดียวกับ baseline/trained/eval
// ---------------------------------------------------------------------------

export interface PromptSpec {
  system: string;
  userText: string;
  imageSize: number;
  source: string;
}

function promptCandidates(): string[] {
  const cwd = process.cwd();
  const home = os.homedir();
  const list = [
    process.env.PROMPT_PATH,
    process.env.PROMPT_JSON,
    path.join(cwd, 'ai/train/prompt.json'),
    path.join(cwd, 'ai/train/prompt.md'),
    path.join(cwd, '../ai/train/prompt.json'),
    path.join(cwd, '../ai/train/prompt.md'),
    '/app/ai/train/prompt.json',
    '/app/ai/train/prompt.md',
    '/app/prompt/prompt.json',
    '/app/prompt/prompt.md',
    path.join(home, 'hw/results/train/prompt.json'),
    path.join(home, 'hw/results/train/prompt.md'),
    '/root/hw/results/train/prompt.json',
    '/root/hw/results/train/prompt.md',
  ];
  return list.filter((p): p is string => typeof p === 'string' && p.length > 0);
}

/** prompt.md: ข้อความใน ```text … ``` แรกหลังหัวข้อ "## System prompt" · image_size จากบรรทัด `image_size` = **N** */
export function parsePromptMarkdown(md: string): Partial<PromptSpec> {
  const out: Partial<PromptSpec> = {};
  const sec = /##\s*System prompt[^\n]*\n[\s\S]*?```[a-z]*\r?\n([\s\S]*?)\r?\n```/i.exec(md);
  if (sec) out.system = sec[1].trim();
  const size = /`image_size`\s*=\s*\*{0,2}(\d+)/.exec(md);
  if (size) out.imageSize = Number(size[1]);
  const user = /ข้อความ:\s*`([^`]+)`/.exec(md) || /User message[\s\S]*?`(Return[^`]+)`/i.exec(md);
  if (user) out.userText = user[1].trim();
  return out;
}

let promptCache: PromptSpec | null = null;

export function loadPrompt(force = false): PromptSpec {
  if (promptCache && !force) return promptCache;
  let spec: PromptSpec = { system: DEFAULT_SYSTEM_PROMPT, userText: DEFAULT_USER_TEXT, imageSize: 320, source: 'embedded' };
  for (const file of promptCandidates()) {
    try {
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      let part: Partial<PromptSpec>;
      if (file.endsWith('.json')) {
        const j = JSON.parse(text) as Record<string, unknown>;
        part = {
          system: typeof j.system === 'string' ? j.system : undefined,
          userText: typeof j.user_text === 'string' ? j.user_text : undefined,
          imageSize: typeof j.image_size === 'number' ? j.image_size : undefined,
        };
      } else {
        part = parsePromptMarkdown(text);
      }
      if (!part.system) continue;
      spec = {
        system: part.system,
        userText: part.userText || DEFAULT_USER_TEXT,
        imageSize: part.imageSize && part.imageSize > 0 ? part.imageSize : 320,
        source: file,
      };
      break;
    } catch (e) {
      warn(`อ่าน prompt จาก ${file} ไม่ได้:`, (e as Error).message);
    }
  }
  const override = Number(process.env.AI_IMAGE_SIZE);
  if (Number.isInteger(override) && override > 0) spec.imageSize = override;
  if (spec.source === 'embedded') warn('ไม่พบ ai/train/prompt.md/prompt.json → ใช้ system prompt ในโค้ด (ตั้ง PROMPT_PATH)');
  promptCache = spec;
  return spec;
}

// ---------------------------------------------------------------------------
// ภาพ: อ่าน S จากไฟล์จริง · ขยายด้านยาว = image_size (BICUBIC) · JPEG q95 · base64
// ---------------------------------------------------------------------------

export function resolveFilePath(filePath: string): string {
  if (path.isAbsolute(filePath)) return filePath;
  const uploadDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
  const candidates = [path.join(uploadDir, filePath), path.join(uploadDir, path.basename(filePath)), path.resolve(filePath)];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

/** S = min(width, height) จาก header ของไฟล์ต้นฉบับ (ก่อนขยาย) */
export function readShortSide(buf: Buffer): { width: number; height: number; S: number; type: string } {
  const d = sizeOf(buf);
  const width = Number(d.width);
  const height = Number(d.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('อ่านขนาดภาพไม่ได้');
  }
  return { width, height, S: Math.min(width, height), type: String(d.type || '') };
}

type SharpFn = (input: Buffer) => {
  rotate(): ReturnType<SharpFn>;
  resize(w: number, h: number, o: Record<string, unknown>): ReturnType<SharpFn>;
  jpeg(o: Record<string, unknown>): ReturnType<SharpFn>;
  flatten(o: Record<string, unknown>): ReturnType<SharpFn>;
  toBuffer(): Promise<Buffer>;
};
let sharpMod: SharpFn | null | undefined;

async function getSharp(): Promise<SharpFn | null> {
  if (sharpMod !== undefined) return sharpMod;
  try {
    const m = (await import('sharp')) as unknown as { default?: SharpFn };
    sharpMod = (m.default ?? (m as unknown as SharpFn)) || null;
  } catch {
    sharpMod = null;
    warn('ไม่มี sharp → ส่งภาพต้นฉบับโดยไม่ขยาย');
  }
  return sharpMod;
}

export async function toDataUrl(buf: Buffer, width: number, height: number, type: string, imageSize: number): Promise<string> {
  const sharp = await getSharp();
  if (sharp) {
    try {
      const s = imageSize / Math.max(width, height);
      const w = Math.max(1, Math.round(width * s));
      const h = Math.max(1, Math.round(height * s));
      const out = await sharp(buf)
        .flatten({ background: '#ffffff' })
        .resize(w, h, { fit: 'fill', kernel: 'cubic' })
        .jpeg({ quality: JPEG_QUALITY })
        .toBuffer();
      return `data:image/jpeg;base64,${out.toString('base64')}`;
    } catch (e) {
      warn('ขยายภาพไม่ได้ ส่งต้นฉบับแทน:', (e as Error).message);
    }
  }
  const mime = type === 'png' ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

// ---------------------------------------------------------------------------
// Request body (DESIGN 2.2)
// ---------------------------------------------------------------------------

export function buildRequestBody(prompt: PromptSpec, dataUrl: string, filename: string, mode = process.env.AI_MODE) {
  const text = mode === 'mock' ? `${prompt.userText}\nfilename: ${filename}` : prompt.userText;
  return {
    model: process.env.AI_MODEL || 'shopsnap',
    messages: [
      { role: 'system', content: prompt.system },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: dataUrl } },
          { type: 'text', text },
        ],
      },
    ],
    temperature: 0,
    max_tokens: MAX_TOKENS,
    logprobs: true,
    top_logprobs: 1,
    stream: false,
  };
}

// ---------------------------------------------------------------------------
// X-Upstream: "a:8000" · "a:8000, b:8000" (failover) · "a:8000 : b:8000" (internal redirect)
// ---------------------------------------------------------------------------

export function parseUpstreams(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(/\s*,\s*|\s+:\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '-');
}

/**
 * upstream ก่อนตัวสุดท้าย = nginx ลองแล้วล้มเหลว (failover) → last_ok=false
 * ตัวสุดท้าย = ผู้ตอบ → count+1, last_ok = (HTTP 200), last_response_at = now()
 * ยกเว้น 502/504 ซึ่ง nginx สร้างเอง (upstream ไม่ได้ตอบ) → ทุกตัวล้มเหลว ไม่นับ
 */
export function upstreamOutcomes(addrs: string[], httpStatus: number): Array<{ upstream: string; responded: boolean; ok: boolean }> {
  const gatewayError = httpStatus === 502 || httpStatus === 504 || httpStatus === 0;
  return addrs.map((upstream, i) => {
    const last = i === addrs.length - 1;
    const responded = last && !gatewayError;
    return { upstream, responded, ok: responded && httpStatus === 200 };
  });
}

async function recordUpstreams(addrs: string[], httpStatus: number): Promise<void> {
  if (addrs.length === 0) return;
  const pool = getPool();
  for (const o of upstreamOutcomes(addrs, httpStatus)) {
    if (o.responded) {
      await pool.query(
        `INSERT INTO upstream_stats (upstream, count, last_ok, last_response_at)
         VALUES ($1, 1, $2, now())
         ON CONFLICT (upstream) DO UPDATE
           SET count = upstream_stats.count + 1, last_ok = EXCLUDED.last_ok, last_response_at = now()`,
        [o.upstream, o.ok],
      );
    } else {
      await pool.query(
        `INSERT INTO upstream_stats (upstream, count, last_ok, last_response_at)
         VALUES ($1, 0, false, NULL)
         ON CONFLICT (upstream) DO UPDATE SET last_ok = false`,
        [o.upstream],
      );
    }
  }
}

// ---------------------------------------------------------------------------
// G4 · หยิบงานถัดไป (DESIGN 3.2 ตรงตัว)
// ---------------------------------------------------------------------------

export interface PickedItem {
  id: string;
  filename: string;
  file_path: string;
  urgent: boolean;
  attempts: number;
  seq: number;
  short_side_px: number;
}

export type PickResult = { kind: 'paused' } | { kind: 'empty' } | { kind: 'item'; item: PickedItem };

export async function pickNext(client: PoolClient): Promise<PickResult> {
  await client.query('BEGIN');
  try {
    let st = await client.query<{ paused: boolean; seq_counter: number; urgent_streak: number }>(
      'SELECT paused, seq_counter, urgent_streak FROM dispatcher_state WHERE id = 1 FOR UPDATE',
    );
    if (st.rowCount === 0) {
      await client.query(
        'INSERT INTO dispatcher_state (id, paused, seq_counter, urgent_streak) VALUES (1, false, 0, 0) ON CONFLICT (id) DO NOTHING',
      );
      st = await client.query('SELECT paused, seq_counter, urgent_streak FROM dispatcher_state WHERE id = 1 FOR UPDATE');
    }
    const state = st.rows[0];
    if (state.paused) {
      await client.query('COMMIT');
      return { kind: 'paused' };
    }
    const nw = await client.query<{ w: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM items WHERE urgent = false AND status = 'QUEUED' AND next_attempt_at <= now()) AS w`,
    );
    const want = wantUrgent(Number(state.urgent_streak), nw.rows[0].w);
    const sel = await client.query<{ id: string; urgent: boolean; seq: number | null; attempts: number }>(
      `SELECT id, urgent, seq, attempts FROM items
        WHERE status = 'QUEUED' AND next_attempt_at <= now()
        ORDER BY (urgent = $1) DESC, created_at, id
        LIMIT 1
        FOR UPDATE SKIP LOCKED`,
      [want],
    );
    if (sel.rowCount === 0) {
      await client.query('COMMIT');
      return { kind: 'empty' };
    }
    const row = sel.rows[0];
    if (row.attempts >= LIMITS.MAX_ATTEMPTS) {
      // ไม่ควรเกิด · กันไม่ให้มีครั้งที่ 4
      await client.query(
        `UPDATE items SET status = 'ERROR', original_status = COALESCE(original_status, 'ERROR'),
                error = COALESCE(error, 'attempts exhausted'), finished_at = now() WHERE id = $1`,
        [row.id],
      );
      await client.query('COMMIT');
      return { kind: 'empty' };
    }
    const firstPick = row.seq === null;
    const upd = await client.query<PickedItem>(
      `UPDATE items SET status = 'PROCESSING', attempts = attempts + 1,
              seq = COALESCE(seq, $2::int + 1)
        WHERE id = $1
        RETURNING id::text, filename, file_path, urgent, attempts, seq, short_side_px`,
      [row.id, state.seq_counter],
    );
    await client.query(
      `UPDATE dispatcher_state SET
              seq_counter   = seq_counter + (CASE WHEN $1::boolean THEN 1 ELSE 0 END),
              urgent_streak = CASE WHEN $2::boolean THEN urgent_streak + 1 ELSE 0 END
        WHERE id = 1`,
      [firstPick, row.urgent],
    );
    await client.query('COMMIT');
    return { kind: 'item', item: upd.rows[0] };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

// ---------------------------------------------------------------------------
// G5 · เรียก NGINX 1 ครั้ง
// ---------------------------------------------------------------------------

export interface CallResult {
  httpStatus: number; // 0 = timeout / เชื่อมต่อไม่ได้
  durationMs: number;
  upstream: string | null;
  requestId: string | null;
  text: string | null;
  logprobs: unknown;
  completionTokens: number | null;
  body: unknown;
  error: string | null;
}

export async function callModel(body: unknown, attempt: number): Promise<CallResult> {
  const base = (process.env.AI_BASE_URL || 'http://nginx:8080').replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LIMITS.ATTEMPT_TIMEOUT_MS + TIMEOUT_GRACE_MS);
  const t0 = performance.now();
  const res: CallResult = {
    httpStatus: 0,
    durationMs: 0,
    upstream: null,
    requestId: null,
    text: null,
    logprobs: null,
    completionTokens: null,
    body: null,
    error: null,
  };
  try {
    const r = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.AI_API_KEY || ''}`,
        'Content-Type': 'application/json',
        'X-Attempt': String(attempt),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    res.upstream = r.headers.get('x-upstream');
    res.requestId = r.headers.get('x-request-id');
    const raw = await r.text();
    res.httpStatus = r.status;
    try {
      res.body = JSON.parse(raw);
    } catch {
      res.body = null;
    }
    const choice = (res.body as { choices?: Array<Record<string, any>> } | null)?.choices?.[0];
    res.text = typeof choice?.message?.content === 'string' ? choice.message.content : null;
    res.logprobs = choice?.logprobs ?? null;
    const ct = (res.body as { usage?: { completion_tokens?: unknown } } | null)?.usage?.completion_tokens;
    res.completionTokens = typeof ct === 'number' ? ct : null;
    if (r.status !== 200) res.error = `HTTP ${r.status}: ${raw.slice(0, 200)}`;
  } catch (e) {
    res.httpStatus = 0;
    res.error = ctrl.signal.aborted ? `timeout > ${LIMITS.ATTEMPT_TIMEOUT_MS / 1000} s` : `fetch: ${(e as Error).message}`;
  } finally {
    clearTimeout(timer);
    res.durationMs = Math.round(performance.now() - t0);
  }
  return res;
}

// ---------------------------------------------------------------------------
// ประมวลผล 1 ครั้งของ 1 รายการ
// ---------------------------------------------------------------------------

export async function processItem(item: PickedItem): Promise<string> {
  const pool = getPool();
  const attempt = item.attempts; // หลัง +1 ตอนหยิบ = ครั้งที่ของรายการนี้ (1..3)
  let call: CallResult | null = null;
  let S = Number(item.short_side_px) || 0;
  let answer: Answer | null = null;
  let tokens: TokenLogprob[] = [];
  let description: string | null = null;
  let failReason: string | null = null;

  try {
    const buf = await readFile(resolveFilePath(item.file_path));
    const dim = readShortSide(buf);
    S = dim.S;
    const prompt = loadPrompt();
    const dataUrl = await toDataUrl(buf, dim.width, dim.height, dim.type, prompt.imageSize);
    call = await callModel(buildRequestBody(prompt, dataUrl, item.filename), attempt);
    if (call.httpStatus === 200) {
      const parsed = parseModelOutputDetailed(call.text, call.logprobs as never);
      if (parsed) {
        answer = parsed.answer;
        tokens = parsed.tokens;
        description = parsed.description;
      } else {
        failReason = 'แปลง JSON ของโมเดลไม่ได้ (answer = null)';
      }
    } else {
      failReason = call.error || `HTTP ${call.httpStatus}`;
    }
  } catch (e) {
    failReason = `เตรียมภาพไม่ได้: ${(e as Error).message}`;
  }

  const httpStatus = call?.httpStatus ?? 0;
  const failed = isAttemptFailure(httpStatus, 0, answer) || failReason !== null;

  await pool
    .query(
      `INSERT INTO attempts (item_id, attempt_no, http_status, upstream, request_id, duration_ms, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [item.id, attempt, httpStatus, call?.upstream ?? null, call?.requestId ?? null, call?.durationMs ?? 0, failed ? failReason : null],
    )
    .catch((e) => warn(`บันทึก attempts ของ ${item.id} ไม่ได้:`, e.message));

  if (call) {
    await recordUpstreams(parseUpstreams(call.upstream), httpStatus).catch((e) => warn('upstream_stats:', e.message));
  }

  const raw =
    call && call.text !== null
      ? {
          text: call.text,
          logprobs: tokens.map((t) => ({ token: t.token, logprob: t.logprob })),
          completion_tokens: call.completionTokens,
          ...(description !== null ? { description } : {}),
        }
      : null;

  if (!failed && answer) {
    const status = classify(answer, S);
    await pool.query(
      `UPDATE items SET status = $2, original_status = $2, answer = $3::jsonb, raw = $4::jsonb,
              upstream = $5, request_id = $6, short_side_px = $7, error = NULL, finished_at = now()
        WHERE id = $1 AND status = 'PROCESSING'`,
      [item.id, status, JSON.stringify(answer), JSON.stringify(raw), call?.upstream ?? null, call?.requestId ?? null, S],
    );
    return status;
  }

  if (afterFailure(attempt) === 'RETRY') {
    await pool.query(
      `UPDATE items SET status = 'QUEUED', next_attempt_at = now() + make_interval(secs => $2),
              upstream = COALESCE($3, upstream), request_id = COALESCE($4, request_id),
              raw = COALESCE($5::jsonb, raw), error = $6
        WHERE id = $1 AND status = 'PROCESSING'`,
      [item.id, RETRY_DELAY_S, call?.upstream ?? null, call?.requestId ?? null, raw ? JSON.stringify(raw) : null, failReason],
    );
    return 'RETRY';
  }

  await pool.query(
    `UPDATE items SET status = 'ERROR', original_status = 'ERROR', error = $2,
            upstream = COALESCE($3, upstream), request_id = COALESCE($4, request_id),
            raw = COALESCE($5::jsonb, raw), finished_at = now()
      WHERE id = $1 AND status = 'PROCESSING'`,
    [item.id, failReason, call?.upstream ?? null, call?.requestId ?? null, raw ? JSON.stringify(raw) : null],
  );
  return 'ERROR';
}

// ---------------------------------------------------------------------------
// วงจร worker
// ---------------------------------------------------------------------------

/** DESIGN 3.3: รายการที่ค้าง PROCESSING ตอนเริ่ม process → QUEUED (attempts < 3) หรือ ERROR */
export async function recoverStuck(): Promise<void> {
  const pool = getPool();
  const r1 = await pool.query(
    `UPDATE items SET status = 'QUEUED', next_attempt_at = now() WHERE status = 'PROCESSING' AND attempts < $1`,
    [LIMITS.MAX_ATTEMPTS],
  );
  const r2 = await pool.query(
    `UPDATE items SET status = 'ERROR', original_status = 'ERROR',
            error = COALESCE(error, 'process ล่มระหว่างประมวลผลครั้งที่ 3'), finished_at = now()
      WHERE status = 'PROCESSING' AND attempts >= $1`,
    [LIMITS.MAX_ATTEMPTS],
  );
  if ((r1.rowCount ?? 0) + (r2.rowCount ?? 0) > 0) log(`คืนรายการค้าง: QUEUED ${r1.rowCount} · ERROR ${r2.rowCount}`);
}

interface DispatcherHandle {
  running: boolean;
  stop: () => Promise<void>;
  done: Promise<void>;
}

const g = globalThis as unknown as { __shopsnapDispatcher?: DispatcherHandle };

async function workerLoop(id: number, h: DispatcherHandle, pollMs: number): Promise<void> {
  while (h.running) {
    let picked: PickResult;
    try {
      const client = await getPool().connect();
      try {
        picked = await pickNext(client);
      } finally {
        client.release();
      }
    } catch (e) {
      warn(`worker ${id} หยิบงานไม่ได้:`, (e as Error).message);
      await sleep(1_000);
      continue;
    }
    if (picked.kind !== 'item') {
      await sleep(pollMs);
      continue;
    }
    const it = picked.item;
    try {
      const out = await processItem(it);
      log(`#${it.seq} ${it.urgent ? 'U' : 'N'} ${it.filename} attempt ${it.attempts} → ${out}`);
    } catch (e) {
      warn(`worker ${id} ประมวลผล ${it.id} ไม่ได้:`, (e as Error).message);
      // ไม่ให้รายการค้าง PROCESSING
      await getPool()
        .query(
          `UPDATE items SET
                  status = CASE WHEN attempts < $2 THEN 'QUEUED' ELSE 'ERROR' END,
                  original_status = CASE WHEN attempts < $2 THEN original_status ELSE 'ERROR' END,
                  finished_at = CASE WHEN attempts < $2 THEN finished_at ELSE now() END,
                  next_attempt_at = now() + interval '1 second',
                  error = $3
            WHERE id = $1 AND status = 'PROCESSING'`,
          [it.id, LIMITS.MAX_ATTEMPTS, `dispatcher: ${(e as Error).message}`],
        )
        .catch(() => {});
    }
  }
}

/** เริ่ม Dispatcher (เรียกซ้ำได้ · มีได้ชุดเดียวต่อ process) */
export function startDispatcher(opts: { concurrency?: number; pollMs?: number } = {}): DispatcherHandle | null {
  if (process.env.DISPATCHER_DISABLED === '1') {
    log('DISPATCHER_DISABLED=1 → ไม่เริ่ม');
    return null;
  }
  if (g.__shopsnapDispatcher?.running) return g.__shopsnapDispatcher;
  const concurrency = opts.concurrency ?? envInt('DISPATCHER_CONCURRENCY', 8, 1, 64);
  const pollMs = opts.pollMs ?? envInt('DISPATCHER_POLL_MS', 200, 20, 10_000);

  let resolveDone!: () => void;
  const h: DispatcherHandle = {
    running: true,
    done: new Promise<void>((r) => (resolveDone = r)),
    stop: async () => {
      h.running = false;
      await h.done;
    },
  };
  g.__shopsnapDispatcher = h;

  (async () => {
    // รอ DB พร้อม (migration + seed) ก่อนเริ่ม
    for (let i = 0; h.running; i++) {
      try {
        await ensureDbReady();
        await recoverStuck();
        break;
      } catch (e) {
        if (i % 10 === 0) warn('รอฐานข้อมูล:', (e as Error).message);
        await sleep(1_000);
      }
    }
    const p = loadPrompt();
    log(
      `เริ่ม concurrency=${concurrency} AI_BASE_URL=${process.env.AI_BASE_URL || 'http://nginx:8080'} ` +
        `mode=${process.env.AI_MODE || 'mock'} model=${process.env.AI_MODEL || 'shopsnap'} prompt=${p.source} image_size=${p.imageSize}`,
    );
    await Promise.all(Array.from({ length: concurrency }, (_, i) => workerLoop(i, h, pollMs)));
  })()
    .catch((e) => warn('หยุดเพราะข้อผิดพลาด:', (e as Error).message))
    .finally(() => {
      h.running = false;
      if (g.__shopsnapDispatcher === h) g.__shopsnapDispatcher = undefined;
      resolveDone();
    });

  return h;
}

export async function stopDispatcher(): Promise<void> {
  await g.__shopsnapDispatcher?.stop();
}

export function dispatcherRunning(): boolean {
  return Boolean(g.__shopsnapDispatcher?.running);
}

// รันแยกเป็น process: `npx tsx dispatcher/index.ts`
if (typeof process !== 'undefined' && /dispatcher[\\/]index\.(ts|js|mjs)$/.test(process.argv[1] || '')) {
  const h = startDispatcher();
  const shutdown = () => {
    log('กำลังหยุด…');
    void stopDispatcher().then(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  if (!h) process.exit(0);
}
