// Test signal generators: synthesised voices, vibrato, noise and silence. Deterministic (seeded).
import { midiToFrequency } from '../pitch.ts';

export const SR = 44100;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Voice {
  /** Relative amplitudes of harmonics 1, 2, 3, ... */
  harmonics?: number[];
  amp?: number;
  vibratoHz?: number;
  /** Peak deviation in cents. */
  vibratoCents?: number;
  /** Gradual pitch drift over the note, in cents. */
  driftCents?: number;
}

const VOWEL = [1, 0.6, 0.4, 0.25, 0.15];

/** One note, or silence when midi is null. Phase is integrated so vibrato is smooth. */
export function note(midi: number | null, seconds: number, voice: Voice = {}, detuneCents = 0): Float32Array {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  if (midi === null) return out;
  const harmonics = voice.harmonics ?? VOWEL;
  const amp = voice.amp ?? 0.4;
  const norm = harmonics.reduce((s, h) => s + Math.abs(h), 0);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const cents =
      detuneCents +
      (voice.vibratoCents ? voice.vibratoCents * Math.sin(2 * Math.PI * (voice.vibratoHz ?? 5.5) * t) : 0) +
      (voice.driftCents ? (voice.driftCents * i) / n : 0);
    const f = midiToFrequency(midi + cents / 100);
    phase += (2 * Math.PI * f) / SR;
    let s = 0;
    harmonics.forEach((h, k) => {
      s += h * Math.sin((k + 1) * phase);
    });
    const attack = Math.min(1, t / 0.03);
    const release = Math.min(1, (seconds - t) / 0.03);
    out[i] = (amp * attack * release * s) / norm;
  }
  return out;
}

export function concat(parts: Float32Array[]): Float32Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface Step {
  midi: number | null;
  seconds: number;
}

export function melody(steps: Step[], voice: Voice = {}): Float32Array {
  return concat(steps.map((s) => note(s.midi, s.seconds, voice)));
}

export function addNoise(signal: Float32Array, rms: number, seed = 1): Float32Array {
  const random = rng(seed);
  const out = new Float32Array(signal.length);
  for (let i = 0; i < out.length; i++) {
    const gaussian = (random() + random() + random() + random() - 2) * 1.7;
    out[i] = signal[i]! + gaussian * rms;
  }
  return out;
}

export function noise(seconds: number, rms: number, seed = 1): Float32Array {
  return addNoise(new Float32Array(Math.round(seconds * SR)), rms, seed);
}

/** Little-endian 16-bit PCM mono WAV, for the real-browser fake microphone. */
export function toWav(samples: Float32Array, sampleRate = SR): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return bytes;
}
