export type ChimeKind = 'clock_in' | 'break' | 'clock_out' | 'quota_reached';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain = 0.06
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playAuraChime(kind: ChimeKind, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (kind === 'clock_in') {
      // Warm ascending fifth: C5 -> G5
      playTone(ctx, 523.25, 0, 0.32, 0.055);
      playTone(ctx, 783.99, 0.1, 0.45, 0.05);
    } else if (kind === 'break') {
      // Gentle mellow step: E5 -> B4
      playTone(ctx, 659.25, 0, 0.28, 0.045);
      playTone(ctx, 493.88, 0.1, 0.36, 0.045);
    } else if (kind === 'clock_out') {
      // Calming descending triad: G5 -> D5 -> B4
      playTone(ctx, 783.99, 0, 0.28, 0.045);
      playTone(ctx, 587.33, 0.09, 0.32, 0.045);
      playTone(ctx, 493.88, 0.18, 0.48, 0.04);
    } else if (kind === 'quota_reached') {
      // Luminous celebratory arpeggio
      playTone(ctx, 523.25, 0, 0.3, 0.05);
      playTone(ctx, 659.25, 0.08, 0.35, 0.05);
      playTone(ctx, 783.99, 0.16, 0.4, 0.05);
      playTone(ctx, 1046.5, 0.24, 0.65, 0.055);
    }
  } catch {
    // Ignore audio context restrictions
  }
}
