import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { userFromRequest } from '@/lib/auth';
import { apiStatus } from '@/lib/access';
import { csvFilename, toCsv } from '@/lib/report';
import { loadDailyReportRows } from '@/lib/report-query';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const user = await userFromRequest(query, req);
  const auth = apiStatus(user, 'report:read');
  if (auth === 401) {
    return NextResponse.json({ error: 'ต้องเข้าสู่ระบบก่อน' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  if (auth === 403 || !user) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ดูรายงาน' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  const url = new URL(req.url);
  const { date, rows } = await loadDailyReportRows(url.searchParams.get('date'));

  if (url.searchParams.get('format') === 'csv') {
    const csv = toCsv(rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${csvFilename(date)}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return NextResponse.json({ date, rows }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
