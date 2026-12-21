/**
 * ShopSnap · POST /api/submit — รับชุดรูปแบบ Atomic (DESIGN 3.1 · G1 · G2 · G3 · G6)
 *
 * ลำดับตาม DESIGN 3.1 ตรงตัว:
 *   1. สิทธิ์: ต้องเป็น staff ที่มี unit (ไม่ได้เข้าสู่ระบบ → 401 · บทบาทอื่น → 403)
 *   2. G1 จำนวน 1–30 → 422
 *   3. G2 magic bytes JPG/PNG + bytes ≤ 5,242,880 → 422 ทั้งชุด · อ่าน width/height จากภาพจริง → S
 *   4. G3 ด่วน n > 5 → 422 ทั้งชุด
 *   5. G6 (ชุดปกติเท่านั้น) ใน BEGIN เดียวกัน: pg_advisory_xact_lock(6) → นับ P
 *      → P + n > 200 → ROLLBACK + 429 + Retry-After
 *   6. INSERT batch + items (QUEUED, attempts=0, seq=NULL) → COMMIT → 201
 * ทุกการปฏิเสธไม่บันทึกแถวใด และไม่เหลือไฟล์ใน UPLOAD_DIR
 *
 * รับ multipart/form-data: ไฟล์ในฟิลด์ `files` (หรือ `file` / ฟิลด์ใดก็ได้ที่เป็นไฟล์)
 * · `urgent` = true/1/on/yes (หรือ query `?urgent=1`)
 * กติกาทั้งหมดอยู่ใน lib/rules.ts (validateBatch · checkQueueCap ซึ่งอ่าน BUG_MODE เอง)
 */
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { imageSize } from "image-size";
import { query, transaction } from "@/lib/db";
import { userFromRequest } from "@/lib/auth";
import { apiStatus } from "@/lib/access";
import { checkQueueCap, detectImageType, validateBatch, type BatchFile } from "@/lib/rules";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), "uploads");
const HEAD_BYTES = 16;
const G6_LOCK_KEY = 6;

/** โยนเพื่อให้ transaction() ROLLBACK ตาม DESIGN 3.1 ขั้น 5 */
class QueueFull extends Error {
  constructor(readonly P: number, readonly retryAfter: number) {
    super("G6");
  }
}

type Upload = { name: string; size: number; head: Uint8Array; file: File };
type Stored = { filename: string; filePath: string; bytes: number; w: number; h: number };

function json(body: unknown, status: number, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function truthy(v: unknown): boolean {
  return typeof v === "string" && ["1", "true", "on", "yes"].includes(v.trim().toLowerCase());
}

/** ชื่อที่แสดง (data-item) = ชื่อไฟล์เดิมตัด path ออก */
function displayName(name: string, i: number): string {
  const base = path.basename(String(name || "").replace(/\\/g, "/")).trim();
  return base || `file_${i + 1}`;
}

/** ชื่อบนดิสก์: ลำดับ + อักขระปลอดภัยเท่านั้น (กันชื่อซ้ำและ path traversal) */
function diskName(name: string, i: number): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "_").slice(0, 120);
  return `${String(i + 1).padStart(2, "0")}_${safe || "file"}`;
}

/** อ่านกว้าง×สูงจากเนื้อไฟล์จริง (อ่านไม่ได้ → 0×0 ซึ่ง R4 จะตัดสินเป็น INVALID) */
function readDims(buf: Uint8Array): { w: number; h: number } {
  try {
    const r = imageSize(buf);
    const w = Number(r.width) || 0;
    const h = Number(r.height) || 0;
    // EXIF orientation 5–8 สลับแกน · S = ด้านสั้นไม่เปลี่ยน แต่เก็บตามที่แสดงจริง
    if (r.orientation && r.orientation >= 5 && r.orientation <= 8) return { w: h, h: w };
    return { w, h };
  } catch {
    return { w: 0, h: 0 };
  }
}

