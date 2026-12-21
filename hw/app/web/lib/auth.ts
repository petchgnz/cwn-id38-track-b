/**
 * ShopSnap · การยืนยันตัวตน (FR-01 · G12)
 *
 * สอดคล้องกับ web/db/schema.sql:
 * - users.password_hash = bcrypt ผ่าน pgcrypto → ตรวจรหัสใน SQL: `password_hash = crypt($2, password_hash)`
 * - sessions(token, user_id, expires_at) → คุกกี้ `ss_session` เก็บ token สุ่ม
 * ฟังก์ชันที่แตะฐานข้อมูลรับฟังก์ชัน query เข้ามา (ใช้ `query` จาก lib/db.ts ได้ตรง ๆ)
 */

export type Role = "staff" | "reviewer" | "admin";

export interface SessionUser {
  id?: string;
  username: string;
  role: Role;
  /** หน่วยงานของร้านค้า (`U1` · `U2`) · ผู้ตรวจทานและผู้ดูแลระบบ = null */
  unit: string | null;
}

export type QueryFn = <T extends Record<string, any> = Record<string, any>>(text: string, params?: unknown[]) => Promise<T[]>;

export const SESSION_COOKIE = "ss_session";
export const SESSION_TTL_S = 12 * 60 * 60;
export const ROLES: readonly Role[] = ["staff", "reviewer", "admin"];

/** บัญชีทดสอบ (DESIGN ส่วนที่ 2 · รหัส `Hw-test-pass`) */
export const SEED_USERS: readonly SessionUser[] = Object.freeze([
  { username: "staff1", role: "staff", unit: "U1" },
  { username: "staff2", role: "staff", unit: "U2" },
  { username: "reviewer1", role: "reviewer", unit: null },
  { username: "admin1", role: "admin", unit: null },
]);

export const LOGIN_ERROR_MESSAGE = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

export const SQL = Object.freeze({
  login: `SELECT id::text AS id, username, role, unit FROM users
           WHERE username = $1 AND password_hash = crypt($2, password_hash)`,
  createSession: `INSERT INTO sessions (token, user_id, expires_at)
                  VALUES ($1, $2::uuid, now() + make_interval(secs => $3))`,
  sessionUser: `SELECT u.id::text AS id, u.username, u.role, u.unit FROM sessions s
                  JOIN users u ON u.id = s.user_id
                 WHERE s.token = $1 AND s.expires_at > now()`,
  deleteSession: `DELETE FROM sessions WHERE token = $1`,
});

function toUser(row: Record<string, any> | undefined): SessionUser | null {
  if (!row || typeof row.username !== "string" || !isRole(row.role)) return null;
  if (row.role === "staff" && typeof row.unit !== "string") return null;
  return { id: row.id, username: row.username, role: row.role, unit: row.role === "staff" ? row.unit : null };
}

export function newSessionToken(): string {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** ตรวจชื่อผู้ใช้/รหัสผ่าน → สร้างเซสชัน · ผิด → null (แสดง `login-error`) */
export async function login(
  q: QueryFn,
  username: unknown,
  password: unknown,
  ttlS = SESSION_TTL_S,
): Promise<{ token: string; user: SessionUser } | null> {
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) return null;
  const user = toUser((await q(SQL.login, [username.trim(), password]))[0]);
  if (!user || !user.id) return null;
  const token = newSessionToken();
  await q(SQL.createSession, [token, user.id, ttlS]);
  return { token, user };
}

export async function userFromToken(q: QueryFn, token: string | null | undefined): Promise<SessionUser | null> {
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return null;
  return toUser((await q(SQL.sessionUser, [token]))[0]);
}

export async function logout(q: QueryFn, token: string | null | undefined): Promise<void> {
  if (typeof token === "string" && token) await q(SQL.deleteSession, [token]);
}

/** อ่านค่าคุกกี้เซสชันจาก header `Cookie` */
export function readSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === SESSION_COOKIE) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function userFromRequest(
  q: QueryFn,
  req: { headers: { get(name: string): string | null } },
): Promise<SessionUser | null> {
  return userFromToken(q, readSessionCookie(req.headers.get("cookie")));
}

export function sessionCookieOptions(ttlS = SESSION_TTL_S) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: ttlS, secure: false };
}

/** หน้าแรกหลังเข้าสู่ระบบของแต่ละบทบาท */
export function homeFor(role: Role): string {
  return role === "admin" ? "/telemetry" : role === "reviewer" ? "/results" : "/submit";
}
