'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Campus, UserSettings } from '@/types';

interface SettingsDrawerProps {
  campus: Campus;
  settings: UserSettings;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SettingsDrawer({
  campus,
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
  const [wifiSsid, setWifiSsid] = useState(
    settings.custom_wifi_ssid ?? campus.default_wifi_ssid
  );
  const [radiusM, setRadiusM] = useState(
    String(settings.custom_radius_m ?? campus.default_radius_m)
  );
  const [soundEnabled, setSoundEnabled] = useState(settings.sound_enabled);
  const [saving, setSaving] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : '';

  const webhookActions = [
    { key: 'arrive', label: 'ARRIVE (CLOCK IN)', url: `${origin}/api/webhook/arrive` },
    { key: 'break', label: 'STEP OUT (BREAK)', url: `${origin}/api/webhook/break` },
    { key: 'leave', label: 'LEAVE (CLOCK OUT)', url: `${origin}/api/webhook/leave` },
  ];

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback ignored
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthly_target_hours: Number(targetHours),
          safe_buffer_hours: Number(safeBufferHours),
          use_safe_buffer: useSafeBuffer,
          custom_wifi_ssid: wifiSsid.trim() || null,
          custom_radius_m: Number(radiusM),
          sound_enabled: soundEnabled,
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

  async function handleRegenerateToken() {
    setRegenLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate_webhook_token: true }),
      });
      if (!res.ok) throw new Error('Failed to rotate webhook token.');
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rotate token.');
    } finally {
      setRegenLoading(false);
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
              PREFERENCES & AUTOMATION
            </p>
            <h3 className="mt-0.5 text-xl font-medium text-[#18181B]">
              Settings & iPhone Shortcuts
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
          {/* Quota & Buffer */}
          <div className="rounded-2xl border border-white/80 bg-white/55 p-4 space-y-3.5">
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              VISA QUOTA & SOUND
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  MONTHLY TARGET (H)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={744}
                  value={targetHours}
                  onChange={(e) => setTargetHours(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/85 px-3 py-2 text-xs font-medium text-[#18181B]"
                />
              </div>
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  SAFE BUFFER (H)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={744}
                  value={safeBufferHours}
                  onChange={(e) => setSafeBufferHours(e.target.value)}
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

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-xl border border-[#18181B]/10 bg-white/70 px-3 py-2.5 text-xs font-medium text-[#18181B]"
            >
              <span className="flex items-center gap-2">
                {soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-[#34D399]" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[#6E6A63]" />
                )}
                <span>Soft Audio Chimes</span>
              </span>
              <span className="micro-label text-[9px] text-[#6E6A63]">
                {soundEnabled ? 'ON' : 'MUTED'}
              </span>
            </button>
          </div>

          {/* Campus Wi-Fi & Geofence */}
          <div className="rounded-2xl border border-white/80 bg-white/55 p-4 space-y-3">
            <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
              CAMPUS WIFI & GEOFENCE ({campus.name.toUpperCase()})
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  WIFI SSID
                </label>
                <input
                  type="text"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                  className="w-full rounded-xl border border-[#18181B]/12 bg-white/85 px-3 py-2 text-xs text-[#18181B]"
                />
              </div>
              <div>
                <label className="micro-label mb-1 block text-[9px] text-[#6E6A63]">
                  RADIUS (METERS)
                </label>
                <input
                  type="number"
                  min={20}
                  max={2000}
                  value={radiusM}
                  onChange={(e) => setRadiusM(e.target.value)}
                  className="tabular-nums w-full rounded-xl border border-[#18181B]/12 bg-white/85 px-3 py-2 text-xs text-[#18181B]"
                />
              </div>
            </div>
          </div>

          {/* iPhone Shortcuts Webhook Section */}
          <div className="rounded-2xl border border-white/80 bg-white/55 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
                IPHONE SHORTCUTS WEBHOOKS
              </p>
              <button
                type="button"
                onClick={handleRegenerateToken}
                disabled={regenLoading}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63] hover:text-[#18181B]"
              >
                <RefreshCw className={`h-3 w-3 ${regenLoading ? 'animate-spin' : ''}`} />
                <span>Rotate Token</span>
              </button>
            </div>

            <div className="rounded-xl border border-[#18181B]/10 bg-white/80 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="micro-label text-[9px] text-[#6E6A63]">
                  AUTHORIZATION HEADER
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyText('auth', `Bearer ${settings.webhook_token}`)
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#18181B]"
                >
                  {copiedKey === 'auth' ? (
                    <>
                      <Check className="h-3 w-3 text-[#34D399]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy Bearer</span>
                    </>
                  )}
                </button>
              </div>
              <code className="mt-1 block break-all font-mono text-[10px] text-[#18181B]/80">
                Bearer {settings.webhook_token}
              </code>
            </div>

            <div className="space-y-2">
              {webhookActions.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#18181B]/10 bg-white/80 px-3 py-2"
                >
                  <div className="min-w-0">
                    <span className="micro-label block text-[9px] text-[#6E6A63]">
                      POST · {item.label}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-[#18181B]">
                      {item.url}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(item.key, item.url)}
                    className="shrink-0 rounded-lg border border-[#18181B]/10 bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181B]"
                  >
                    {copiedKey === item.key ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>

            <p className="text-[11px] leading-relaxed text-[#6E6A63]">
              In Apple Shortcuts → Automation: trigger on joining{' '}
              <strong className="text-[#18181B]">
                {wifiSsid || campus.default_wifi_ssid}
              </strong>{' '}
              (or arriving within {radiusM || campus.default_radius_m}m) and run{' '}
              <em>Get Contents of URL</em> (`POST`) with header{' '}
              <code className="text-[#18181B]">Authorization</code>.
            </p>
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
