// Lightweight Web Audio API sound effects for Duolingo-style EVOLYS Academy

let cachedCtx: AudioContext | null = null;
const MUTE_KEY = 'evolys_academy_sound_muted';

export function isAcademySoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAcademySoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || isAcademySoundMuted()) return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!cachedCtx) {
    cachedCtx = new Ctx();
  }
  if (cachedCtx.state === 'suspended') {
    void cachedCtx.resume().catch(() => {});
  }
  return cachedCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delaySec = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Ignore browser autoplay restrictions cleanly
  }
}

export function playTapSound(): void {
  playTone(540, 0.07, 'triangle', 0.06, 0);
}

export function playRevealSound(): void {
  playTone(523.25, 0.1, 'sine', 0.07, 0);
  playTone(659.25, 0.12, 'sine', 0.07, 0.06);
}

export function playSuccessChime(): void {
  playTone(523.25, 0.12, 'triangle', 0.08, 0);
  playTone(659.25, 0.12, 'triangle', 0.08, 0.08);
  playTone(783.99, 0.2, 'triangle', 0.09, 0.16);
}

export function playErrorTone(): void {
  playTone(260, 0.16, 'sawtooth', 0.05, 0);
  playTone(210, 0.22, 'sawtooth', 0.05, 0.11);
}

export function playFanfare(): void {
  playTone(523.25, 0.12, 'triangle', 0.09, 0);
  playTone(659.25, 0.12, 'triangle', 0.09, 0.08);
  playTone(783.99, 0.12, 'triangle', 0.09, 0.16);
  playTone(1046.5, 0.34, 'triangle', 0.1, 0.25);
}
