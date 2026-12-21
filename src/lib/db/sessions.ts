import { randomUUID } from 'node:crypto';
import type { PoolClient } from './pool';
import { runUserTransaction } from './queries';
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
    is_edited: Boolean(row.is_edited),
    clock_in_at: new Date(row.clock_in_at).toISOString(),
    clock_out_at: row.clock_out_at ? new Date(row.clock_out_at).toISOString() : null,
  };
}

async function readSession(client: PoolClient, id: string): Promise<SessionRow> {
  const result = await client.query<SessionRow>('SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note FROM sessions WHERE id = ?', [id]);
  return normalizeSession(result.rows[0]);
}

export async function clockInUser(
  userId: string,
  trigger: string = 'manual',
  note?: string | null
): Promise<ServiceResult<{ session: SessionRow; alreadyActive: boolean }>> {
  return runUserTransaction(userId, async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = ? AND clock_out_at IS NULL
       FOR UPDATE`, [userId]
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
       WHERE user_id = ?
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`, [userId]
    );

    const prevOut = latestRes.rows[0]?.clock_out_at ?? null;
    const id = randomUUID();
    await client.query(
      `INSERT INTO sessions (id, user_id, clock_in_at, status, trigger_in, note)
       VALUES (?, ?, GREATEST(UTC_TIMESTAMP(3), COALESCE(DATE_ADD(?, INTERVAL 1000 MICROSECOND), UTC_TIMESTAMP(3))), 'active', ?, ?)`,
      [id, userId, prevOut, trigger, note ?? null]
    );

    return {
      ok: true,
      status: 200,
      data: { session: await readSession(client, id), alreadyActive: false },
    };
  });
}