export async function POST(req: Request) {
  // 1 · สิทธิ์
  const user = await userFromRequest(query, req);
  const auth = apiStatus(user, "batch:create");
  if (auth === 401) return json({ error: "ต้องเข้าสู่ระบบก่อน" }, 401);
  if (auth === 403 || !user || !user.id || !user.unit) {
    return json({ error: "ไม่มีสิทธิ์ส่งงาน" }, 403);
  }

  // อ่านฟอร์ม (ไม่ใช่ multipart / ฟอร์มเสีย → ถือว่าไม่มีไฟล์ → G1)
  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    form = null;
  }
  const url = new URL(req.url);
  const urgent = truthy(form?.get("urgent")) || truthy(url.searchParams.get("urgent"));

  const files: File[] = [];
  if (form) {
    for (const [, v] of form.entries()) {
      if (typeof v !== "string") files.push(v as File);
    }
  }

  // 2–4 · G1 → G2 → G3 (อ่านเฉพาะหัวไฟล์ก่อน ไม่โหลดทั้งไฟล์ถ้าชุดจะถูกปฏิเสธ)
  const uploads: Upload[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const head = new Uint8Array(await f.slice(0, HEAD_BYTES).arrayBuffer());
    uploads.push({ name: displayName(f.name, i), size: f.size, head, file: f });
  }
  const check = validateBatch(
    uploads.map<BatchFile>((u) => ({ name: u.name, size: u.size, head: u.head })),
    urgent,
  );
  if (!check.ok) {
    return json({ error: check.message, rule: check.rule }, check.status);
  }

  // อ่านเนื้อไฟล์ทั้งหมด · ตรวจซ้ำกับไบต์จริง (กัน File.size ไม่ตรง) · เขียนลงดิสก์ชั่วคราวในโฟลเดอร์ของชุด
  const batchId = randomUUID();
  const batchDir = path.join(UPLOAD_DIR, batchId);
  const stored: Stored[] = [];
  let committed = false;
  try {
    await mkdir(batchDir, { recursive: true });
    for (let i = 0; i < uploads.length; i++) {
      const u = uploads[i];
      const buf = new Uint8Array(await u.file.arrayBuffer());
      const recheck = validateBatch(
        [{ name: u.name, size: buf.byteLength, head: buf.subarray(0, HEAD_BYTES) }],
        false,
      );
      if (!recheck.ok || !detectImageType(buf)) {
        const msg = recheck.ok ? `ไฟล์ ${u.name} ไม่ใช่ภาพ JPG หรือ PNG` : recheck.message;
        return json({ error: msg, rule: "G2" }, 422);
      }
      const { w, h } = readDims(buf);
      const filePath = path.join(batchDir, diskName(u.name, i));
      await writeFile(filePath, buf);
      stored.push({ filename: u.name, filePath, bytes: buf.byteLength, w, h });
    }

    const n = stored.length;
    // 5–6 · G6 + INSERT ในทรานแซกชันเดียว
    const result = await transaction(async (c) => {
      if (!urgent) {
        await c.query("SELECT pg_advisory_xact_lock($1)", [G6_LOCK_KEY]);
        const p = await c.query<{ p: number }>(
          `SELECT count(*)::int AS p FROM items
            WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`,
        );
        const P = p.rows[0]?.p ?? 0;
        const cap = checkQueueCap(P, n, false);
        if (!cap.ok) throw new QueueFull(P, cap.retryAfter);
      }

      await c.query(
        `INSERT INTO batches (id, submitted_by, unit, urgent, item_count)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5)`,
        [batchId, user.id, user.unit, urgent, n],
      );
      const ins = await c.query<{ id: string; filename: string; image_w: number; image_h: number }>(
        `INSERT INTO items (batch_id, unit, urgent, filename, file_path, bytes,
                            width_px, height_px, short_side_px, status, attempts, seq)
         SELECT $1::uuid, $2, $3, t.filename, t.file_path, t.bytes, t.w, t.h, LEAST(t.w, t.h),
                'QUEUED', 0, NULL
           FROM unnest($4::text[], $5::text[], $6::int[], $7::int[], $8::int[])
                WITH ORDINALITY AS t(filename, file_path, bytes, w, h, ord)
          ORDER BY t.ord
         RETURNING id::text AS id, filename, image_w, image_h`,
        [
          batchId,
          user.unit,
          urgent,
          stored.map((s) => s.filename),
          stored.map((s) => s.filePath),
          stored.map((s) => s.bytes),
          stored.map((s) => s.w),
          stored.map((s) => s.h),
        ],
      );
      return { items: ins.rows };
    });

    committed = true;
    return json(
      {
        batch_id: batchId,
        unit: user.unit,
        urgent,
        count: result.items.length,
        items: result.items.map((r) => ({
          id: Number(r.id),
          filename: r.filename,
          image_w: r.image_w,
          image_h: r.image_h,
          status: "QUEUED",
        })),
      },
      201,
    );
  } catch (err) {
    if (err instanceof QueueFull) {
      return json(
        {
          error: `คิวงานปกติเต็ม (ค้าง ${err.P} รายการ) · ลองใหม่ใน ${err.retryAfter} วินาที`,
          rule: "G6",
          pending: err.P,
          retry_after: err.retryAfter,
        },
        429,
        { "Retry-After": String(err.retryAfter) },
      );
    }
    console.error("[api/submit] failed:", (err as Error)?.message ?? err);
    return json({ error: "บันทึกชุดงานไม่สำเร็จ" }, 500);
  } finally {
    if (!committed) await rm(batchDir, { recursive: true, force: true }).catch(() => {});
  }
}
