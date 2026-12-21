import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import {
  getMonthTrackedSeconds,
  getUserWithCampusAndSettings,
  isValidYearMonth,
  query,
  runUserTransaction,
} from '@/lib/db/queries';
import type { MonthlyAdjustment } from '@/types';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      yearMonth?: string;
      officialReportedHours?: number;
      officialReportedMinutes?: number;
      officialReportedSeconds?: number;
      note?: string | null;
    };

    const yearMonth = body.yearMonth?.trim();
    if (!yearMonth || !isValidYearMonth(yearMonth)) {
      return NextResponse.json(
        { error: 'Valid yearMonth (YYYY-MM) is required.' },
        { status: 400 }
      );
    }

    let officialSeconds: number;
    if (typeof body.officialReportedSeconds === 'number') {
      officialSeconds = Math.round(body.officialReportedSeconds);
    } else {
      const hours = Number(body.officialReportedHours ?? 0);
      const minutes = Number(body.officialReportedMinutes ?? 0);
      if (
        Number.isNaN(hours) ||
        Number.isNaN(minutes) ||
        hours < 0 ||
        minutes < 0 ||
        minutes >= 60
      ) {
        return NextResponse.json(
          { error: 'Enter valid non-negative hours and minutes (0-59).' },
          { status: 400 }
        );
      }
      officialSeconds = Math.round(hours * 3600 + minutes * 60);
    }

    if (officialSeconds < 0 || officialSeconds > 744 * 3600) {
      return NextResponse.json(
        { error: 'Official reported time is out of valid monthly range.' },
        { status: 400 }
      );
    }

    const bundle = await getUserWithCampusAndSettings(auth.sub);
    if (!bundle) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const tz = bundle.campus.timezone || 'Asia/Dubai';
    const note = typeof body.note === 'string' ? body.note.trim() || null : null;

    const adjustment = await runUserTransaction(auth.sub, async (client) => {
      const trackedSeconds = await getMonthTrackedSeconds(
        auth.sub,
        yearMonth,
        tz,
        client
      );
      const deltaSeconds = officialSeconds - trackedSeconds;

      await client.query(
        `INSERT INTO monthly_adjustments (user_id, month_key, delta_seconds, official_reported_seconds, note, updated_at)
         VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE delta_seconds = VALUES(delta_seconds),
           official_reported_seconds = VALUES(official_reported_seconds),
           note = VALUES(note), updated_at = UTC_TIMESTAMP(3)`,
        [auth.sub, yearMonth, deltaSeconds, officialSeconds, note]
      );
      const result = await client.query<MonthlyAdjustment>(
        `SELECT id, user_id, month_key AS \`year_month\`, delta_seconds, official_reported_seconds, note
         FROM monthly_adjustments WHERE user_id = ? AND month_key = ?`, [auth.sub, yearMonth]
      );

      return {
        adjustment: result.rows[0],
        trackedSeconds,
      };
    });

    return NextResponse.json(adjustment);
  } catch {
    console.error('[42 Aura Adjustments] POST failed:');
    return NextResponse.json(
      { error: 'Failed to save reception adjustment.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const yearMonth = url.searchParams.get('month');
  if (!yearMonth || !isValidYearMonth(yearMonth)) {
    return NextResponse.json(
      { error: 'Valid month (YYYY-MM) query param is required.' },
      { status: 400 }
    );
  }

  try {
    await query(
      `DELETE FROM monthly_adjustments WHERE user_id = ? AND month_key = ?`,
      [auth.sub, yearMonth]
    );
    return NextResponse.json({ ok: true });
  } catch {
    console.error('[42 Aura Adjustments] DELETE failed:');
    return NextResponse.json(
      { error: 'Failed to clear reception adjustment.' },
      { status: 500 }
    );
  }
}
