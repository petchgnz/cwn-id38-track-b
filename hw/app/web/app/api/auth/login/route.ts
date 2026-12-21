import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  LOGIN_ERROR_MESSAGE,
  SESSION_COOKIE,
  homeFor,
  login,
  sessionCookieOptions,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  let username = '';
  let password = '';

  const ct = (req.headers.get('content-type') || '').toLowerCase();
  try {
    if (ct.includes('application/json')) {
      const body = (await req.json()) as Record<string, unknown>;
      username = typeof body.username === 'string' ? body.username : '';
      password = typeof body.password === 'string' ? body.password : '';
    } else if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
      const form = await req.formData();
      username = String(form.get('username') ?? '');
      password = String(form.get('password') ?? '');
    } else {
      const text = await req.text();
      if (text.trim().startsWith('{')) {
        const body = JSON.parse(text) as Record<string, unknown>;
        username = typeof body.username === 'string' ? body.username : '';
        password = typeof body.password === 'string' ? body.password : '';
      } else {
        const params = new URLSearchParams(text);
        username = params.get('username') ?? '';
        password = params.get('password') ?? '';
      }
    }
  } catch {
    return NextResponse.json({ error: LOGIN_ERROR_MESSAGE }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  const result = await login(query, username, password);
  if (!result) {
    return NextResponse.json({ error: LOGIN_ERROR_MESSAGE }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  const res = NextResponse.json(
    {
      user: result.user,
      redirect: homeFor(result.user.role),
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
  res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return res;
}
