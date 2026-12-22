import fs from 'node:fs';
import { NGINX_LOG_PATH } from './env';

export interface NginxLogEntry {
  raw: string;
  requestId: string;
  msec: number;
  upstreamAddr: string;
  upstreamResponseTime: string;
  requestTime: string;
  status: number;
  method: string;
  uri: string;
  tag: string;
}

function readAllNonEmptyLines(): string[] {
  if (!fs.existsSync(NGINX_LOG_PATH)) return [];
  const text = fs.readFileSync(NGINX_LOG_PATH, 'utf8');
  if (!text) return [];
  return text.split('\n').filter((line) => line.trim().length > 0);
}

/** ข-7: นับจำนวนบรรทัดปัจจุบันของ hw/app/logs/nginx_access.log */
export function countNginxLogLines(): number {
  return readAllNonEmptyLines().length;
}

/** แปลง 1 บรรทัดรูปแบบ request_id|msec|upstream_addr|upstream_response_time|request_time|status|method|uri|tag */
export function parseNginxLogLine(line: string): NginxLogEntry {
  const parts = line.trim().split('|');
  return {
    raw: line.trim(),
    requestId: parts[0] ?? '',
    msec: Number(parts[1] ?? '0'),
    upstreamAddr: parts[2] ?? '',
    upstreamResponseTime: parts[3] ?? '',
    requestTime: parts[4] ?? '',
    status: Number(parts[5] ?? '0'),
    method: parts[6] ?? '',
    uri: parts[7] ?? '',
    tag: parts[8] ?? '',
  };
}

/** ข-7: อ่านเฉพาะบรรทัดที่เพิ่มใหม่หลัง startLine */
export function readNewNginxLogEntries(startLine: number): NginxLogEntry[] {
  const lines = readAllNonEmptyLines();
  return lines.slice(startLine).map(parseNginxLogLine);
}

/** รอจนมีบรรทัดใหม่ที่ตรงเงื่อนไขอย่างน้อย minCount บรรทัด (เผื่อดีเลย์ flush) */
export async function waitForNewNginxLogEntries(
  startLine: number,
  minCount: number,
  predicate: (e: NginxLogEntry) => boolean = () => true,
  timeoutMs = 10_000,
): Promise<NginxLogEntry[]> {
  const deadline = Date.now() + timeoutMs;
  let matched: NginxLogEntry[] = [];
  while (Date.now() < deadline) {
    matched = readNewNginxLogEntries(startLine).filter(predicate);
    if (matched.length >= minCount) return matched;
    await new Promise((r) => setTimeout(r, 250));
  }
  return readNewNginxLogEntries(startLine).filter(predicate);
}
