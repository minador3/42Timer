'use client';

import { useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';

interface LoginScreenProps {
  devDemoEnabled: boolean;
  authError?: string | null;
}

const ERROR_MESSAGES: Record<string, string> = {
  oauth_not_configured:
    '42 Intra OAuth credentials are not configured yet on this server.',
  invalid_oauth_state:
    'OAuth state verification expired. Please try signing in again.',
  token_exchange_failed:
    'Could not exchange 42 Intra authorization code. Check callback URL and secret.',
  missing_access_token: '42 Intra did not return an access token.',
  profile_fetch_failed: 'Could not load your 42 Intra profile.',
  callback_exception: 'Unexpected error completing 42 Intra sign-in.',
};

export function LoginScreen({ devDemoEnabled, authError }: LoginScreenProps) {
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  async function handleDemoLogin() {
    setDemoLoading(true);
    setDemoError(null);
    try {
      const res = await fetch('/api/auth/demo', { method: 'POST' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Demo sign-in failed.');
      }
      window.location.href = '/';
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Demo sign-in failed.');
      setDemoLoading(false);
    }
  }

  const resolvedError =
    demoError ||
    (authError ? ERROR_MESSAGES[authError] || `Sign-in notice: ${authError}` : null);

  return (
    <div className="relative flex min-h-[88vh] flex-col items-center justify-center py-8">
      {/* Diffused Aura Orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="aura-orb-a absolute left-1/2 top-[22%] h-72 w-72 -translate-x-1/2 rounded-full opacity-55 blur-[48px]"
          style={{
            background:
              'radial-gradient(circle, rgba(142,150,240,0.85) 0%, rgba(142,150,240,0) 70%)',
          }}
        />
        <div
          className="aura-orb-b absolute left-[55%] top-[36%] h-64 w-64 -translate-x-1/2 rounded-full opacity-55 blur-[48px]"
          style={{
            background:
              'radial-gradient(circle, rgba(255,204,51,0.75) 0%, rgba(52,211,153,0.2) 55%, rgba(255,204,51,0) 75%)',
          }}
        />
      </div>

      <div className="glass-card relative z-10 w-full p-7 text-center sm:p-9">
        {/* Radial Dot Emblem */}
        <div className="mx-auto mb-6 flex h-24 w-24 items-center justify-center">
          <svg viewBox="0 0 100 100" className="h-full w-full">
            {Array.from({ length: 24 }).map((_, idx) => {
              const angle = (idx / 24) * Math.PI * 2 - Math.PI / 2;
              const x = 50 + Math.cos(angle) * 40;
              const y = 50 + Math.sin(angle) * 40;
              const active = idx < 16;
              return (
                <circle
                  key={idx}
                  cx={x}
                  cy={y}
                  r={active ? 1.8 : 1.3}
                  fill={active ? '#18181B' : '#6E6A63'}
                  fillOpacity={active ? 0.72 : 0.25}
                />
              );
            })}
            <text
              x="50"
              y="56"
              textAnchor="middle"
              className="fill-[#18181B] text-[22px] font-semibold tracking-tight"
            >
              42
            </text>
          </svg>
        </div>

        <p className="micro-label mb-2 text-[11px] text-[#6E6A63]">
          42 ABU DHABI · CAMPUS TRACKER
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-[#18181B]">
          42 Aura
        </h1>
        <p className="mx-auto mt-3 max-w-[320px] text-sm leading-relaxed text-[#6E6A63]">
          Serene campus logtime, multi-midnight stay tracking, and 100-hour
          monthly visa quota pacing.
        </p>

        {resolvedError && (
          <div className="mt-5 rounded-2xl border border-[#FF6B2C]/30 bg-[#FF6B2C]/10 px-4 py-3 text-left text-xs text-[#18181B]">
            {resolvedError}
          </div>
        )}

        <div className="mt-7 space-y-3">
          <a
            href="/api/auth/42/login"
            className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#18181B] px-5 py-3.5 text-sm font-medium text-[#F5F0E6] shadow-sm transition hover:bg-[#27272A] active:scale-[0.99]"
          >
            <span>Sign in with 42 Intra</span>
            <ArrowRight className="h-4 w-4" />
          </a>

          {devDemoEnabled && (
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={demoLoading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#18181B]/12 bg-white/60 px-5 py-3 text-sm font-medium text-[#18181B] transition hover:bg-white/85 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 text-[#34D399]" />
              <span>
                {demoLoading ? 'Preparing Demo Space...' : 'Continue in Demo Mode'}
              </span>
            </button>
          )}
        </div>

        <p className="micro-label mt-7 text-[10px] text-[#6E6A63]/80">
          PRIVATE POSTGRES · IPHONE SHORTCUTS READY
        </p>
      </div>
    </div>
  );
}
