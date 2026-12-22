import fs from 'node:fs';

/**
 * รหัส commit แบบสั้นสำหรับ build-stamp
 * ใช้ GIT_COMMIT / GIT_SHA ถ้าตั้งไว้ ไม่เช่นนั้นอ่านจาก .git ของ repo ที่ mount ไว้แบบอ่านอย่างเดียว (/repo-git)
 * ทำให้เว็บที่เปิดจาก clone ใหม่ด้วย .env.example แสดง commit จริงโดยไม่ต้องตั้งค่าเพิ่ม
 */
export function shortCommit(): string {
  const env = (process.env.GIT_COMMIT || process.env.GIT_SHA || '').trim();
  if (env && env !== 'dev') return env.slice(0, 7);
  const dir = process.env.REPO_GIT_DIR || '/repo-git';
  try {
    const head = fs.readFileSync(`${dir}/HEAD`, 'utf8').trim();
    if (!head.startsWith('ref:')) return /^[0-9a-f]{7,}$/.test(head) ? head.slice(0, 7) : 'dev';
    const ref = head.slice(4).trim();
    try {
      const sha = fs.readFileSync(`${dir}/${ref}`, 'utf8').trim();
      if (/^[0-9a-f]{7,}$/.test(sha)) return sha.slice(0, 7);
    } catch {
      /* ไม่มีไฟล์ ref แยก ให้หาใน packed-refs */
    }
    const line = fs
      .readFileSync(`${dir}/packed-refs`, 'utf8')
      .split('\n')
      .find((l) => l.trim().endsWith(` ${ref}`));
    if (line && /^[0-9a-f]{7,}/.test(line)) return line.slice(0, 7);
  } catch {
    /* ไม่มี .git (เช่นดาวน์โหลดเป็น zip) */
  }
  return 'dev';
}
