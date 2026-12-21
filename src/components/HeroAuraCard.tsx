'use client';

import { Coffee, Play, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createTimerHold, TIMER_HOLD_MS } from '@/lib/ui/timerHold';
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
  onClockIn: () => Promise<void>;
  onBreak: () => void;
  onClockOut: () => Promise<void>;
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
  const [holding, setHolding] = useState(false);
  const [hold] = useState(() => createTimerHold(setHolding));
  const clockOut = currentState !== 'off_campus';
  const action = clockOut ? onClockOut : onClockIn;
  const instruction = clockOut ? 'Hold to clock out' : 'Hold to clock in';

  useEffect(() => {
    const cancel = () => hold.cancel();
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      cancel();
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [hold]);

  useEffect(() => {
    hold.cancel();
  }, [hold, busyAction, currentState]);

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
    <section className="relative mb-5 lg:mb-0 lg:col-span-5 lg:col-start-1 lg:row-start-2">
      {/* Dynamic Diffused Aura Orbs behind Hero Card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -inset-y-6 overflow-visible lg:-inset-x-6"
      >
        <div
          className="aura-orb-a absolute left-4 top-0 h-56 w-56 rounded-full opacity-70 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbA }}
        />
        <div
          className="aura-orb-b absolute bottom-0 right-4 h-56 w-56 rounded-full opacity-70 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbB }}
        />
        <div
          className="aura-orb-c absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55 blur-[48px] transition-all duration-1000"
          style={{ background: orbColors.orbC }}
        />
      </div>

      <div className="glass-card relative z-10 px-6 pb-6 pt-5 lg:px-7 lg:py-[clamp(14px,2.3dvh,24px)]">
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
        <button
          type="button"
          aria-label={instruction}
          aria-disabled={busyAction !== null}
          aria-busy={busyAction === 'clock_in' || busyAction === 'clock_out'}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch' && !event.isPrimary) hold.cancel();
            if (event.isPrimary) event.currentTarget.dataset.pointerFocus = '';
            if (busyAction || event.button !== 0 || !event.isPrimary) return;
            // WebKit can blur a focused button as the default mouse action.
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
            if (hold.start(`pointer:${event.pointerId}`, action)) {
              event.currentTarget.setPointerCapture(event.pointerId);
            }
          }}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width - 0.5;
            const y = (event.clientY - rect.top) / rect.height - 0.5;
            if (Math.hypot(x, y) > 0.5) hold.cancel(`pointer:${event.pointerId}`);
          }}
          onPointerUp={(event) => hold.cancel(`pointer:${event.pointerId}`)}
          onPointerLeave={(event) => hold.cancel(`pointer:${event.pointerId}`)}
          onPointerCancel={(event) => hold.cancel(`pointer:${event.pointerId}`)}
          onLostPointerCapture={(event) => hold.cancel(`pointer:${event.pointerId}`)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') hold.cancel();
            if (event.key !== ' ' && event.key !== 'Enter') return;
            delete event.currentTarget.dataset.pointerFocus;
            event.preventDefault();
            if (!event.repeat && !busyAction) hold.start(`key:${event.key}`, action);
          }}
          onKeyUp={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            hold.cancel(`key:${event.key}`);
          }}
          onBlur={(event) => {
            delete event.currentTarget.dataset.pointerFocus;
            hold.cancel();
          }}
          onContextMenu={(event) => event.preventDefault()}
          className="timer-dial relative mx-auto my-3 flex aspect-square w-[228px] max-w-full touch-none select-none items-center justify-center rounded-full aria-disabled:cursor-wait lg:w-[clamp(180px,29dvh,272px)]"
        >
          <svg
            viewBox="0 0 240 240"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {Array.from({ length: totalDots }).map((_, idx) => {
              const angle = (idx / totalDots) * Math.PI * 2 - Math.PI / 2;
              const radius = 104;
              const cx = (120 + Math.cos(angle) * radius).toFixed(3);
              const cy = (120 + Math.sin(angle) * radius).toFixed(3);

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
            <circle
              className="timer-hold-ring"
              data-holding={holding}
              cx="120"
              cy="120"
              r="115"
              pathLength="1"
              fill="none"
              stroke={clockOut ? '#FFCC33' : '#34D399'}
              strokeWidth="4"
              strokeDasharray="1"
              transform="rotate(-90 120 120)"
              style={{
                strokeDashoffset: holding ? 0 : 1,
                transitionDuration: holding ? `${TIMER_HOLD_MS}ms` : undefined,
              }}
            />
          </svg>

          <span className="pointer-events-none relative flex max-w-[72%] flex-col items-center text-center">
            <span className="micro-label mb-1 text-[10px] text-[#6E6A63]">
              {currentState === 'on_break'
                ? 'BREAK ELAPSED'
                : currentState === 'clocked_in'
                  ? 'LIVE SESSION'
                  : 'READY TO LOG'}
            </span>
            <span className="tabular-nums text-[36px] font-light leading-none tracking-tight text-[#18181B] lg:text-[clamp(28px,5.4dvh,40px)]">
              {formatDurationHMS(elapsedSeconds)}
            </span>
            <span className="micro-label mt-2 text-[9px] leading-relaxed text-[#6E6A63]">
              {subline}
            </span>
            <span role="status" className="micro-label mt-2 text-[9px] font-bold text-[#18181B]">
              {busyAction === 'clock_in'
                ? currentState === 'on_break' ? 'Resuming…' : 'Clocking in…'
                : busyAction === 'clock_out' ? 'Clocking out…' : busyAction === 'sync' ? 'Sync required' : instruction}
            </span>
          </span>
        </button>

        {currentState === 'clocked_in' && (
          <button
            type="button"
            onClick={onBreak}
            disabled={busyAction !== null}
            className="mx-auto flex w-full max-w-[155px] items-center justify-center gap-2 rounded-2xl border border-[#18181B]/12 bg-white/70 px-4 py-3.5 text-sm font-medium text-[#18181B] transition hover:bg-white/90 active:scale-[0.99] disabled:opacity-60"
          >
            <Coffee className="h-4 w-4 text-[#FF6B2C]" />
            <span>{busyAction === 'break' ? 'Pausing...' : 'Step Out'}</span>
          </button>
        )}

        {currentState === 'on_break' && (
          <button
            type="button"
            onClick={onClockIn}
            disabled={busyAction !== null}
            className="mx-auto flex w-full max-w-[155px] items-center justify-center gap-2 rounded-2xl bg-[#18181B] px-4 py-3.5 text-sm font-medium text-[#F5F0E6] shadow-sm transition hover:bg-[#27272A] active:scale-[0.99] disabled:opacity-60"
          >
            <Play className="h-4 w-4 text-[#34D399]" />
            <span>{busyAction === 'clock_in' ? 'Resuming...' : 'Resume'}</span>
          </button>
        )}
      </div>
    </section>
  );
}
