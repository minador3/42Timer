'use client';

import { useState } from 'react';
import { Coffee, MapPin, Wifi, WifiOff, X } from 'lucide-react';
import type { Campus, UserSettings } from '@/types';

interface SimulatorModalProps {
  campus: Campus;
  settings: UserSettings;
  onClose: () => void;
  onSimulated: (bannerText: string, kind: 'clock_in' | 'break' | 'clock_out') => Promise<void>;
}

export function SimulatorModal({
  campus,
  settings,
  onClose,
  onSimulated,
}: SimulatorModalProps) {
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const ssid = settings.custom_wifi_ssid || campus.default_wifi_ssid;
  const radius = settings.custom_radius_m || campus.default_radius_m;

  async function triggerWebhook(
    action: 'arrive' | 'break' | 'leave',
    bannerText: string,
    chimeKind: 'clock_in' | 'break' | 'clock_out'
  ) {
    setLoadingAction(action);
    setFeedback(null);

    try {
      const res = await fetch(`/api/webhook/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.webhook_token}`,
        },
        body: JSON.stringify({ trigger: 'wifi_shortcut' }),
      });

      const body = (await res.json()) as {
        alreadyActive?: boolean;
        alreadyOffCampus?: boolean;
        alreadyOnBreak?: boolean;
        skipped?: boolean;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(body.error || 'Webhook call failed.');
      }

      let resolvedText = bannerText;
      if (action === 'arrive' && body.alreadyActive) {
        resolvedText = `Already clocked in on ${ssid} — idempotent 200 OK (no duplicate session).`;
      } else if (action === 'leave' && body.alreadyOffCampus) {
        resolvedText = `Already off campus — idempotent leave confirmed.`;
      } else if (action === 'break' && body.skipped) {
        resolvedText = body.message || 'No active session to pause for break.';
      }

      setFeedback(resolvedText);
      await onSimulated(resolvedText, chimeKind);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setLoadingAction(null);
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
              SHORTCUTS & GEOFENCE SANDBOX
            </p>
            <h3 className="mt-0.5 text-lg font-medium text-[#18181B]">
              Wi-Fi / Geofence Simulator
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close simulator"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#18181B]/10 bg-white/75"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-white/80 bg-white/60 px-3.5 py-2.5 text-xs text-[#6E6A63]">
          <MapPin className="h-4 w-4 shrink-0 text-[#3A9BDC]" />
          <span>
            Target: <strong className="text-[#18181B]">{ssid}</strong> ·{' '}
            {radius}m radius around {campus.name}
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() =>
              triggerWebhook(
                'arrive',
                `iPhone Automation: Joined "${ssid}" Wi-Fi — Clocked In`,
                'clock_in'
              )
            }
            className="flex w-full items-center justify-between rounded-2xl bg-[#18181B] px-4 py-3.5 text-left text-sm font-medium text-[#F5F0E6] transition hover:bg-[#27272A] disabled:opacity-60"
          >
            <span className="flex items-center gap-2.5">
              <Wifi className="h-4 w-4 text-[#34D399]" />
              <span>Simulate Arrive at 42 Wi-Fi</span>
            </span>
            <span className="micro-label text-[9px] text-[#34D399]">
              {loadingAction === 'arrive' ? 'SENDING' : 'ARRIVE'}
            </span>
          </button>

          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() =>
              triggerWebhook(
                'break',
                `Geofence Trigger: Stepped out for supermarket / food run`,
                'break'
              )
            }
            className="flex w-full items-center justify-between rounded-2xl border border-[#18181B]/12 bg-white/75 px-4 py-3.5 text-left text-sm font-medium text-[#18181B] transition hover:bg-white disabled:opacity-60"
          >
            <span className="flex items-center gap-2.5">
              <Coffee className="h-4 w-4 text-[#FF6B2C]" />
              <span>Simulate Step Out (Supermarket)</span>
            </span>
            <span className="micro-label text-[9px] text-[#FF6B2C]">
              {loadingAction === 'break' ? 'SENDING' : 'BREAK'}
            </span>
          </button>

          <button
            type="button"
            disabled={loadingAction !== null}
            onClick={() =>
              triggerWebhook(
                'leave',
                `iPhone Automation: Left "${ssid}" Wi-Fi — Clocked Out`,
                'clock_out'
              )
            }
            className="flex w-full items-center justify-between rounded-2xl border border-[#18181B]/12 bg-white/75 px-4 py-3.5 text-left text-sm font-medium text-[#18181B] transition hover:bg-white disabled:opacity-60"
          >
            <span className="flex items-center gap-2.5">
              <WifiOff className="h-4 w-4 text-[#8E96F0]" />
              <span>Simulate Leave 42 Wi-Fi</span>
            </span>
            <span className="micro-label text-[9px] text-[#6E6A63]">
              {loadingAction === 'leave' ? 'SENDING' : 'LEAVE'}
            </span>
          </button>
        </div>

        {feedback && (
          <div className="mt-4 rounded-2xl border border-[#34D399]/35 bg-[#34D399]/14 px-3.5 py-3 text-xs leading-relaxed text-[#18181B]">
            {feedback}
          </div>
        )}
      </div>
    </div>
  );
}
