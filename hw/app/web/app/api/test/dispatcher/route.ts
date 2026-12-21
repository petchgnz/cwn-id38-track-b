import { NextResponse } from 'next/server';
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

  let paused: unknown;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    paused = body.paused;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  if (typeof paused !== 'boolean') {
    return NextResponse.json({ error: 'paused must be boolean' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  await transaction(async (c) => {
    await c.query(
      `INSERT INTO dispatcher_state (id, paused, seq_counter, urgent_streak)
       VALUES (1, $1, 0, 0)
       ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused`,
      [paused],
    );
  });

  return NextResponse.json({ ok: true, paused }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
