// Fundamental-frequency detection for one monophonic frame (D-065). A pure-TypeScript YIN
// (de Cheveigne and Kawahara, 2002): cumulative-mean-normalised difference function, absolute
// threshold, parabolic interpolation. No dependencies, no Web Audio, so it runs in tests on
// synthesised signals. YIN takes the first dip under the threshold and then walks to its local
// minimum, so a strong second or third harmonic is not mistaken for the fundamental, and the
// "sub-octave" dips at 2T, 3T are never reached because the first dip wins.

export interface PitchEstimate {
  /** Hertz. */
  frequency: number;
  /** 0..1; 1 is a perfectly periodic frame. Equal to 1 minus the normalised difference at the period. */
  clarity: number;
}

export interface PitchOptions {
  minFrequency?: number;
  maxFrequency?: number;
  /** YIN absolute threshold: a dip below it is a period. Lower is stricter. Default 0.15. */
  threshold?: number;
}

export const DEFAULT_MIN_FREQUENCY = 70;
export const DEFAULT_MAX_FREQUENCY = 1100;

/**
 * Estimates the fundamental of `frame`, or null when no period is found. The frame must hold at
 * least two periods of the lowest frequency wanted plus the longest lag searched.
 */
export function detectPitch(frame: Float32Array, sampleRate: number, options: PitchOptions = {}): PitchEstimate | null {
  const minFrequency = options.minFrequency ?? DEFAULT_MIN_FREQUENCY;
  const maxFrequency = options.maxFrequency ?? DEFAULT_MAX_FREQUENCY;
  const threshold = options.threshold ?? 0.15;
  const maxLag = Math.min(Math.floor(sampleRate / minFrequency), Math.floor(frame.length / 2) - 1);
  const minLag = Math.max(2, Math.floor(sampleRate / maxFrequency));
  if (maxLag <= minLag + 1) return null;
  const window = frame.length - maxLag;

  // Difference function d(tau) = sum (x[i] - x[i + tau])^2, then its cumulative-mean normalisation.
  const normalised = new Float32Array(maxLag + 1);
  normalised[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < window; i++) {
      const delta = frame[i]! - frame[i + tau]!;
      sum += delta * delta;
    }
    running += sum;
    normalised[tau] = running === 0 ? 1 : (sum * tau) / running;
  }

  let tau = minLag;
  let found = -1;
  while (tau <= maxLag) {
    if (normalised[tau]! < threshold) {
      while (tau + 1 <= maxLag && normalised[tau + 1]! < normalised[tau]!) tau++;
      found = tau;
      break;
    }
    tau++;
  }
  if (found < 0) return null;

  // Parabolic interpolation around the dip for a sub-sample period.
  let period = found;
  if (found > 1 && found < maxLag) {
    const a = normalised[found - 1]!;
    const b = normalised[found]!;
    const c = normalised[found + 1]!;
    const denominator = a - 2 * b + c;
    if (denominator !== 0) period = found + (a - c) / (2 * denominator);
  }
  const frequency = sampleRate / period;
  if (!Number.isFinite(frequency) || frequency < minFrequency * 0.9 || frequency > maxFrequency * 1.1) return null;
  return { frequency, clarity: Math.max(0, Math.min(1, 1 - normalised[found]!)) };
}

/** MIDI note number as a real number (69 = A4 = 440 Hz). */
export function frequencyToMidi(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
