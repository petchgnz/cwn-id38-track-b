import { NextResponse } from 'next/server';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { transaction } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function testApiAllowed(req: Request): boolean {
  if (process.env.ENABLE_TEST_API !== '1') return false;
  const expected = process.env.TEST_KEY || 'hw-test-key';
  const provided = req.headers.get('x-test-key') || '';
  return provided.length > 0 && provided === expected;
}

export async function POST(req: Request) {
  if (!testApiAllowed(req)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  await transaction(async (c) => {
    // Lock dispatcher_state so no worker picks an item concurrently during reset
    await c.query('SELECT id FROM dispatcher_state WHERE id = 1 FOR UPDATE');
    await c.query('TRUNCATE TABLE overrides, attempts, items, batches, upstream_stats RESTART IDENTITY CASCADE');
    await c.query(
      `INSERT INTO dispatcher_state (id, paused, seq_counter, urgent_streak)
       VALUES (1, false, 0, 0)
       ON CONFLICT (id) DO UPDATE SET paused = false, seq_counter = 0, urgent_streak = 0`,
    );
  });

  // Clean uploaded files without deleting UPLOAD_DIR itself
  const uploadDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
  try {
    const entries = await readdir(uploadDir);
    await Promise.all(
      entries.map((entry) => rm(path.join(uploadDir, entry), { recursive: true, force: true }).catch(() => {})),
    );
  } catch {
    // UPLOAD_DIR may not exist yet
  }

  return NextResponse.json({ ok: true, paused: false, seq_counter: 0 }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
