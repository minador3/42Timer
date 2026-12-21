import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import type { PoolClient } from './pool';
import { runUserTransaction } from './queries';
import { readCurrentSession, sessionVersion, type UndoTarget } from './sessionState';
import type { SessionRow } from '@/types';

export interface ServiceResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

function parseManualTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return null;
  }

  const timestamp = DateTime.fromISO(value, { zone: 'utc' });
  if (!timestamp.isValid || timestamp.year < 1000 || timestamp.year > 9999) return null;
  return timestamp.toJSDate();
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

const staleSession = {
  ok: false,
  status: 409,
  error: 'Session state changed. Check the refreshed timer before retrying.',
} as const;

export async function clockInUser(
  userId: string,
  trigger: string = 'manual',
  note?: string | null,
  expectedVersion?: string
): Promise<ServiceResult<{ session: SessionRow; alreadyActive: boolean }>> {
  return runUserTransaction(userId, async (client) => {
    const current = await readCurrentSession(client, userId);
    if (expectedVersion !== undefined && sessionVersion(current) !== expectedVersion) return staleSession;
    if (current && current.clock_out_at === null) {
      return { ok: true, status: 200, data: { session: normalizeSession(current), alreadyActive: true } };
    }

    const prevOut = current?.clock_out_at ?? null;
    if (prevOut && new Date(prevOut).getTime() > Date.now() + 1000) {
      return { ok: false, status: 409, error: 'Correct the future session before clocking in.' };
    }
    const id = randomUUID();
    await client.query(
      `INSERT INTO sessions (id, user_id, clock_in_at, status, trigger_in, note)
       VALUES (?, ?, GREATEST(UTC_TIMESTAMP(3), COALESCE(?, UTC_TIMESTAMP(3))), 'active', ?, ?)`,
      [id, userId, prevOut, trigger, note ?? null]
    );
    return { ok: true, status: 200, data: { session: await readSession(client, id), alreadyActive: false } };
  });
}

export async function stepOutBreakUser(
  userId: string,
  trigger: string = 'break',
  expectedVersion?: string
): Promise<ServiceResult<{ session: SessionRow; alreadyOnBreak: boolean }>> {
  return runUserTransaction(userId, async (client) => {
    const current = await readCurrentSession(client, userId);
    if (expectedVersion !== undefined && sessionVersion(current) !== expectedVersion) return staleSession;
    if (current?.status === 'on_break') {
      return { ok: true, status: 200, data: { session: normalizeSession(current), alreadyOnBreak: true } };
    }
    if (!current || current.clock_out_at !== null) {
      return { ok: false, status: 400, error: 'No active campus session to step out from.' };
    }

    await client.query(
      `UPDATE sessions
       SET clock_out_at = GREATEST(UTC_TIMESTAMP(3), DATE_ADD(clock_in_at, INTERVAL 1000 MICROSECOND)),
           status = 'on_break', trigger_out = ?
       WHERE id = ?`, [trigger, current.id]);
    return { ok: true, status: 200, data: { session: await readSession(client, current.id), alreadyOnBreak: false } };
  });
}

export async function clockOutUser(
  userId: string,
  trigger: string = 'manual',
  expectedVersion?: string
): Promise<ServiceResult<{ session: SessionRow | null; alreadyOffCampus: boolean; undo?: UndoTarget }>> {
  return runUserTransaction(userId, async (client) => {
    const current = await readCurrentSession(client, userId);
    if (expectedVersion !== undefined && sessionVersion(current) !== expectedVersion) return staleSession;
    if (!current || (current.clock_out_at !== null && current.status !== 'on_break')) {
      return { ok: true, status: 200, data: { session: null, alreadyOffCampus: true } };
    }

    const onBreak = current.status === 'on_break';
    if (onBreak) {
      await client.query(
        `UPDATE sessions SET status = 'completed', trigger_out = COALESCE(NULLIF(?, 'manual'), trigger_out, ?)
         WHERE id = ?`, [trigger, trigger, current.id]);
    } else {
      await client.query(
        `UPDATE sessions
         SET clock_out_at = GREATEST(UTC_TIMESTAMP(3), DATE_ADD(clock_in_at, INTERVAL 1000 MICROSECOND)),
             status = 'completed', trigger_out = ?
         WHERE id = ?`, [trigger, current.id]);
    }

    const session = await readSession(client, current.id);
    return {
      ok: true,
      status: 200,
      data: {
        session,
        alreadyOffCampus: false,
        undo: { version: sessionVersion(session), restoreStatus: onBreak ? 'on_break' : 'active', restoreTrigger: current.trigger_out },
      },
    };
  });
}

export async function undoLastClockOut(
  userId: string,
  undo: UndoTarget
): Promise<ServiceResult<{ session: SessionRow }>> {
  return runUserTransaction(userId, async (client) => {
    const current = await readCurrentSession(client, userId);
    if (!current || current.status !== 'completed' || sessionVersion(current) !== undo.version) return staleSession;

    await client.query(
      `UPDATE sessions SET clock_out_at = ?, status = ?, trigger_out = ? WHERE id = ?`,
      [undo.restoreStatus === 'on_break' ? current.clock_out_at : null, undo.restoreStatus, undo.restoreTrigger, current.id]
    );

    return { ok: true, status: 200, data: { session: await readSession(client, current.id) } };
  });
}

export async function createManualSession(
  userId: string,
  clockInIso: string,
  clockOutIso: string,
  note?: string | null
): Promise<ServiceResult<{ session: SessionRow; mergedCount: number }>> {
  const startDate = parseManualTimestamp(clockInIso);
  const endDate = parseManualTimestamp(clockOutIso);

  if (!startDate || !endDate) {
    return { ok: false, status: 400, error: 'Invalid start or end timestamp.' };
  }
  if (endDate.getTime() <= startDate.getTime()) {
    return { ok: false, status: 400, error: 'Clock-out time must be after clock-in time.' };
  }

  if (endDate.getTime() > Date.now()) {
    return { ok: false, status: 400, error: 'A session cannot end in the future.' };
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

    if (updates.clockInAt === undefined && updates.clockOutAt === undefined) {
      if (updates.note === undefined) {
        return { ok: true, status: 200, data: { session: normalizeSession(existing), mergedCount: 0 } };
      }
      await client.query(
        'UPDATE sessions SET note = ?, is_edited = TRUE WHERE id = ? AND user_id = ?',
        [updates.note, sessionId, userId]
      );
      return { ok: true, status: 200, data: { session: await readSession(client, sessionId), mergedCount: 0 } };
    }

    const nextStart = updates.clockInAt === undefined
      ? new Date(existing.clock_in_at)
      : parseManualTimestamp(updates.clockInAt);

    if (!nextStart) {
      return { ok: false, status: 400, error: 'Invalid clock-in timestamp.' };
    }

    if (updates.clockOutAt === null && existing.clock_out_at) {
      return { ok: false, status: 400, error: 'A closed session cannot be reopened by editing it.' };
    }

    const nextOut = updates.clockOutAt === undefined || updates.clockOutAt === null
      ? existing.clock_out_at && new Date(existing.clock_out_at)
      : parseManualTimestamp(updates.clockOutAt);

    if (updates.clockOutAt != null && !nextOut) {
      return { ok: false, status: 400, error: 'Invalid clock-out timestamp.' };
    }
    const now = Date.now();
    if ((updates.clockInAt !== undefined && nextStart.getTime() > now)
      || (updates.clockOutAt != null && nextOut && nextOut.getTime() > now)) {
      return { ok: false, status: 400, error: 'Session timestamps cannot be in the future.' };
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
