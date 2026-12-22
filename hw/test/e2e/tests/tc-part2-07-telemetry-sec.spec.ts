import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { BASE_URL, COMPOSE_FILE } from '../helpers/env';
import {
  getApiResults,
  loginInNewContext,
  loginOnPage,
  resetDb,
  submitBatchViaUi,
  waitForFinalResults,
} from '../helpers/api';
import { makeNumberedJpegUploads } from '../helpers/fixtures';
import {
  countNginxLogLines,
  waitForNewNginxLogEntries,
} from '../helpers/nginx-log';

interface UpstreamDomRow {
  upstream: string;
  state: string;
  count: number;
}

async function readUpstreamRows(page: Page): Promise<UpstreamDomRow[]> {
  const rows = page.locator('[data-testid="upstream-row"]');
  return rows.evaluateAll((els) =>
    els.map((el) => ({
      upstream: el.getAttribute('data-upstream') ?? '',
      state: el.getAttribute('data-state') ?? '',
      count: Number(el.getAttribute('data-count') ?? '0'),
    })),
  );
}

function getContainerIp(containerName: string): string {
  const ip = execFileSync(
    'docker',
    ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', containerName],
    { encoding: 'utf8' },
  ).trim();
  if (!ip) {
    throw new Error(`ไม่พบ IP ของ container ${containerName}`);
  }
  return ip;
}

