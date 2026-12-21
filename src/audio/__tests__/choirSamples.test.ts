// @vitest-environment happy-dom
// Choir Samples (experimental): file decoding, sample choice, and isolation from the other instruments.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { PlaybackEngine } from '../types.ts';
import { MAX_SHIFT_SEMITONES, adpcmDecode, chooseSamples, decodeChoirSamples, setChoirSamples, type SampleEntry, type SampleLayer, type SampleSet } from '../choirSamples.ts';
import { createEngine } from '../engine.ts';
import { FakeContext } from './fakeAudio.ts';

const REAL_FILE = join(process.cwd(), 'public/audio/choir-samples/choir-samples.bin');
const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

const entry = (midi: number): SampleEntry => ({ midi, hz: 440 * 2 ** ((midi - 69) / 12), data: new Float32Array(2205).map((_, i) => 0.1 * Math.sin(i / 7)) });
const layer = (singer: string, pitches: number[]): SampleLayer => ({ singer, samples: pitches.map(entry) });
const synthetic = (): SampleSet => ({
  rate: 22050,
  voices: {
    soprano: [layer('a', [60, 64, 67, 72, 76]), layer('b', [60, 64, 67, 72, 76])],
    alto: [layer('a', [57, 60, 64, 67]), layer('b', [57, 60, 64, 67])],
    tenor: [layer('a', [48, 52, 55, 60]), layer('b', [48, 52, 55, 60])],
    bass: [layer('a', [40, 43, 47, 52]), layer('b', [40, 43, 47, 52])],
  },
});

/** Minimal IMA ADPCM encoder (the real one is in docs/audio/tools/samples/build_samples.py). */
function adpcmEncode(pcm: Int16Array): Uint8Array {
  const steps = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
  const adjust = [-1, -1, -1, -1, 2, 4, 6, 8];
  let pred = 0;
  let index = 0;
  const nibbles: number[] = [];
  for (const s of pcm) {
    const step = steps[index] ?? 7;
    let diff = s - pred;
    let code = 0;
    if (diff < 0) {
      code = 8;
      diff = -diff;
    }
    if (diff >= step) { code |= 4; diff -= step; }
    if (diff >= step >> 1) { code |= 2; diff -= step >> 1; }
    if (diff >= step >> 2) code |= 1;
    let d = step >> 3;
    if (code & 4) d += step;
    if (code & 2) d += step >> 1;
    if (code & 1) d += step >> 2;
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - d : pred + d));
    index = Math.max(0, Math.min(88, index + (adjust[code & 7] ?? 0)));
    nibbles.push(code);
  }
  if (nibbles.length % 2) nibbles.push(0);
  return Uint8Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[2 * i] ?? 0) | ((nibbles[2 * i + 1] ?? 0) << 4));
}

describe('ADPCM decoding', () => {
  it('reproduces a sung-range sine to better than 25 dB signal-to-noise', () => {
    const pcm = Int16Array.from({ length: 4000 }, (_, i) => Math.round(8000 * Math.sin((2 * Math.PI * 330 * i) / 22050) + 3000 * Math.sin((2 * Math.PI * 990 * i) / 22050)));
    const decoded = adpcmDecode(adpcmEncode(pcm), pcm.length);
    let signal = 0;
    let noise = 0;
    pcm.forEach((v, i) => {
      signal += (v / 32768) ** 2;
      noise += (v / 32768 - (decoded[i] ?? 0)) ** 2;
    });
    expect(10 * Math.log10(signal / noise)).toBeGreaterThan(25);
  });
});

