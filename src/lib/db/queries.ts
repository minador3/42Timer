import { QueryResult, QueryResultRow } from 'pg';
import { ensureDbInitialized } from './init';
import { rawQuery, withTransaction } from './pool';
import type { PoolClient } from 'pg';
import type {
  Campus,
  CurrentCampusState,
  DashboardData,
  DaySummary,
  MonthlyAdjustment,
  SessionRow,
  SlicedInterval,
  User,
  UserSettings,
} from '@/types';

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  await ensureDbInitialized();
  return rawQuery<T>(text, params);
}

export async function runTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  await ensureDbInitialized();
  return withTransaction(fn);
}

export function isValidYearMonth(month: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  const [, mm] = month.split('-').map(Number);
  return mm >= 1 && mm <= 12;
}

export function getCurrentYearMonthInTz(timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

export function getTodayDateInTz(timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const SLICED_MONTH_SQL = `
WITH bounds AS (
  SELECT
    ($2::date)::timestamp AT TIME ZONE $3 AS month_start,
    (($2::date + INTERVAL '1 month')::date)::timestamp AT TIME ZONE $3 AS month_end,
    $3::text AS tz
),
user_sessions AS (
  SELECT
    s.id,
    s.clock_in_at,
    COALESCE(s.clock_out_at, NOW()) AS effective_end,
    s.clock_out_at IS NULL AS is_active,
    s.status,
    s.trigger_in,
    s.trigger_out,
    s.is_edited,
    s.note
  FROM sessions s, bounds b
  WHERE s.user_id = $1
    AND s.clock_in_at < b.month_end
    AND COALESCE(s.clock_out_at, NOW()) > b.month_start
),
clamped AS (
  SELECT
    id,
    GREATEST(clock_in_at, b.month_start) AS seg_start,
    LEAST(effective_end, b.month_end) AS seg_end,
    clock_in_at AS original_start,
    CASE WHEN is_active THEN NULL ELSE effective_end END AS original_end,
    is_active,
    status,
    trigger_in,
    trigger_out,
    is_edited,
    note,
    b.tz
  FROM user_sessions, bounds b
  WHERE LEAST(effective_end, b.month_end) > GREATEST(clock_in_at, b.month_start)
),
sliced AS (
  SELECT
    c.id AS session_id,
    day_local::date AS local_date,
    GREATEST(c.seg_start, day_local AT TIME ZONE c.tz) AS slice_start,
    LEAST(c.seg_end, (day_local + INTERVAL '1 day') AT TIME ZONE c.tz) AS slice_end,
    c.original_start,
    c.original_end,
    c.is_active,
    c.status,
    c.trigger_in,
    c.trigger_out,
    c.is_edited,
    c.note
  FROM clamped c
  CROSS JOIN LATERAL generate_series(
    date_trunc('day', c.seg_start AT TIME ZONE c.tz),
    date_trunc('day', (c.seg_end - INTERVAL '1 microsecond') AT TIME ZONE c.tz),
    INTERVAL '1 day'
  ) AS day_local
)
SELECT
  session_id,
  to_char(local_date, 'YYYY-MM-DD') AS date,
  slice_start,
  slice_end,
  EXTRACT(EPOCH FROM (slice_end - slice_start))::double precision AS duration_seconds,
  original_start,
  original_end,
  is_active,
  status,
  trigger_in,
  trigger_out,
  is_edited,
  note
FROM sliced
WHERE slice_end > slice_start
ORDER BY slice_start ASC;
`;

export async function getMonthTrackedSeconds(
  userId: string,
  yearMonth: string,
  timezone: string,
  client?: PoolClient
): Promise<number> {
  const monthStartDate = `${yearMonth}-01`;
  const sql = `
    WITH bounds AS (
      SELECT
        ($2::date)::timestamp AT TIME ZONE $3 AS month_start,
        (($2::date + INTERVAL '1 month')::date)::timestamp AT TIME ZONE $3 AS month_end
    )
    SELECT COALESCE(SUM(
      EXTRACT(EPOCH FROM (
        LEAST(COALESCE(s.clock_out_at, NOW()), b.month_end) -
        GREATEST(s.clock_in_at, b.month_start)
      ))
    ), 0)::double precision AS total_seconds
    FROM sessions s, bounds b
    WHERE s.user_id = $1
      AND s.clock_in_at < b.month_end
      AND COALESCE(s.clock_out_at, NOW()) > b.month_start
      AND LEAST(COALESCE(s.clock_out_at, NOW()), b.month_end) > GREATEST(s.clock_in_at, b.month_start);
  `;
  const res = client
    ? await client.query<{ total_seconds: number }>(sql, [userId, monthStartDate, timezone])
    : await query<{ total_seconds: number }>(sql, [userId, monthStartDate, timezone]);
  return Math.round(Number(res.rows[0]?.total_seconds ?? 0));
}

export async function getUserWithCampusAndSettings(userId: string): Promise<{
  user: User;
  campus: Campus;
  settings: UserSettings;
} | null> {
  const userRes = await query<User>(
    `SELECT id, intra_id, login, email, display_name, avatar_url, campus_id, created_at, last_login_at
     FROM users
     WHERE id = $1`,
    [userId]
  );

  const user = userRes.rows[0];
  if (!user) return null;

  let campus: Campus | undefined;
  if (user.campus_id) {
    const campusRes = await query<Campus>(
      `SELECT id, intra_campus_id, name, timezone, latitude, longitude, default_radius_m, default_wifi_ssid
       FROM campuses
       WHERE id = $1`,
      [user.campus_id]
    );
    campus = campusRes.rows[0];
  }

  if (!campus) {
    const defaultCampusRes = await query<Campus>(
      `SELECT id, intra_campus_id, name, timezone, latitude, longitude, default_radius_m, default_wifi_ssid
       FROM campuses
       ORDER BY (intra_campus_id = 43) DESC, id ASC
       LIMIT 1`
    );
    campus = defaultCampusRes.rows[0];
  }

  // Ensure settings row always exists
  await query(
    `INSERT INTO user_settings (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [user.id]
  );

  const settingsRes = await query<{
    user_id: string;
    monthly_target_hours: string | number;
    safe_buffer_hours: string | number;
    use_safe_buffer: boolean;
    pacing_mode: 'weekdays_only' | 'all_days';
    custom_wifi_ssid: string | null;
    custom_radius_m: number | null;
    webhook_token: string;
    sound_enabled: boolean;
  }>(
    `SELECT user_id, monthly_target_hours, safe_buffer_hours, use_safe_buffer,
            pacing_mode, custom_wifi_ssid, custom_radius_m, webhook_token, sound_enabled
     FROM user_settings
     WHERE user_id = $1`,
    [user.id]
  );

  const rawSettings = settingsRes.rows[0];

  return {
    user,
    campus,
    settings: {
      user_id: rawSettings.user_id,
      monthly_target_hours: Number(rawSettings.monthly_target_hours),
      safe_buffer_hours: Number(rawSettings.safe_buffer_hours),
      use_safe_buffer: Boolean(rawSettings.use_safe_buffer),
      pacing_mode: rawSettings.pacing_mode,
      custom_wifi_ssid: rawSettings.custom_wifi_ssid,
      custom_radius_m: rawSettings.custom_radius_m,
      webhook_token: rawSettings.webhook_token,
      sound_enabled: Boolean(rawSettings.sound_enabled),
    },
  };
}

export async function getDashboardData(
  userId: string,
  requestedMonth?: string | null
): Promise<DashboardData | null> {
  const bundle = await getUserWithCampusAndSettings(userId);
  if (!bundle) return null;

  const { user, campus, settings } = bundle;
  const tz = campus.timezone || 'Asia/Dubai';
  const month =
    requestedMonth && isValidYearMonth(requestedMonth)
      ? requestedMonth
      : getCurrentYearMonthInTz(tz);
  const monthStartDate = `${month}-01`;

  const [slicedRes, latestRes, adjRes, serverNowRes] = await Promise.all([
    query<SlicedInterval>(SLICED_MONTH_SQL, [user.id, monthStartDate, tz]),
    query<SessionRow & { seconds_since_out: number | null }>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note,
              CASE WHEN clock_out_at IS NOT NULL
                   THEN EXTRACT(EPOCH FROM (NOW() - clock_out_at))::double precision
                   ELSE NULL
              END AS seconds_since_out
       FROM sessions
       WHERE user_id = $1
       ORDER BY clock_in_at DESC
       LIMIT 1`,
      [user.id]
    ),
    query<MonthlyAdjustment>(
      `SELECT id, user_id, year_month, delta_seconds, official_reported_seconds, note
       FROM monthly_adjustments
       WHERE user_id = $1 AND year_month = $2`,
      [user.id, month]
    ),
    query<{ now: string }>(`SELECT NOW() AS now`),
  ]);

  const days: Record<string, DaySummary> = {};
  let trackedSeconds = 0;

  for (const row of slicedRes.rows) {
    const dur = Math.max(0, Number(row.duration_seconds));
    trackedSeconds += dur;

    if (!days[row.date]) {
      days[row.date] = {
        date: row.date,
        total_seconds: 0,
        has_overnight_stay: false,
        intervals: [],
      };
    }

    days[row.date].total_seconds += dur;
    days[row.date].intervals.push({
      ...row,
      duration_seconds: dur,
    });
  }

  for (const day of Object.values(days)) {
    day.total_seconds = Math.round(day.total_seconds);
    day.has_overnight_stay = day.total_seconds >= 16 * 3600;
  }

  const latest = latestRes.rows[0] ?? null;
  let currentState: CurrentCampusState = 'off_campus';
  let activeSession: SessionRow | null = null;
  let breakSession: SessionRow | null = null;
  let lastCompletedSession: SessionRow | null = null;

  if (latest) {
    const cleanRow: SessionRow = {
      id: latest.id,
      user_id: latest.user_id,
      clock_in_at: new Date(latest.clock_in_at).toISOString(),
      clock_out_at: latest.clock_out_at
        ? new Date(latest.clock_out_at).toISOString()
        : null,
      status: latest.status,
      trigger_in: latest.trigger_in,
      trigger_out: latest.trigger_out,
      is_edited: latest.is_edited,
      note: latest.note,
    };

    if (cleanRow.clock_out_at === null) {
      currentState = 'clocked_in';
      activeSession = cleanRow;
    } else if (cleanRow.status === 'on_break') {
      currentState = 'on_break';
      breakSession = cleanRow;
    } else if (
      cleanRow.status === 'completed' &&
      latest.seconds_since_out !== null &&
      latest.seconds_since_out <= 60
    ) {
      lastCompletedSession = cleanRow;
    }
  }

  const adjustment = adjRes.rows[0] ?? null;
  const roundedTracked = Math.round(trackedSeconds);
  const deltaSeconds = adjustment ? Number(adjustment.delta_seconds) : 0;
  const effectiveTotalSeconds = Math.max(0, roundedTracked + deltaSeconds);

  const todayDate = getTodayDateInTz(tz);
  let todaySeconds = days[todayDate]?.total_seconds ?? 0;
  if (!days[todayDate] && month !== getCurrentYearMonthInTz(tz)) {
    // Also fetch today's total accurately even if user is browsing another month
    const todayTotalRes = await query<{ total_seconds: number }>(
      `WITH bounds AS (
         SELECT
           ($2::date)::timestamp AT TIME ZONE $3 AS day_start,
           (($2::date + INTERVAL '1 day')::date)::timestamp AT TIME ZONE $3 AS day_end
       )
       SELECT COALESCE(SUM(
         EXTRACT(EPOCH FROM (
           LEAST(COALESCE(s.clock_out_at, NOW()), b.day_end) -
           GREATEST(s.clock_in_at, b.day_start)
         ))
       ), 0)::double precision AS total_seconds
       FROM sessions s, bounds b
       WHERE s.user_id = $1
         AND s.clock_in_at < b.day_end
         AND COALESCE(s.clock_out_at, NOW()) > b.day_start
         AND LEAST(COALESCE(s.clock_out_at, NOW()), b.day_end) > GREATEST(s.clock_in_at, b.day_start);`,
      [user.id, todayDate, tz]
    );
    todaySeconds = Math.round(Number(todayTotalRes.rows[0]?.total_seconds ?? 0));
  }

  return {
    user,
    campus,
    settings,
    month,
    currentState,
    activeSession,
    breakSession,
    lastCompletedSession,
    trackedSeconds: roundedTracked,
    deltaSeconds,
    effectiveTotalSeconds,
    adjustment,
    days,
    todayDate,
    todaySeconds,
    serverNow: new Date(serverNowRes.rows[0].now).toISOString(),
  };
}
