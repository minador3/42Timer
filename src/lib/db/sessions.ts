import { runTransaction } from './queries';
import type { SessionRow } from '@/types';

export interface ServiceResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

function normalizeSession(row: SessionRow): SessionRow {
  return {
    ...row,
    clock_in_at: new Date(row.clock_in_at).toISOString(),
    clock_out_at: row.clock_out_at ? new Date(row.clock_out_at).toISOString() : null,
  };
}

export async function clockInUser(
  userId: string,
  trigger: string = 'manual',
  note?: string | null
): Promise<ServiceResult<{ session: SessionRow; alreadyActive: boolean }>> {
  return runTransaction(async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = $1 AND clock_out_at IS NULL
       FOR UPDATE`,
      [userId]
    );

    if (openRes.rows[0]) {
      return {
        ok: true,
        status: 200,
        data: { session: normalizeSession(openRes.rows[0]), alreadyActive: true },
      };
    }

    // Ensure strict > previous clock_out_at even on sub-millisecond rapid actions
    const latestRes = await client.query<{ clock_out_at: string | null }>(
      `SELECT clock_out_at
       FROM sessions
       WHERE user_id = $1
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`,
      [userId]
    );

    const prevOut = latestRes.rows[0]?.clock_out_at ?? null;
    const insertRes = await client.query<SessionRow>(
      `INSERT INTO sessions (user_id, clock_in_at, status, trigger_in, note)
       VALUES (
         $1,
         GREATEST(NOW(), COALESCE($2::timestamptz, '-infinity'::timestamptz) + INTERVAL '1 millisecond'),
         'active',
         $3,
         $4
       )
       RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
      [userId, prevOut, trigger, note ?? null]
    );

    return {
      ok: true,
      status: 200,
      data: { session: normalizeSession(insertRes.rows[0]), alreadyActive: false },
    };
  });
}

export async function stepOutBreakUser(
  userId: string,
  trigger: string = 'break'
): Promise<ServiceResult<{ session: SessionRow | null; alreadyOnBreak: boolean }>> {
  return runTransaction(async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = $1 AND clock_out_at IS NULL
       FOR UPDATE`,
      [userId]
    );

    const open = openRes.rows[0];
    if (!open) {
      const latestRes = await client.query<SessionRow>(
        `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
         FROM sessions
         WHERE user_id = $1
         ORDER BY clock_in_at DESC
         LIMIT 1`,
        [userId]
      );
      const latest = latestRes.rows[0];
      if (latest && latest.status === 'on_break') {
        return {
          ok: true,
          status: 200,
          data: { session: normalizeSession(latest), alreadyOnBreak: true },
        };
      }
      return {
        ok: false,
        status: 400,
        error: 'No active campus session to step out from.',
      };
    }

    const updatedRes = await client.query<SessionRow>(
      `UPDATE sessions
       SET clock_out_at = GREATEST(NOW(), clock_in_at + INTERVAL '1 millisecond'),
           status = 'on_break',
           trigger_out = $2
       WHERE id = $1
       RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
      [open.id, trigger]
    );

    return {
      ok: true,
      status: 200,
      data: { session: normalizeSession(updatedRes.rows[0]), alreadyOnBreak: false },
    };
  });
}

export async function clockOutUser(
  userId: string,
  trigger: string = 'manual',
  at: Date | null = null
): Promise<ServiceResult<{ session: SessionRow | null; alreadyOffCampus: boolean }>> {
  return runTransaction(async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = $1 AND clock_out_at IS NULL
       FOR UPDATE`,
      [userId]
    );

    const open = openRes.rows[0];
    if (open) {
      const updatedRes = await client.query<SessionRow>(
        `UPDATE sessions
         SET clock_out_at = GREATEST(
               LEAST(COALESCE($3::timestamptz, NOW()), NOW()),
               clock_in_at + INTERVAL '1 millisecond'
             ),
             status = 'completed',
             trigger_out = $2
         WHERE id = $1
         RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
        [open.id, trigger, at ? at.toISOString() : null]
      );

      return {
        ok: true,
        status: 200,
        data: { session: normalizeSession(updatedRes.rows[0]), alreadyOffCampus: false },
      };
    }

    // If currently on break, transition the break marker session to completed
    const latestRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = $1
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`,
      [userId]
    );

    const latest = latestRes.rows[0];
    if (latest && latest.status === 'on_break') {
      const updatedRes = await client.query<SessionRow>(
        `UPDATE sessions
         SET status = 'completed',
             trigger_out = COALESCE(NULLIF($2, 'manual'), trigger_out, $2)
         WHERE id = $1
         RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
        [latest.id, trigger]
      );
      return {
        ok: true,
        status: 200,
        data: { session: normalizeSession(updatedRes.rows[0]), alreadyOffCampus: false },
      };
    }

    return {
      ok: true,
      status: 200,
      data: { session: null, alreadyOffCampus: true },
    };
  });
}

