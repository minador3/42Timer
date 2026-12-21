import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { rawQuery, withTransaction } from './pool';
import type { PoolClient, QueryResult } from './pool';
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

export async function query<T = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return rawQuery<T>(text, params);
}

export async function runTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  return withTransaction(fn);
}

export function isValidYearMonth(month: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  const [year, mm] = month.split('-').map(Number);
  return year >= 1000 && mm >= 1 && mm <= 12;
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

export function runUserTransaction<T>(userId: string, fn: (client: PoolClient) => Promise<T>) {
  return runTransaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    return fn(client);
  });
}

export function ensureUserSettings(userId: string, client: PoolClient = { query }) {
  return client.query(
    `INSERT INTO user_settings (user_id, webhook_token) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`,
    [userId, randomUUID()]
  );
}

type Period = { start: Date; end: Date };

function monthlyPeriod(yearMonth: string, timezone: string): Period {
  const start = DateTime.fromISO(`${yearMonth}-01`, { zone: timezone }).startOf('month');
  return { start: start.toJSDate(), end: start.plus({ months: 1 }).toJSDate() };
}

async function getPeriodSessions(
  userId: string,
  { start, end }: Period,
  now: Date,
  client: PoolClient = { query }
): Promise<SessionRow[]> {
  const result = await client.query<SessionRow>(
    `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
     FROM sessions
     WHERE user_id = ? AND clock_in_at < ? AND COALESCE(clock_out_at, ?) > ?
     ORDER BY clock_in_at`,
    [userId, end, now, start]
  );
  return result.rows;
}

function clamp(row: SessionRow, period: Period, now: Date) {
  return {
    start: Math.max(+new Date(row.clock_in_at), +period.start),
    end: Math.min(+(row.clock_out_at ? new Date(row.clock_out_at) : now), +period.end),
  };
}

async function getPeriodTrackedSeconds(userId: string, period: Period, now: Date, client?: PoolClient) {
  const rows = await getPeriodSessions(userId, period, now, client);
  return Math.round(rows.reduce((seconds, row) => {
    const { start, end } = clamp(row, period, now);
    return seconds + Math.max(0, end - start) / 1000;
  }, 0));
}

export function getMonthTrackedSeconds(userId: string, yearMonth: string, timezone: string, client?: PoolClient) {
  return getPeriodTrackedSeconds(userId, monthlyPeriod(yearMonth, timezone), new Date(), client);
}

function sliceSessions(rows: SessionRow[], period: Period, timezone: string, now: Date): SlicedInterval[] {
  const slices: SlicedInterval[] = [];
  for (const row of rows) {
    const { start, end } = clamp(row, period, now);
    let cursor = start;
    while (cursor < end) {
      const day = DateTime.fromMillis(cursor, { zone: timezone }).startOf('day');
      const boundary = Math.min(end, day.plus({ days: 1 }).startOf('day').toMillis());
      slices.push({
        session_id: row.id,
        date: day.toISODate()!,
        slice_start: new Date(cursor).toISOString(),
        slice_end: new Date(boundary).toISOString(),
        duration_seconds: (boundary - cursor) / 1000,
        original_start: new Date(row.clock_in_at).toISOString(),
        original_end: row.clock_out_at ? new Date(row.clock_out_at).toISOString() : null,
        is_active: row.clock_out_at === null,
        status: row.status,
        trigger_in: row.trigger_in,
        trigger_out: row.trigger_out,
        is_edited: Boolean(row.is_edited),
        note: row.note,
      });
      cursor = boundary;
    }
  }
  return slices;
}

export async function getUserWithCampusAndSettings(userId: string): Promise<{
  user: User;
  campus: Campus;
  settings: UserSettings;
} | null> {
  const userRes = await query<User>(
    `SELECT id, intra_id, login, email, display_name, avatar_url, campus_id, created_at, last_login_at
     FROM users
     WHERE id = ?`,
    [userId]
  );

  const user = userRes.rows[0];
  if (!user) return null;

  let campus: Campus | undefined;
  if (user.campus_id) {
    const campusRes = await query<Campus>(
      `SELECT id, intra_campus_id, name, timezone, latitude, longitude, default_radius_m, default_wifi_ssid
       FROM campuses
       WHERE id = ?`,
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

  await ensureUserSettings(user.id);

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
     WHERE user_id = ?`,
    [user.id]
  );

  const rawSettings = settingsRes.rows[0];

  return {
    user,
    campus: { ...campus, timezone: DateTime.local().setZone(campus.timezone).isValid ? campus.timezone : 'Asia/Dubai' },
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
  const now = new Date();
  const period = monthlyPeriod(month, tz);

  const [sessions, latestRes, adjRes] = await Promise.all([
    getPeriodSessions(user.id, period, now),
    query<SessionRow & { seconds_since_out: number | null }>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note,
              CASE WHEN clock_out_at IS NOT NULL
                   THEN TIMESTAMPDIFF(MICROSECOND, clock_out_at, UTC_TIMESTAMP(3)) / 1000000
                   ELSE NULL
              END AS seconds_since_out
       FROM sessions
       WHERE user_id = ?
       ORDER BY clock_in_at DESC
       LIMIT 1`,
      [user.id]
    ),
    query<MonthlyAdjustment>(
      `SELECT id, user_id, month_key AS \`year_month\`, delta_seconds, official_reported_seconds, note
       FROM monthly_adjustments
       WHERE user_id = ? AND month_key = ?`,
      [user.id, month]
    ),
  ]);

  const days: Record<string, DaySummary> = {};
  let trackedSeconds = 0;

  for (const row of sliceSessions(sessions, period, tz, now)) {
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
      is_edited: Boolean(latest.is_edited),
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
    const day = DateTime.fromISO(todayDate, { zone: tz }).startOf('day');
    todaySeconds = await getPeriodTrackedSeconds(user.id, {
      start: day.toJSDate(),
      end: day.plus({ days: 1 }).toJSDate(),
    }, now);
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
    serverNow: now.toISOString(),
  };
}
