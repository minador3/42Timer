import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { createConnection } from 'mysql2/promise';

const files = new URL('../migrations/', import.meta.url);
let connection;
try {
  const url = new URL(process.env.DATABASE_URL);
  if (url.protocol !== 'mysql:' || url.pathname.length < 2) throw new Error('Invalid DATABASE_URL.');
  connection = await createConnection({
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true, verifyIdentity: true } : undefined,
    connectTimeout: 5000,
    multipleStatements: true,
  });
  const [[{ acquired }]] = await connection.query(
    "SELECT GET_LOCK(CONCAT('42timer:', SHA2(DATABASE(), 256)), 15) AS acquired"
  );
  if (acquired !== 1) throw new Error('Migration lock unavailable.');

  const [tables] = await connection.query(
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`
  );
  const names = new Set(tables.map(({ name }) => name.toLowerCase()));
  if (!names.has('schema_migrations') && ['campuses', 'users', 'user_settings', 'sessions', 'monthly_adjustments'].some((name) => names.has(name))) {
    throw new Error('Existing application tables require a reviewed import into a separate database.');
  }

  await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(128) PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    applied_at DATETIME(3)
  ) ENGINE=InnoDB`);

  for (const version of (await readdir(files)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()) {
    const sql = await readFile(new URL(version, files), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const [[record]] = await connection.query('SELECT checksum, applied_at FROM schema_migrations WHERE version = ?', [version]);
    if (record && record.checksum !== checksum) throw new Error('Migration checksum changed.');
    if (record?.applied_at) continue;
    if (!record) await connection.query('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [version, checksum]);
    await connection.query(sql);
    await connection.query('UPDATE schema_migrations SET applied_at = UTC_TIMESTAMP(3) WHERE version = ?', [version]);
    console.log(`Applied ${version}`);
  }
} catch (error) {
  console.error('Migration failed.', error.code ?? 'Check database configuration and migration state.');
  process.exitCode = 1;
} finally {
  if (connection) await connection.end();
}
