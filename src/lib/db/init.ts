import { getPool } from './pool';

declare global {
  // eslint-disable-next-line no-var
  var __auraDbInitPromise: Promise<void> | undefined;
}

const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS campuses (
  id SERIAL PRIMARY KEY,
  intra_campus_id INTEGER UNIQUE NOT NULL,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dubai',
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  default_radius_m INTEGER NOT NULL DEFAULT 120,
  default_wifi_ssid TEXT NOT NULL DEFAULT '42AbuDhabi'
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intra_id BIGINT UNIQUE NOT NULL,
  login TEXT UNIQUE NOT NULL,
  email TEXT,
  display_name TEXT,
  avatar_url TEXT,
  campus_id INTEGER REFERENCES campuses(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  monthly_target_hours NUMERIC(6,2) NOT NULL DEFAULT 100.00,
  safe_buffer_hours NUMERIC(6,2) NOT NULL DEFAULT 102.00,
  use_safe_buffer BOOLEAN NOT NULL DEFAULT true,
  pacing_mode TEXT NOT NULL DEFAULT 'weekdays_only'
    CHECK (pacing_mode IN ('weekdays_only', 'all_days')),
  custom_wifi_ssid TEXT,
  custom_radius_m INTEGER,
  webhook_token UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  sound_enabled BOOLEAN NOT NULL DEFAULT true
);

ALTER TABLE user_settings
  ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clock_in_at TIMESTAMPTZ NOT NULL,
  clock_out_at TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'on_break', 'completed')),
  trigger_in TEXT NOT NULL DEFAULT 'manual',
  trigger_out TEXT,
  is_edited BOOLEAN NOT NULL DEFAULT false,
  note TEXT,
  CONSTRAINT sessions_valid_range
    CHECK (clock_out_at IS NULL OR clock_out_at > clock_in_at),
  CONSTRAINT sessions_no_overlap
    EXCLUDE USING gist (
      user_id WITH =,
      tstzrange(clock_in_at, COALESCE(clock_out_at, 'infinity'::timestamptz), '[)') WITH &&
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS sessions_single_active_idx
  ON sessions(user_id)
  WHERE clock_out_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_user_range
  ON sessions(user_id, clock_in_at, clock_out_at);

CREATE TABLE IF NOT EXISTS monthly_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  year_month TEXT NOT NULL CHECK (year_month ~ '^\\d{4}-\\d{2}$'),
  delta_seconds INTEGER NOT NULL DEFAULT 0,
  official_reported_seconds INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, year_month)
);

CREATE INDEX IF NOT EXISTS idx_monthly_adjustments_user_month
  ON monthly_adjustments(user_id, year_month);

INSERT INTO campuses (
  intra_campus_id,
  name,
  timezone,
  latitude,
  longitude,
  default_radius_m,
  default_wifi_ssid
)
VALUES (
  43,
  '42 Abu Dhabi',
  'Asia/Dubai',
  24.4539,
  54.3773,
  120,
  '42AbuDhabi'
)
ON CONFLICT (intra_campus_id) DO NOTHING;
`;

async function runInit(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.warn('[42 Aura DB] Skipping auto-migration: DATABASE_URL is not configured yet.');
    return;
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query(SCHEMA_SQL);
    console.info('[42 Aura DB] Schema verified and default campus seeded.');
  } finally {
    client.release();
  }
}

export async function ensureDbInitialized(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    return;
  }

  if (!global.__auraDbInitPromise) {
    global.__auraDbInitPromise = runInit().catch((err) => {
      global.__auraDbInitPromise = undefined;
      console.error('[42 Aura DB] Auto-migration failed:', err);
      throw err;
    });
  }

  return global.__auraDbInitPromise;
}
