import { readFile } from 'node:fs/promises';
import { createConnection } from 'mysql2/promise';

const tableColumns = {
  campuses: ['id', 'intra_campus_id', 'name', 'timezone', 'latitude', 'longitude', 'default_radius_m', 'default_wifi_ssid'],
  users: ['id', 'intra_id', 'login', 'email', 'display_name', 'avatar_url', 'campus_id', 'created_at', 'last_login_at'],
  user_settings: ['user_id', 'monthly_target_hours', 'safe_buffer_hours', 'use_safe_buffer', 'pacing_mode', 'custom_wifi_ssid', 'custom_radius_m', 'webhook_token', 'sound_enabled'],
  sessions: ['id', 'user_id', 'clock_in_at', 'clock_out_at', 'status', 'trigger_in', 'trigger_out', 'is_edited', 'note'],
  monthly_adjustments: ['id', 'user_id', 'month_key', 'delta_seconds', 'official_reported_seconds', 'note', 'updated_at'],
};

function utcTimestamp(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new Error('A source timestamp is missing its UTC offset.');
  }
  const date = new Date(value);
  if (!Number.isFinite(+date) || date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) {
    throw new Error('A source timestamp is out of range.');
  }
  return date;
}

function validateSessions(sessions) {
  const sorted = [...sessions].sort((a, b) =>
    a.user_id.localeCompare(b.user_id) || +utcTimestamp(a.clock_in_at) - +utcTimestamp(b.clock_in_at)
  );
  let previousUser;
  let previousEnd;
  for (const row of sorted) {
    const start = +utcTimestamp(row.clock_in_at);
    const end = row.clock_out_at === null ? Infinity : +utcTimestamp(row.clock_out_at);
    if (end <= start || (row.user_id === previousUser && start < previousEnd)) {
      throw new Error('Import contains an invalid or overlapping session.');
    }
    previousUser = row.user_id;
    previousEnd = end;
  }
}

let db;
let table = 'input';
try {
  const [input, option] = process.argv.slice(2);
  if (!input || (option && option !== '--apply') || process.argv.length > 4) {
    throw new Error('Usage: node scripts/import-postgres.mjs SNAPSHOT.json [--apply]');
  }
  const snapshot = JSON.parse(await readFile(input, 'utf8'));
  if (snapshot.version !== 1 || Object.keys(tableColumns).some((name) => !Array.isArray(snapshot[name]))) {
    throw new Error('Invalid PostgreSQL snapshot format.');
  }
  validateSessions(snapshot.sessions);
  const target = new URL(process.env.DATABASE_URL);
  if (target.protocol !== 'mysql:' || target.pathname.length < 2) throw new Error('Invalid MariaDB target URL.');
  db = await createConnection({
    host: target.hostname.replace(/^\[|\]$/g, ''),
    port: Number(target.port || 3306),
    user: decodeURIComponent(target.username),
    password: decodeURIComponent(target.password),
    database: decodeURIComponent(target.pathname.slice(1)),
    timezone: 'Z',
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true, verifyIdentity: true } : undefined,
    connectTimeout: 5000,
  });

  await db.beginTransaction();

  // A baseline schema has only the migration's preseeded Abu Dhabi campus.
  for (const name of Object.keys(tableColumns)) {
    table = name;
    const condition = name === 'campuses' ? ' WHERE intra_campus_id <> 43' : '';
    const [[{ count }]] = await db.query(`SELECT COUNT(*) AS count FROM ${name}${condition}`);
    if (Number(count) !== 0) throw new Error('Import requires a freshly migrated target schema.');
  }

  // No app should be connected to the target during import. Preserve the source campus IDs.
  if (snapshot.campuses.some((campus) => campus.intra_campus_id === 43 || campus.id === 1)) {
    await db.execute('DELETE FROM campuses WHERE intra_campus_id = 43');
  }

  for (const [name, columns] of Object.entries(tableColumns)) {
    table = name;
    const sql = `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
    for (const row of snapshot[name]) {
      const values = columns.map((column) => {
        const value = row[column === 'month_key' ? 'year_month' : column];
        if (value === undefined) throw new Error('Source row is missing a required field.');
        return column.endsWith('_at') && value !== null ? utcTimestamp(value) : value;
      });
      await db.execute(sql, values);
    }
    console.log(`${name}: ${snapshot[name].length}`);
  }

  // Restore the default campus when it was missing from the source.
  await db.execute(
    `INSERT INTO campuses (intra_campus_id, name, timezone, latitude, longitude)
     VALUES (43, '42 Abu Dhabi', 'Asia/Dubai', 24.4539, 54.3773)
     ON DUPLICATE KEY UPDATE intra_campus_id = VALUES(intra_campus_id)`
  );
  if (option === '--apply') {
    await db.commit();
    console.log('Import committed.');
  } else {
    await db.rollback();
    console.log('Dry run validated and rolled back.');
  }
} catch (error) {
  if (db) await db.rollback().catch(() => undefined);
  console.error(`PostgreSQL import failed during ${table}.`, error.code ?? 'Check the input and target schema.');
  process.exitCode = 1;
} finally {
  if (db) await db.end();
}
