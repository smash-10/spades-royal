const MUTE_KEY = 'spades_royal_muted';

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (isSoundMuted()) return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore
  }
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  volume = 0.08,
  delay = 0
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSoftTap(): void {
  tone(520, 0.06, 'triangle', 0.05);
}

export function playChatPop(): void {
  tone(660, 0.07, 'sine', 0.055, 0);
  tone(990, 0.09, 'triangle', 0.05, 0.045);
}

export function playCardSnap(): void {
  tone(320, 0.055, 'triangle', 0.075, 0);
  tone(860, 0.04, 'sine', 0.04, 0.012);
}

export function playTrickSweep(): void {
  tone(420, 0.09, 'sine', 0.055, 0);
  tone(630, 0.13, 'triangle', 0.06, 0.055);
}

export function playSpadesBroken(): void {
  tone(392, 0.12, 'triangle', 0.07, 0);
  tone(587.33, 0.16, 'triangle', 0.075, 0.07);
  tone(783.99, 0.24, 'sine', 0.07, 0.14);
}

export function playChipSound(): void {
  tone(1680, 0.07, 'sine', 0.06, 0);
  tone(2240, 0.09, 'triangle', 0.045, 0.025);
}

export function playDealChime(): void {
  tone(440, 0.14, 'triangle', 0.06, 0);
  tone(554.37, 0.14, 'triangle', 0.06, 0.07);
  tone(659.25, 0.22, 'sine', 0.07, 0.14);
}

export function playNilMade(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => tone(n, 0.28, 'triangle', 0.08, idx * 0.08));
}

export function playSetSound(): void {
  tone(240, 0.22, 'sawtooth', 0.055, 0);
  tone(185, 0.35, 'sawtooth', 0.06, 0.16);
}

export function playBaggedSound(): void {
  tone(310, 0.14, 'square', 0.045, 0);
  tone(260, 0.18, 'square', 0.045, 0.13);
  tone(195, 0.28, 'sawtooth', 0.05, 0.26);
}

export function playVictoryFanfare(): void {
  const chord = [523.25, 659.25, 783.99, 987.77, 1046.5];
  chord.forEach((n, i) => tone(n, 0.45, 'triangle', 0.085, i * 0.09));
}