export async function undoLastClockOut(
  userId: string
): Promise<ServiceResult<{ session: SessionRow }>> {
  return runTransaction(async (client) => {
    const openRes = await client.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 AND clock_out_at IS NULL FOR UPDATE`,
      [userId]
    );
    if (openRes.rows[0]) {
      return { ok: false, status: 409, error: 'You are already clocked in.' };
    }

    const latestRes = await client.query<SessionRow & { age_seconds: number | null }>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note,
              EXTRACT(EPOCH FROM (NOW() - clock_out_at))::double precision AS age_seconds
       FROM sessions
       WHERE user_id = $1
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`,
      [userId]
    );

    const latest = latestRes.rows[0];
    if (!latest || !latest.clock_out_at || latest.status !== 'completed') {
      return { ok: false, status: 404, error: 'No recent completed session to undo.' };
    }

    if (latest.age_seconds === null || latest.age_seconds > 60) {
      return { ok: false, status: 400, error: 'The 60-second undo window has expired.' };
    }

    const reopenedRes = await client.query<SessionRow>(
      `UPDATE sessions
       SET clock_out_at = NULL,
           status = 'active',
           trigger_out = NULL
       WHERE id = $1
       RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
      [latest.id]
    );

    return {
      ok: true,
      status: 200,
      data: { session: normalizeSession(reopenedRes.rows[0]) },
    };
  });
}

export async function createManualSession(
  userId: string,
  clockInIso: string,
  clockOutIso: string,
  note?: string | null
): Promise<ServiceResult<{ session: SessionRow; mergedCount: number }>> {
  const startDate = new Date(clockInIso);
  const endDate = new Date(clockOutIso);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return { ok: false, status: 400, error: 'Invalid start or end timestamp.' };
  }
  if (endDate.getTime() <= startDate.getTime()) {
    return { ok: false, status: 400, error: 'Clock-out time must be after clock-in time.' };
  }

  return runTransaction(async (client) => {
    // Reject if overlapping an active live session
    const activeConflict = await client.query<SessionRow>(
      `SELECT id, clock_in_at
       FROM sessions
       WHERE user_id = $1
         AND clock_out_at IS NULL
         AND tstzrange(clock_in_at, 'infinity'::timestamptz, '[)') &&
             tstzrange($2::timestamptz, $3::timestamptz, '[)')
       FOR UPDATE`,
      [userId, startDate.toISOString(), endDate.toISOString()]
    );

    if (activeConflict.rows[0]) {
      return {
        ok: false,
        status: 409,
        error: 'Interval overlaps with your active live session. Clock out first or end before the active session begins.',
      };
    }

    // Automatically merge overlapping completed/break intervals
    const overlapsRes = await client.query<SessionRow>(
      `SELECT id, clock_in_at, clock_out_at, note
       FROM sessions
       WHERE user_id = $1
         AND clock_out_at IS NOT NULL
         AND tstzrange(clock_in_at, clock_out_at, '[)') &&
             tstzrange($2::timestamptz, $3::timestamptz, '[)')
       FOR UPDATE`,
      [userId, startDate.toISOString(), endDate.toISOString()]
    );

    let mergedStart = startDate.getTime();
    let mergedEnd = endDate.getTime();
    const notes: string[] = note?.trim() ? [note.trim()] : [];

    for (const row of overlapsRes.rows) {
      mergedStart = Math.min(mergedStart, new Date(row.clock_in_at).getTime());
      if (row.clock_out_at) {
        mergedEnd = Math.max(mergedEnd, new Date(row.clock_out_at).getTime());
      }
      if (row.note?.trim() && !notes.includes(row.note.trim())) {
        notes.push(row.note.trim());
      }
    }

    if (overlapsRes.rows.length > 0) {
      const ids = overlapsRes.rows.map((r) => r.id);
      await client.query(`DELETE FROM sessions WHERE user_id = $1 AND id = ANY($2::uuid[])`, [
        userId,
        ids,
      ]);
    }

    const insertRes = await client.query<SessionRow>(
      `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note)
       VALUES ($1, $2, $3, 'completed', 'manual', 'manual', true, $4)
       RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
      [
        userId,
        new Date(mergedStart).toISOString(),
        new Date(mergedEnd).toISOString(),
        notes.length > 0 ? notes.join(' · ') : null,
      ]
    );

    return {
      ok: true,
      status: 201,
      data: {
        session: normalizeSession(insertRes.rows[0]),
        mergedCount: overlapsRes.rows.length,
      },
    };
  });
}