export async function stepOutBreakUser(
  userId: string,
  trigger: string = 'break'
): Promise<ServiceResult<{ session: SessionRow | null; alreadyOnBreak: boolean }>> {
  return runUserTransaction(userId, async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = ? AND clock_out_at IS NULL
       FOR UPDATE`, [userId]
    );

    const open = openRes.rows[0];
    if (!open) {
      const latestRes = await client.query<SessionRow>(
        `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
         FROM sessions
         WHERE user_id = ?
         ORDER BY clock_in_at DESC
         LIMIT 1`, [userId]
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

    await client.query(
      `UPDATE sessions
       SET clock_out_at = GREATEST(UTC_TIMESTAMP(3), DATE_ADD(clock_in_at, INTERVAL 1000 MICROSECOND)),
           status = 'on_break',
           trigger_out = ?
       WHERE id = ?`, [trigger, open.id]);

    return {
      ok: true,
      status: 200,
      data: { session: await readSession(client, open.id), alreadyOnBreak: false },
    };
  });
}

export async function clockOutUser(
  userId: string,
  trigger: string = 'manual'
): Promise<ServiceResult<{ session: SessionRow | null; alreadyOffCampus: boolean }>> {
  return runUserTransaction(userId, async (client) => {
    const openRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = ? AND clock_out_at IS NULL
       FOR UPDATE`, [userId]
    );

    const open = openRes.rows[0];
    if (open) {
      await client.query(
        `UPDATE sessions
         SET clock_out_at = GREATEST(UTC_TIMESTAMP(3), DATE_ADD(clock_in_at, INTERVAL 1000 MICROSECOND)),
             status = 'completed',
             trigger_out = ?
         WHERE id = ?`, [trigger, open.id]);

      return {
        ok: true,
        status: 200,
        data: { session: await readSession(client, open.id), alreadyOffCampus: false },
      };
    }

    // If currently on break, transition the break marker session to completed
    const latestRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE user_id = ?
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`, [userId]
    );

    const latest = latestRes.rows[0];
    if (latest && latest.status === 'on_break') {
      await client.query(
        `UPDATE sessions
         SET status = 'completed',
             trigger_out = COALESCE(NULLIF(?, 'manual'), trigger_out, ?)
         WHERE id = ?`, [trigger, trigger, latest.id]);
      return {
        ok: true,
        status: 200,
        data: { session: await readSession(client, latest.id), alreadyOffCampus: false },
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
  return runUserTransaction(userId, async (client) => {
    const openRes = await client.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = ? AND clock_out_at IS NULL FOR UPDATE`, [userId]
    );
    if (openRes.rows[0]) {
      return { ok: false, status: 409, error: 'You are already clocked in.' };
    }

    const latestRes = await client.query<SessionRow & { age_seconds: number | null }>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note,
              TIMESTAMPDIFF(MICROSECOND, clock_out_at, UTC_TIMESTAMP(3)) / 1000000 AS age_seconds
       FROM sessions
       WHERE user_id = ?
       ORDER BY clock_in_at DESC
       LIMIT 1
       FOR UPDATE`, [userId]
    );

    const latest = latestRes.rows[0];
    if (!latest || !latest.clock_out_at || latest.status !== 'completed') {
      return { ok: false, status: 404, error: 'No recent completed session to undo.' };
    }

    if (latest.age_seconds === null || latest.age_seconds > 60) {
      return { ok: false, status: 400, error: 'The 60-second undo window has expired.' };
    }

    await client.query(
      `UPDATE sessions
       SET clock_out_at = NULL,
           status = 'active',
           trigger_out = NULL
       WHERE id = ?`, [latest.id]);

    return {
      ok: true,
      status: 200,
      data: { session: await readSession(client, latest.id) },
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

  return runUserTransaction(userId, async (client) => {
    // Reject if overlapping an active live session
    const activeConflict = await client.query<SessionRow>(
      `SELECT id, clock_in_at
       FROM sessions
       WHERE user_id = ?
         AND clock_out_at IS NULL
         AND clock_in_at < ?
       FOR UPDATE`, [userId, endDate]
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
       WHERE user_id = ?
         AND clock_out_at IS NOT NULL
         AND clock_in_at < ? AND clock_out_at > ?
       FOR UPDATE`, [userId, endDate, startDate]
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
      await client.query(`DELETE FROM sessions WHERE user_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, [
        userId,
        ...ids,
      ]);
    }

    const id = randomUUID();
    await client.query(
      `INSERT INTO sessions (id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note)
       VALUES (?, ?, ?, ?, 'completed', 'manual', 'manual', true, ?)`, [id, userId, new Date(mergedStart), new Date(mergedEnd), notes.length > 0 ? notes.join(' · ') : null]
    );

    return {
      ok: true,
      status: 201,
      data: {
        session: await readSession(client, id),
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
  return runUserTransaction(userId, async (client) => {
    const existingRes = await client.query<SessionRow>(
      `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
       FROM sessions
       WHERE id = ? AND user_id = ?
       FOR UPDATE`, [sessionId, userId]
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
         WHERE user_id = ?
           AND id <> ?
           AND (clock_out_at IS NULL OR clock_out_at > ?)
         LIMIT 1`, [userId, sessionId, nextStart]
      );

      if (overlapRes.rows[0]) {
        return {
          ok: false,
          status: 409,
          error: 'Adjusted start time overlaps an earlier session.',
        };
      }

      await client.query(
        `UPDATE sessions
         SET clock_in_at = ?,
             clock_out_at = NULL,
             status = 'active',
             trigger_out = NULL,
             is_edited = true,
             note = ?
         WHERE id = ? AND user_id = ?`, [nextStart, nextNote, sessionId, userId]);

      return {
        ok: true,
        status: 200,
        data: { session: await readSession(client, sessionId), mergedCount: 0 },
      };
    }

    // Completed interval: check active conflict first
    const activeConflict = await client.query<{ id: string }>(
      `SELECT id
       FROM sessions
       WHERE user_id = ?
         AND id <> ?
         AND clock_out_at IS NULL
         AND clock_in_at < ?`, [userId, sessionId, nextOut]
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
       WHERE user_id = ?
         AND id <> ?
         AND clock_out_at IS NOT NULL
         AND clock_in_at < ? AND clock_out_at > ?
       FOR UPDATE`, [userId, sessionId, nextOut, nextStart]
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
      await client.query(`DELETE FROM sessions WHERE user_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, [
        userId,
        ...ids,
      ]);
    }

    const nextStatus = existing.status === 'active' ? 'completed' : existing.status;
    await client.query(
      `UPDATE sessions
       SET clock_in_at = ?,
           clock_out_at = ?,
           status = ?,
           is_edited = true,
           note = ?
       WHERE id = ? AND user_id = ?`, [new Date(mergedStart), new Date(mergedEnd), nextStatus, notes.length ? notes.join(' · ') : null, sessionId, userId]);

    return {
      ok: true,
      status: 200,
      data: {
        session: await readSession(client, sessionId),
        mergedCount: overlapsRes.rows.length,
      },
    };
  });
}

export async function deleteSessionById(
  userId: string,
  sessionId: string
): Promise<ServiceResult<{ deletedId: string }>> {
  return runUserTransaction(userId, async (client) => {
    const res = await client.query(
      `DELETE FROM sessions WHERE id = ? AND user_id = ?`, [sessionId, userId]
    );
    if (res.affectedRows === 0) {
      return { ok: false, status: 404, error: 'Session not found.' };
    }
    return { ok: true, status: 200, data: { deletedId: sessionId } };
  });
}
