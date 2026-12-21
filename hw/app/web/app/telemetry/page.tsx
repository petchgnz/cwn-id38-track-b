import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query } from '@/lib/db';
import { SESSION_COOKIE, userFromToken } from '@/lib/auth';
import { canAccessPage } from '@/lib/access';
import { loadTelemetry } from '@/lib/telemetry';
import { AppHeader } from '@/components/AppHeader';
import { BuildStamp } from '@/components/BuildStamp';
import { AutoRefresh } from '@/components/AutoRefresh';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function TelemetryPage() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const user = token ? await userFromToken(query, token).catch(() => null) : null;
  if (!user || !canAccessPage(user, '/telemetry')) redirect('/login');

  const data = await loadTelemetry();

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} active="/telemetry" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <div className="mb-5">
          <h1 className="text-2xl font-bold">สถานะระบบ (Telemetry)</h1>
          <p className="text-sm text-slate-500">อัปเดตอัตโนมัติทุก 2 วินาที · เฉพาะผู้ดูแลระบบ</p>
        </div>

        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              คิวงานปกติค้าง (QUEUED + PROCESSING)
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span data-testid="telemetry-pending" className="font-mono text-3xl font-bold text-violet-700">
                {data.pending}
              </span>
              <span className="text-sm text-slate-400">/ 200</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Dispatcher</div>
            <div className="mt-2 font-mono text-lg font-semibold">
              {data.dispatcher.paused ? (
                <span className="text-amber-600">PAUSED</span>
              ) : (
                <span className="text-emerald-600">RUNNING</span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              seq: {data.dispatcher.seq_counter} · urgent_streak: {data.dispatcher.urgent_streak}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">AI Mode / Upstreams</div>
            <div className="mt-2 font-mono text-lg font-semibold">{process.env.AI_MODE || 'mock'}</div>
            <div className="mt-1 text-xs text-slate-500">พบ {data.upstreams.length} upstream</div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Upstream</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3 text-right">จำนวนคำตอบ</th>
                <th className="px-4 py-3">ตอบล่าสุด (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.upstreams.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    ยังไม่มีคำขอไปยัง AI upstream
                  </td>
                </tr>
              ) : (
                data.upstreams.map((u) => (
                  <tr
                    key={u.upstream}
                    data-testid="upstream-row"
                    data-upstream={u.upstream}
                    data-state={u.state}
                    data-count={String(u.count)}
                  >
                    <td className="px-4 py-3 font-mono font-medium">{u.upstream}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.state === 'up'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-300'
                            : 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-300'
                        }`}
                      >
                        {u.state}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">{u.count}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{u.last_response_at ?? '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </main>
      <BuildStamp />
      <AutoRefresh intervalMs={2000} />
    </div>
  );
}
