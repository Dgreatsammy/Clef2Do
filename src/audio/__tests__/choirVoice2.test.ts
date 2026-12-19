// @vitest-environment happy-dom
// Choir Voice 2 (trial): the tract model, loudness prediction, and isolation from the other instruments.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { PlaybackEngine } from '../types.ts';
import { VOICE_TYPES } from '../choirVoice.ts';
import { TARGET_RMS, MAX_SCALE, noteScale, predictedRms, resonanceDb, tractModel, tractResponse, UPPER_BANDWIDTH_FACTOR } from '../choirVoice2.ts';
import { createEngine } from '../engine.ts';
import { FakeContext } from './fakeAudio.ts';

const mag = (model: ReturnType<typeof tractModel>, hz: number): number => {
  const [re, im] = tractResponse(model, hz);
  return Math.hypot(re, im);
};

describe('Choir Voice 2 tract model', () => {
  it('passes the fundamental and low harmonics (the original band-pass bank cut them by 25-40 dB)', () => {
    for (const voice of VOICE_TYPES) {
      for (const vowel of ['ah', 'oo'] as const) {
        const model = tractModel(voice, vowel);
        // Well below f1 the cascade has unity gain; the original bank was at 0.02-0.05 there.
        expect(mag(model, 60)).toBeGreaterThan(0.95);
        expect(mag(model, 60)).toBeLessThan(1.05);
      }
    }
  });

  it('peaks at each of the first three formants, at about its Q above the low-frequency level', () => {
    const model = tractModel('alto', 'ah');
    // f1 800 Hz, bandwidth 80 Hz: Q 10, so about 20 dB over the level just below it.
    const peak = mag(model, 800);
    expect(peak).toBeGreaterThan(8);
    expect(peak).toBeGreaterThan(mag(model, 500) * 2);
    expect(peak).toBeGreaterThan(mag(model, 1000) * 1.5);
  });

  it('keeps the original formant frequencies and widens only the upper bandwidths', () => {
    const base = tractModel('tenor', 'ah');
    expect(base.freq).toEqual([650, 1080, 2650, 2900, 3250]);
    expect(base.bw.slice(0, 2)).toEqual([80, 90]);
    expect(base.bw[2]).toBeCloseTo(120 * UPPER_BANDWIDTH_FACTOR, 6);
  });

  it('converts bandwidth to the biquad low-pass resonance in dB', () => {
    expect(resonanceDb(800, 80)).toBeCloseTo(20, 6);
    expect(resonanceDb(350, 40)).toBeCloseTo(18.84, 2);
  });

  it('scales every pitch of every voice type to one predicted level, within the cap', () => {
    for (const voice of VOICE_TYPES) {
      const model = tractModel(voice, 'ah');
      for (const f of [98, 130, 196, 262, 330, 440, 587, 784]) {
        const scale = noteScale(model, f, 48000);
        expect(scale).toBeGreaterThan(0);
        expect(scale).toBeLessThanOrEqual(MAX_SCALE);
        if (scale < MAX_SCALE) expect(predictedRms(model, f, 48000 * 0.45) * scale).toBeCloseTo(TARGET_RMS, 6);
      }
    }
  });

  it('gives the four voice types different spectra on the same vowel', () => {
    const at = (voice: (typeof VOICE_TYPES)[number]): number => mag(tractModel(voice, 'ah'), 2800) / mag(tractModel(voice, 'ah'), 300);
    const ratios = VOICE_TYPES.map(at);
    expect(new Set(ratios.map((r) => r.toFixed(3))).size).toBe(4);
  });
});

describe('Choir Voice 2 in the engine', () => {
  let ctx: FakeContext;
  let engine: PlaybackEngine;
  let score: Score;
  const step = (seconds: number): void => {
    for (let i = 0; i < seconds / 0.025; i++) {
      ctx.currentTime += 0.025;
      vi.advanceTimersByTime(25);
    }
  };
  const lfos = (): FakeContext['oscillators'] => ctx.oscillators.filter((o) => o.type === 'sine');

  beforeEach(async () => {
    vi.useFakeTimers();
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
    vi.useRealTimers();
  });

  it('sounds only its own sawtooth voices: no Synth triangle and no Pipe Organ sine partials', async () => {
    engine.setInstrument('choir-voice-2');
    await vi.dynamicImportSettled();
    await engine.play();
    step(2);
    expect(ctx.oscillators.filter((o) => o.type === 'triangle')).toHaveLength(0);
    const saws = ctx.oscillators.filter((o) => o.type === 'sawtooth');
    expect(saws.length).toBeGreaterThan(0);
    // Three ensemble voices per note, so a multiple of three; every sine is a vibrato oscillator (3 per part).
    expect(saws.length % 3).toBe(0);
    expect(lfos()).toHaveLength(score.parts.length * 3);
    expect(lfos().every((o) => o.frequency.value < 20)).toBe(true);
  });

  it('keeps pitch exact: the ensemble spread and vibrato stay within 10 cents of the written note', async () => {
    engine.setInstrument('choir-voice-2');
    await vi.dynamicImportSettled();
    await engine.play();
    step(1);
    for (const o of ctx.oscillators.filter((x) => x.type === 'sawtooth')) {
      expect(Math.abs(o.detune.value)).toBeLessThanOrEqual(6 + 1.5 + 1e-9);
    }
  });

  it('drops its banks and vibrato oscillators when another instrument is chosen, and starts no more voices', async () => {
    engine.setInstrument('choir-voice-2');
    await vi.dynamicImportSettled();
    await engine.play();
    step(0.5);
    expect(lfos().every((o) => o.stops.length === 0)).toBe(true);
    engine.setInstrument('pipe-organ');
    expect(lfos().every((o) => o.stops.length === 1)).toBe(true);
    const before = ctx.oscillators.length;
    step(1);
    expect(ctx.oscillators.slice(before).some((o) => o.type === 'sawtooth')).toBe(false);
  });

  it('switching between the two Choir Voices replaces one bank set with the other, never both', async () => {
    engine.setInstrument('choir-voice');
    await vi.dynamicImportSettled();
    await engine.play();
    step(0.3);
    const v1 = lfos();
    expect(v1).toHaveLength(score.parts.length);
    engine.setInstrument('choir-voice-2');
    await vi.dynamicImportSettled();
    expect(v1.every((o) => o.stops.length === 1)).toBe(true);
    expect(lfos().filter((o) => o.stops.length === 0)).toHaveLength(score.parts.length * 3);
  });
});
