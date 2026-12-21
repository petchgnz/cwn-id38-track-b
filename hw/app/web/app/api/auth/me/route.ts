import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { userFromRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const user = await userFromRequest(query, req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ user }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
