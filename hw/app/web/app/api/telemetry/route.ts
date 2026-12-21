import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { userFromRequest } from '@/lib/auth';
import { apiStatus } from '@/lib/access';
import { loadTelemetry } from '@/lib/telemetry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const user = await userFromRequest(query, req);
  const auth = apiStatus(user, 'telemetry:read');
  if (auth === 401) {
    return NextResponse.json({ error: 'ต้องเข้าสู่ระบบก่อน' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  if (auth === 403 || !user) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ดูสถานะระบบ' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  const data = await loadTelemetry();
  return NextResponse.json(data, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
