import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  BASE_URL,
  PASSWORD,
  REQUEST_ID_RE,
  TEST_KEY,
  isFinalStatus,
  type FinalStatus,
  type TestUsername,
} from './env';
import type { UploadFilePayload } from './fixtures';

export interface ApiAnswer {
  category?: string;
  gender?: string;
  colour?: string;
  conf_pct?: number;
  desc_len?: number;
  description?: string;
}

export interface ApiResultItem {
  id: string;
  batch_id?: string;
  filename: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  answer: ApiAnswer | null;
  raw: Record<string, unknown> | null;
  error: string | null;
  width_px: number;
  height_px: number;
  short_side_px: number;
  created_at: string;
  finished_at: string | null;
  report_date?: string;
  override_by: string | null;
  override_at: string | null;
  override_reason: string | null;
}

export interface ApiResultsResponse {
  count: number;
  items: ApiResultItem[];
}

export interface DomResultRow {
  id: string;
  item: string;
  unit: string;
  urgent: string;
  status: string;
  originalStatus: string;
  seq: string;
  attempts: string;
  upstream: string;
  requestId: string;
  text: string;
}

export interface DomReportRow {
  unit: string;
  total: string;
  nOk: string;
  nWarn: string;
  nAlert: string;
  nInvalid: string;
  nError: string;
  okRate: string;
  alert: string;
}

export interface SubmitResult {
  status: number;
  retryAfter: string | null;
  body: Record<string, unknown>;
  errorText: string | null;
}

/** ข-1: reset ข้อมูลทั้งหมดผ่าน POST /api/test/reset */
export async function resetDb(api: APIRequestContext): Promise<void> {
  const res = await api.post(`${BASE_URL}/api/test/reset`, {
    headers: { 'X-Test-Key': TEST_KEY },
  });
  expect(res.status(), 'ข-1: POST /api/test/reset ต้องได้ 200').toBe(200);
}

/** ข-8(p): หยุดหรือเปิด Dispatcher ผ่าน POST /api/test/dispatcher */
export async function setDispatcherPaused(api: APIRequestContext, paused: boolean): Promise<void> {
  const res = await api.post(`${BASE_URL}/api/test/dispatcher`, {
    headers: {
      'X-Test-Key': TEST_KEY,
      'Content-Type': 'application/json',
    },
    data: { paused },
  });
  expect(res.status(), `ข-8(${paused}): POST /api/test/dispatcher ต้องได้ 200`).toBe(200);
}

/** ข-2(u): ล็อกอินบนหน้า page ที่ส่งเข้ามา */
export async function loginOnPage(
  page: Page,
  username: string,
  password: string = PASSWORD,
): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('login-username').fill(username);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((url) => url.pathname !== '/login', { timeout: 15_000 });
}

/** สร้าง browser context ใหม่แล้วล็อกอินเป็นบัญชีที่กำหนด (ไม่มี recordVideo ซ้อน) */
export async function loginInNewContext(
  browser: Browser,
  username: TestUsername,
  password: string = PASSWORD,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();
  await loginOnPage(page, username, password);
  return { context, page };
}

/** สร้าง APIRequestContext ที่ล็อกอินแล้ว (ใช้สำหรับ ข-6 หรือตรวจ API แยกบทบาท) */
export async function createApiContextForUser(
  username: TestUsername,
  password: string = PASSWORD,
): Promise<APIRequestContext> {
  const ctx = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const res = await ctx.post('/api/auth/login', {
    data: { username, password },
  });
  if (res.status() !== 200) {
    const body = await res.text().catch(() => '');
    await ctx.dispose();
    throw new Error(`API login failed for ${username}: HTTP ${res.status()} ${body}`);
  }
  return ctx;
}

/** อ่าน GET /api/results จาก APIRequestContext (หรือ page.request) */
export async function getApiResults(api: APIRequestContext): Promise<ApiResultsResponse> {
  const res = await api.get(`${BASE_URL}/api/results`);
  expect(res.status(), 'GET /api/results ต้องได้ 200').toBe(200);
  return (await res.json()) as ApiResultsResponse;
}

/** ข-6: นับรายการทั้งหมดในระบบด้วยบัญชี reviewer1 (เห็นทุกร้าน) */
export async function countAllItemsAsReviewer(): Promise<number> {
  const reviewerApi = await createApiContextForUser('reviewer1');
  try {
    const data = await getApiResults(reviewerApi);
    return data.count;
  } finally {
    await reviewerApi.dispose();
  }
}

