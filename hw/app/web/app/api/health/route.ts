import { NextResponse } from 'next/server';
import { ensureDbReady, rawQuery } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    await ensureDbReady();
    await rawQuery('SELECT 1');
    return NextResponse.json({ status: 'ok' }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { status: 'error', error: (err as Error)?.message ?? 'db unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
