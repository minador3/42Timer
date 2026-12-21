import assert from 'node:assert/strict';
import test from 'node:test';
import { localDateTimeToUtcIso } from '../../src/lib/utils/time';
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

test('manual campus time rejects invalid calendar dates and DST gaps', () => {
  assert.equal(localDateTimeToUtcIso('2026-01-02', '00:30', 'Asia/Dubai'), '2026-01-01T20:30:00.000Z');
  assert.throws(() => localDateTimeToUtcIso('2026-03-08', '02:30', 'America/New_York'), RangeError);
  assert.throws(() => localDateTimeToUtcIso('2026-02-30', '08:00', 'Asia/Dubai'), RangeError);
});
