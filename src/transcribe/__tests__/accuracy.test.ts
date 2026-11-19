import { describe, expect, it } from 'vitest';
import { analyse } from '../segment.ts';
import { addNoise, melody, rng, SR } from './signals.ts';
import type { Step, Voice } from './signals.ts';

interface Scores {
  notes: number;
  found: number;
  pitchOk: number;
  onsetOk: number;
  durationOk: number;
  extra: number;
}

/** Random melodies with seeded steps up to a fifth, 0.3 to 0.9 s notes and short rests. */
function randomMelody(seed: number, count: number): Step[] {
  const random = rng(seed);
  const steps: Step[] = [];
  let midi = 55 + Math.floor(random() * 14);
  for (let i = 0; i < count; i++) {
    const jump = [-7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7][Math.floor(random() * 12)]!;
    const before = midi;
    midi = Math.min(79, Math.max(48, midi + jump));
    // Same pitch twice in a row needs a pause: without one it is a single held note (see README limits).
    if (midi === before && steps.length > 0 && steps[steps.length - 1]!.midi !== null) steps.push({ midi: null, seconds: 0.15 });
    steps.push({ midi, seconds: 0.3 + random() * 0.6 });
    if (random() < 0.3) steps.push({ midi: null, seconds: 0.15 + random() * 0.3 });
  }
  return steps;
}

function score(runs: number, voice: Voice, noiseRms: number): Scores {
  const total: Scores = { notes: 0, found: 0, pitchOk: 0, onsetOk: 0, durationOk: 0, extra: 0 };
  for (let run = 0; run < runs; run++) {
    const steps = randomMelody(100 + run, 8);
    let signal = melody(steps, voice);
    if (noiseRms > 0) signal = addNoise(signal, noiseRms, 50 + run);
    const events = analyse(signal, SR).events;
    const truth: { midi: number; start: number; length: number }[] = [];
    let at = 0;
    for (const s of steps) {
      if (s.midi !== null) truth.push({ midi: s.midi, start: at, length: s.seconds });
      at += s.seconds;
    }
    total.notes += truth.length;
    const used = new Set<number>();
    for (const t of truth) {
      const index = events.findIndex((e, i) => !used.has(i) && Math.abs(e.startSec - t.start) < 0.1);
      if (index < 0) continue;
      used.add(index);
      const e = events[index]!;
      total.found += 1;
      if (e.midi === t.midi) total.pitchOk += 1;
      if (Math.abs(e.startSec - t.start) < 0.06) total.onsetOk += 1;
      if (Math.abs(e.endSec - e.startSec - t.length) < Math.max(0.08, 0.2 * t.length)) total.durationOk += 1;
    }
    total.extra += events.length - used.size;
  }
  return total;
}

const rate = (a: number, b: number): number => a / b;

describe('accuracy on seeded random melodies (D-065)', () => {
  it('clean sung vowel: every note found with the right pitch, onset and length', () => {
    const s = score(20, {}, 0);
    expect(rate(s.found, s.notes)).toBeGreaterThanOrEqual(0.98);
    expect(rate(s.pitchOk, s.notes)).toBeGreaterThanOrEqual(0.98);
    expect(rate(s.onsetOk, s.notes)).toBeGreaterThanOrEqual(0.95);
    expect(rate(s.durationOk, s.notes)).toBeGreaterThanOrEqual(0.95);
    expect(s.extra).toBeLessThanOrEqual(1);
  });
  it('with +/-40 cent vibrato', () => {
    const s = score(20, { vibratoCents: 40, vibratoHz: 5.5 }, 0);
    expect(rate(s.pitchOk, s.notes)).toBeGreaterThanOrEqual(0.95);
    expect(rate(s.onsetOk, s.notes)).toBeGreaterThanOrEqual(0.9);
    expect(s.extra).toBeLessThanOrEqual(2);
  });
  it('with background noise at about 20 dB signal to noise', () => {
    const s = score(20, {}, 0.02);
    expect(rate(s.pitchOk, s.notes)).toBeGreaterThanOrEqual(0.95);
    expect(rate(s.onsetOk, s.notes)).toBeGreaterThanOrEqual(0.9);
    expect(s.extra).toBeLessThanOrEqual(2);
  });
  it('with vibrato and noise together', () => {
    const s = score(20, { vibratoCents: 40, vibratoHz: 5.5 }, 0.03);
    expect(rate(s.pitchOk, s.notes)).toBeGreaterThanOrEqual(0.9);
    expect(s.extra).toBeLessThanOrEqual(3);
  });
});