/** ข-3: ส่งชุดรูปผ่านหน้า /submit พร้อมจับ HTTP response จาก POST /api/batches */
export async function submitBatchViaUi(
  page: Page,
  files: (string | UploadFilePayload)[],
  options: { urgent?: boolean } = {},
): Promise<SubmitResult> {
  const urgent = options.urgent ?? false;
  if (!page.url().includes('/submit')) {
    await page.goto('/submit', { waitUntil: 'domcontentloaded' });
  }
  const fileInput = page.getByTestId('submit-files');
  await expect(fileInput).toBeVisible();
  if (files.every((f): f is string => typeof f === 'string')) {
    await fileInput.setInputFiles(files);
  } else {
    const payloads: UploadFilePayload[] = files.map((f) => {
      if (typeof f !== 'string') return f;
      const name = path.basename(f);
      const ext = path.extname(name).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.pdf' ? 'application/pdf' : 'image/jpeg';
      return { name, mimeType, buffer: fs.readFileSync(f) };
    });
    await fileInput.setInputFiles(payloads);
  }

  const urgentCheckbox = page.getByTestId('submit-urgent');
  if (urgent) {
    await urgentCheckbox.check();
  } else {
    await urgentCheckbox.uncheck();
  }

  const responsePromise = page.waitForResponse(
    (resp) => {
      try {
        return new URL(resp.url()).pathname === '/api/batches' && resp.request().method() === 'POST';
      } catch {
        return false;
      }
    },
    { timeout: 30_000 },
  );

  await page.getByTestId('submit-send').click();
  const response = await responsePromise;
  const status = response.status();
  const retryAfter = response.headers()['retry-after'] ?? null;
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

  let errorText: string | null = null;
  if (status >= 400) {
    const errEl = page.getByTestId('submit-error');
    await expect(errEl).toBeVisible({ timeout: 10_000 });
    errorText = (await errEl.textContent())?.trim() ?? '';
  } else {
    await expect(page.getByTestId('submit-success')).toBeVisible({ timeout: 10_000 });
  }

  return { status, retryAfter, body, errorText };
}

/**
 * ข-4: รอจนจำนวนรายการที่คาดครบก่อน แล้วตรวจว่าทุกรายการได้สถานะสุดท้าย
 * เพดานเริ่มต้น = 60 s × ceil(expectedCount / 30) ตาม TEST-PLAN ข-4
 */
