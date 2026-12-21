'use client';

import { Coffee, LogIn, LogOut, Play, Sparkles } from 'lucide-react';
import type { CurrentCampusState, SessionRow } from '@/types';
import {
  formatClockTime,
  formatDurationHMS,
  formatHoursMinutes,
} from '@/lib/utils/time';

interface HeroAuraCardProps {
  currentState: CurrentCampusState;
  activeSession: SessionRow | null;
  breakSession: SessionRow | null;
  nowMs: number;
  todaySeconds: number;
  quotaReached: boolean;
  campusName: string;
  timezone: string;
  busyAction: string | null;
  onClockIn: () => void;
  onBreak: () => void;
  onClockOut: () => void;
}

export function HeroAuraCard({
  currentState,
  activeSession,
  breakSession,
  nowMs,
  todaySeconds,
  quotaReached,
  campusName,
  timezone,
  busyAction,
  onClockIn,
  onBreak,
  onClockOut,
}: HeroAuraCardProps) {
  let elapsedSeconds = 0;
  let currentSecMod = 0;
  let subline = `${campusName.toUpperCase()} · READY`;

  if (currentState === 'clocked_in' && activeSession) {
    elapsedSeconds = Math.max(
      0,
      Math.floor((nowMs - new Date(activeSession.clock_in_at).getTime()) / 1000)
    );
    currentSecMod = elapsedSeconds % 60;
    subline = `IN AT ${formatClockTime(activeSession.clock_in_at, timezone)} · TODAY ${formatHoursMinutes(todaySeconds).toUpperCase()}`;
  } else if (currentState === 'on_break' && breakSession?.clock_out_at) {
    elapsedSeconds = Math.max(
      0,
      Math.floor((nowMs - new Date(breakSession.clock_out_at).getTime()) / 1000)
    );
    currentSecMod = elapsedSeconds % 60;
    subline = `STEPPED OUT AT ${formatClockTime(breakSession.clock_out_at, timezone)} · TODAY ${formatHoursMinutes(todaySeconds).toUpperCase()}`;
  } else {
    subline =
      todaySeconds > 0
        ? `TODAY LOGGED · ${formatHoursMinutes(todaySeconds).toUpperCase()}`
        : `${campusName.toUpperCase()} · OFF CAMPUS`;
  }

  // Dynamic Diffused Aura Orbs palette based on live state + quota celebration
  const orbColors = quotaReached
    ? {
        orbA: 'radial-gradient(circle, rgba(52,211,153,0.75) 0%, rgba(58,155,220,0.35) 50%, rgba(52,211,153,0) 75%)',
        orbB: 'radial-gradient(circle, rgba(255,204,51,0.78) 0%, rgba(255,107,44,0.38) 50%, rgba(255,204,51,0) 75%)',
        orbC: 'radial-gradient(circle, rgba(58,155,220,0.6) 0%, rgba(142,150,240,0) 72%)',
      }
    : currentState === 'clocked_in'
      ? {
          orbA: 'radial-gradient(circle, rgba(52,211,153,0.8) 0%, rgba(52,211,153,0) 72%)',
          orbB: 'radial-gradient(circle, rgba(255,204,51,0.72) 0%, rgba(255,204,51,0) 72%)',
          orbC: 'radial-gradient(circle, rgba(52,211,153,0.45) 0%, rgba(255,204,51,0) 72%)',
        }
      : currentState === 'on_break'
        ? {
            orbA: 'radial-gradient(circle, rgba(255,107,44,0.76) 0%, rgba(255,107,44,0) 72%)',
            orbB: 'radial-gradient(circle, rgba(255,204,51,0.75) 0%, rgba(255,204,51,0) 72%)',
            orbC: 'radial-gradient(circle, rgba(255,107,44,0.4) 0%, rgba(255,204,51,0) 72%)',
          }
        : {
            orbA: 'radial-gradient(circle, rgba(142,150,240,0.78) 0%, rgba(142,150,240,0) 72%)',
            orbB: 'radial-gradient(circle, rgba(255,204,51,0.68) 0%, rgba(255,204,51,0) 72%)',
            orbC: 'radial-gradient(circle, rgba(142,150,240,0.38) 0%, rgba(255,204,51,0) 72%)',
          };

  const statusPill =
    currentState === 'clocked_in'
      ? {
          label: 'ON CAMPUS · ACTIVE',
          dotClass: 'bg-[#34D399] shadow-[0_0_10px_#34D399]',
          ringColor: '#34D399',
        }
      : currentState === 'on_break'
        ? {
            label: 'STEPPED OUT · BREAK',
            dotClass: 'bg-[#FF6B2C] shadow-[0_0_10px_#FF6B2C]',
            ringColor: '#FF6B2C',
          }
        : {
            label: 'OFF CAMPUS',
            dotClass: 'bg-[#8E96F0]',
            ringColor: '#8E96F0',
          };

  const totalDots = 60;

  return (
    <section className="relative mb-5 lg:sticky lg:top-8 lg:col-span-5 lg:col-start-1 lg:row-start-2">
      {/* Dynamic Diffused Aura Orbs behind Hero Card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 overflow-visible"
      >
        <div
          className="aura-orb-a absolute left-2 top-0 h-56 w-56 rounded-full opacity-70 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbA }}
        />
        <div
          className="aura-orb-b absolute bottom-0 right-2 h-56 w-56 rounded-full opacity-70 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbB }}
        />
        <div
          className="aura-orb-c absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbC }}
        />
      </div>

      <div className="glass-card relative z-10 px-6 pb-6 pt-5 lg:px-7 lg:pb-7">
        {/* Top Status Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/55 px-3 py-1">
            <span className={`h-2 w-2 rounded-full ${statusPill.dotClass}`} />
            <span className="micro-label text-[10px] font-bold text-[#18181B]">
              {statusPill.label}
            </span>
          </div>

          {quotaReached && (
            <div className="inline-flex items-center gap-1 rounded-full border border-[#34D399]/35 bg-[#34D399]/15 px-2.5 py-1">
              <Sparkles className="h-3 w-3 text-[#18181B]" />
              <span className="micro-label text-[9px] font-bold text-[#18181B]">
                100H QUOTA MET
              </span>
            </div>
          )}
        </div>

        {/* Radial Dot-Matrix Dial + Timer */}
        <div className="relative mx-auto my-4 flex h-[228px] w-[228px] items-center justify-center lg:h-[272px] lg:w-[272px]">
          <svg
            viewBox="0 0 240 240"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {Array.from({ length: totalDots }).map((_, idx) => {
              const angle = (idx / totalDots) * Math.PI * 2 - Math.PI / 2;
              const radius = 104;
              const cx = 120 + Math.cos(angle) * radius;
              const cy = 120 + Math.sin(angle) * radius;

              const isHighlighted =
                currentState === 'off_campus'
                  ? idx % 5 === 0
                  : idx <= currentSecMod;
              const isHead =
                currentState !== 'off_campus' && idx === currentSecMod;

              let fill = '#6E6A63';
              let opacity = 0.2;
              let r = 1.6;

              if (quotaReached && currentState !== 'off_campus') {
                const palette = ['#34D399', '#FFCC33', '#3A9BDC', '#FF6B2C'];
                fill = palette[idx % palette.length];
                opacity = isHighlighted ? 0.9 : 0.26;
                r = isHead ? 3.2 : isHighlighted ? 2.1 : 1.5;
              } else if (isHighlighted) {
                fill = statusPill.ringColor;
                opacity = currentState === 'off_campus' ? 0.55 : 0.92;
                r = isHead ? 3.2 : 2.1;
              }

              return (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={fill}
                  fillOpacity={opacity}
                />
              );
            })}
          </svg>

          <div className="relative flex flex-col items-center text-center">
            <span className="micro-label mb-1 text-[10px] text-[#6E6A63]">
              {currentState === 'on_break'
                ? 'BREAK ELAPSED'
                : currentState === 'clocked_in'
                  ? 'LIVE SESSION'
                  : 'READY TO LOG'}
            </span>
            <div className="tabular-nums text-[40px] font-light leading-none tracking-tight text-[#18181B]">
              {formatDurationHMS(elapsedSeconds)}
            </div>
            <span className="micro-label mt-2.5 max-w-[165px] text-[9px] leading-relaxed text-[#6E6A63] lg:max-w-none lg:whitespace-nowrap">
              {subline}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        {currentState === 'off_campus' && (
          <button
            type="button"
            onClick={onClockIn}
            disabled={busyAction !== null}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#18181B] px-5 py-3.5 text-sm font-medium text-[#F5F0E6] shadow-sm transition hover:bg-[#27272A] active:scale-[0.99] disabled:opacity-60 lg:mx-auto lg:max-w-[320px]"
          >
            <LogIn className="h-4 w-4 text-[#34D399]" />
            <span>{busyAction === 'clock_in' ? 'Clocking In...' : 'Clock In'}</span>
          </button>
        )}

        {currentState === 'clocked_in' && (
          <div className="grid grid-cols-2 gap-2.5 lg:mx-auto lg:max-w-[320px]">
            <button
              type="button"
              onClick={onBreak}
              disabled={busyAction !== null}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#18181B]/12 bg-white/70 px-4 py-3.5 text-sm font-medium text-[#18181B] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
            >
              <Coffee className="h-4 w-4 text-[#FF6B2C]" />
              <span>{busyAction === 'break' ? 'Pausing...' : 'Step Out'}</span>
            </button>
            <button
              type="button"
              onClick={onClockOut}
              disabled={busyAction !== null}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[#18181B] px-4 py-3.5 text-sm font-medium text-[#F5F0E6] shadow-sm transition hover:bg-[#27272A] active:scale-[0.99] disabled:opacity-60"
            >
              <LogOut className="h-4 w-4 text-[#FFCC33]" />
              <span>{busyAction === 'clock_out' ? 'Closing...' : 'Clock Out'}</span>
            </button>
          </div>
        )}

        {currentState === 'on_break' && (
          <div className="grid grid-cols-2 gap-2.5 lg:mx-auto lg:max-w-[320px]">
            <button
              type="button"
              onClick={onClockIn}
              disabled={busyAction !== null}
              className="flex items-center justify-center gap-2 rounded-2xl bg-[#18181B] px-4 py-3.5 text-sm font-medium text-[#F5F0E6] shadow-sm transition hover:bg-[#27272A] active:scale-[0.99] disabled:opacity-60"
            >
              <Play className="h-4 w-4 text-[#34D399]" />
              <span>{busyAction === 'clock_in' ? 'Resuming...' : 'Resume'}</span>
            </button>
            <button
              type="button"
              onClick={onClockOut}
              disabled={busyAction !== null}
              className="flex items-center justify-center gap-2 rounded-2xl border border-[#18181B]/12 bg-white/70 px-4 py-3.5 text-sm font-medium text-[#18181B] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
            >
              <LogOut className="h-4 w-4 text-[#6E6A63]" />
              <span>{busyAction === 'clock_out' ? 'Closing...' : 'Clock Out'}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