describe('the shipped sample file', () => {
  const file = readFileSync(REAL_FILE);
  const set = decodeChoirSamples(toArrayBuffer(file));

  it('has two singers for each of the four parts, at 22.05 kHz', () => {
    expect(set.rate).toBe(22050);
    for (const type of ['soprano', 'alto', 'tenor', 'bass'] as const) {
      expect(set.voices[type]).toHaveLength(2);
      for (const l of set.voices[type]) expect(l.samples.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('has loops at one level that start and end without a jump', () => {
    for (const type of ['soprano', 'alto', 'tenor', 'bass'] as const) {
      for (const l of set.voices[type]) {
        for (const s of l.samples) {
          // Plain loop with one assertion per sample set: an expect() per sample made this test slow enough to time out.
          let sum = 0;
          let steps = 0;
          let finite = true;
          for (let i = 0; i < s.data.length; i++) {
            const v = s.data[i] ?? 0;
            if (!Number.isFinite(v)) finite = false;
            sum += v * v;
            if (i > 0) steps += Math.abs(v - (s.data[i - 1] ?? 0));
          }
          expect(finite).toBe(true);
          const rms = Math.sqrt(sum / s.data.length);
          expect(rms).toBeGreaterThan(0.07);
          expect(rms).toBeLessThan(0.13);
          // The step across the loop point is no bigger than a few ordinary steps.
          const seam = Math.abs((s.data[0] ?? 0) - (s.data[s.data.length - 1] ?? 0));
          expect(seam).toBeLessThan((steps / (s.data.length - 1)) * 6 + 0.01);
        }
      }
    }
  });

  it('keeps the four parts in order of pitch', () => {
    const centre = (type: 'soprano' | 'alto' | 'tenor' | 'bass'): number => {
      const all = set.voices[type].flatMap((l) => l.samples.map((s) => s.midi));
      return all.reduce((a, b) => a + b, 0) / all.length;
    };
    expect(centre('bass')).toBeLessThan(centre('alto'));
    expect(centre('tenor')).toBeLessThan(centre('soprano'));
  });

  it('rejects a damaged file instead of playing noise', () => {
    expect(() => decodeChoirSamples(new ArrayBuffer(4))).toThrow();
    const truncated = toArrayBuffer(file.subarray(0, 5000));
    expect(() => decodeChoirSamples(truncated)).toThrow();
  });
});

describe('chooseSamples', () => {
  const layers = [layer('a', [60, 64, 67]), layer('b', [62, 66])];
  it('uses each singer\'s nearest recorded pitch and reports the shift', () => {
    const { choices, outOfRange } = chooseSamples(layers, 440 * 2 ** ((65 - 69) / 12));
    expect(outOfRange).toBe(false);
    expect(choices.map((c) => [c.layer, c.sample.midi])).toEqual([[0, 64], [1, 66]]);
    expect(choices.map((c) => Math.round(c.shift * 100) / 100)).toEqual([1, -1]);
  });
  it('leaves out a singer whose nearest sample is beyond the limit while another is within it', () => {
    const { choices, outOfRange } = chooseSamples([layer('a', [60]), layer('b', [67])], 440);
    expect(outOfRange).toBe(false);
    expect(choices.map((c) => c.layer)).toEqual([1]);
    const high = chooseSamples([layer('a', [60]), layer('b', [70])], 440 * 2 ** ((72 - 69) / 12));
    expect(high.outOfRange).toBe(false);
    expect(high.choices.map((c) => c.layer)).toEqual([1]);
  });
  it('falls back to the closest sample and flags it when nothing is within the limit', () => {
    const { choices, outOfRange } = chooseSamples([layer('a', [60]), layer('b', [62])], 440 * 2 ** ((80 - 69) / 12));
    expect(outOfRange).toBe(true);
    expect(choices).toHaveLength(1);
    expect(Math.abs(choices[0]?.shift ?? 0)).toBeGreaterThan(MAX_SHIFT_SEMITONES);
  });
});

describe('Choir Samples in the engine', () => {
  let ctx: FakeContext;
  let engine: PlaybackEngine;
  let score: Score;
  const step = (seconds: number): void => {
    for (let i = 0; i < seconds / 0.025; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    setChoirSamples(synthetic());
    const result = await loadSampleScore('evening-song');
    if (!result.ok) throw new Error(result.error.message);
    score = result.value;
    ctx = new FakeContext();
    engine = createEngine(ctx as unknown as AudioContext);
    engine.load(buildTimeline(score), score.parts.length, score.parts.map((p) => p.voice));
    engine.setTempo(120);
  });
  afterEach(() => {
    engine.dispose();
    setChoirSamples(null);
    vi.useRealTimers();
  });

  it('is voices only: recorded-sample sources and nothing else, no oscillator of any kind', async () => {
    engine.setInstrument('choir-samples');
    await vi.dynamicImportSettled();
    await engine.play();
    step(2);
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources.length).toBeGreaterThan(0);
    expect(ctx.bufferSources.every((s) => s.buffer !== null && s.loop)).toBe(true);
  });

  it('tunes every layer to the written frequency: playback rate is note frequency over the sample\'s own pitch', async () => {
    engine.setInstrument('choir-samples');
    await vi.dynamicImportSettled();
    await engine.play();
    step(1);
    const rates = ctx.bufferSources.map((s) => s.playbackRate.value);
    expect(rates.length).toBeGreaterThan(0);
    // The nearest sample is within MAX_SHIFT_SEMITONES for this score, so the rate stays within that many semitones.
    for (const r of rates) expect(Math.abs(12 * Math.log2(r))).toBeLessThanOrEqual(MAX_SHIFT_SEMITONES + 0.05);
  });

  it('starts no recorded-sample source after another instrument is chosen, and the other instrument is independent', async () => {
    engine.setInstrument('choir-samples');
    await vi.dynamicImportSettled();
    await engine.play();
    step(0.6);
    const before = ctx.bufferSources.length;
    expect(before).toBeGreaterThan(0);
    engine.setInstrument('pipe-organ');
    step(1);
    expect(ctx.bufferSources).toHaveLength(before);
    expect(ctx.oscillators.some((o) => o.type === 'sine')).toBe(true);
    expect(ctx.oscillators.every((o) => o.type !== 'sawtooth')).toBe(true);
    // Choosing Synth and back to Choir Samples works and never starts a synthesised choir oscillator.
    engine.setInstrument('default');
    step(0.5);
    engine.setInstrument('choir-samples');
    await vi.dynamicImportSettled();
    step(1);
    expect(ctx.bufferSources.length).toBeGreaterThan(before);
    expect(ctx.oscillators.every((o) => o.type !== 'sawtooth')).toBe(true);
  });

  it('schedules each note with an envelope that starts and ends at zero (no click) and stops its sources', async () => {
    engine.setInstrument('choir-samples');
    await vi.dynamicImportSettled();
    await engine.play();
    step(1);
    const source = ctx.bufferSources[0];
    expect(source).toBeDefined();
    const envelope = source?.connected[0] as unknown as { gain: { events: { kind: string; value: number; time: number }[] } };
    const events = envelope.gain.events;
    expect(events[0]?.value).toBe(0);
    expect(events[events.length - 1]?.value).toBe(0);
    expect(source?.stops.length).toBeGreaterThan(0);
    expect((source?.starts[0]?.offset ?? -1)).toBeGreaterThanOrEqual(0);
  });
});
