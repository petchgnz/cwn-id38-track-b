import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { userFromRequest } from '@/lib/auth';
import { apiStatus, unitFilterSql } from '@/lib/access';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const user = await userFromRequest(query, req);
  const auth = apiStatus(user, 'results:read');
  if (auth === 401) {
    return NextResponse.json({ error: 'ต้องเข้าสู่ระบบก่อน' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  if (auth === 403 || !user) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ดูผลการตรวจ' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  const f = unitFilterSql(user, 'i.unit', 1);
  const rows = await query(
    `SELECT i.id::text AS id, i.batch_id::text AS batch_id, i.filename, i.unit, i.urgent,
            i.status, i.original_status, i.seq, i.attempts, i.upstream, i.request_id,
            i.answer, i.raw, i.error, i.width_px, i.height_px, i.short_side_px,
            i.created_at, i.finished_at, i.report_date,
            ov.by_username AS override_by, ov.at AS override_at, ov.reason AS override_reason
       FROM items i
       LEFT JOIN LATERAL (
         SELECT u.username AS by_username, o.at, o.reason
           FROM overrides o
           JOIN users u ON u.id = o.by_user
          WHERE o.item_id = i.id
          ORDER BY o.at DESC, o.id DESC
          LIMIT 1
       ) ov ON TRUE
      WHERE ${f.sql}
      ORDER BY i.created_at DESC, i.id DESC`,
    f.params,
  );

  return NextResponse.json({ count: rows.length, items: rows }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
