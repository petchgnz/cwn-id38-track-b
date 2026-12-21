import { NextResponse } from 'next/server';
import { query, transaction } from './db';
import { userFromRequest } from './auth';
import { apiStatus } from './access';
import { STATUSES, validateOverride } from './rules';

const FINAL: readonly string[] = STATUSES;

export async function handleOverride(req: Request, itemIdParam?: string) {
  const user = await userFromRequest(query, req);
  const auth = apiStatus(user, 'override:write');
  if (auth === 401) {
    return NextResponse.json({ error: 'ต้องเข้าสู่ระบบก่อน' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  if (auth === 403 || !user || !user.id) {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์แก้ผลการตรวจ' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const itemId = String(itemIdParam ?? body.item_id ?? body.id ?? '').trim();
  const newStatus = body.status ?? body.new_status;
  const reason = body.reason;

  if (!/^\d+$/.test(itemId)) {
    return NextResponse.json({ error: 'ไม่พบรายการที่ต้องการแก้' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const check = validateOverride(newStatus, reason);
  if (!check.ok) {
    return NextResponse.json(
      { error: check.message, rule: check.rule },
      { status: check.status, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const res = await transaction(async (c) => {
    const r = await c.query<{ status: string; original_status: string | null }>(
      'SELECT status, original_status FROM items WHERE id = $1 FOR UPDATE',
      [itemId],
    );
    const row = r.rows[0];
    if (!row) return { error: 'ไม่พบรายการที่ต้องการแก้', status: 404 as const };
    if (!FINAL.includes(row.status)) {
      return { error: 'รายการนี้ยังประมวลผลไม่เสร็จ แก้ผลได้เมื่อมีสถานะสุดท้ายแล้ว', status: 422 as const };
    }
    const ov = await c.query<{ id: string; at: Date }>(
      `INSERT INTO overrides (item_id, old_status, new_status, reason, by_user)
       VALUES ($1, $2, $3, $4, $5::uuid)
       RETURNING id::text AS id, at`,
      [itemId, row.status, newStatus, String(reason).trim(), user.id],
    );
    await c.query('UPDATE items SET status = $2 WHERE id = $1', [itemId, newStatus]);
    return {
      status: 200 as const,
      data: {
        id: itemId,
        old_status: row.status,
        status: newStatus,
        original_status: row.original_status,
        reason: String(reason).trim(),
        by_user: user.username,
        override_id: ov.rows[0].id,
        at: ov.rows[0].at,
      },
    };
  });

  if ('error' in res) {
    return NextResponse.json({ error: res.error }, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json(res.data, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