export async function waitForFinalResults(
  api: APIRequestContext,
  expectedCount: number,
  options: {
    timeoutMs?: number;
    pollIntervalMs?: number;
    minId?: number;
    itemFilter?: (item: ApiResultItem) => boolean;
  } = {},
): Promise<ApiResultItem[]> {
  const timeoutMs = options.timeoutMs ?? 60_000 * Math.max(1, Math.ceil(expectedCount / 30));
  const pollIntervalMs = options.pollIntervalMs ?? 400;
  const deadline = Date.now() + timeoutMs;

  let lastItems: ApiResultItem[] = [];
  while (Date.now() < deadline) {
    const data = await getApiResults(api);
    let filtered = data.items;
    if (options.minId !== undefined) {
      filtered = filtered.filter((it) => Number(it.id) > options.minId!);
    }
    if (options.itemFilter) {
      filtered = filtered.filter(options.itemFilter);
    }
    lastItems = filtered;
    if (filtered.length >= expectedCount && filtered.every((it) => isFinalStatus(it.status))) {
      return filtered;
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  const pending = lastItems.filter((it) => !isFinalStatus(it.status)).map((it) => `${it.filename}:${it.status}`);
  throw new Error(
    `ข-4 timeout (${timeoutMs}ms): คาด ${expectedCount} รายการ, พบ ${lastItems.length} รายการ, ยังไม่จบ ${pending.length} (${pending.slice(0, 5).join(', ')})`,
  );
}

/** ข-5: อ่านแอตทริบิวต์ data-* ของ result-row จาก DOM */
export async function readResultRow(
  page: Page,
  filename: string,
  options: { dataId?: string } = {},
): Promise<DomResultRow> {
  const selector = options.dataId
    ? `[data-testid="result-row"][data-id="${options.dataId}"]`
    : `[data-testid="result-row"][data-item="${filename}"]`;
  const row: Locator = page.locator(selector);
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return {
    id: (await row.getAttribute('data-id')) ?? '',
    item: (await row.getAttribute('data-item')) ?? '',
    unit: (await row.getAttribute('data-unit')) ?? '',
    urgent: (await row.getAttribute('data-urgent')) ?? '',
    status: (await row.getAttribute('data-status')) ?? '',
    originalStatus: (await row.getAttribute('data-original-status')) ?? '',
    seq: (await row.getAttribute('data-seq')) ?? '',
    attempts: (await row.getAttribute('data-attempts')) ?? '',
    upstream: (await row.getAttribute('data-upstream')) ?? '',
    requestId: (await row.getAttribute('data-request-id')) ?? '',
    text: ((await row.textContent()) ?? '').trim(),
  };
}

/** ข-9: อ่านแถว report-row ของหน่วย U1/U2 จากหน้า /report */
export async function readReportRow(page: Page, unit: 'U1' | 'U2'): Promise<DomReportRow> {
  const row = page.locator(`[data-testid="report-row"][data-unit="${unit}"]`);
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return {
    unit,
    total: (await row.getAttribute('data-total')) ?? '',
    nOk: (await row.getAttribute('data-n-ok')) ?? '',
    nWarn: (await row.getAttribute('data-n-warn')) ?? '',
    nAlert: (await row.getAttribute('data-n-alert')) ?? '',
    nInvalid: (await row.getAttribute('data-n-invalid')) ?? '',
    nError: (await row.getAttribute('data-n-error')) ?? '',
    okRate: (await row.getAttribute('data-ok-rate')) ?? '',
    alert: (await row.getAttribute('data-alert')) ?? '',
  };
}

/** ตรวจเงื่อนไขร่วมของ S(ไฟล์) ตาม TEST-PLAN หัวข้อ 4 */
export function assertStandardMetadata(row: DomResultRow, expectedStatus?: FinalStatus): void {
  if (expectedStatus) {
    expect(row.status, `${row.item}: data-status`).toBe(expectedStatus);
  }
  expect(row.unit, `${row.item}: data-unit`).toBe('U1');
  expect(row.urgent, `${row.item}: data-urgent`).toBe('false');
  expect(row.originalStatus, `${row.item}: data-original-status === data-status`).toBe(row.status);
  expect(row.attempts, `${row.item}: data-attempts`).toBe('1');
  expect(row.upstream.trim().length, `${row.item}: data-upstream ไม่ว่าง`).toBeGreaterThan(0);
  expect(row.requestId, `${row.item}: data-request-id ตรง 32 hex`).toMatch(REQUEST_ID_RE);
}

/**
 * S(ไฟล์): ขั้นมาตรฐานของ TC สถานะในกลุ่ม 5.4
 * ข-1 → ข-2(staff1) → ข-3(ไฟล์, ปกติ) ต้องได้ 201 → ข-4 → เปิด /results → ข-5 + ตรวจร่วมทุกข้อ
 */
export async function runStandardStatusCase(
  page: Page,
  api: APIRequestContext,
  files: (string | UploadFilePayload)[],
  expectedFilenames: string[],
): Promise<{ rows: Record<string, DomResultRow>; apiItems: Record<string, ApiResultItem> }> {
  await resetDb(api);
  await loginOnPage(page, 'staff1');

  const submitRes = await submitBatchViaUi(page, files, { urgent: false });
  expect(submitRes.status, 'S(ไฟล์): POST /api/batches ต้องได้ 201').toBe(201);

  const items = await waitForFinalResults(page.request, expectedFilenames.length);
  await page.goto('/results', { waitUntil: 'networkidle' });

  const rows: Record<string, DomResultRow> = {};
  const apiItems: Record<string, ApiResultItem> = {};
  for (const name of expectedFilenames) {
    const row = await readResultRow(page, name);
    assertStandardMetadata(row);
    rows[name] = row;

    const apiItem = items.find((it) => it.filename === name);
    expect(apiItem, `API results ต้องมีรายการ ${name}`).toBeTruthy();
    apiItems[name] = apiItem!;
  }

  return { rows, apiItems };
}
