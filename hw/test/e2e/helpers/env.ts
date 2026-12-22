import path from 'node:path';

/**
 * พาธและค่าคงที่ทั้งหมด resolve จาก __dirname ไม่ขึ้นกับ cwd (TEST-PLAN.md E-6)
 */
export const E2E_ROOT = path.resolve(__dirname, '..');
export const REPO_ROOT = path.resolve(__dirname, '../../../..');

export const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3431').replace(/\/+$/, '');
export const TEST_KEY = process.env.TEST_KEY || 'hw-test-key';
export const PASSWORD = process.env.TEST_PASSWORD || 'Hw-test-pass';
export const WRONG_PASSWORD = 'Wrong-Pass';
export const STUDENT_TAG = process.env.STUDENT_TAG || 'hw-38b-efupa7';

export const FIXTURES_SCRIPT = path.join(E2E_ROOT, 'fixtures', 'make.py');
export const FIXTURES_OUT_DIR = path.join(E2E_ROOT, 'fixtures', 'out');
export const NGINX_LOG_PATH = path.join(REPO_ROOT, 'hw', 'app', 'logs', 'nginx_access.log');
export const COMPOSE_FILE = path.join(REPO_ROOT, 'hw', 'app', 'docker-compose.yml');

export const USERS = {
  staff1: { username: 'staff1', role: 'staff', unit: 'U1' },
  staff2: { username: 'staff2', role: 'staff', unit: 'U2' },
  reviewer1: { username: 'reviewer1', role: 'reviewer', unit: null },
  admin1: { username: 'admin1', role: 'admin', unit: null },
} as const;

export type TestUsername = keyof typeof USERS;

export const FINAL_STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const REQUEST_ID_RE = /^[0-9a-f]{32}$/;

export function isFinalStatus(status: string | null | undefined): status is FinalStatus {
  return !!status && (FINAL_STATUSES as readonly string[]).includes(status);
}

/** วันที่ปัจจุบันในเขตเวลา Asia/Bangkok รูปแบบ YYYY-MM-DD */
export function bangkokDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(date);
}

/** วันที่ย้อนหลัง/ล่วงหน้า (วัน) ในเขตเวลา Asia/Bangkok รูปแบบ YYYY-MM-DD */
export function bangkokDateOffset(offsetDays: number, from: Date = new Date()): string {
  const shifted = new Date(from.getTime() + offsetDays * 86_400_000);
  return bangkokDateString(shifted);
}
