import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { rawQuery, withTransaction } from './pool';
import type { PoolClient, QueryResult } from './pool';
import { readCurrentSession, sessionVersion } from './sessionState';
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

export function getCurrentYearMonthInTz(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

export function getTodayDateInTz(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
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
    end: Math.min(+(row.clock_out_at ? new Date(row.clock_out_at) : now), +period.end, +now),
  };
}

function unionMilliseconds(intervals: { start: number; end: number }[]) {
  let milliseconds = 0;
  let coveredUntil = -Infinity;
  for (const { start, end } of intervals) {
    if (end <= start) continue;
    milliseconds += Math.max(0, end - Math.max(start, coveredUntil));
    coveredUntil = Math.max(coveredUntil, end);
  }
  return milliseconds;
}

async function getPeriodTrackedSeconds(userId: string, period: Period, now: Date, client?: PoolClient) {
  const rows = await getPeriodSessions(userId, period, now, client);
  return Math.round(unionMilliseconds(rows.map((row) => clamp(row, period, now))) / 1000);
}

async function readDatabaseClock(client: PoolClient) {
  const { rows: [row] } = await client.query<{ now: Date }>('SELECT UTC_TIMESTAMP(3) AS now');
  return row.now;
}

export async function getMonthTrackedSeconds(userId: string, yearMonth: string, timezone: string, client: PoolClient = { query }) {
  return getPeriodTrackedSeconds(userId, monthlyPeriod(yearMonth, timezone), await readDatabaseClock(client), client);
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
    `SELECT id, intra_id, login, email, display_name, campus_id, created_at, last_login_at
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

  const readSettings = () => query<{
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

  let { rows: [rawSettings] } = await readSettings();
  if (!rawSettings) {
    await ensureUserSettings(user.id);
    ({ rows: [rawSettings] } = await readSettings());
  }
  if (!campus || !rawSettings) throw new Error('Dashboard configuration is unavailable.');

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

  return withTransaction(async (client) => {
    const { user, campus, settings } = bundle;
    const tz = campus.timezone;
    const now = await readDatabaseClock(client);
    const currentMonth = getCurrentYearMonthInTz(tz, now);
    const todayDate = getTodayDateInTz(tz, now);
    const month = requestedMonth && isValidYearMonth(requestedMonth) ? requestedMonth : currentMonth;
    const period = monthlyPeriod(month, tz);
    const sessions = await getPeriodSessions(user.id, period, now, client);
    const latest = await readCurrentSession(client, user.id);
    const { rows: [adjustment = null] } = await client.query<MonthlyAdjustment>(
      `SELECT id, user_id, month_key AS \`year_month\`, delta_seconds, official_reported_seconds, note
       FROM monthly_adjustments WHERE user_id = ? AND month_key = ?`,
      [user.id, month]
    );

    const days: Record<string, DaySummary> = {};
    for (const row of sliceSessions(sessions, period, tz, now)) {
      days[row.date] ??= { date: row.date, total_seconds: 0, has_overnight_stay: false, intervals: [] };
      days[row.date].intervals.push(row);
    }
    for (const day of Object.values(days)) {
      const milliseconds = unionMilliseconds(day.intervals.map((row) => ({
        start: Date.parse(row.slice_start),
        end: Date.parse(row.slice_end),
      })));
      day.total_seconds = Math.round(milliseconds / 1000);
      day.has_overnight_stay = day.total_seconds >= 16 * 3600;
    }

    const session = latest && {
      ...latest,
      clock_in_at: new Date(latest.clock_in_at).toISOString(),
      clock_out_at: latest.clock_out_at && new Date(latest.clock_out_at).toISOString(),
      is_edited: Boolean(latest.is_edited),
    };
    const activeSession = session?.clock_out_at === null ? session : null;
    const breakSession = session?.status === 'on_break' ? session : null;
    const currentState: CurrentCampusState = activeSession ? 'clocked_in' : breakSession ? 'on_break' : 'off_campus';
    const age = session?.clock_out_at ? +now - Date.parse(session.clock_out_at) : Infinity;
    const lastCompletedSession = session?.status === 'completed' && age >= 0 && age <= 60_000 ? session : null;
    const trackedSeconds = Math.round(unionMilliseconds(sessions.map((row) => clamp(row, period, now))) / 1000);
    const deltaSeconds = adjustment ? Number(adjustment.delta_seconds) : 0;

    let todaySeconds = days[todayDate]?.total_seconds ?? 0;
    if (month !== currentMonth) {
      const day = DateTime.fromISO(todayDate, { zone: tz }).startOf('day');
      todaySeconds = await getPeriodTrackedSeconds(user.id, {
        start: day.toJSDate(),
        end: day.plus({ days: 1 }).startOf('day').toJSDate(),
      }, now, client);
    }
    return {
      user, campus, settings, month, currentState, activeSession, breakSession, lastCompletedSession,
      sessionVersion: sessionVersion(latest),
      trackedSeconds, deltaSeconds,
      effectiveTotalSeconds: Math.max(0, trackedSeconds + deltaSeconds),
      adjustment, days, todayDate, todaySeconds, serverNow: now.toISOString(),
    };
  }, true);
}
