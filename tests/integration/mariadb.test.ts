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
    const closed = await clockOutUser(user);
    assert.equal(closed.data?.session?.status, 'completed');
    assert.equal((await undoLastClockOut(user, closed.data!.undo!)).data?.session.status, 'active');
    const finalClose = await clockOutUser(user);
    assert.equal(finalClose.data?.session?.status, 'completed');
    assert.equal((await clockOutUser(user)).data?.alreadyOffCampus, true);

    const version = async () => (await getDashboardData(user))!.sessionVersion;
    const idle = await version();
    assert.ok((await clockInUser(user, 'manual', null, idle)).ok);
    const first = await version();
    assert.equal((await clockInUser(user, 'manual', null, idle)).status, 409);
    assert.ok((await stepOutBreakUser(user, 'break', first)).ok);
    const firstBreak = await version();
    assert.ok((await clockInUser(user, 'manual', null, firstBreak)).ok);
    const second = await version();
    assert.equal((await clockOutUser(user, 'manual', first)).status, 409);
    assert.equal((await stepOutBreakUser(user, 'break', first)).status, 409);
    assert.equal((await clockInUser(user, 'manual', null, firstBreak)).status, 409);
    assert.ok((await stepOutBreakUser(user, 'break', second)).ok);
    const secondBreak = await version();
    const breakClosing = await Promise.all(Array.from({ length: 6 }, () => clockOutUser(user, 'manual', secondBreak)));
    assert.equal(breakClosing.filter((result) => result.ok).length, 1);
    const exitOnBreak = breakClosing.find((result) => result.ok)!;
    assert.equal((await undoLastClockOut(user, finalClose.data!.undo!)).status, 409);
    const restored = await undoLastClockOut(user, exitOnBreak.data!.undo!);
    assert.equal(restored.data?.session.status, 'on_break');
    assert.equal(restored.data?.session.clock_out_at, exitOnBreak.data?.session?.clock_out_at);
    assert.equal((await getDashboardData(user))?.currentState, 'on_break');
    assert.equal((await undoLastClockOut(user, exitOnBreak.data!.undo!)).status, 409);
    assert.ok((await clockOutUser(user, 'manual', await version())).ok);

    // Persisted paid segments with two separate gaps, crossing midnight in Dubai.
    await rawQuery(
      `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status)
       VALUES (?, '2026-01-15 19:00:00.100', '2026-01-15 20:00:00.475', 'on_break'),
              (?, '2026-01-15 20:30:00.100', '2026-01-15 21:30:00.475', 'on_break'),
              (?, '2026-01-15 22:00:00.100', '2026-01-15 23:00:00.475', 'completed')`,
      [other, other, other]
    );
    const multipleBreaks = await getDashboardData(other, '2026-01');
    assert.equal(multipleBreaks?.days['2026-01-15'].total_seconds, 3600);
    assert.equal(multipleBreaks?.days['2026-01-16'].total_seconds, 7201);
    assert.equal(multipleBreaks?.trackedSeconds, 10801);
    assert.equal(await getMonthTrackedSeconds(other, '2026-01', 'Asia/Dubai'), 10801);

    const future = new Date(Date.now() + 60_000).toISOString();
    assert.equal((await createManualSession(user, '2025-12-31T19:00:00Z', future)).status, 400);
    assert.equal((await createManualSession(user, '2025-02-30T19:00:00Z', '2025-03-03T19:00:00Z')).status, 400);

    const overnight = await createManualSession(user, '2025-12-31T19:00:00Z', '2025-12-31T21:00:00Z', 'overnight');
    assert.ok(overnight.ok);
    await assert.rejects(createManualSession(user, '2025-12-31T20:30:00Z', '2025-12-31T22:00:00Z', 'x'.repeat(70_000)));
    const afterRollback = await getDashboardData(user, '2026-01');
    assert.equal(afterRollback?.days['2026-01-01'].intervals[0].session_id, overnight.data?.session.id);
    assert.equal(afterRollback?.trackedSeconds, 3600);
    const merged = await createManualSession(user, '2025-12-31T20:30:00Z', '2025-12-31T22:00:00Z', 'extended');
    assert.equal(merged.data?.mergedCount, 1);
    assert.match(merged.data!.session.note!, /overnight/);
    const id = merged.data!.session.id;
    assert.equal((await updateSessionById(other, id, { note: 'private' })).status, 404);
    assert.equal((await updateSessionById(user, id, { clockOutAt: null })).status, 400);
    assert.equal((await updateSessionById(user, id, { clockOutAt: future })).status, 400);
    assert.ok((await updateSessionById(user, id, { clockOutAt: '2025-12-31T23:00:00Z' })).ok);
    assert.equal(await getMonthTrackedSeconds(user, '2025-12', 'Asia/Dubai'), 3600);
    assert.equal(await getMonthTrackedSeconds(user, '2026-01', 'Asia/Dubai'), 10800);
    const dashboard = await getDashboardData(user, '2026-01');
    assert.equal(dashboard?.days['2026-01-01']?.total_seconds, 10800);
    await rawQuery(
      `INSERT INTO sessions (user_id, clock_in_at, clock_out_at, status)
       VALUES (?, '2025-12-31 20:30:00.250', '2025-12-31 21:30:00.750', 'completed')`,
      [user]
    );
    await rawQuery(
      `INSERT INTO monthly_adjustments (user_id, month_key, delta_seconds, official_reported_seconds)
       VALUES (?, '2026-01', 3600, 14400)`, [user]
    );
    const annotated = await updateSessionById(user, id, { note: 'Historical note only' });
    assert.equal(annotated.data?.mergedCount, 0);
    const overlapped = await getDashboardData(user, '2026-01');
    assert.equal(overlapped?.days['2026-01-01'].intervals.length, 2);
    assert.equal(overlapped?.trackedSeconds, 10800);
    assert.equal(overlapped?.effectiveTotalSeconds, 14400);
    assert.equal((await getDashboardData(user, '2025-12'))?.trackedSeconds, 3600);
    assert.equal(await getMonthTrackedSeconds(user, '2026-01', 'Asia/Dubai'), 10800);
    assert.ok((await deleteSessionById(user, id)).ok);
  } finally {
    await rawQuery('DELETE FROM users WHERE id IN (?, ?)', [user, other]);
    await getPool().end();
  }
});
