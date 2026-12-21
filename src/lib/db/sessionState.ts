import type { SessionRow } from '@/types';
import type { PoolClient } from './pool';

export async function readCurrentSession(client: PoolClient, userId: string) {
  const { rows: [session] } = await client.query<SessionRow>(
    `SELECT id, user_id, clock_in_at, clock_out_at, status, trigger_in, trigger_out, is_edited, note
     FROM sessions WHERE user_id = ?
     ORDER BY (clock_out_at IS NULL) DESC, clock_in_at DESC, id DESC LIMIT 1`,
    [userId]
  );
  return session ?? null;
}

export function sessionVersion(session: SessionRow | null) {
  return session ? JSON.stringify([
    session.id,
    session.status,
    new Date(session.clock_in_at).toISOString(),
    session.clock_out_at && new Date(session.clock_out_at).toISOString(),
    session.trigger_out,
  ]) : 'empty';
}

export interface UndoTarget {
  version: string;
  restoreStatus: 'active' | 'on_break';
  restoreTrigger: string | null;
}
