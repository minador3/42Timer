'use client';

import { LogOut, SlidersHorizontal } from 'lucide-react';
import type { Campus, User } from '@/types';
import { formatHeaderDate } from '@/lib/utils/time';

interface TopHeaderProps {
  user: User;
  campus: Campus;
  nowMs: number;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function TopHeader({
  user,
  campus,
  nowMs,
  onOpenSettings,
  onLogout,
}: TopHeaderProps) {
  const todayFormatted = formatHeaderDate(campus.timezone || 'Asia/Dubai', nowMs);

  return (
    <header className="mb-4 flex items-center justify-between gap-2 lg:col-span-12 lg:row-start-1 lg:mb-0">
      <div className="min-w-0">
        <p className="micro-label text-[10px] font-bold text-[#6E6A63]">
          {todayFormatted}
        </p>
        <div className="mt-1 flex items-center gap-2">
          <div className="glass-pill flex items-center gap-2 rounded-full px-2.5 py-1">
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
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          aria-label="Open Settings"
          className="glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[#18181B] transition hover:bg-white/85 active:scale-95"
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
