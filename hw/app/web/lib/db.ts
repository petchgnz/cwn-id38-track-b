import { Pool, types } from 'pg';
import type { PoolClient, QueryResultRow } from 'pg';
import { ensureMigrated } from '@/db/migrate';

// Keep PostgreSQL DATE (OID 1082) as 'YYYY-MM-DD' string to avoid JS Date timezone drift.
types.setTypeParser(1082, (value: string) => value);

const globalForPool = globalThis as unknown as {
  __shopsnapPool?: Pool;
};

export function getPool(): Pool {
  if (!globalForPool.__shopsnapPool) {
    const p = new Pool({
      connectionString:
        process.env.DATABASE_URL ||
        'postgresql://shopsnap:shopsnap_dev@db:5432/shopsnap',
      max: Number(process.env.DATABASE_POOL_MAX || 20),
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
    });
    p.on('error', (error) => {
      console.error('[db] idle client error:', error.message);
    });
    globalForPool.__shopsnapPool = p;
  }
  return globalForPool.__shopsnapPool;
}

/** Alias for getPool() */
export const pool = getPool;

/** Ensure idempotent schema migration & seed have run in this process. */
export async function ensureDbReady(): Promise<void> {
  await ensureMigrated(getPool());
}

export async function rawQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, params);
  return result.rows;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureDbReady();
  const result = await getPool().query<T>(text, params);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  const rows = await query<T>(text, params);
  return rows[0];
}

/** Run `fn` inside a single PostgreSQL transaction (auto-COMMIT / auto-ROLLBACK). */
export async function transaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  await ensureDbReady();
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Return today's date string ('YYYY-MM-DD') in Asia/Bangkok according to DB clock. */
export async function bangkokToday(client?: PoolClient): Promise<string> {
  const sql = "SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date::text AS today";
  if (client) {
    const res = await client.query<{ today: string }>(sql);
    return res.rows[0].today;
  }
  const row = await queryOne<{ today: string }>(sql);
  return row ? row.today : new Date().toISOString().slice(0, 10);
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
