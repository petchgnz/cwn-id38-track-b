/**
 * ShopSnap · /results (DESIGN §4 ส่วนที่ 4 · FR-14 · G8 · G12)
 *
 * - shows every row the user may see on one page, no pagination (>= 300 rows), newest first
 * - refreshes itself every 2 s via router.refresh(), and pauses while the override dialog is open
 * - result-row: data-item · data-unit · data-urgent · data-status · data-original-status · data-seq
 *   · data-attempts · data-upstream · data-request-id
 * - override dialog (reviewer only): override-status · override-reason · override-submit · override-error
 * - build-stamp at the bottom of the page
 * - anyone without permission (not logged in / admin) → redirect('/login')
 *
 * This file is self-contained: it reads the DB through lib/db + lib/access + lib/rules directly,
 * so it does not depend on an API route that may not exist yet.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { query, transaction } from "@/lib/db";
import { SESSION_COOKIE, userFromToken, type SessionUser } from "@/lib/auth";
import { canAccessPage, canOverride, canSubmit, unitFilterSql } from "@/lib/access";
import { STATUSES, isStatus, parseModelOutputDetailed, validateOverride, type Status } from "@/lib/rules";
import { BuildStamp } from "@/components/BuildStamp";
import { AutoRefresh } from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type SearchParams = Record<string, string | string[] | undefined>;

interface ItemRow {
  id: string;
  filename: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  answer: Record<string, unknown> | null;
  raw: Record<string, unknown> | null;
  error: string | null;
  width_px: number;
  height_px: number;
  short_side_px: number;
  created_at: Date | string;
  finished_at: Date | string | null;
  override_by: string | null;
  override_at: Date | string | null;
  override_reason: string | null;
}

const FINAL: readonly string[] = STATUSES;

const STATUS_LABEL: Record<string, string> = {
  QUEUED: "รอคิว",
  PROCESSING: "กำลังประมวลผล",
  OK: "ปกติ",
  WARN: "ควรตรวจ",
  ALERT: "เตือน",
  INVALID: "ภาพไม่ผ่าน",
  ERROR: "ผิดพลาด",
};

const STATUS_STYLE: Record<string, string> = {
  QUEUED: "bg-slate-100 text-slate-700 ring-slate-300",
  PROCESSING: "bg-sky-50 text-sky-700 ring-sky-300",
  OK: "bg-emerald-50 text-emerald-700 ring-emerald-300",
  WARN: "bg-amber-50 text-amber-800 ring-amber-300",
  ALERT: "bg-rose-50 text-rose-700 ring-rose-300",
  INVALID: "bg-violet-50 text-violet-700 ring-violet-300",
  ERROR: "bg-red-100 text-red-800 ring-red-400",
};

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    return await userFromToken(query, token);
  } catch {
    return null;
  }
}

function one(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

// ---------------------------------------------------------------------------
// Server Action · reviewer edits a status (G8)
// ---------------------------------------------------------------------------

async function overrideAction(formData: FormData): Promise<void> {
  "use server";
  const user = await currentUser();
  if (!user || !canOverride(user)) redirect("/login");

  const itemId = String(formData.get("item_id") ?? "").trim();
  const newStatus = String(formData.get("status") ?? "");
  const reason = String(formData.get("reason") ?? "");

  const back = (err: string): never => {
    const q = new URLSearchParams({ override: itemId, err, status: newStatus, reason });
    return redirect(`/results?${q.toString()}`);
  };

  if (!/^\d+$/.test(itemId)) back("ไม่พบรายการที่ต้องการแก้");

  const check = validateOverride(newStatus, reason);
  if (!check.ok) back(check.message);

  let failure: string | null = null;
  try {
    failure = await transaction(async (c) => {
      const r = await c.query<{ status: string }>("SELECT status FROM items WHERE id = $1 FOR UPDATE", [itemId]);
      const old = r.rows[0]?.status;
      if (!old) return "ไม่พบรายการที่ต้องการแก้";
      if (!FINAL.includes(old)) return "รายการนี้ยังประมวลผลไม่เสร็จ แก้ผลได้เมื่อมีสถานะสุดท้ายแล้ว";
      await c.query(
        "INSERT INTO overrides (item_id, old_status, new_status, reason, by_user) VALUES ($1, $2, $3, $4, $5::uuid)",
        [itemId, old, newStatus, reason.trim(), user!.id],
      );
      // original_status keeps the status the system gave (unchanged)
      await c.query("UPDATE items SET status = $2 WHERE id = $1", [itemId, newStatus]);
      return null;
    });
  } catch (e) {
    failure = "บันทึกไม่สำเร็จ กรุณาลองใหม่";
    console.error("[results] override failed:", (e as Error).message);
  }
  if (failure) back(failure);
  redirect("/results");
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

async function loadRows(user: SessionUser): Promise<ItemRow[]> {
  const f = unitFilterSql(user, "i.unit", 1);
  return query<ItemRow & Record<string, any>>(
    `SELECT i.id::text AS id, i.filename, i.unit, i.urgent, i.status, i.original_status,
            i.seq, i.attempts, i.upstream, i.request_id, i.answer, i.raw, i.error,
            i.width_px, i.height_px, i.short_side_px, i.created_at, i.finished_at,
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
}

function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
}

function description(row: ItemRow): string {
  const a = row.answer ?? {};
  const r = row.raw ?? {};
  const direct = str(a.description) || str(r.description);
  if (direct) return direct.trim();
  const text = str(r.text) || str(r.content);
  if (!text) return "";
  try {
    return parseModelOutputDetailed(text, r.logprobs as any)?.description ?? "";
  } catch {
    return "";
  }
}

function fmtBangkok(v: Date | string | null): string {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// ---------------------------------------------------------------------------
// UI parts
// ---------------------------------------------------------------------------

function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="ShopSnap">
      <defs>
        <linearGradient id="ss-bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#DB2777" />
        </linearGradient>
      </defs>
      <path d="M22 30 V18 a10 10 0 0 1 20 0 V30" fill="none" stroke="#6D28D9" strokeWidth="4" strokeLinecap="round" />
      <rect x="12" y="22" width="40" height="34" rx="6" fill="url(#ss-bag)" />
      <circle cx="30" cy="38" r="9" fill="#FCE7F3" />
      <circle cx="30" cy="38" r="5.5" fill="#7C3AED" />
      <circle cx="30" cy="38" r="2" fill="#FFFFFF" />
      <circle cx="27.5" cy="35.5" r="1" fill="#FFFFFF" opacity="0.8" />
      <g transform="translate(42 42) rotate(-20)">
        <path d="M0 0 H12 L18 6 L12 12 H0 Z" fill="#F472B6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="4" cy="6" r="1.8" fill="#FFFFFF" />
      </g>
    </svg>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        STATUS_STYLE[status] ?? STATUS_STYLE.QUEUED
      }`}
    >
      {status}
      <span className="ml-1 font-normal opacity-80">{STATUS_LABEL[status] ?? ""}</span>
    </span>
  );
}

function OverrideDialog({
  row,
  err,
  status,
  reason,
}: {
  row: ItemRow | null;
  itemId: string;
  err: string;
  status: string;
  reason: string;
}) {
  const current = row?.status ?? "";
  const selected = isStatus(status) ? status : isStatus(current) ? (current as Status) : "OK";
  return (
    <div
      data-override-dialog="open"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="override-title"
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
      >
        <h2 id="override-title" className="text-lg font-semibold">
          แก้ผลการตรวจ
        </h2>
        {row ? (
          <p className="mt-1 break-all text-sm text-slate-600">
            {row.filename} · ร้าน {row.unit} · สถานะปัจจุบัน <StatusBadge status={row.status} />
            {row.original_status && row.original_status !== row.status ? (
              <span className="ml-1 text-xs">(เดิมจากระบบ {row.original_status})</span>
            ) : null}
          </p>
        ) : (
          <p className="mt-1 text-sm text-slate-600">ไม่พบรายการนี้</p>
        )}
        <form action={overrideAction} className="mt-4 space-y-3">
          <input type="hidden" name="item_id" value={row?.id ?? ""} />
          <label className="block text-sm">
            <span className="mb-1 block font-medium">สถานะใหม่</span>
            <select
              data-testid="override-status"
              name="status"
              defaultValue={selected}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s} · {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">เหตุผล (อย่างน้อย 10 ตัวอักษร)</span>
            <textarea
              data-testid="override-reason"
              name="reason"
              rows={3}
              defaultValue={reason}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
              placeholder="เช่น ตรวจภาพแล้ว หมวดหมู่ถูกต้อง"
            />
          </label>
          {err ? (
            <p data-testid="override-error" role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {err}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <Link href="/results" className="rounded-md px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
              ยกเลิก
            </Link>
            <button
              type="submit"
              data-testid="override-submit"
              className="rounded-md bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700"
            >
              บันทึก
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default async function ResultsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await currentUser();
  if (!user || !canAccessPage(user, "/results")) redirect("/login");

  const sp = await searchParams;
  const rows = await loadRows(user);
  const reviewer = canOverride(user);

  const overrideId = reviewer ? one(sp.override).trim() : "";
  const overrideRow = overrideId ? (rows.find((r) => r.id === overrideId) ?? null) : null;

  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const pending = (counts.QUEUED ?? 0) + (counts.PROCESSING ?? 0);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/results" className="flex items-center gap-2">
            <Logo />
            <span className="text-lg font-bold text-violet-700">ShopSnap</span>
          </Link>
          <nav className="flex gap-1 text-sm">
            {canSubmit(user) ? (
              <Link href="/submit" className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                ส่งงาน
              </Link>
            ) : null}
            <Link href="/results" className="rounded-md bg-violet-50 px-3 py-1.5 font-semibold text-violet-700">
              ผลการตรวจ
            </Link>
            {reviewer ? (
              <Link href="/report" className="rounded-md px-3 py-1.5 hover:bg-slate-100">
                รายงานรายวัน
              </Link>
            ) : null}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-600">
            <span>
              {user.username}
              {user.unit ? ` · ร้าน ${user.unit}` : reviewer ? " · ผู้ตรวจทาน (ทุกร้าน)" : ""}
            </span>
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-100">
                ออกจากระบบ
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">ผลการตรวจรูปสินค้า</h1>
            <p className="text-sm text-slate-500">
              ทั้งหมด <span data-testid="results-count">{rows.length}</span> รายการ · รอ/กำลังประมวลผล {pending} ·
              ใหม่อยู่บน · อัปเดตอัตโนมัติทุก 2 วินาที
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {["OK", "WARN", "ALERT", "INVALID", "ERROR"].map((s) => (
              <span key={s} className={`rounded-full px-2 py-0.5 ring-1 ring-inset ${STATUS_STYLE[s]}`}>
                {s} {counts[s] ?? 0}
              </span>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-sm" data-testid="results-table">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">ลำดับ</th>
                <th className="px-3 py-2">ไฟล์</th>
                <th className="px-3 py-2">ร้าน</th>
                <th className="px-3 py-2">สถานะ</th>
                <th className="px-3 py-2">หมวดหมู่</th>
                <th className="px-3 py-2">เพศ</th>
                <th className="px-3 py-2">สี</th>
                <th className="px-3 py-2 text-right">ความมั่นใจ</th>
                <th className="px-3 py-2">คำบรรยาย</th>
                <th className="px-3 py-2">ครั้งที่ลอง / upstream</th>
                <th className="px-3 py-2">เวลาส่ง</th>
                {reviewer ? <th className="px-3 py-2"></th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={reviewer ? 12 : 11} className="px-3 py-10 text-center text-slate-400">
                    ยังไม่มีรายการ
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const a = r.answer ?? {};
                  const conf = typeof a.conf_pct === "number" ? a.conf_pct : null;
                  const desc = description(r);
                  const overridden = !!r.original_status && r.original_status !== r.status;
                  return (
                    <tr
                      key={r.id}
                      data-testid="result-row"
                      data-id={r.id}
                      data-item={r.filename}
                      data-unit={r.unit}
                      data-urgent={r.urgent ? "true" : "false"}
                      data-status={r.status}
                      data-original-status={r.original_status ?? ""}
                      data-seq={r.seq === null || r.seq === undefined ? "" : String(r.seq)}
                      data-attempts={String(r.attempts ?? 0)}
                      data-upstream={r.upstream ?? ""}
                      data-request-id={r.request_id ?? ""}
                      className={r.urgent ? "bg-orange-50/40" : undefined}
                    >
                      <td className="px-3 py-2 font-mono text-xs text-slate-500">{r.seq ?? "–"}</td>
                      <td className="max-w-[16rem] px-3 py-2">
                        <div className="break-all font-medium">{r.filename}</div>
                        <div className="text-xs text-slate-400">
                          {r.width_px}×{r.height_px} px
                          {r.urgent ? (
                            <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 font-semibold text-orange-700">ด่วน</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2">{r.unit}</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={r.status} />
                        {overridden ? (
                          <div className="mt-0.5 text-xs text-slate-400">แก้จาก {r.original_status}</div>
                        ) : null}
                        {r.override_by ? (
                          <div
                            className="mt-0.5 text-xs text-slate-500"
                            data-override-by={r.override_by}
                            data-override-at={r.override_at ? new Date(r.override_at).toISOString() : ""}
                            title={r.override_reason ?? ""}
                          >
                            โดย {r.override_by} · {fmtBangkok(r.override_at)}
                          </div>
                        ) : null}
                        {r.status === "ERROR" && r.error ? (
                          <div className="mt-0.5 max-w-[12rem] truncate text-xs text-red-600" title={r.error}>
                            {r.error}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2" data-field="category">{str(a.category)}</td>
                      <td className="px-3 py-2" data-field="gender">{str(a.gender)}</td>
                      <td className="px-3 py-2" data-field="colour">{str(a.colour)}</td>
                      <td className="px-3 py-2 text-right font-mono" data-field="conf_pct">
                        {conf === null ? "" : `${conf}%`}
                      </td>
                      <td className="max-w-[22rem] px-3 py-2 text-slate-600" data-field="description">
                        <span className="line-clamp-2" title={desc}>
                          {desc}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        <div>ครั้งที่ {r.attempts ?? 0}/3</div>
                        <div className="font-mono">{r.upstream ?? ""}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{fmtBangkok(r.created_at)}</td>
                      {reviewer ? (
                        <td className="px-3 py-2 text-right">
                          <Link
                            href={`/results?override=${encodeURIComponent(r.id)}`}
                            data-testid="override-open"
                            role="button"
                            scroll={false}
                            className="inline-block whitespace-nowrap rounded-md border border-violet-300 px-3 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-50"
                          >
                            แก้ผล
                          </Link>
                        </td>
                      ) : null}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </main>

      <BuildStamp />

      {reviewer && overrideId ? (
        <OverrideDialog
          key={`${overrideId}:${one(sp.err)}`}
          row={overrideRow}
          itemId={overrideId}
          err={one(sp.err)}
          status={one(sp.status)}
          reason={one(sp.reason)}
        />
      ) : null}

      <AutoRefresh intervalMs={2000} pauseSelector="[data-override-dialog]" />
    </div>
  );
}
