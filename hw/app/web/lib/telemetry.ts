import { query } from './db';

export interface UpstreamRow {
  upstream: string;
  count: number;
  last_ok: boolean;
  last_response_at: string | null;
  state: 'up' | 'down';
}

export interface TelemetryData {
  pending: number;
  dispatcher: {
    paused: boolean;
    seq_counter: number;
    urgent_streak: number;
  };
  upstreams: UpstreamRow[];
}

const STALE_MS = Number(process.env.TELEMETRY_STALE_MS) || 30_000;

export async function loadTelemetry(): Promise<TelemetryData> {
  const [pendingRows, stateRows, upstreamRows] = await Promise.all([
    query<{ p: number }>(
      `SELECT count(*)::int AS p FROM items
        WHERE urgent = false AND status IN ('QUEUED', 'PROCESSING')`,
    ),
    query<{ paused: boolean; seq_counter: number; urgent_streak: number }>(
      `SELECT paused, seq_counter, urgent_streak FROM dispatcher_state WHERE id = 1`,
    ),
    query<{ upstream: string; count: number; last_ok: boolean; last_response_at: Date | string | null }>(
      `SELECT upstream, count, last_ok, last_response_at FROM upstream_stats ORDER BY upstream ASC`,
    ),
  ]);

  const now = Date.now();
  const parsed = upstreamRows.map((r) => {
    const ms = r.last_response_at ? new Date(r.last_response_at).getTime() : NaN;
    const recent = Number.isFinite(ms) && now - ms <= STALE_MS;
    return {
      upstream: r.upstream,
      count: Number(r.count) || 0,
      last_ok: Boolean(r.last_ok),
      last_response_at: r.last_response_at ? new Date(r.last_response_at).toISOString() : null,
      recent,
    };
  });

  const anyRecent = parsed.some((u) => u.recent);
  const upstreams: UpstreamRow[] = parsed.map((u) => ({
    upstream: u.upstream,
    count: u.count,
    last_ok: u.last_ok,
    last_response_at: u.last_response_at,
    state: !u.last_ok || (anyRecent && !u.recent) ? 'down' : 'up',
  }));

  const ds = stateRows[0] ?? { paused: false, seq_counter: 0, urgent_streak: 0 };
  return {
    pending: pendingRows[0]?.p ?? 0,
    dispatcher: {
      paused: Boolean(ds.paused),
      seq_counter: Number(ds.seq_counter) || 0,
      urgent_streak: Number(ds.urgent_streak) || 0,
    },
    upstreams,
  };
}
