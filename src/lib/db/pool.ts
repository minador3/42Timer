import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

declare global {
  // eslint-disable-next-line no-var
  var __auraPgPool: Pool | undefined;
}

function shouldUseSsl(connectionString: string): boolean | { rejectUnauthorized: false } {
  const override = process.env.DATABASE_SSL?.toLowerCase();
  if (override === 'false' || override === '0') {
    return false;
  }
  if (override === 'true' || override === '1') {
    return { rejectUnauthorized: false };
  }

  try {
    const url = new URL(connectionString);
    const sslMode = url.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') return false;
    if (sslMode === 'require' || sslMode === 'verify-ca' || sslMode === 'verify-full') {
      return { rejectUnauthorized: false };
    }

    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.railway.internal')
    ) {
      return false;
    }

    if (process.env.NODE_ENV === 'production') {
      return { rejectUnauthorized: false };
    }
  } catch {
    if (process.env.NODE_ENV === 'production') {
      return { rejectUnauthorized: false };
    }
  }

  return false;
}

export function getPool(): Pool {
  if (global.__auraPgPool) {
    return global.__auraPgPool;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is not set.');
  }

  const pool = new Pool({
    connectionString,
    ssl: shouldUseSsl(connectionString),
    max: 12,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  pool.on('error', (err) => {
    console.error('[42 Aura DB] Unexpected idle client error:', err);
  });

  global.__auraPgPool = pool;
  return pool;
}

export async function rawQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
