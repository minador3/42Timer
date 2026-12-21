'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { DashboardData, PacingMode } from '@/types';
import { playAuraChime } from '@/lib/utils/audio';
import { shiftYearMonth } from '@/lib/utils/time';
import { AuraCalendar } from './AuraCalendar';
import { DayDetailSheet } from './DayDetailSheet';
import { HeroAuraCard } from './HeroAuraCard';
import { QuotaCard } from './QuotaCard';
import { SettingsDrawer } from './SettingsDrawer';
import { TopHeader } from './TopHeader';
import { UndoToast } from './UndoToast';

interface AuraDashboardProps {
  initialData: DashboardData;
}

export function AuraDashboard({ initialData }: AuraDashboardProps) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [nowMs, setNowMs] = useState<number>(() =>
    new Date(initialData.serverNow).getTime()
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const actionPending = useRef(false);
  const dashboardRequest = useRef(0);
  const viewedMonthRef = useRef(initialData.month);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [undoToken, setUndoToken] = useState<string | null>(null);
  const [needsSync, setNeedsSync] = useState(false);
  const [syncNeedsAttention, setSyncNeedsAttention] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const syncNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quotaCelebratedRef = useRef<boolean>(false);
  const serverOffsetRef = useRef<number>(
    new Date(initialData.serverNow).getTime() - Date.now()
  );

  // Tick every 1 second on the server-aligned clock (immune to client clock skew)
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now() + serverOffsetRef.current);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const refreshDashboard = useCallback(
    async (targetMonth = viewedMonthRef.current) => {
      if (targetMonth !== viewedMonthRef.current) return false;
      const requestId = dashboardRequest.current + 1;
      dashboardRequest.current = requestId;
      const res = await fetch(
        `/api/dashboard?month=${encodeURIComponent(targetMonth)}`,
        { cache: 'no-store', signal: AbortSignal.timeout(10_000) }
      );
      if (requestId !== dashboardRequest.current) return false;
      if (res.status === 401) {
        window.location.href = '/';
        return false;
      }
      if (!res.ok) {
        setActionError('Could not refresh the dashboard. Reload the page to try again.');
        return false;
      }
      const next = (await res.json()) as DashboardData;
      if (requestId !== dashboardRequest.current) return false;
      serverOffsetRef.current = new Date(next.serverNow).getTime() - Date.now();
      setData(next);
      setNeedsSync(false);
      setSyncNeedsAttention(false);
      setNowMs(Date.now() + serverOffsetRef.current);
      return true;
    },
    []
  );

  useEffect(() => {
    const syncOnFocus = () => {
      if (!actionPending.current) {
        void refreshDashboard().catch(() => setActionError('Could not refresh the dashboard.'));
      }
    };
    const syncOnVisibility = () => { if (!document.hidden) syncOnFocus(); };
    const activeRefresh = data.currentState === 'clocked_in'
      ? setInterval(syncOnVisibility, 30_000)
      : undefined;
    window.addEventListener('focus', syncOnFocus);
    window.addEventListener('online', syncOnFocus);
    document.addEventListener('visibilitychange', syncOnVisibility);
    return () => {
      window.removeEventListener('focus', syncOnFocus);
      window.removeEventListener('online', syncOnFocus);
      document.removeEventListener('visibilitychange', syncOnVisibility);
      clearInterval(activeRefresh);
    };
  }, [data.currentState, refreshDashboard]);

  useEffect(() => {
    return () => {
      dashboardRequest.current++;
      if (syncNoticeTimer.current !== null) clearTimeout(syncNoticeTimer.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, [refreshDashboard]);

  const campusDayFormatter = useMemo(() => new Intl.DateTimeFormat('en-CA', {
    timeZone: data.campus.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }), [data.campus.timezone]);
  const campusDay = campusDayFormatter.format(nowMs);
  const attemptedDayRefresh = useRef<string | null>(null);

  useEffect(() => {
    if (campusDay === data.todayDate || actionPending.current || attemptedDayRefresh.current === campusDay) return;
    attemptedDayRefresh.current = campusDay;
    void refreshDashboard().catch(() => setActionError('Could not refresh the new campus day.'));
  }, [campusDay, data.todayDate, busyAction, undoBusy, refreshDashboard]);

  const targetHours = data.settings.use_safe_buffer
    ? data.settings.safe_buffer_hours
    : data.settings.monthly_target_hours;
  const quotaReached = data.effectiveTotalSeconds >= targetHours * 3600;

  // Trigger celebratory chime once when crossing 100h quota
  useEffect(() => {
    if (quotaReached && !quotaCelebratedRef.current) {
      quotaCelebratedRef.current = true;
    } else if (!quotaReached) {
      quotaCelebratedRef.current = false;
    }
  }, [quotaReached]);

  function triggerUndoWindow(token: string) {
    setUndoToken(token);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setUndoToken(null);
    }, 6000);
  }

  async function reportFailure(res: Response, fallback: string) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    setActionError(body?.error || fallback);
  }

  async function reconcileTimer(uncertain = false) {
    setNeedsSync(true);
    if (uncertain) {
      setSyncNeedsAttention(true);
    } else {
      syncNoticeTimer.current = setTimeout(() => setSyncNeedsAttention(true), 2000);
    }

    try {
      const synced = await refreshDashboard();
      if (synced) setActionError(null);
      else setSyncNeedsAttention(true);
      return synced;
    } catch {
      setSyncNeedsAttention(true);
      setActionError('Could not refresh the timer. Check your connection and retry sync.');
      return false;
    } finally {
      if (syncNoticeTimer.current !== null) clearTimeout(syncNoticeTimer.current);
      syncNoticeTimer.current = null;
    }
  }

  async function retrySync() {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusyAction('sync');
    try {
      await reconcileTimer(true);
    } finally {
      actionPending.current = false;
      setBusyAction(null);
    }
  }

  async function runSessionAction(
    action: 'clock_in' | 'clock_out' | 'break',
    endpoint: string,
    trigger: string,
    failureMessage: string
  ) {
    if (actionPending.current || needsSync) return;
    actionPending.current = true;
    dashboardRequest.current++;
    setBusyAction(action);
    setActionError(null);

    try {
      const res = await fetch(`/api/sessions/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger, expectedVersion: data.sessionVersion }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        if (res.status === 409 || res.status >= 500) await reconcileTimer(true);
        await reportFailure(res, failureMessage);
        return;
      }

      const receipt = action === 'clock_out'
        ? ((await res.json()) as { undoToken?: string }).undoToken
        : undefined;
      if (action === 'clock_in') setUndoToken(null);
      playAuraChime(action, data.settings.sound_enabled);
      const synced = await reconcileTimer();
      if (synced && receipt) triggerUndoWindow(receipt);
    } catch {
      const synced = await reconcileTimer(true);
      setActionError(synced
        ? 'The response was interrupted. Check the refreshed timer before retrying.'
        : 'Session change unconfirmed. Retry sync to continue.');
    } finally {
      actionPending.current = false;
      setBusyAction(null);
    }
  }

  function handleClockIn() {
    return runSessionAction('clock_in', 'clock-in', 'manual', 'Could not clock in. Try again.');
  }

  function handleBreak() {
    return runSessionAction('break', 'break', 'break', 'Could not step out. Try again.');
  }

  function handleClockOut() {
    return runSessionAction('clock_out', 'clock-out', 'manual', 'Could not clock out. Try again.');
  }

  async function handleUndoClockOut() {
    if (actionPending.current || needsSync || !undoToken) return;
    actionPending.current = true;
    dashboardRequest.current++;
    setUndoBusy(true);
    try {
      const res = await fetch('/api/sessions/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoToken }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        if (res.status === 409 || res.status >= 500) await reconcileTimer(true);
        await reportFailure(res, 'Could not undo clock-out. Please try again.');
        return;
      }
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoToken(null);
      playAuraChime('clock_in', data.settings.sound_enabled);
      await reconcileTimer();
    } catch {
      await reconcileTimer(true);
      setActionError('Undo response interrupted. Check the timer before taking another action.');
    } finally {
      actionPending.current = false;
      setUndoBusy(false);
    }
  }

  async function handleTogglePacingMode(mode: PacingMode) {
    if (data.settings.pacing_mode === mode) return;
    const previousMode = data.settings.pacing_mode;
    setData((prev) => ({
      ...prev,
      settings: { ...prev.settings, pacing_mode: mode },
    }));
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pacing_mode: mode }),
      });
      if (!res.ok) {
        setData((prev) => ({
          ...prev,
          settings: { ...prev.settings, pacing_mode: previousMode },
        }));
        await reportFailure(res, 'Could not save pacing mode. Please try again.');
        return;
      }
      setActionError(null);
    } catch {
      setData((prev) => ({
        ...prev,
        settings: { ...prev.settings, pacing_mode: previousMode },
      }));
      setActionError('Network error — could not save pacing mode. Please try again.');
    }
  }

  async function handleChangeMonth(delta: number) {
    const nextMonth = shiftYearMonth(viewedMonthRef.current, delta);
    viewedMonthRef.current = nextMonth;
    try {
      await refreshDashboard(nextMonth);
    } catch {
      if (viewedMonthRef.current === nextMonth) setActionError('Could not load the selected month.');
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  }

  const showSyncWarning = needsSync && syncNeedsAttention;

  return (
    <div className="timer-dashboard relative lg:grid lg:grid-cols-12 lg:items-start lg:gap-[clamp(12px,2.2dvh,24px)]">
      <TopHeader
        user={data.user}
        campus={data.campus}
        nowMs={nowMs}
        onOpenSettings={() => setShowSettings(true)}
        onLogout={handleLogout}
      />

      {(actionError || showSyncWarning) && (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-50 flex w-[calc(100%-2rem)] max-w-[428px] -translate-x-1/2 items-start justify-between gap-3 rounded-2xl border border-[#FF6B2C]/40 bg-[#FFF1E8]/95 px-4 py-3 text-xs leading-relaxed text-[#18181B] shadow-xl backdrop-blur-[3px]"
        >
          <span>{actionError || 'Syncing the timer before another action.'}</span>
          {showSyncWarning && (
            <button type="button" disabled={Boolean(busyAction || undoBusy)} onClick={retrySync} className="shrink-0 font-semibold underline">
              Retry sync
            </button>
          )}
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/75 text-[#18181B]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <HeroAuraCard
        currentState={data.currentState}
        activeSession={data.activeSession}
        breakSession={data.breakSession}
        nowMs={nowMs}
        todaySeconds={data.todaySeconds}
        quotaReached={quotaReached}
        campusName={data.campus.name}
        timezone={data.campus.timezone}
        busyAction={busyAction ?? (undoBusy ? 'undo' : needsSync ? 'sync' : null)}
        onClockIn={handleClockIn}
        onBreak={handleBreak}
        onClockOut={handleClockOut}
      />

      <QuotaCard
        effectiveTotalSeconds={data.effectiveTotalSeconds}
        deltaSeconds={data.deltaSeconds}
        adjustment={data.adjustment}
        settings={data.settings}
        viewedMonth={data.month}
        todayDate={data.todayDate}
        onTogglePacingMode={handleTogglePacingMode}
      />

      <AuraCalendar
        month={data.month}
        todayDate={data.todayDate}
        days={data.days}
        trackedSeconds={data.trackedSeconds}
        onChangeMonth={handleChangeMonth}
        onSelectDay={(date) => { if (!needsSync) setSelectedDay(date); }}
      />

      {selectedDay && (
        <DayDetailSheet
          date={selectedDay}
          summary={data.days[selectedDay] ?? null}
          timezone={data.campus.timezone}
          onClose={() => setSelectedDay(null)}
          onMutate={async () => { await refreshDashboard(); }}
        />
      )}

      {showSettings && (
        <SettingsDrawer
          settings={data.settings}
          onClose={() => setShowSettings(false)}
          onSaved={async () => { await refreshDashboard(); }}
        />
      )}

      <UndoToast
        visible={undoToken !== null}
        busy={undoBusy || needsSync || busyAction !== null}
        onUndo={handleUndoClockOut}
        onDismiss={() => setUndoToken(null)}
      />
    </div>
  );
}
