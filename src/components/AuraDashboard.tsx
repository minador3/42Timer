'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardData, PacingMode } from '@/types';
import { playAuraChime } from '@/lib/utils/audio';
import { shiftYearMonth } from '@/lib/utils/time';
import { AuraCalendar } from './AuraCalendar';
import { DayDetailSheet } from './DayDetailSheet';
import { HeroAuraCard } from './HeroAuraCard';
import { LocationWarning } from './LocationWarning';
import { QuotaCard } from './QuotaCard';
import { SettingsDrawer } from './SettingsDrawer';
import { TopHeader } from './TopHeader';
import { UndoToast } from './UndoToast';

interface AuraDashboardProps {
  initialData: DashboardData;
}

export function AuraDashboard({ initialData }: AuraDashboardProps) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [viewedMonth, setViewedMonth] = useState<string>(initialData.month);
  const [nowMs, setNowMs] = useState<number>(() =>
    new Date(initialData.serverNow).getTime()
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showUndoToast, setShowUndoToast] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);

  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quotaCelebratedRef = useRef<boolean>(false);

  // Sync live clock tick every 1 second
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const refreshDashboard = useCallback(
    async (targetMonth = viewedMonth) => {
      const res = await fetch(
        `/api/dashboard?month=${encodeURIComponent(targetMonth)}`,
        { cache: 'no-store' }
      );
      if (res.status === 401) {
        window.location.href = '/';
        return;
      }
      if (!res.ok) return;
      const next = (await res.json()) as DashboardData;
      setData(next);
      setNowMs(Date.now());
    },
    [viewedMonth]
  );

  // Compute live additional elapsed seconds since last server snapshot when active
  const activeDeltaSinceFetch =
    data.currentState === 'clocked_in' && data.activeSession
      ? Math.max(
          0,
          Math.floor(
            (nowMs - new Date(data.serverNow).getTime()) / 1000
          )
        )
      : 0;

  const isViewingCurrentMonth =
    viewedMonth === data.todayDate.slice(0, 7);

  const liveEffectiveMonthSeconds =
    data.effectiveTotalSeconds +
    (isViewingCurrentMonth ? activeDeltaSinceFetch : 0);
  const liveTodaySeconds = data.todaySeconds + activeDeltaSinceFetch;

  const targetHours = data.settings.use_safe_buffer
    ? data.settings.safe_buffer_hours
    : data.settings.monthly_target_hours;
  const quotaReached = liveEffectiveMonthSeconds >= targetHours * 3600;

  // Trigger celebratory chime once when crossing 100h quota
  useEffect(() => {
    if (quotaReached && !quotaCelebratedRef.current) {
      quotaCelebratedRef.current = true;
    } else if (!quotaReached) {
      quotaCelebratedRef.current = false;
    }
  }, [quotaReached]);

  function triggerUndoWindow() {
    setShowUndoToast(true);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setShowUndoToast(false);
    }, 6000);
  }

  async function handleClockIn() {
    setBusyAction('clock_in');
    try {
      const res = await fetch('/api/sessions/clock-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'manual' }),
      });
      if (res.ok) {
        setShowUndoToast(false);
        playAuraChime('clock_in', data.settings.sound_enabled);
        await refreshDashboard();
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBreak() {
    setBusyAction('break');
    try {
      const res = await fetch('/api/sessions/break', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'break' }),
      });
      if (res.ok) {
        playAuraChime('break', data.settings.sound_enabled);
        await refreshDashboard();
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleClockOut() {
    setBusyAction('clock_out');
    try {
      const res = await fetch('/api/sessions/clock-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'manual' }),
      });
      if (res.ok) {
        playAuraChime('clock_out', data.settings.sound_enabled);
        await refreshDashboard();
        triggerUndoWindow();
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUndoClockOut() {
    setUndoBusy(true);
    try {
      const res = await fetch('/api/sessions/undo', { method: 'POST' });
      if (res.ok) {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setShowUndoToast(false);
        playAuraChime('clock_in', data.settings.sound_enabled);
        await refreshDashboard();
      }
    } finally {
      setUndoBusy(false);
    }
  }

  async function handleTogglePacingMode(mode: PacingMode) {
    if (data.settings.pacing_mode === mode) return;
    setData((prev) => ({
      ...prev,
      settings: { ...prev.settings, pacing_mode: mode },
    }));
    await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pacing_mode: mode }),
    });
  }

  async function handleChangeMonth(delta: number) {
    const nextMonth = shiftYearMonth(viewedMonth, delta);
    setViewedMonth(nextMonth);
    await refreshDashboard(nextMonth);
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  }

  return (
    <div className="relative">
      <TopHeader
        user={data.user}
        campus={data.campus}
        onOpenSettings={() => setShowSettings(true)}
        onLogout={handleLogout}
      />

      <LocationWarning />

      <HeroAuraCard
        currentState={data.currentState}
        activeSession={data.activeSession}
        breakSession={data.breakSession}
        nowMs={nowMs}
        todaySeconds={liveTodaySeconds}
        quotaReached={quotaReached}
        campusName={data.campus.name}
        timezone={data.campus.timezone}
        busyAction={busyAction}
        onClockIn={handleClockIn}
        onBreak={handleBreak}
        onClockOut={handleClockOut}
      />

      <QuotaCard
        effectiveTotalSeconds={liveEffectiveMonthSeconds}
        deltaSeconds={data.deltaSeconds}
        adjustment={data.adjustment}
        settings={data.settings}
        viewedMonth={viewedMonth}
        todayDate={data.todayDate}
        onTogglePacingMode={handleTogglePacingMode}
      />

      <AuraCalendar
        month={viewedMonth}
        todayDate={data.todayDate}
        days={data.days}
        trackedSeconds={
          data.trackedSeconds + (isViewingCurrentMonth ? activeDeltaSinceFetch : 0)
        }
        onChangeMonth={handleChangeMonth}
        onSelectDay={(date) => setSelectedDay(date)}
      />

      {selectedDay && (
        <DayDetailSheet
          date={selectedDay}
          summary={data.days[selectedDay] ?? null}
          timezone={data.campus.timezone}
          onClose={() => setSelectedDay(null)}
          onMutate={() => refreshDashboard(viewedMonth)}
        />
      )}

      {showSettings && (
        <SettingsDrawer
          settings={data.settings}
          onClose={() => setShowSettings(false)}
          onSaved={() => refreshDashboard(viewedMonth)}
        />
      )}

      <UndoToast
        visible={showUndoToast}
        busy={undoBusy}
        onUndo={handleUndoClockOut}
        onDismiss={() => setShowUndoToast(false)}
      />
    </div>
  );
}
