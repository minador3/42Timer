'use client';

import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { DaySummary, SlicedInterval } from '@/types';
import {
  formatClockTime,
  formatDaySheetTitle,
  formatHoursMinutes,
  localDateTimeToUtcIso,
  utcIsoToLocalInputs,
} from '@/lib/utils/time';

interface DayDetailSheetProps {
  date: string;
  summary: DaySummary | null;
  timezone: string;
  onClose: () => void;
  onMutate: () => Promise<void>;
}

export function DayDetailSheet({
  date,
  summary,
  timezone,
  onClose,
  onMutate,
}: DayDetailSheetProps) {
  const [mode, setMode] = useState<'list' | 'add' | 'edit'>('list');
  const [editingInterval, setEditingInterval] = useState<SlicedInterval | null>(
    null
  );
  const [startDate, setStartDate] = useState(date);
  const [startTime, setStartTime] = useState('09:00');
  const [endDate, setEndDate] = useState(date);
  const [endTime, setEndTime] = useState('17:00');
  const [durationHours, setDurationHours] = useState('6');
  const [durationMode, setDurationMode] = useState<'duration' | 'times'>('times');
  const [isActiveEdit, setIsActiveEdit] = useState(false);
  const [isSlicedEdit, setIsSlicedEdit] = useState(false);
  const [durationError, setDurationError] = useState<string | null>(null);
  const [confirmingOverlap, setConfirmingOverlap] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const intervals = summary?.intervals ?? [];
  const totalSeconds = summary?.total_seconds ?? 0;

  function openAdd() {
    setMode('add');
    setEditingInterval(null);
    setStartDate(date);
    setStartTime('10:00');
    setEndDate(date);
    setEndTime('16:00');
    setDurationHours('6');
    setDurationMode('times');
    setIsSlicedEdit(false);
    setDurationError(null);
    setConfirmingOverlap(false);
    setPendingDeleteId(null);
    setIsActiveEdit(false);
    setNote('');
    setError(null);
  }

  function openEdit(interval: SlicedInterval) {
    const startLocal = utcIsoToLocalInputs(interval.original_start, timezone);
    setStartDate(startLocal.date);
    setStartTime(startLocal.time);
    if (interval.original_end) {
      const endLocal = utcIsoToLocalInputs(interval.original_end, timezone);
      setEndDate(endLocal.date);
      setEndTime(endLocal.time);
      setIsActiveEdit(false);
    } else {
      setEndDate(date);
      setEndTime('');
      setIsActiveEdit(true);
    }
    setNote(interval.note ?? '');
    setIsSlicedEdit(
      interval.slice_start !== interval.original_start ||
        (interval.original_end !== null && interval.slice_end !== interval.original_end)
    );
    setDurationError(null);
    setConfirmingOverlap(false);
    setEditingInterval(interval);
    setMode('edit');
    setError(null);
  }

  function parseDurationHours(raw: string): { hours: number } | { error: string } {
    const normalized = raw.trim().replace(',', '.');
    if (!/^\d+(\.\d)?$/.test(normalized)) {
      return { error: 'Enter an amount with at most one decimal place (e.g. 3 or 3.7).' };
    }
    const hours = Number(normalized);
    if (hours <= 0) return { error: 'Amount of hours must be greater than 0.' };
    if (hours > 24) {
      return { error: 'Amount of hours cannot exceed 24. Use Time range for multi-day sessions.' };
    }
    return { hours };
  }

  function syncDurationFromTimes(sd: string, st: string, ed: string, et: string) {
    if (mode !== 'add') return;
    setConfirmingOverlap(false);
    try {
      const startMs = Date.parse(localDateTimeToUtcIso(sd, st, timezone));
      const endMs = Date.parse(localDateTimeToUtcIso(ed, et, timezone));
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return;
      setDurationHours(String(Math.round(((endMs - startMs) / 3600000) * 10) / 10));
    } catch {
      return;
    }
  }

  function applyDuration(sd: string, st: string, value: string) {
    setConfirmingOverlap(false);
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours <= 0) return;
    try {
      const startMs = Date.parse(localDateTimeToUtcIso(sd, st, timezone));
      if (!Number.isFinite(startMs)) return;
      const endLocal = utcIsoToLocalInputs(
        new Date(startMs + hours * 3600000).toISOString(),
        timezone
      );
      setEndDate(endLocal.date);
      setEndTime(endLocal.time);
    } catch {
      return;
    }
  }

  function handleDurationChange(value: string) {
    const normalized = value.replace(',', '.');
    setDurationHours(normalized);
    const parsed = parseDurationHours(normalized);
    setDurationError('error' in parsed ? parsed.error : null);
    if ('error' in parsed) return;
    applyDuration(startDate, startTime, normalized);
  }

  function handleStartDateChange(value: string) {
    setStartDate(value);
    if (mode === 'add' && durationMode === 'duration') {
      applyDuration(value, startTime, durationHours);
    } else {
      syncDurationFromTimes(value, startTime, endDate, endTime);
    }
  }

  function handleStartTimeChange(value: string) {
    setStartTime(value);
    if (mode === 'add' && durationMode === 'duration') {
      applyDuration(startDate, value, durationHours);
    } else {
      syncDurationFromTimes(startDate, value, endDate, endTime);
    }
  }

  function selectDurationMode(next: 'duration' | 'times') {
    setDurationMode(next);
    setConfirmingOverlap(false);
    if (next === 'duration') {
      try {
        const startMs = Date.parse(localDateTimeToUtcIso(startDate, startTime, timezone));
        const endMs = Date.parse(localDateTimeToUtcIso(endDate, endTime, timezone));
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return;
        const snapped = String(Math.round(((endMs - startMs) / 3600000) * 10) / 10);
        const parsed = parseDurationHours(snapped);
        setDurationHours(snapped);
        setDurationError('error' in parsed ? parsed.error : null);
        applyDuration(startDate, startTime, snapped);
      } catch {
        return;
      }
    } else {
      applyDuration(startDate, startTime, durationHours);
    }
  }

  function overlapsExistingSession(startMs: number, endMs: number): boolean {
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false;
    return intervals.some((item) => {
      const s = Date.parse(item.slice_start);
      const e = Date.parse(item.slice_end);
      return Number.isFinite(s) && Number.isFinite(e) && startMs < e && endMs > s;
    });
  }

  const overlapsExisting = (() => {
    if (mode !== 'add') return false;
    try {
      const s = Date.parse(localDateTimeToUtcIso(startDate, startTime, timezone));
      const e = Date.parse(localDateTimeToUtcIso(endDate, endTime, timezone));
      return overlapsExistingSession(s, e);
    } catch {
      return false;
    }
  })();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'add' && overlapsExisting && !confirmingOverlap) {
      setConfirmingOverlap(true);
      return;
    }
    setSaving(true);
    setError(null);

    try {
      const clockInAt = localDateTimeToUtcIso(startDate, startTime, timezone);
      let clockOutAt =
        isActiveEdit || !endTime
          ? null
          : localDateTimeToUtcIso(endDate, endTime, timezone);

      if (mode === 'add' && durationMode === 'duration') {
        const parsed = parseDurationHours(durationHours);
        if ('error' in parsed) {
          setDurationError(parsed.error);
          throw new Error(parsed.error);
        }
        const startMs = Date.parse(clockInAt);
        clockOutAt = new Date(startMs + parsed.hours * 3600000).toISOString();
      }

      if (mode === 'add' && clockOutAt && Date.parse(clockOutAt) > Date.now()) {
        throw new Error(
          'A session cannot end in the future. Choose an earlier end time or a smaller amount of hours.'
        );
      }

      if (mode === 'add') {
        if (!clockOutAt) {
          throw new Error('Please choose a valid clock-out time.');
        }
        const res = await fetch('/api/sessions/manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clockInAt,
            clockOutAt,
            note: note.trim() || null,
          }),
        });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(body.error || 'Failed to add session.');
      } else if (mode === 'edit' && editingInterval) {
        const res = await fetch(`/api/sessions/${editingInterval.session_id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clockInAt,
            clockOutAt: isActiveEdit ? undefined : clockOutAt,
            note: note.trim() || null,
          }),
        });
        const body = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(body.error || 'Failed to update session.');
      }

      await onMutate();
      setMode('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save session.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(sessionId: string) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Failed to delete session.');
      setPendingDeleteId(null);
      await onMutate();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete session.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#18181B]/25 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="glass-card max-h-[85vh] w-full max-w-[460px] overflow-y-auto rounded-b-none rounded-t-[30px] border-b-0 bg-[#F5F0E6]/90 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#18181B]/15" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              {date} · {formatHoursMinutes(totalSeconds)}
            </p>
            <h3 className="mt-0.5 text-xl font-medium text-[#18181B]">
              {formatDaySheetTitle(date)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close day detail"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/70 text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-2xl border border-[#FF6B2C]/30 bg-[#FF6B2C]/10 px-3.5 py-2.5 text-xs text-[#18181B]">
            {error}
          </div>
        )}

        {mode === 'list' ? (
          <div className="mt-5 space-y-3">
            {intervals.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#18181B]/15 bg-white/40 px-4 py-6 text-center text-xs text-[#6E6A63]">
                No campus sessions recorded on this day.
              </div>
            ) : (
              intervals.map((item) => {
                const startClock = formatClockTime(item.slice_start, timezone);
                const endClock = item.is_active
                  ? 'Live'
                  : formatClockTime(item.slice_end, timezone);

                return (
                  <div
                    key={`${item.session_id}-${item.slice_start}`}
                    className="rounded-2xl border border-white/80 bg-white/65 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="tabular-nums text-sm font-medium text-[#18181B]">
                          {startClock} → {endClock}
                          <span className="ml-2 text-xs font-normal text-[#6E6A63]">
                            ({formatHoursMinutes(item.duration_seconds)})
                          </span>
                        </div>
                        {(item.status === 'on_break' || item.is_edited || item.is_active) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {item.status === 'on_break' && (
                            <span className="micro-label rounded-full bg-[#FF6B2C]/15 px-2 py-0.5 text-[9px] text-[#FF6B2C]">
                              Break
                            </span>
                          )}
                          {item.is_edited && (
                            <span className="micro-label rounded-full bg-[#8E96F0]/18 px-2 py-0.5 text-[9px] text-[#18181B]">
                              Edited
                            </span>
                          )}
                          {item.is_active && (
                            <span className="micro-label rounded-full bg-[#34D399]/20 px-2 py-0.5 text-[9px] text-[#18181B]">
                              Active
                            </span>
                          )}
                        </div>
                        )}
                        {item.note && (
                          <p className="mt-1.5 text-xs text-[#6E6A63]">
                            {item.note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          disabled={saving}
                          aria-label="Edit session"
                          className="flex h-8 w-8 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/75 text-[#18181B] hover:bg-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            pendingDeleteId === item.session_id
                              ? handleDelete(item.session_id)
                              : setPendingDeleteId(item.session_id)
                          }
                          disabled={saving || item.is_active}
                          title={item.is_active ? 'Active session cannot be deleted' : undefined}
                          aria-label={pendingDeleteId === item.session_id ? 'Confirm delete session' : 'Delete session'}
                          className={`flex h-8 w-8 items-center justify-center rounded-full border transition disabled:opacity-40 ${pendingDeleteId === item.session_id ? 'border-[#FF6B2C] bg-[#FF6B2C] text-white' : 'border-[#18181B]/10 bg-white/75 text-[#FF6B2C] hover:bg-white'}`}
                        >
                          {pendingDeleteId === item.session_id ? <Check className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            <button
              type="button"
              onClick={openAdd}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#18181B] px-4 py-3 text-sm font-medium text-[#F5F0E6] transition hover:bg-[#27272A]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Session</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <p className="text-xs text-[#6E6A63]">
              {mode === 'add'
                ? 'Overlapping completed sessions merge automatically.'
                : isSlicedEdit
                  ? 'This session spans multiple days, so only the note can be changed here. Times belong to the full session.'
                  : 'Editing updates the underlying session interval (in campus timezone).'}
            </p>

            {mode === 'add' && (
              <div
                className="grid grid-cols-2 gap-1 rounded-2xl border border-[#18181B]/10 bg-white/55 p-1"
                role="group"
                aria-label="How to enter the session length"
              >
                <button
                  type="button"
                  onClick={() => selectDurationMode('duration')}
                  aria-pressed={durationMode === 'duration'}
                  className={`rounded-xl px-3 py-2 text-xs font-medium transition ${durationMode === 'duration' ? 'bg-[#18181B] text-[#F5F0E6]' : 'text-[#6E6A63] hover:text-[#18181B]'}`}
                >
                  Amount of hours
                </button>
                <button
                  type="button"
                  onClick={() => selectDurationMode('times')}
                  aria-pressed={durationMode === 'times'}
                  className={`rounded-xl px-3 py-2 text-xs font-medium transition ${durationMode === 'times' ? 'bg-[#18181B] text-[#F5F0E6]' : 'text-[#6E6A63] hover:text-[#18181B]'}`}
                >
                  Time range
                </button>
              </div>
            )}

            {!isSlicedEdit && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  START DATE
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
                />
              </div>
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  START TIME
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => handleStartTimeChange(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
                />
              </div>
            </div>
            )}

            {(!isSlicedEdit && (mode === 'add' ? durationMode === 'times' : !isActiveEdit)) && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                    END DATE
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => { setEndDate(e.target.value); syncDurationFromTimes(startDate, startTime, e.target.value, endTime); }}
                    required
                    className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
                  />
                </div>
                <div>
                  <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                    END TIME
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => { setEndTime(e.target.value); syncDurationFromTimes(startDate, startTime, endDate, e.target.value); }}
                    required
                    className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
                  />
                </div>
              </div>
            )}

            {mode === 'add' && durationMode === 'duration' && (
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  AMOUNT OF HOURS
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={durationHours}
                  onChange={(e) => handleDurationChange(e.target.value)}
                  onBlur={() => {
                    const parsed = parseDurationHours(durationHours);
                    setDurationError('error' in parsed ? parsed.error : null);
                  }}
                  placeholder="e.g. 2.5"
                  className={`tabular-nums w-full rounded-xl border bg-white/80 px-3 py-2 text-xs text-[#18181B] ${durationError ? 'border-[#FF6B2C]/60' : 'border-[#18181B]/12'}`}
                />
                <p className="mt-1 text-[11px] text-[#6E6A63]">
                  The end time is calculated from the start above.
                  {endDate && endTime ? (
                    <span className="tabular-nums font-medium text-[#18181B]">
                      {' '}Ends {endDate} at {endTime}.
                    </span>
                  ) : null}
                </p>
                {durationError && (
                  <p className="mt-1 text-[11px] font-medium text-[#9A3412]">{durationError}</p>
                )}
              </div>
            )}

            <div>
              <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                NOTE (OPTIONAL)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Exam03, peer eval, forgot badge"
                className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
              />
            </div>

            {mode === 'add' && overlapsExisting && (
              <div className="rounded-2xl border border-[#FF6B2C]/30 bg-[#FF6B2C]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#18181B]">
                This overlaps an existing session on this day. Saving will merge them into one session.
              </div>
            )}

            <div className="sticky bottom-0 flex gap-2.5 bg-[#F5F0E6]/95 pb-1 pt-2 backdrop-blur-[3px]">
              <button
                type="button"
                onClick={() => setMode('list')}
                className="flex-1 rounded-2xl border border-[#18181B]/12 bg-white/65 px-4 py-3 text-xs font-medium text-[#18181B]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 rounded-2xl bg-[#18181B] px-4 py-3 text-xs font-medium text-[#F5F0E6] disabled:opacity-60"
              >
                {saving
                  ? 'Saving...'
                  : mode === 'add' && overlapsExisting
                    ? confirmingOverlap
                      ? 'Tap again to merge & save'
                      : 'Save — will merge'
                    : 'Save Session'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
