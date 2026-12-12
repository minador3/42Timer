'use client';

import { RefreshCw } from 'lucide-react';
import type { MonthlyAdjustment, PacingMode, UserSettings } from '@/types';
import {
  calculateRemainingPacingDays,
  formatHoursDecimal,
} from '@/lib/utils/time';

interface QuotaCardProps {
  effectiveTotalSeconds: number;
  deltaSeconds: number;
  adjustment: MonthlyAdjustment | null;
  settings: UserSettings;
  viewedMonth: string;
  todayDate: string;
  onTogglePacingMode: (mode: PacingMode) => void;
  onOpenReceptionSync: () => void;
}

// 5-stop warm aura gradient across the 50 tick bars:
// #8E96F0 -> #3A9BDC -> #34D399 -> #FFCC33 -> #FF6B2C
const TICK_STOPS: Array<[number, number, number]> = [
  [142, 150, 240], // #8E96F0
  [58, 155, 220],  // #3A9BDC
  [52, 211, 153],  // #34D399
  [255, 204, 51],  // #FFCC33
  [255, 107, 44],  // #FF6B2C
];

function getTickColor(index: number, total = 50): string {
  const t = index / (total - 1);
  const scaled = t * (TICK_STOPS.length - 1);
  const low = Math.floor(scaled);
  const high = Math.min(TICK_STOPS.length - 1, low + 1);
  const frac = scaled - low;
  const r = Math.round(TICK_STOPS[low][0] + (TICK_STOPS[high][0] - TICK_STOPS[low][0]) * frac);
  const g = Math.round(TICK_STOPS[low][1] + (TICK_STOPS[high][1] - TICK_STOPS[low][1]) * frac);
  const b = Math.round(TICK_STOPS[low][2] + (TICK_STOPS[high][2] - TICK_STOPS[low][2]) * frac);
  return `rgb(${r}, ${g}, ${b})`;
}

export function QuotaCard({
  effectiveTotalSeconds,
  deltaSeconds,
  adjustment,
  settings,
  viewedMonth,
  todayDate,
  onTogglePacingMode,
  onOpenReceptionSync,
}: QuotaCardProps) {
  const targetHours = settings.use_safe_buffer
    ? settings.safe_buffer_hours
    : settings.monthly_target_hours;
  const targetSeconds = Math.max(1, targetHours * 3600);
  const loggedHours = effectiveTotalSeconds / 3600;
  const progressRatio = Math.min(1, effectiveTotalSeconds / targetSeconds);
  const filledBars = Math.round(progressRatio * 50);

  const remainingSeconds = Math.max(0, targetSeconds - effectiveTotalSeconds);
  const surplusSeconds = Math.max(0, effectiveTotalSeconds - targetSeconds);

  const { remainingDays, isPastMonth } = calculateRemainingPacingDays(
    viewedMonth,
    todayDate,
    settings.pacing_mode
  );

  const dailyPaceHours =
    remainingSeconds <= 0
      ? 0
      : isPastMonth
        ? remainingSeconds / 3600
        : remainingSeconds / 3600 / remainingDays;

  const deltaHours = deltaSeconds / 3600;
  const deltaLabel =
    deltaSeconds === 0
      ? null
      : `${deltaHours > 0 ? '+' : ''}${deltaHours.toFixed(1)}h reception sync`;

  return (
    <section className="glass-card mb-5 p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
            MONTHLY VISA QUOTA
            {settings.use_safe_buffer ? ' · SAFE BUFFER' : ''}
          </p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="tabular-nums text-[32px] font-medium leading-none tracking-tight text-[#18181B]">
              {formatHoursDecimal(effectiveTotalSeconds, 1)}h
            </span>
            <span className="tabular-nums text-sm text-[#6E6A63]">
              / {targetHours.toFixed(1)}h
            </span>
          </div>
          {deltaLabel && (
            <p className="mt-1 text-[11px] text-[#6E6A63]">
              Includes {deltaLabel}
              {adjustment?.note ? ` (${adjustment.note})` : ''}
            </p>
          )}
        </div>

        <div className="text-right">
          <span className="micro-label text-[10px] text-[#6E6A63]">
            {remainingSeconds > 0 ? 'REMAINING' : 'SURPLUS'}
          </span>
          <div className="tabular-nums mt-1 text-lg font-medium text-[#18181B]">
            {remainingSeconds > 0
              ? `${formatHoursDecimal(remainingSeconds, 1)}h`
              : `+${formatHoursDecimal(surplusSeconds, 1)}h`}
          </div>
          <span className="tabular-nums text-[11px] text-[#6E6A63]">
            {Math.round(progressRatio * 100)}%
          </span>
        </div>
      </div>

      {/* 50-Bar Vertical Tick Progress Meter */}
      <div
        className="my-5 flex h-7 items-center justify-between gap-[2.5px]"
        role="progressbar"
        aria-valuenow={Math.round(loggedHours * 10) / 10}
        aria-valuemin={0}
        aria-valuemax={targetHours}
        aria-label="Monthly quota progress"
      >
        {Array.from({ length: 50 }).map((_, idx) => {
          const filled = idx < filledBars;
          return (
            <span
              key={idx}
              className="h-full flex-1 rounded-full transition-all duration-300"
              style={{
                backgroundColor: filled
                  ? getTickColor(idx, 50)
                  : 'rgba(24, 24, 27, 0.09)',
                transform: filled ? 'scaleY(1)' : 'scaleY(0.72)',
              }}
            />
          );
        })}
      </div>

      {/* Pacing & Sync Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex items-center gap-2">
          <div>
            <span className="micro-label block text-[9px] text-[#6E6A63]">
              PACE NEEDED
            </span>
            <span className="tabular-nums text-xs font-medium text-[#18181B]">
              {remainingSeconds <= 0
                ? '0.0h / day · Quota met'
                : isPastMonth
                  ? 'Month closed'
                  : `${dailyPaceHours.toFixed(1)}h / day · ${remainingDays}d left`}
            </span>
          </div>
        </div>

        <div className="flex items-center rounded-full border border-[#18181B]/10 bg-white/55 p-0.5">
          <button
            type="button"
            onClick={() => onTogglePacingMode('weekdays_only')}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              settings.pacing_mode === 'weekdays_only'
                ? 'bg-[#18181B] text-[#F5F0E6]'
                : 'text-[#6E6A63] hover:text-[#18181B]'
            }`}
          >
            Mon–Fri
          </button>
          <button
            type="button"
            onClick={() => onTogglePacingMode('all_days')}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
              settings.pacing_mode === 'all_days'
                ? 'bg-[#18181B] text-[#F5F0E6]'
                : 'text-[#6E6A63] hover:text-[#18181B]'
            }`}
          >
            All 7d
          </button>
        </div>
      </div>

      <div className="mt-4 border-t border-[#18181B]/8 pt-3.5">
        <button
          type="button"
          onClick={onOpenReceptionSync}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#18181B]/10 bg-white/55 px-4 py-2.5 text-xs font-medium text-[#18181B] transition hover:bg-white/85"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#6E6A63]" />
          <span>Sync Reception Total</span>
        </button>
      </div>
    </section>
  );
}
