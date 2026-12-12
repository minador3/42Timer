import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth/session';
import { runTransaction } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (process.env.DEV_DEMO_LOGIN !== 'true') {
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

      const userRes = await client.query<{
        id: string;
        login: string;
        intra_id: number;
      }>(
        `INSERT INTO users (intra_id, login, email, display_name, avatar_url, campus_id, last_login_at)
         VALUES (999001, 'aura-demo', 'demo@student.42abudhabi.ae', '42 Abu Dhabi Student', NULL, $1, NOW())
         ON CONFLICT (intra_id) DO UPDATE
           SET last_login_at = NOW(),
               campus_id = COALESCE(users.campus_id, EXCLUDED.campus_id)
         RETURNING id, login, intra_id`,
        [campusId]
      );

      const demoUser = userRes.rows[0];
      await client.query(
        `INSERT INTO user_settings (user_id)
         VALUES ($1)
         ON CONFLICT (user_id) DO NOTHING`,
        [demoUser.id]
      );

      // Seed realistic current-month demo sessions only on first login
      const countRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM sessions WHERE user_id = $1`,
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
               VALUES ($1, $2, $3, 'completed', 'wifi_shortcut', 'wifi_shortcut', 'Piscine / Exam crunch overnight')`,
              [demoUser.id, start.toISOString(), end.toISOString()]
            );
          } else {
            const start = new Date(Date.UTC(year, month, day, 6, 30, 0));
            const midOut = new Date(Date.UTC(year, month, day, 11, 0, 0));
            const midIn = new Date(Date.UTC(year, month, day, 11, 45, 0));
            const end = new Date(Date.UTC(year, month, day, 16, 15, 0));
            await client.query(
              `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, note)
               VALUES
                 ($1, $2, $3, 'on_break', 'wifi_shortcut', 'break', 'Morning focus'),
                 ($1, $4, $5, 'completed', 'wifi_shortcut', 'wifi_shortcut', 'Afternoon peer eval')`,
              [
                demoUser.id,
                start.toISOString(),
                midOut.toISOString(),
                midIn.toISOString(),
                end.toISOString(),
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
      },
      request
    );
    return response;
  } catch (error) {
    console.error('[42 Aura Demo Login] Error:', error);
    return NextResponse.json(
      { error: 'Failed to create demo session.' },
      { status: 500 }
    );
  }
}
