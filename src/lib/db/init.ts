import { rawQuery } from './pool';

const REQUIRED_SCHEMA_VERSION = '001_initial.sql';

export async function ensureDbInitialized(): Promise<void> {
  const result = await rawQuery('SELECT version FROM schema_migrations WHERE version = ? AND applied_at IS NOT NULL', [REQUIRED_SCHEMA_VERSION]);
  if (result.rows.length !== 1) throw new Error('Required database migration is missing.');
}
