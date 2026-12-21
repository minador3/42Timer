import assert from 'node:assert/strict';
import test from 'node:test';
import { getCurrentYearMonthInTz, getTodayDateInTz, isValidYearMonth } from '../../src/lib/db/queries';

test('month input must match a real month', () => {
  assert.equal(isValidYearMonth('2026-12'), true);
  for (const input of ['2026-00', '2026-13', '2026-1', '2026-12-01']) {
    assert.equal(isValidYearMonth(input), false);
  }
});

test('campus day and month use Dubai local time at UTC month end', (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-30T21:30:00Z') });
  assert.equal(getCurrentYearMonthInTz('Asia/Dubai'), '2026-12');
  assert.equal(getTodayDateInTz('Asia/Dubai'), '2026-12-01');
  assert.equal(getCurrentYearMonthInTz('UTC'), '2026-11');
});
