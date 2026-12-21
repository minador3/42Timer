'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import type { UserSettings } from '@/types';

interface SettingsDrawerProps {
  settings: UserSettings;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SettingsDrawer({
  settings,
  onClose,
  onSaved,
}: SettingsDrawerProps) {
  const [targetHours, setTargetHours] = useState(
    String(settings.monthly_target_hours)
  );
  const [safeBufferHours, setSafeBufferHours] = useState(
    String(settings.safe_buffer_hours)
  );
  const [useSafeBuffer, setUseSafeBuffer] = useState(settings.use_safe_buffer);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const parseHours = (value: string) => Number(value.trim().replace(',', '.'));
      const parsedTarget = parseHours(targetHours);
      const parsedBuffer = parseHours(safeBufferHours);
      if (
        !Number.isFinite(parsedTarget) || parsedTarget < 1 || parsedTarget > 744 ||
        !Number.isFinite(parsedBuffer) || parsedBuffer < 1 || parsedBuffer > 744
      ) {
        throw new Error('Enter monthly target and safe buffer between 1 and 744 hours.');
      }
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthly_target_hours: parsedTarget,
          safe_buffer_hours: parsedBuffer,
          use_safe_buffer: useSafeBuffer,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Failed to save settings.');
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#18181B]/25 backdrop-blur-[3px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="glass-card max-h-[88vh] w-full max-w-[460px] overflow-y-auto rounded-b-none rounded-t-[30px] border-b-0 bg-[#F5F0E6]/95 p-6 shadow-2xl sm:rounded-[28px] sm:border-b"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#18181B]/15 sm:hidden" />

        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              PREFERENCES
            </p>
            <h3 className="mt-0.5 text-xl font-medium text-[#18181B]">
              Settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/75"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-2xl border border-[#FF6B2C]/30 bg-[#FF6B2C]/10 px-3.5 py-2.5 text-xs text-[#18181B]">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-5 space-y-5">
          <div className="rounded-2xl border border-white/80 bg-white/55 p-4 space-y-3.5">
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              VISA QUOTA
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  MONTHLY TARGET (H)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={targetHours}
                  onChange={(e) => setTargetHours(e.target.value.replace(',', '.'))}
                  className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/85 px-3 py-2 text-xs font-medium text-[#18181B]"
                />
              </div>
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  SAFE BUFFER (H)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={safeBufferHours}
                  onChange={(e) => setSafeBufferHours(e.target.value.replace(',', '.'))}
                  className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/85 px-3 py-2 text-xs font-medium text-[#18181B]"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 pt-1">
              <div>
                <span className="block text-xs font-medium text-[#18181B]">
                  Use Safe Buffer Target
                </span>
                <span className="text-[11px] text-[#6E6A63]">
                  Pace toward {safeBufferHours || '102'}h to cover reception rounding
                </span>
              </div>
              <input
                type="checkbox"
                checked={useSafeBuffer}
                onChange={(e) => setUseSafeBuffer(e.target.checked)}
                className="h-4 w-4 accent-[#18181B]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-[#18181B] px-5 py-3.5 text-sm font-medium text-[#F5F0E6] transition hover:bg-[#27272A] disabled:opacity-60"
          >
            {saving ? 'Saving Preferences...' : 'Save Settings'}
          </button>
        </form>
      </div>
    </div>
  );
}
