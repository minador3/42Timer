'use client';

import { useEffect, useState } from 'react';
import {
  Cloud,
  CloudRain,
  CloudSun,
  LogOut,
  Navigation,
  SlidersHorizontal,
  Sun,
  Wifi,
} from 'lucide-react';
import type { Campus, User } from '@/types';
import { formatHeaderDate } from '@/lib/utils/time';

interface TopHeaderProps {
  user: User;
  campus: Campus;
  onOpenSettings: () => void;
  onOpenSimulator: () => void;
  onLogout: () => void;
}

interface WeatherState {
  tempC: number;
  code: number;
  source: 'campus' | 'gps';
}

function WeatherIcon({ code }: { code: number }) {
  if (code === 0) return <Sun className="h-3.5 w-3.5 text-[#FFCC33]" />;
  if (code <= 3) return <CloudSun className="h-3.5 w-3.5 text-[#6E6A63]" />;
  if (code >= 51) return <CloudRain className="h-3.5 w-3.5 text-[#3A9BDC]" />;
  return <Cloud className="h-3.5 w-3.5 text-[#6E6A63]" />;
}

export function TopHeader({
  user,
  campus,
  onOpenSettings,
  onOpenSimulator,
  onLogout,
}: TopHeaderProps) {
  const [weather, setWeather] = useState<WeatherState | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  async function fetchWeather(lat: number, lon: number, source: 'campus' | 'gps') {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      if (typeof data.current?.temperature_2m === 'number') {
        setWeather({
          tempC: Math.round(data.current.temperature_2m),
          code: Number(data.current.weather_code ?? 0),
          source,
        });
      }
    } catch {
      // Weather is non-critical; fail silently offline
    }
  }

  useEffect(() => {
    fetchWeather(campus.latitude, campus.longitude, 'campus');
  }, [campus.latitude, campus.longitude]);

  function handleGpsFallback() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        fetchWeather(pos.coords.latitude, pos.coords.longitude, 'gps').finally(() =>
          setLocatingGps(false)
        );
      },
      () => {
        setLocatingGps(false);
      },
      { timeout: 6000 }
    );
  }

  const todayFormatted = formatHeaderDate(campus.timezone || 'Asia/Dubai');
  const initials = (user.display_name || user.login).slice(0, 2).toUpperCase();

  return (
    <header className="mb-4 flex items-center justify-between gap-2">
      <div className="min-w-0">
        <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
          {todayFormatted}
        </p>
        <div className="mt-1 flex items-center gap-2">
          <div className="glass-pill flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5">
            {user.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatar_url}
                alt={user.login}
                className="h-6 w-6 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#18181B] text-[10px] font-medium text-[#F5F0E6]">
                {initials}
              </div>
            )}
            <span className="max-w-[100px] truncate text-xs font-medium text-[#18181B]">
              {user.login}
            </span>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="ml-0.5 text-[#6E6A63] transition hover:text-[#18181B]"
            >
              <LogOut className="h-3 w-3" />
            </button>
          </div>

          {weather && (
            <button
              type="button"
              onClick={handleGpsFallback}
              title={
                weather.source === 'gps'
                  ? 'Weather from device GPS (tap to refresh)'
                  : `${campus.name} weather (tap to use device GPS)`
              }
              className="glass-pill flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[#18181B] transition hover:bg-white/80"
            >
              <WeatherIcon code={weather.code} />
              <span className="tabular-nums font-medium">{weather.tempC}°C</span>
              <Navigation
                className={`h-2.5 w-2.5 ${
                  locatingGps
                    ? 'animate-pulse text-[#3A9BDC]'
                    : weather.source === 'gps'
                      ? 'text-[#34D399]'
                      : 'text-[#6E6A63]/60'
                }`}
              />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSimulator}
          title="Wi-Fi & Geofence Simulator"
          aria-label="Open Wi-Fi and Geofence Simulator"
          className="glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[#18181B] transition hover:bg-white/85 active:scale-95"
        >
          <Wifi className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings & iPhone Shortcuts"
          aria-label="Open Settings"
          className="glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[#18181B] transition hover:bg-white/85 active:scale-95"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