test.describe('5.7 Telemetry · Load balance · Failover · API key', () => {
  test('TC-TEL-1 ส่ง 30 รายการกระจาย 2 upstream (least_conn) ตรงทั้ง /telemetry, /results และ nginx_access.log', async ({
    page,
    browser,
    request,
  }) => {
    await resetDb(request);
    const logStart = countNginxLogLines();

    const staff = await loginInNewContext(browser, 'staff1');
    let lbItems: Awaited<ReturnType<typeof waitForFinalResults>> = [];
    let domUpstreams: string[] = [];
    try {
      const files = makeNumberedJpegUploads('kA_f90_d100_lb', 1, 30, 2);
      const submitRes = await submitBatchViaUi(staff.page, files, { urgent: false });
      expect(submitRes.status).toBe(201);
      lbItems = await waitForFinalResults(staff.page.request, 30, { timeoutMs: 60_000 });

      // ข-5 ทุกแถว: อ่าน data-upstream จาก DOM /results ทั้ง 30 แถว
      await staff.page.goto('/results', { waitUntil: 'networkidle' });
      const rows = staff.page.locator('[data-testid="result-row"]');
      await expect(rows).toHaveCount(30);
      domUpstreams = await rows.evaluateAll((els) =>
        els.map((el) => (el.getAttribute('data-upstream') ?? '').trim()),
      );
    } finally {
      await staff.context.close();
    }

    // admin1 เปิด /telemetry
    await loginOnPage(page, 'admin1');
    await page.goto('/telemetry', { waitUntil: 'networkidle' });

    const upstreams = await readUpstreamRows(page);
    expect(upstreams.length, 'upstream-row ต้องมี 2 แถว').toBe(2);

    const upstreamSet = new Set<string>();
    let totalCount = 0;
    for (const u of upstreams) {
      expect(u.count, `data-count ของ ${u.upstream} ต้อง > 0`).toBeGreaterThan(0);
      expect(u.state, `data-state ของ ${u.upstream} ต้องเป็น up`).toBe('up');
      upstreamSet.add(u.upstream);
      totalCount += u.count;
    }
    expect(totalCount, 'ผลรวม data-count ต้องเท่ากับ 30').toBe(30);

    // ตรวจ data-upstream ของทั้ง 30 แถวใน DOM (/results) และ API (ต้องอยู่ใน upstream-row และครบทั้ง 2 ค่า)
    const domUpstreamSet = new Set<string>();
    for (const up of domUpstreams) {
      expect(up.length, 'DOM data-upstream ต้องไม่ว่าง').toBeGreaterThan(0);
      expect(upstreamSet.has(up), `DOM data-upstream (${up}) ต้องอยู่ใน upstream-row`).toBe(true);
      domUpstreamSet.add(up);
    }
    expect(domUpstreamSet.size, '30 แถวใน /results ต้องกระจายครบทั้ง 2 upstream').toBe(2);

    const itemUpstreams = new Set<string>();
    for (const item of lbItems) {
      expect(item.status).toBe('OK');
      expect(item.upstream, `${item.filename} ต้องมี upstream`).toBeTruthy();
      expect(upstreamSet.has(item.upstream!), `${item.upstream} ต้องอยู่ในชุด upstream-row`).toBe(
        true,
      );
      itemUpstreams.add(item.upstream!);
    }
    expect(itemUpstreams.size, '30 รายการใน API ต้องกระจายครบทั้ง 2 upstream').toBe(2);

    // ตรวจล็อก NGINX เพิ่ม 30 บรรทัด 200 และมี upstream_addr ต่างกัน 2 ค่า
    const newLogs = await waitForNewNginxLogEntries(
      logStart,
      30,
      (e) => e.method === 'POST' && e.uri === '/v1/chat/completions',
      15_000,
    );
    expect(newLogs.length, 'ล็อก NGINX POST /v1/chat/completions ต้องเพิ่ม 30 บรรทัด').toBe(30);
    const logUpstreams = new Set<string>();
    for (const entry of newLogs) {
      expect(entry.status).toBe(200);
      logUpstreams.add(entry.upstreamAddr);
    }
    expect(logUpstreams.size, 'ล็อก NGINX ต้องมี upstream_addr ต่างกัน 2 ค่า').toBe(2);
  });

  test('TC-TEL-2 หยุด mock-ai-1 แล้วส่ง 20 รายการต้อง failover ไม่เกิด ERROR และเปิดคืนจน state=up ใน finally', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    await resetDb(request);

    const staff = await loginInNewContext(browser, 'staff1');
    try {
      // 1) ส่ง 30 ไฟล์เพื่อให้ครบทั้ง 2 upstream
      const lbFiles = makeNumberedJpegUploads('kA_f90_d100_lb', 1, 30, 2);
      const rLb = await submitBatchViaUi(staff.page, lbFiles, { urgent: false });
      expect(rLb.status).toBe(201);
      await waitForFinalResults(staff.page.request, 30, { timeoutMs: 60_000 });

      // อ่านค่า data-count ตั้งต้นที่ /telemetry
      await loginOnPage(page, 'admin1');
      await page.goto('/telemetry', { waitUntil: 'networkidle' });
      const initialUpstreams = await readUpstreamRows(page);
      expect(initialUpstreams.length, 'ต้องพบ 2 upstream ก่อนหยุด mock-ai-1').toBe(2);

      const initialCounts = new Map(initialUpstreams.map((u) => [u.upstream, u.count]));
      const mock1Ip = getContainerIp('shopsnap-mock-ai-1-1');
      const targetUpstream = `${mock1Ip}:8000`;
      expect(
        initialCounts.has(targetUpstream),
        `ไม่พบ ${targetUpstream} ใน upstream-row (${[...initialCounts.keys()].join(', ')})`,
      ).toBe(true);
      const otherUpstream = [...initialCounts.keys()].find((u) => u !== targetUpstream)!;

      try {
        // 2) หยุด mock-ai-1 แล้วรอ 10 วินาที
        execFileSync('docker', ['compose', '-f', COMPOSE_FILE, 'stop', 'mock-ai-1'], {
          stdio: 'inherit',
        });
        await page.waitForTimeout(10_000);

        // 3) ส่ง 20 ไฟล์ระหว่างที่ mock-ai-1 หยุดอยู่
        const foFiles = makeNumberedJpegUploads('kA_f90_d100_fo', 1, 20, 2);
        const rFo = await submitBatchViaUi(staff.page, foFiles, { urgent: false });
        expect(rFo.status).toBe(201);
        const allItems = await waitForFinalResults(staff.page.request, 50, { timeoutMs: 60_000 });

        const foItems = allItems.filter((it) => it.filename.startsWith('kA_f90_d100_fo'));
        expect(foItems.length).toBe(20);
        for (const it of foItems) {
          expect(it.status, `${it.filename} ต้องไม่เป็น ERROR และต้องได้ OK`).toBe('OK');
        }

        // 4) ตรวจ /telemetry: mock-ai-1 เป็น down และ count เท่าเดิม, อีกตัว up และ count + 20
        await page.reload({ waitUntil: 'networkidle' });
        const afterUpstreams = await readUpstreamRows(page);
        const stoppedRow = afterUpstreams.find((u) => u.upstream === targetUpstream);
        const aliveRow = afterUpstreams.find((u) => u.upstream === otherUpstream);
        expect(stoppedRow, `ต้องมีแถว ${targetUpstream}`).toBeTruthy();
        expect(aliveRow, `ต้องมีแถว ${otherUpstream}`).toBeTruthy();
        expect(stoppedRow!.state, `${targetUpstream} ต้องแสดง state=down`).toBe('down');
        expect(stoppedRow!.count, `${targetUpstream} count ต้องคงเดิม`).toBe(
          initialCounts.get(targetUpstream),
        );
        expect(aliveRow!.state, `${otherUpstream} ต้องแสดง state=up`).toBe('up');
        expect(aliveRow!.count, `${otherUpstream} count ต้องเพิ่ม +20`).toBe(
          initialCounts.get(otherUpstream)! + 20,
        );
      } finally {
        // 5) finally (ทำเสมอ): เปิด mock-ai-1 คืน → รอ ≥ 35 s (เกิน fail_timeout=30s) → probe จน state=up (≤ 90 s)
        execFileSync('docker', ['compose', '-f', COMPOSE_FILE, 'start', 'mock-ai-1'], {
          stdio: 'inherit',
        });
        await new Promise((r) => setTimeout(r, 36_000));

        const recoveredIp = getContainerIp('shopsnap-mock-ai-1-1');
        const recoveredUpstream = `${recoveredIp}:8000`;

        const probeDeadline = Date.now() + 90_000;
        let recovered = false;
        let round = 0;

        while (Date.now() < probeDeadline) {
          round++;
          const probeFiles = makeNumberedJpegUploads(`kA_f90_d100_pr${round}_`, 1, 4, 2);
          const prevCount = (await getApiResults(staff.page.request)).count;
          const pRes = await submitBatchViaUi(staff.page, probeFiles, { urgent: false });
          if (pRes.status === 201) {
            await waitForFinalResults(staff.page.request, prevCount + 4, { timeoutMs: 30_000 });
          }

          await page.reload({ waitUntil: 'networkidle' });
          const currentRows = await readUpstreamRows(page);
          const recRow = currentRows.find((u) => u.upstream === recoveredUpstream);
          if (recRow && recRow.state === 'up') {
            recovered = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 3_000));
        }

        const healthRes = await request.get(`${BASE_URL}/api/health`);
        const healthJson = (await healthRes.json().catch(() => ({}))) as { status?: string };

        if (!recovered || healthRes.status() !== 200 || healthJson.status !== 'ok') {
          throw new Error(
            `TC-TEL-2 finally: mock-ai-1 (${recoveredUpstream}) ไม่กลับเป็น up ภายใน 90 s หรือ /api/health ไม่ ok`,
          );
        }
      }
    } finally {
      await staff.context.close();
    }
  });

  test('TC-SEC-1 NGINX ปฏิเสธคำขอไม่มี/ผิด API key ด้วย 401 ไม่ส่งต่อ upstream และไม่กระทบ /telemetry', async ({
    page,
    request,
  }) => {
    await resetDb(request);
    const logStart = countNginxLogLines();

    // admin1 เปิด /telemetry เก็บค่าตั้งต้น (และใช้บันทึก GIF)
    await loginOnPage(page, 'admin1');
    await page.goto('/telemetry', { waitUntil: 'networkidle' });

    const initialPending = Number(
      ((await page.getByTestId('telemetry-pending').textContent()) ?? '0').trim(),
    );
    const initialUpstreams = await readUpstreamRows(page);
    const initialTotalCount = initialUpstreams.reduce((sum, u) => sum + u.count, 0);

    // ยิง 4 คำขอจาก container web ไป http://nginx:8080
    const probeScript = `
      (async () => {
        const out = [];
        const call = async (label, url, init) => {
          const r = await fetch(url, init);
          const text = await r.text();
          out.push({ label, status: r.status, body: text.slice(0, 120) });
        };
        await call('no_auth_completions', 'http://nginx:8080/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'shopsnap', messages: [] }),
        });
        await call('wrong_key_completions', 'http://nginx:8080/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-key' },
          body: JSON.stringify({ model: 'shopsnap', messages: [] }),
        });
        await call('no_auth_models', 'http://nginx:8080/v1/models', { method: 'GET' });
        await call('health', 'http://nginx:8080/health', { method: 'GET' });
        console.log(JSON.stringify(out));
      })().catch((e) => { console.error(e); process.exit(1); });
    `;

    const stdout = execFileSync(
      'docker',
      ['compose', '-f', COMPOSE_FILE, 'exec', '-T', 'web', 'node', '-e', probeScript],
      { encoding: 'utf8' },
    ).trim();

    const probeResults = JSON.parse(stdout.split('\n').pop()!) as Array<{
      label: string;
      status: number;
      body: string;
    }>;
    const statusByLabel = Object.fromEntries(probeResults.map((r) => [r.label, r.status]));
    expect(statusByLabel.no_auth_completions, '(ก) ไม่มี Authorization → 401').toBe(401);
    expect(statusByLabel.wrong_key_completions, '(ข) key ผิด → 401').toBe(401);
    expect(statusByLabel.no_auth_models, '(ค) GET /v1/models ไม่มี key → 401').toBe(401);
    expect(statusByLabel.health, '(ง) GET /health → 200').toBe(200);

    // ตรวจล็อก NGINX ที่เพิ่ม = 4 บรรทัด (401 × 3, 200 × 1) และ upstream_addr = '-' ทั้ง 4 บรรทัด
    const newLogs = await waitForNewNginxLogEntries(logStart, 4, () => true, 10_000);
    expect(newLogs.length, 'ล็อก NGINX ต้องเพิ่มพอดี 4 บรรทัด').toBe(4);

    const count401 = newLogs.filter((e) => e.status === 401).length;
    const count200 = newLogs.filter((e) => e.status === 200 && e.uri === '/health').length;
    expect(count401, 'ต้องมีบรรทัด 401 จำนวน 3 บรรทัด').toBe(3);
    expect(count200, 'ต้องมีบรรทัด 200 /health จำนวน 1 บรรทัด').toBe(1);

    for (const entry of newLogs) {
      expect(entry.upstreamAddr, `upstream_addr ของ ${entry.uri} ต้องเป็น "-"`).toBe('-');
      expect(entry.raw).not.toContain('mock-key');
      expect(entry.raw).not.toContain('wrong-key');
    }

    // รีเฟรช /telemetry และยืนยันว่า pending / totalCount ไม่เปลี่ยน + ไม่มี key หลุด
    await page.reload({ waitUntil: 'networkidle' });
    const afterPending = Number(
      ((await page.getByTestId('telemetry-pending').textContent()) ?? '0').trim(),
    );
    const afterUpstreams = await readUpstreamRows(page);
    const afterTotalCount = afterUpstreams.reduce((sum, u) => sum + u.count, 0);
    expect(afterPending, 'telemetry-pending ต้องไม่เปลี่ยน').toBe(initialPending);
    expect(afterTotalCount, 'ผลรวม data-count ต้องไม่เปลี่ยน').toBe(initialTotalCount);

    const pageBody = (await page.locator('body').textContent()) ?? '';
    expect(pageBody).not.toContain('mock-key');
    expect(pageBody).not.toContain('wrong-key');

    // เติม <pre data-testid="sec-evidence"> ลง DOM เพื่อให้ GIF ของ TC-SEC-1 แสดงหลักฐานชัด (REV-04)
    const evidenceText = [
      'TC-SEC-1 NGINX Auth Probe Results:',
      ...probeResults.map((r) => `  - ${r.label}: HTTP ${r.status}`),
      '',
      'NGINX Access Log (+4 lines, all upstream_addr="-"):',
      ...newLogs.map((l) => `  ${l.raw}`),
    ].join('\n');

    await page.evaluate((text) => {
      const pre = document.createElement('pre');
      pre.setAttribute('data-testid', 'sec-evidence');
      pre.style.margin = '16px auto';
      pre.style.maxWidth = '64rem';
      pre.style.padding = '12px';
      pre.style.background = '#0f172a';
      pre.style.color = '#e2e8f0';
      pre.style.borderRadius = '8px';
      pre.style.fontSize = '12px';
      pre.style.overflowX = 'auto';
      pre.textContent = text;
      const main = document.querySelector('main') ?? document.body;
      main.appendChild(pre);
    }, evidenceText);

    await expect(page.getByTestId('sec-evidence')).toBeVisible();
    await page.waitForTimeout(800);
  });
});
