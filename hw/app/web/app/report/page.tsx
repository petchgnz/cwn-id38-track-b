import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query } from '@/lib/db';
import { SESSION_COOKIE, userFromToken } from '@/lib/auth';
import { canAccessPage } from '@/lib/access';
import { csvFilename } from '@/lib/report';
import { loadDailyReportRows } from '@/lib/report-query';
import { AppHeader } from '@/components/AppHeader';
import { BuildStamp } from '@/components/BuildStamp';
import { DatePicker } from './DatePicker';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type SearchParams = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
  return s.trim() || null;
}

export default async function ReportPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const user = token ? await userFromToken(query, token).catch(() => null) : null;
  if (!user || !canAccessPage(user, '/report')) redirect('/login');

  const sp = await searchParams;
  const { date, rows } = await loadDailyReportRows(one(sp.date));

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} active="/report" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">รายงานรายวันต่อร้าน</h1>
            <p className="text-sm text-slate-500">
              วันที่ตามเวลา Asia/Bangkok · นับจากสถานะสุดท้าย (หลังแก้) · แจ้งเตือนสีแดงเมื่ออัตราปกติต่ำกว่า 75.0%
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <span className="font-medium text-slate-700">วันที่</span>
              <DatePicker date={date} />
            </label>
            <a
              href={`/api/report/csv?date=${encodeURIComponent(date)}`}
              download={csvFilename(date)}
              data-testid="report-export-csv"
              className="inline-flex items-center rounded-md bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700"
            >
              ดาวน์โหลด CSV
            </a>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">ร้าน</th>
                <th className="px-4 py-3 text-right">ทั้งหมด</th>
                <th className="px-4 py-3 text-right">OK</th>
                <th className="px-4 py-3 text-right">WARN</th>
                <th className="px-4 py-3 text-right">ALERT</th>
                <th className="px-4 py-3 text-right">INVALID</th>
                <th className="px-4 py-3 text-right">ERROR</th>
                <th className="px-4 py-3 text-right">อัตราปกติ (%)</th>
                <th className="px-4 py-3">แจ้งเตือน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr
                  key={r.unit}
                  data-testid="report-row"
                  data-unit={r.unit}
                  data-ok-rate={r.ok_rate}
                  data-alert={r.red}
                  data-total={String(r.total)}
                  data-n-ok={String(r.ok)}
                  data-n-warn={String(r.warn)}
                  data-n-alert={String(r.alert)}
                  data-n-invalid={String(r.invalid)}
                  data-n-error={String(r.error)}
                  className={r.red === 'red' ? 'bg-rose-50 text-rose-900' : undefined}
                >
                  <td className="px-4 py-3 font-semibold">{r.unit}</td>
                  <td className="px-4 py-3 text-right font-mono">{r.total}</td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-700">{r.ok}</td>
                  <td className="px-4 py-3 text-right font-mono text-amber-700">{r.warn}</td>
                  <td className="px-4 py-3 text-right font-mono text-rose-700">{r.alert}</td>
                  <td className="px-4 py-3 text-right font-mono text-violet-700">{r.invalid}</td>
                  <td className="px-4 py-3 text-right font-mono text-red-700">{r.error}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">
                    {r.ok_rate === 'NA' ? 'NA' : `${r.ok_rate}%`}
                  </td>
                  <td className="px-4 py-3">
                    {r.red === 'red' ? (
                      <span className="inline-flex rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                        ต่ำกว่า 75.0%
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">ปกติ</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
      <BuildStamp />
    </div>
  );
}
