'use client';

import { useCallback, useEffect, useState } from 'react';
import { MapPin, MapPinOff, X } from 'lucide-react';

// What the page can learn about location access. A web page only sees its own
// (browser) permission: it cannot read the Shortcuts app's permission. But when
// Location Services are off system-wide, the browser check fails too, so this is
// a useful early warning for the geofence automation.
type LocationStatus = 'unknown' | 'granted' | 'prompt' | 'denied' | 'unavailable';

const DISMISS_KEY = '42timer:location-warning-dismissed-until';
const VERIFIED_KEY = '42timer:location-verified';
const DAY_MS = 24 * 60 * 60 * 1000;

function isMobileDevice(): boolean {
  const ua = navigator.userAgent;
  if (/iPhone|iPod|Android/i.test(ua)) return true;
  // iPadOS reports itself as a Mac
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent);
}

function readDismissed(): boolean {
  try {
    return Number(localStorage.getItem(DISMISS_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

export function LocationWarning() {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<LocationStatus>('unknown');
  const [dismissed, setDismissed] = useState(true);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!isMobileDevice() || !('geolocation' in navigator)) return;
    setEnabled(true);
    setDismissed(readDismissed());

    let permission: PermissionStatus | null = null;
    const apply = (state: PermissionState) => {
      if (state === 'granted') {
        setStatus('granted');
      } else if (state === 'denied') {
        setStatus('denied');
      } else {
        // iOS often reports "prompt" for installed PWAs even after a successful check
        let verified = false;
        try {
          verified = localStorage.getItem(VERIFIED_KEY) === '1';
        } catch {
          // ignore
        }
        setStatus(verified ? 'granted' : 'prompt');
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((result) => {
          permission = result;
          apply(result.state);
          result.onchange = () => apply(result.state);
        })
        .catch(() => apply('prompt'));
    } else {
      apply('prompt');
    }

    return () => {
      if (permission) permission.onchange = null;
    };
  }, []);

  const runCheck = useCallback(() => {
    setChecking(true);
    navigator.geolocation.getCurrentPosition(
      () => {
        try {
          localStorage.setItem(VERIFIED_KEY, '1');
        } catch {
          // ignore
        }
        setStatus('granted');
        setChecking(false);
      },
      (error) => {
        try {
          localStorage.removeItem(VERIFIED_KEY);
        } catch {
          // ignore
        }
        if (error.code === error.PERMISSION_DENIED) setStatus('denied');
        else if (error.code === error.POSITION_UNAVAILABLE) setStatus('unavailable');
        // TIMEOUT says nothing about permissions: keep the current state
        setChecking(false);
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 }
    );
  }, []);

  function dismiss() {
    // A real problem comes back the next day; the soft prompt waits a week
    const until = Date.now() + (status === 'prompt' ? 7 : 1) * DAY_MS;
    try {
      localStorage.setItem(DISMISS_KEY, String(until));
    } catch {
      // ignore
    }
    setDismissed(true);
  }

  if (!enabled || dismissed || status === 'granted' || status === 'unknown') {
    return null;
  }

  const android = isAndroid();
  const problem = status === 'denied' || status === 'unavailable';

  const title = problem
    ? status === 'denied'
      ? 'Location access is off'
      : 'Location is unavailable'
    : 'Check location access';

  const body = problem
    ? 'Automatic clock-in by geofence will not fire, so campus time may go unrecorded.'
    : 'Geofence automations need location access. Run a quick check so you know they will fire.';

  const steps = android
    ? 'Settings → Location → On, and allow location for your browser and automation app.'
    : 'Settings → Privacy & Security → Location Services → On. Then set Shortcuts and Safari Websites to “While Using”.';

  return (
    <div className="mb-4">
      <div
        className={`glass-card border px-4 py-3 shadow-sm ${
          problem ? 'border-[#F87171]/40 bg-[#FEF2F2]/85' : 'border-white/85 bg-white/80'
        }`}
        role={problem ? 'alert' : 'status'}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
              problem ? 'bg-[#F87171]/20 text-[#B91C1C]' : 'bg-[#FBBF24]/20 text-[#18181B]'
            }`}
          >
            {problem ? <MapPinOff className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#18181B]">{title}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-[#6E6A63]">{body}</p>
            {problem && (
              <p className="mt-1.5 text-[11px] leading-snug text-[#18181B]">{steps}</p>
            )}
            <p className="mt-1.5 text-[11px] leading-snug text-[#6E6A63]">
              Tip: add a Wi-Fi trigger as a backup to the geofence.
            </p>

            <button
              type="button"
              onClick={runCheck}
              disabled={checking}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#18181B] px-3 py-1.5 text-[11px] font-semibold text-[#F5F0E6] transition hover:bg-[#18181B]/85 disabled:opacity-60"
            >
              <MapPin className="h-3 w-3" />
              <span>{checking ? 'Checking…' : problem ? 'Check again' : 'Check location'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss location warning"
            className="text-[#6E6A63] hover:text-[#18181B]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
