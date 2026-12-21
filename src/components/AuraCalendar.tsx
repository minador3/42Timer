'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DaySummary } from '@/types';
import {
  formatHoursDecimal,
  formatMonthLabel,
  getCalendarCells,
} from '@/lib/utils/time';

interface AuraCalendarProps {
  month: string;
  todayDate: string;
  days: Record<string, DaySummary>;
  trackedSeconds: number;
  onChangeMonth: (delta: number) => void;
  onSelectDay: (date: string) => void;
}

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function getDayAuraStyle(hours: number) {
  if (hours <= 0.01) {
    return {
      background: 'rgba(24, 24, 27, 0.03)',
      glow: 'none',
    };
  }
  const intensity = Math.min(1, hours / 24);
  const alpha = (0.18 + intensity * 0.62).toFixed(2);

  // Scale hue smoothly across duration: periwinkle/cerulean -> emerald -> amber/tangerine for deep stays
  if (hours >= 16) {
    return {
      background: `radial-gradient(circle at 50% 45%, rgba(255, 107, 44, ${alpha}) 0%, rgba(255, 204, 51, 0.42) 55%, rgba(52, 211, 153, 0.14) 100%)`,
      glow: '0 4px 14px rgba(255, 107, 44, 0.22)',
    };
  }
  if (hours >= 8) {
    return {
      background: `radial-gradient(circle at 50% 45%, rgba(52, 211, 153, ${alpha}) 0%, rgba(255, 204, 51, 0.28) 65%, rgba(52, 211, 153, 0.08) 100%)`,
      glow: '0 4px 12px rgba(52, 211, 153, 0.18)',
    };
  }
  if (hours >= 4) {
    return {
      background: `radial-gradient(circle at 50% 45%, rgba(58, 155, 220, ${alpha}) 0%, rgba(52, 211, 153, 0.22) 65%, rgba(58, 155, 220, 0.05) 100%)`,
      glow: 'none',
    };
  }
  return {
    background: `radial-gradient(circle at 50% 45%, rgba(142, 150, 240, ${alpha}) 0%, rgba(142, 150, 240, 0.06) 75%)`,
    glow: 'none',
  };
}

export function AuraCalendar({
  month,
  todayDate,
  days,
  trackedSeconds,
  onChangeMonth,
  onSelectDay,
}: AuraCalendarProps) {
  const cells = getCalendarCells(month);

  return (
    <section className="glass-card p-5 sm:p-6 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-2">
      {/* Month Switcher */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-medium tracking-tight text-[#18181B]">
            {formatMonthLabel(month)}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="micro-label rounded-full border border-[#18181B]/10 bg-white/60 px-2.5 py-1 text-[10px] text-[#6E6A63]">
            {formatHoursDecimal(trackedSeconds, 1)}H
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeMonth(-1)}
              aria-label="Previous month"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/60 text-[#18181B] transition hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeMonth(1)}
              aria-label="Next month"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/60 text-[#18181B] transition hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Weekday Headers */}
      <div className="mb-2 grid grid-cols-7 gap-1.5 text-center">
        {WEEKDAYS.map((day) => (
          <span key={day} className="micro-label text-[9px] text-[#6E6A63]">
            {day}
          </span>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((cell, idx) => {
          if (!cell.date || cell.dayNumber === null) {
            return <div key={`empty-${idx}`} className="aspect-square lg:aspect-auto lg:h-[clamp(42px,8dvh,72px)]" />;
          }

          const summary = days[cell.date];
          const seconds = summary?.total_seconds ?? 0;
          const hours = seconds / 3600;
          const isToday = cell.date === todayDate;
          const isOvernight = Boolean(summary?.has_overnight_stay);
          const auraStyle = getDayAuraStyle(hours);

          return (
            <button
              key={cell.date}
              type="button"
              onClick={() => onSelectDay(cell.date!)}
              className={`group relative flex aspect-square flex-col items-center justify-center rounded-2xl border transition hover:scale-[1.03] active:scale-[0.97] lg:aspect-auto lg:h-[clamp(42px,8dvh,72px)] ${
                isToday
                  ? 'border-[#18181B]/45 ring-1 ring-[#18181B]/20'
                  : 'border-white/60'
              }`}
              style={{
                background: auraStyle.background,
                boxShadow: auraStyle.glow,
              }}
              aria-label={`${cell.date}: ${hours.toFixed(1)} hours`}
            >
              {isOvernight && (
                <span
                  title="16h+ overnight campus stay"
                  className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#FF6B2C] ring-2 ring-white/80"
                />
              )}
              <span
                className={`tabular-nums text-[12px] leading-none ${
                  isToday
                    ? 'font-semibold text-[#18181B]'
                    : seconds > 0
                      ? 'font-medium text-[#18181B]'
                      : 'text-[#6E6A63]'
                }`}
              >
                {cell.dayNumber}
              </span>
              <span className="tabular-nums mt-1 text-[9px] leading-none text-[#18181B]/70">
                {seconds > 0 ? `${hours.toFixed(1)}h` : '·'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="mt-4 flex items-center justify-between border-t border-[#18181B]/8 pt-3 text-[10px] text-[#6E6A63]">
        <span>
          <span className="lg:hidden">Tap any day to inspect or edit</span>
          <span className="hidden lg:inline">Click any day to inspect or edit</span>
        </span>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#8E96F0]" />
            <span>&lt;4h</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#34D399]" />
            <span>8h+</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#FF6B2C]" />
            <span>16h+</span>
          </span>
        </div>
      </div>
    </section>
  );
}
