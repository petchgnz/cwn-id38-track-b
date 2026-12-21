/**
 * ShopSnap · รายงานรายวันต่อร้าน (FR-15 · FR-16 · G9 · G10 · G11)
 *
 * - วันของรายการ = วันที่ส่ง (created_at) ตาม Asia/Bangkok (UTC+7 ไม่มีเวลาออมแสง)
 * - นับจากสถานะสุดท้าย (หลังแก้) · total = OK + WARN + ALERT + INVALID + ERROR
 * - ok_rate = OK ÷ (OK + WARN + ALERT) ปัดครึ่งขึ้นทศนิยม 1 (ตัวหาร 0 → NA) · < 75.0 → red
 */

import { formatOkRate, reportAlert, type Status } from "./rules";

export const REPORT_UNITS: readonly string[] = ["U1", "U2"];
export const CSV_HEADER = "date,unit,total,ok,warn,alert,invalid,error,ok_rate";
export const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/** นิพจน์ SQL ของวันที่ตามเวลาไทย (ใช้ใน WHERE/GROUP BY) */
export const BANGKOK_DATE_SQL = "((created_at AT TIME ZONE 'Asia/Bangkok')::date)";

export interface ReportRow {
  date: string;
  unit: string;
  total: number;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  ok_rate: string;
  /** G10 */
  red: "red" | "none";
}

export interface ReportItem {
  unit: string;
  status: Status | string;
  created_at: Date | string | number;
}

/** วันที่ `YYYY-MM-DD` ตาม Asia/Bangkok */
export function bangkokDate(t: Date | string | number = Date.now()): string {
  const ms = t instanceof Date ? t.getTime() : typeof t === "number" ? t : new Date(t).getTime();
  return new Date(ms + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export interface StatusCounts {
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
}

export function makeRow(date: string, unit: string, c: Partial<StatusCounts>): ReportRow {
  const ok = c.ok ?? 0;
  const warn = c.warn ?? 0;
  const alert = c.alert ?? 0;
  const invalid = c.invalid ?? 0;
  const error = c.error ?? 0;
  const ok_rate = formatOkRate(ok, warn, alert);
  return {
    date,
    unit,
    total: ok + warn + alert + invalid + error,
    ok,
    warn,
    alert,
    invalid,
    error,
    ok_rate,
    red: reportAlert(ok_rate),
  };
}

/** สร้างแถวรายงานของวัน `date` จากรายการทั้งหมด (1 แถวต่อร้าน · รวมร้านที่ไม่มีรายการ) */
export function buildDailyReport(
  items: readonly ReportItem[],
  date: string,
  units: readonly string[] = REPORT_UNITS,
): ReportRow[] {
  const counts = new Map<string, StatusCounts>();
  const all = [...units];
  for (const u of units) counts.set(u, { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 });
  for (const it of items) {
    if (bangkokDate(it.created_at) !== date) continue;
    let c = counts.get(it.unit);
    if (!c) {
      c = { ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 };
      counts.set(it.unit, c);
      all.push(it.unit);
    }
    switch (it.status) {
      case "OK":
        c.ok++;
        break;
      case "WARN":
        c.warn++;
        break;
      case "ALERT":
        c.alert++;
        break;
      case "INVALID":
        c.invalid++;
        break;
      case "ERROR":
        c.error++;
        break;
      default:
        break; // QUEUED / PROCESSING ยังไม่มีสถานะสุดท้าย
    }
  }
  return all.sort().map((u) => makeRow(date, u, counts.get(u)!));
}

/** แถวจาก SQL ที่ GROUP BY unit, status แล้ว (`{unit, status, n}`) */
export function rowsFromGrouped(
  grouped: ReadonlyArray<{ unit: string; status: string; n: number | string }>,
  date: string,
  units: readonly string[] = REPORT_UNITS,
): ReportRow[] {
  const expanded: ReportItem[] = [];
  const at = Date.parse(`${date}T12:00:00+07:00`);
  for (const g of grouped) {
    const n = Number(g.n);
    for (let i = 0; i < n; i++) expanded.push({ unit: g.unit, status: g.status, created_at: at });
  }
  return buildDailyReport(expanded, date, units);
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** G11 · CSV คอลัมน์ date,unit,total,ok,warn,alert,invalid,error,ok_rate */
export function toCsv(rows: readonly ReportRow[]): string {
  const lines = [CSV_HEADER];
  for (const r of rows) {
    lines.push(
      [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.ok_rate].map(csvCell).join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function csvFilename(date: string): string {
  return `shopsnap-report-${date}.csv`;
}
