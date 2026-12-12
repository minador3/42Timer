'use client';

import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { MonthlyAdjustment } from '@/types';
import { formatHoursMinutes, formatMonthLabel } from '@/lib/utils/time';

interface ReceptionSyncModalProps {
  month: string;
  trackedSeconds: number;
  existingAdjustment: MonthlyAdjustment | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ReceptionSyncModal({
  month,
  trackedSeconds,
  existingAdjustment,
  onClose,
  onSaved,
}: ReceptionSyncModalProps) {
  const initialTotalSec = existingAdjustment
    ? existingAdjustment.official_reported_seconds
    : trackedSeconds;
  const [hours, setHours] = useState(
    String(Math.floor(initialTotalSec / 3600))
  );
  const [minutes, setMinutes] = useState(
    String(Math.floor((initialTotalSec % 3600) / 60))
  );
  const [note, setNote] = useState(existingAdjustment?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedHours = Math.max(0, Number(hours) || 0);
  const parsedMinutes = Math.min(59, Math.max(0, Number(minutes) || 0));
  const previewOfficialSec = parsedHours * 3600 + parsedMinutes * 60;
  const previewDeltaSec = previewOfficialSec - trackedSeconds;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const res = await fetch('/api/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yearMonth: month,
          officialReportedHours: parsedHours,
          officialReportedMinutes: parsedMinutes,
          note: note.trim() || null,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Failed to sync total.');
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save adjustment.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/adjustments?month=${encodeURIComponent(month)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to clear adjustment.');
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear adjustment.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18181B]/25 p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="glass-card w-full max-w-[420px] bg-[#F5F0E6]/95 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              RECEPTION RECONCILIATION
            </p>
            <h3 className="mt-0.5 text-lg font-medium text-[#18181B]">
              {formatMonthLabel(month)}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/75"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#6E6A63]">
          Enter the official logtime reported by reception. 42 Aura stores the
          exact delta against your tracked sessions ({formatHoursMinutes(trackedSeconds)}).
        </p>

        {error && (
          <div className="mt-3 rounded-2xl border border-[#FF6B2C]/30 bg-[#FF6B2C]/10 px-3 py-2 text-xs text-[#18181B]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                OFFICIAL HOURS
              </label>
              <input
                type="number"
                min={0}
                max={744}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                required
                className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2.5 text-sm font-medium text-[#18181B]"
              />
            </div>
            <div>
              <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                MINUTES (0–59)
              </label>
              <input
                type="number"
                min={0}
                max={59}
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                required
                className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2.5 text-sm font-medium text-[#18181B]"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-white/80 bg-white/60 px-3.5 py-2.5 text-xs text-[#18181B]">
            <span className="text-[#6E6A63]">Calculated Delta: </span>
            <span className="tabular-nums font-medium">
              {previewDeltaSec >= 0 ? '+' : '-'}
              {formatHoursMinutes(Math.abs(previewDeltaSec))}
            </span>
          </div>

          <div>
            <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
              NOTE (OPTIONAL)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Reception badge sheet Dec 12"
              className="w-full rounded-xl border border-[#18181B]/12 bg-white/80 px-3 py-2 text-xs text-[#18181B]"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            {existingAdjustment && (
              <button
                type="button"
                onClick={handleClear}
                disabled={saving}
                aria-label="Clear adjustment"
                className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#FF6B2C]/25 bg-white/70 text-[#FF6B2C]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-2xl bg-[#18181B] px-4 py-3 text-xs font-medium text-[#F5F0E6] disabled:opacity-60"
            >
              {saving ? 'Syncing...' : 'Save Reception Sync'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
