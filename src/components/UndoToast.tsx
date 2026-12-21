'use client';

import { RotateCcw, X } from 'lucide-react';

interface UndoToastProps {
  visible: boolean;
  busy: boolean;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({
  visible,
  busy,
  onUndo,
  onDismiss,
}: UndoToastProps) {
  if (!visible) return null;

  return (
    <div className="fixed bottom-5 left-1/2 z-40 w-[calc(100%-2rem)] max-w-[428px] -translate-x-1/2">
      <div className="glass-card relative overflow-hidden border border-white/80 bg-[#18181B]/90 px-4 py-3 text-[#F5F0E6] shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium">Session clocked out</p>
            <p className="text-[11px] text-[#F5F0E6]/70">
              Tap Undo within 6 seconds to restore the previous state.
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#34D399] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#34D399]/90 disabled:opacity-60"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{busy ? '...' : 'Undo'}</span>
            </button>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#F5F0E6]/70 hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 6-second countdown bar */}
        <div
          className="absolute bottom-0 left-0 right-0 h-[2.5px] origin-left bg-[#34D399]"
          style={{ animation: 'shrinkLinear 6s linear forwards' }}
        />
      </div>
    </div>
  );
}
