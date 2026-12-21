import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { SESSION_COOKIE, logout, readSessionCookie, sessionCookieOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const token = readSessionCookie(req.headers.get('cookie'));
  if (token) {
    await logout(query, token).catch(() => {});
  }

  const accept = (req.headers.get('accept') || '').toLowerCase();
  const wantsJson = accept.includes('application/json') && !accept.includes('text/html');

  const res = wantsJson
    ? NextResponse.json({ ok: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } })
    : new NextResponse(null, {
        status: 303,
        headers: { Location: '/login', 'Cache-Control': 'no-store' },
      });

  res.cookies.set(SESSION_COOKIE, '', { ...sessionCookieOptions(0), maxAge: 0 });
  return res;
}
