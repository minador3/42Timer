import type { PacingMode } from '@/types';

export function formatDurationHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function formatHoursMinutes(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
}

export function formatHoursDecimal(totalSeconds: number, decimals = 1): string {
  return (Math.max(0, totalSeconds) / 3600).toFixed(decimals);
}

export function formatClockTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function formatHeaderDate(timeZone: string, nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).formatToParts(new Date(nowMs));
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${weekday} · ${month} ${day}`.toUpperCase();
}

export function formatMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 15));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatDaySheetTitle(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const ny = d.getUTCFullYear();
  const nm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

export function utcIsoToLocalInputs(
  iso: string,
  timeZone: string
): { date: string; time: string } {
  const dateObj = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dateObj);

  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  let hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  if (hh === '24') hh = '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';

  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

function getTzWallOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(utcMs));

  const y = Number(parts.find((p) => p.type === 'year')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? 1);
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? 1);
  let hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  if (hh === 24) hh = 0;
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const ss = Number(parts.find((p) => p.type === 'second')?.value ?? 0);

  const wallAsUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  return wallAsUtc - utcMs;
}

export function localDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string
): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const targetWallMs = Date.UTC(y, m - 1, d, hh, mm, 0);

  // Two-pass offset resolution for DST safety
  const offset1 = getTzWallOffsetMs(targetWallMs, timeZone);
  const pass1 = targetWallMs - offset1;
  const offset2 = getTzWallOffsetMs(pass1, timeZone);

  const iso = new Date(targetWallMs - offset2).toISOString();
  const roundTrip = utcIsoToLocalInputs(iso, timeZone);
  if (roundTrip.date !== dateStr || roundTrip.time !== timeStr) {
    throw new RangeError('This local time does not exist in the campus time zone.');
  }
  return iso;
}

export function getCalendarCells(yearMonth: string): Array<{
  date: string | null;
  dayNumber: number | null;
}> {
  const [y, m] = yearMonth.split('-').map(Number);
  const firstDay = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  // Monday-first grid: Mon=0 ... Sun=6
  const startOffset = (firstDay.getUTCDay() + 6) % 7;

  const cells: Array<{ date: string | null; dayNumber: number | null }> = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ date: null, dayNumber: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0');
    cells.push({
      date: `${yearMonth}-${dd}`,
      dayNumber: day,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ date: null, dayNumber: null });
  }
  return cells;
}

export function calculateRemainingPacingDays(
  viewedMonth: string,
  todayDate: string,
  pacingMode: PacingMode
): { remainingDays: number; isCurrentMonth: boolean; isPastMonth: boolean } {
  const currentMonth = todayDate.slice(0, 7);
  const [vy, vm] = viewedMonth.split('-').map(Number);
  const daysInViewedMonth = new Date(Date.UTC(vy, vm, 0)).getUTCDate();

  if (viewedMonth < currentMonth) {
    return { remainingDays: 0, isCurrentMonth: false, isPastMonth: true };
  }

  const startDay =
    viewedMonth === currentMonth ? Number(todayDate.slice(8, 10)) : 1;

  let count = 0;
  for (let day = startDay; day <= daysInViewedMonth; day++) {
    const dow = new Date(Date.UTC(vy, vm - 1, day)).getUTCDay(); // 0=Sun, 6=Sat
    if (pacingMode === 'all_days' || (dow >= 1 && dow <= 5)) {
      count++;
    }
  }

  return {
    remainingDays: Math.max(1, count),
    isCurrentMonth: viewedMonth === currentMonth,
    isPastMonth: false,
  };
}
