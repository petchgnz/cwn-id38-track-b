/**
 * ShopSnap · สิทธิ์ตามบทบาท (FR-02 · G8 · G12)
 *
 * ร้านค้า (staff): ส่งงานและดูผลของร้านตัวเอง · /submit /results
 * ผู้ตรวจทาน (reviewer): ดูทุกร้าน แก้ผล ดูรายงาน · /results /report
 * ผู้ดูแลระบบ (admin): /telemetry อย่างเดียว
 * ไม่มีสิทธิ์: หน้า → พากลับ /login · API → 403 (ไม่ได้เข้าสู่ระบบ → 401)
 */

import type { Role, SessionUser } from "./auth";

export type Page = "/submit" | "/results" | "/report" | "/telemetry";

export const PAGE_ROLES: Readonly<Record<Page, readonly Role[]>> = Object.freeze({
  "/submit": ["staff"],
  "/results": ["staff", "reviewer"],
  "/report": ["reviewer"],
  "/telemetry": ["admin"],
});

export type Action =
  | "batch:create"
  | "results:read"
  | "override:write"
  | "report:read"
  | "report:csv"
  | "telemetry:read";

export const ACTION_ROLES: Readonly<Record<Action, readonly Role[]>> = Object.freeze({
  "batch:create": ["staff"],
  "results:read": ["staff", "reviewer"],
  "override:write": ["reviewer"],
  "report:read": ["reviewer"],
  "report:csv": ["reviewer"],
  "telemetry:read": ["admin"],
});

export const PUBLIC_PATHS: readonly string[] = ["/login", "/api/health", "/api/auth/login", "/api/auth/logout"];

function pageOf(pathname: string): Page | null {
  for (const p of Object.keys(PAGE_ROLES) as Page[]) {
    if (pathname === p || pathname.startsWith(`${p}/`)) return p;
  }
  return null;
}

export function canAccessPage(user: Pick<SessionUser, "role"> | null | undefined, pathname: string): boolean {
  const page = pageOf(pathname);
  if (!page) return PUBLIC_PATHS.includes(pathname);
  return !!user && PAGE_ROLES[page].includes(user.role);
}

/** null = เข้าได้ · อื่น ๆ = เส้นทางที่ต้องพาไป */
export function pageRedirect(user: Pick<SessionUser, "role"> | null | undefined, pathname: string): string | null {
  return canAccessPage(user, pathname) ? null : "/login";
}

export function can(user: Pick<SessionUser, "role" | "unit"> | null | undefined, action: Action): boolean {
  if (!user) return false;
  if (!ACTION_ROLES[action].includes(user.role)) return false;
  if (action === "batch:create") return typeof user.unit === "string" && user.unit.length > 0;
  return true;
}

/** HTTP status สำหรับ API: 200 ผ่าน · 401 ไม่ได้เข้าสู่ระบบ · 403 ไม่มีสิทธิ์ */
export function apiStatus(user: Pick<SessionUser, "role" | "unit"> | null | undefined, action: Action): 200 | 401 | 403 {
  if (!user) return 401;
  return can(user, action) ? 200 : 403;
}

/** ร้านค้าที่ผู้ใช้เห็นได้: ร้านค้า = [unit ตน] · ผู้ตรวจทาน = null (ทุกร้าน) · อื่น ๆ = [] (ไม่เห็น) */
export function visibleUnits(user: Pick<SessionUser, "role" | "unit"> | null | undefined): string[] | null {
  if (!user) return [];
  if (user.role === "reviewer") return null;
  if (user.role === "staff" && user.unit) return [user.unit];
  return [];
}

export function canSeeUnit(user: Pick<SessionUser, "role" | "unit"> | null | undefined, unit: string): boolean {
  const v = visibleUnits(user);
  return v === null || v.includes(unit);
}

/**
 * เงื่อนไข SQL สำหรับกรองรายการตามสิทธิ์ · ใช้: `WHERE ${f.sql}` พร้อม params ต่อท้าย
 * @param column ชื่อคอลัมน์หน่วยงาน เช่น `i.unit`
 * @param startIndex ลำดับ placeholder ถัดไป ($n)
 */
export function unitFilterSql(
  user: Pick<SessionUser, "role" | "unit"> | null | undefined,
  column = "unit",
  startIndex = 1,
): { sql: string; params: string[] } {
  const v = visibleUnits(user);
  if (v === null) return { sql: "TRUE", params: [] };
  if (v.length === 0) return { sql: "FALSE", params: [] };
  return { sql: `${column} = $${startIndex}`, params: [v[0]] };
}

export const canOverride = (user: Pick<SessionUser, "role" | "unit"> | null | undefined) => can(user, "override:write");
export const canSubmit = (user: Pick<SessionUser, "role" | "unit"> | null | undefined) => can(user, "batch:create");