export async function updateSessionById(
  userId: string,
  sessionId: string,
  updates: {
    clockInAt?: string;
    clockOutAt?: string | null;
    note?: string | null;
  }
): Promise<ServiceResult<{ session: SessionRow; mergedCount: number }>> {
  return runTransaction(async (client) => {
    const existingRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [sessionId, userId]
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      return { ok: false, status: 404, error: 'Session not found.' };
    }

    const nextStart = updates.clockInAt
      ? new Date(updates.clockInAt)
      : new Date(existing.clock_in_at);

    if (Number.isNaN(nextStart.getTime())) {
      return { ok: false, status: 400, error: 'Invalid clock-in timestamp.' };
    }

    const hasExplicitOut = updates.clockOutAt !== undefined;
    const nextOut = hasExplicitOut
      ? updates.clockOutAt
        ? new Date(updates.clockOutAt)
        : null
      : existing.clock_out_at
        ? new Date(existing.clock_out_at)
        : null;

    if (nextOut && Number.isNaN(nextOut.getTime())) {
      return { ok: false, status: 400, error: 'Invalid clock-out timestamp.' };
    }

    if (nextOut && nextOut.getTime() <= nextStart.getTime()) {
      return { ok: false, status: 400, error: 'Clock-out time must be after clock-in time.' };
    }

    const nextNote = updates.note !== undefined ? updates.note : existing.note;

    if (!nextOut) {
      // Editing an active open session's start time: reject any overlap with closed sessions
      const overlapRes = await client.query<{ id: string }>(
        `SELECT id
         FROM sessions
         WHERE user_id = $1
           AND id <> $2
           AND tstzrange(clock_in_at, COALESCE(clock_out_at, 'infinity'::timestamptz), '[)') &&
               tstzrange($3::timestamptz, 'infinity'::timestamptz, '[)')
         LIMIT 1`,
        [userId, sessionId, nextStart.toISOString()]
      );

      if (overlapRes.rows[0]) {
        return {
          ok: false,
          status: 409,
          error: 'Adjusted start time overlaps an earlier session.',
        };
      }

      const updatedRes = await client.query<SessionRow>(
        `UPDATE sessions
         SET clock_in_at = $3,
             is_edited = true,
             note = $4
         WHERE id = $1 AND user_id = $2
         RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
        [sessionId, userId, nextStart.toISOString(), nextNote]
      );

      return {
        ok: true,
        status: 200,
        data: { session: normalizeSession(updatedRes.rows[0]), mergedCount: 0 },
      };
    }

    // Completed interval: check active conflict first
    const activeConflict = await client.query<{ id: string }>(
      `SELECT id
       FROM sessions
       WHERE user_id = $1
         AND id <> $2
         AND clock_out_at IS NULL
         AND tstzrange(clock_in_at, 'infinity'::timestamptz, '[)') &&
             tstzrange($3::timestamptz, $4::timestamptz, '[)')`,
      [userId, sessionId, nextStart.toISOString(), nextOut.toISOString()]
    );

    if (activeConflict.rows[0]) {
      return {
        ok: false,
        status: 409,
        error: 'Edited interval overlaps your active live session.',
      };
    }

    // Merge with any other overlapping completed intervals
    const overlapsRes = await client.query<SessionRow>(
      `SELECT id, clock_in_at, clock_out_at, note
       FROM sessions
       WHERE user_id = $1
         AND id <> $2
         AND clock_out_at IS NOT NULL
         AND tstzrange(clock_in_at, clock_out_at, '[)') &&
             tstzrange($3::timestamptz, $4::timestamptz, '[)')
       FOR UPDATE`,
      [userId, sessionId, nextStart.toISOString(), nextOut.toISOString()]
    );

    let mergedStart = nextStart.getTime();
    let mergedEnd = nextOut.getTime();
    const notes: string[] = nextNote?.trim() ? [nextNote.trim()] : [];

    for (const row of overlapsRes.rows) {
      mergedStart = Math.min(mergedStart, new Date(row.clock_in_at).getTime());
      if (row.clock_out_at) {
        mergedEnd = Math.max(mergedEnd, new Date(row.clock_out_at).getTime());
      }
      if (row.note?.trim() && !notes.includes(row.note.trim())) {
        notes.push(row.note.trim());
      }
    }

    if (overlapsRes.rows.length > 0) {
      const ids = overlapsRes.rows.map((r) => r.id);
      await client.query(`DELETE FROM sessions WHERE user_id = $1 AND id = ANY($2::uuid[])`, [
        userId,
        ids,
      ]);
    }

    const nextStatus = existing.status === 'active' ? 'completed' : existing.status;
    const updatedRes = await client.query<SessionRow>(
      `UPDATE sessions
       SET clock_in_at = $3,
           clock_out_at = $4,
           status = $5,
           is_edited = true,
           note = $6
       WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note`,
      [
        sessionId,
        userId,
        new Date(mergedStart).toISOString(),
        new Date(mergedEnd).toISOString(),
        nextStatus,
        notes.length > 0 ? notes.join(' · ') : null,
      ]
    );

    return {
      ok: true,
      status: 200,
      data: {
        session: normalizeSession(updatedRes.rows[0]),
        mergedCount: overlapsRes.rows.length,
      },
    };
  });
}

export async function deleteSessionById(
  userId: string,
  sessionId: string
): Promise<ServiceResult<{ deletedId: string }>> {
  return runTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING id`,
      [sessionId, userId]
    );
    if (!res.rows[0]) {
      return { ok: false, status: 404, error: 'Session not found.' };
    }
    return { ok: true, status: 200, data: { deletedId: res.rows[0].id } };
  });
}
