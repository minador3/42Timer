import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ensureDbInitialized } from '../../src/lib/db/init';
import { getPool, rawQuery } from '../../src/lib/db/pool';
import { getDashboardData, getMonthTrackedSeconds } from '../../src/lib/db/queries';
import {
  clockInUser, clockOutUser, createManualSession, deleteSessionById, stepOutBreakUser,
  undoLastClockOut, updateSessionById,
} from '../../src/lib/db/sessions';

test('MariaDB enforces session invariants and preserves the campus calendar', async () => {
  assert.match(new URL(process.env.DATABASE_URL ?? '').pathname, /_test$/);
  const user = randomUUID();
  const other = randomUUID();
  try {
    await ensureDbInitialized();
    await rawQuery('INSERT INTO users (id, intra_id, login) VALUES (?, -10, ?), (?, -11, ?)', [user, user, other, other]);
    const arrivals = await Promise.all(Array.from({ length: 8 }, () => clockInUser(user)));
    assert.equal(arrivals.filter((result) => !result.data?.alreadyActive).length, 1);
    const activeId = arrivals[0].data!.session.id;
    assert.ok(arrivals.every((result) => result.data?.session.id === activeId));
    await assert.rejects(rawQuery('INSERT INTO sessions (user_id, clock_in_at) VALUES (?, UTC_TIMESTAMP(3))', [user]), { code: 'ER_DUP_ENTRY' });
    assert.equal((await deleteSessionById(other, activeId)).status, 404);
    assert.equal((await stepOutBreakUser(user)).data?.session?.status, 'on_break');
    assert.equal((await stepOutBreakUser(user)).data?.alreadyOnBreak, true);
    assert.equal((await clockInUser(user)).data?.alreadyActive, false);
    assert.equal((await clockOutUser(user)).data?.session?.status, 'completed');
    assert.equal((await undoLastClockOut(user)).data?.session.status, 'active');
    assert.equal((await clockOutUser(user)).data?.session?.status, 'completed');
    assert.equal((await clockOutUser(user)).data?.alreadyOffCampus, true);

    const overnight = await createManualSession(user, '2025-12-31T19:00:00Z', '2025-12-31T21:00:00Z', 'overnight');
    assert.ok(overnight.ok);
    const merged = await createManualSession(user, '2025-12-31T20:30:00Z', '2025-12-31T22:00:00Z', 'extended');
    assert.equal(merged.data?.mergedCount, 1);
    assert.match(merged.data!.session.note!, /overnight/);
    const id = merged.data!.session.id;
    assert.equal((await updateSessionById(other, id, { note: 'private' })).status, 404);
    assert.ok((await updateSessionById(user, id, { clockOutAt: '2025-12-31T23:00:00Z' })).ok);
    assert.equal(await getMonthTrackedSeconds(user, '2025-12', 'Asia/Dubai'), 3600);
    assert.equal(await getMonthTrackedSeconds(user, '2026-01', 'Asia/Dubai'), 10800);
    const dashboard = await getDashboardData(user, '2026-01');
    assert.equal(dashboard?.days['2026-01-01']?.total_seconds, 10800);
    assert.ok((await deleteSessionById(user, id)).ok);
  } finally {
    await rawQuery('DELETE FROM users WHERE id IN (?, ?)', [user, other]);
    await getPool().end();
  }
});
