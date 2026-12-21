import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth/session';
import { ensureUserSettings, runTransaction } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function POST() {
  if (process.env.NODE_ENV === 'production' || process.env.DEV_DEMO_LOGIN !== 'true') {
    return NextResponse.json(
      { error: 'Demo login is disabled. Set DEV_DEMO_LOGIN=true to enable.' },
      { status: 403 }
    );
  }

  try {
    const user = await runTransaction(async (client) => {
      const campusRes = await client.query<{ id: number }>(
        `SELECT id FROM campuses ORDER BY (intra_campus_id = 43) DESC, id ASC LIMIT 1`
      );
      const campusId = campusRes.rows[0]?.id ?? null;

      await client.query(
        `INSERT INTO users (intra_id, login, email, display_name, campus_id, last_login_at)
         VALUES (-999001, 'aura-demo', 'demo@student.42abudhabi.ae', '42 Abu Dhabi Student', ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE id = id`, [campusId]
      );
      const { rows: [demoUser] } = await client.query<{ id: string; login: string; intra_id: number }>(
        'SELECT id, login, intra_id FROM users WHERE intra_id = -999001 FOR UPDATE'
      );
      if (!demoUser) throw new Error('Demo account could not be saved.');
      await ensureUserSettings(demoUser.id, client);

      // Seed realistic current-month demo sessions only on first login
      const countRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?`,
        [demoUser.id]
      );

      if (Number(countRes.rows[0]?.cnt ?? 0) === 0) {
        const now = new Date();
        const year = now.getUTCFullYear();
        const month = now.getUTCMonth();
        const todayDay = now.getUTCDate();

        const sampleDays = [2, 3, 4, 6, 7, 9, 10, 11].filter((d) => d < todayDay);
        for (const day of sampleDays) {
          // Include one overnight 17h stay to demonstrate midnight split & 16h+ indicator
          if (day === 6) {
            const start = new Date(Date.UTC(year, month, day, 6, 0, 0));
            const end = new Date(Date.UTC(year, month, day, 23, 15, 0));
            await client.query(
              `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, note)
               VALUES (?, ?, ?, 'completed', 'wifi_shortcut', 'wifi_shortcut', 'Piscine / Exam crunch overnight')`,
              [demoUser.id, start, end]
            );
          } else {
            const start = new Date(Date.UTC(year, month, day, 6, 30, 0));
            const midOut = new Date(Date.UTC(year, month, day, 11, 0, 0));
            const midIn = new Date(Date.UTC(year, month, day, 11, 45, 0));
            const end = new Date(Date.UTC(year, month, day, 16, 15, 0));
            await client.query(
              `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, note)
               VALUES
                 (?, ?, ?, 'on_break', 'wifi_shortcut', 'break', 'Morning focus'),
                 (?, ?, ?, 'completed', 'wifi_shortcut', 'wifi_shortcut', 'Afternoon peer eval')`,
              [
                demoUser.id,
                start,
                midOut,
                demoUser.id,
                midIn,
                end,
              ]
            );
          }
        }
      }

      return demoUser;
    });

    const response = NextResponse.json({ ok: true, login: user.login });
    await setSessionCookie(
      response,
      {
        sub: user.id,
        login: user.login,
        intraId: Number(user.intra_id),
      }
    );
    return response;
  } catch {
    console.error('[42 Aura Demo Login] Error:');
    return NextResponse.json(
      { error: 'Failed to create demo session.' },
      { status: 500 }
    );
  }
}
