import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES_OUT_DIR, FIXTURES_SCRIPT } from './env';

export interface UploadFilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

let fixturesEnsured = false;
let cachedStandardJpeg: Buffer | null = null;

/** ตรวจและสร้างไฟล์ทดสอบอัตโนมัติถ้ายังไม่มี (E-4) */
export function ensureFixtures(): void {
  if (fixturesEnsured) return;
  const sentinelFiles = [
    'kA_f90_d100.jpg',
    'size_under.png',
    'size_exact.png',
    'size_over.png',
    's49/kA_f90_d100.jpg',
    's49w/kA_f90_d100.jpg',
    'kA_f0_d100.jpg',
    'kA_f100_d100.jpg',
    'kP_f73_d150.jpg',
    'kA_f40_d100.jpg',
  ];
  const allPresent = sentinelFiles.every((f) => fs.existsSync(path.join(FIXTURES_OUT_DIR, f)));
  if (!allPresent) {
    execFileSync('python3', [FIXTURES_SCRIPT, FIXTURES_OUT_DIR], {
      stdio: 'inherit',
    });
  }
  fixturesEnsured = true;
}

/** คืนพาธเต็มของไฟล์ทดสอบใน fixtures/out/ */
export function fixturePath(relPath: string): string {
  ensureFixtures();
  const full = path.join(FIXTURES_OUT_DIR, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`ไม่พบไฟล์ทดสอบ: ${full}`);
  }
  return full;
}

/** คืน bytes ของภาพ JPG มาตรฐาน 60×80 (ใช้ซ้ำเพื่อเปลี่ยนชื่อไฟล์ได้เร็ว) */
export function getStandardJpegBuffer(): Buffer {
  if (!cachedStandardJpeg) {
    cachedStandardJpeg = fs.readFileSync(fixturePath('kA_f90_d100.jpg'));
  }
  return cachedStandardJpeg;
}

/** สร้าง payload อัปโหลดจากภาพ JPG มาตรฐาน 60×80 พร้อมกำหนดชื่อไฟล์เอง */
export function makeJpegUpload(name: string): UploadFilePayload {
  return {
    name,
    mimeType: 'image/jpeg',
    buffer: getStandardJpegBuffer(),
  };
}

/** สร้างรายการไฟล์อัปโหลดหลายไฟล์จากชื่อไฟล์ */
export function makeJpegUploads(names: string[]): UploadFilePayload[] {
  return names.map(makeJpegUpload);
}

/** สร้างชื่อไฟล์เรียงลำดับ เช่น kA_f90_d100_a01.jpg ... kA_f90_d100_a30.jpg */
export function makeNumberedJpegUploads(
  prefix: string,
  start: number,
  end: number,
  padWidth = 2,
  ext = '.jpg',
): UploadFilePayload[] {
  const out: UploadFilePayload[] = [];
  for (let i = start; i <= end; i++) {
    const num = String(i).padStart(padWidth, '0');
    out.push(makeJpegUpload(`${prefix}${num}${ext}`));
  }
  return out;
}

/** อ่านไฟล์ทดสอบจริงจากดิสก์เป็น UploadFilePayload (เปลี่ยนชื่อไฟล์ได้ถ้าต้องการ) */
export function readFixtureUpload(relPath: string, overrideName?: string): UploadFilePayload {
  const full = fixturePath(relPath);
  const name = overrideName ?? path.basename(full);
  const ext = path.extname(name).toLowerCase();
  const mimeType =
    ext === '.png'
      ? 'image/png'
      : ext === '.pdf'
        ? 'application/pdf'
        : 'image/jpeg';
  return {
    name,
    mimeType,
    buffer: fs.readFileSync(full),
  };
}
