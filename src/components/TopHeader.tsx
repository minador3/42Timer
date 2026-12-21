'use client';

import { LogOut, SlidersHorizontal } from 'lucide-react';
import type { Campus, User } from '@/types';
import { formatHeaderDate } from '@/lib/utils/time';

interface TopHeaderProps {
  user: User;
  campus: Campus;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function TopHeader({
  user,
  campus,
  onOpenSettings,
  onLogout,
}: TopHeaderProps) {
  const todayFormatted = formatHeaderDate(campus.timezone || 'Asia/Dubai');
  const initials = (user.display_name || user.login).slice(0, 2).toUpperCase();

  return (
    <header className="mb-4 flex items-center justify-between gap-2 lg:col-span-12 lg:row-start-1">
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
