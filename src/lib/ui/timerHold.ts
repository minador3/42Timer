export const TIMER_HOLD_MS = 1500;

export function createTimerHold(onHoldingChange: (holding: boolean) => void) {
  let hold: { owner: string; timeout: ReturnType<typeof setTimeout> } | null = null;
  let pending = false;

  return {
    start(owner: string, activate: () => Promise<void>) {
      if (hold || pending) return false;

      const timeout = setTimeout(async () => {
        pending = true;
        hold = null;
        onHoldingChange(false);
        try {
          await activate();
        } finally {
          pending = false;
        }
      }, TIMER_HOLD_MS);

      hold = { owner, timeout };
      onHoldingChange(true);
      return true;
    },

    cancel(owner?: string) {
      if (!hold || (owner !== undefined && owner !== hold.owner)) return;
      clearTimeout(hold.timeout);
      hold = null;
      onHoldingChange(false);
    },
  };
}
