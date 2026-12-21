import { createPool, type Pool, type PoolConnection, type RowDataPacket, type ResultSetHeader, type ExecuteValues } from 'mysql2/promise';

let pool: Pool | undefined;

export function getPool(): Pool {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required.');
  const url = new URL(connectionString);
  if (url.protocol !== 'mysql:' || url.pathname.length < 2) {
    throw new Error('DATABASE_URL must be a mysql:// URL with a database name.');
  }
  pool = createPool({
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    timezone: 'Z',
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true, verifyIdentity: true } : undefined,
    connectionLimit: 12,
    queueLimit: 48,
    connectTimeout: 5000,
    charset: 'utf8mb4',
  });
  return pool;
}

export type QueryResult<T> = { rows: T[]; affectedRows: number };
export interface PoolClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export function clientFor(connection: Pool | PoolConnection): PoolClient {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const [result] = await connection.execute<RowDataPacket[] | ResultSetHeader>(sql, params as ExecuteValues[]);
      return Array.isArray(result)
        ? { rows: result as T[], affectedRows: 0 }
        : { rows: [], affectedRows: result.affectedRows };
    },
  };
}

export async function rawQuery<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
  return clientFor(getPool()).query<T>(sql, params);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>, consistentSnapshot = false): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    await connection.query(consistentSnapshot
      ? 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'
      : 'SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await connection.beginTransaction();
    const result = await fn(clientFor(connection));
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      connection.destroy();
    }
    throw error;
  } finally {
    connection.release();
  }
}
