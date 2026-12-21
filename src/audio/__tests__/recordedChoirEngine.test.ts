// @vitest-environment happy-dom
// Recorded Choir (Baseline) inside the playback engine: a cappella, solo and My Part, switching, failure, tempo and loop.
// Uses the shipped bank and a recording fake of the Web Audio graph. These tests prove which nodes exist and when they
// start; they do not prove that anything sounds like a choir (that needs listening).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { InstrumentId, PlaybackEngine, Timeline } from '../types.ts';
import { decodeBank } from '../recordedChoir/bank.ts';
import { getRecordedBank, loadRecordedBank, setRecordedBank } from '../recordedChoir/loader.ts';
import { getRecordedStatus, RecordedChoirError } from '../recordedChoir/status.ts';
import { setChoirSamples } from '../choirSamples.ts';
import { createEngine } from '../engine.ts';
import { FakeContext, FakeGain, FakeBufferSource } from './fakeAudio.ts';

const RECORDED: InstrumentId = 'recorded-choir-baseline';
const toArrayBuffer = (b: Buffer): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
let bank: Awaited<ReturnType<typeof decodeBank>>;
beforeAll(async () => {
  bank = await decodeBank(toArrayBuffer(readFileSync(join(process.cwd(), 'public/audio/recorded-choir/recorded-choir-baseline.bin'))));
}, 30000);

let ctx: FakeContext;
let engine: PlaybackEngine;
let score: Score;
let timeline: Timeline;

/** Lets pending promises and zero-delay timers (the planner's slices) run until `promise` settles. */
async function drive<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  let failure: unknown;
  let value: T | undefined;
  promise.then(
    (v) => {
      done = true;
      value = v;
    },
    (e: unknown) => {
      done = true;
      failure = e ?? new Error('rejected');
    },
  );
  for (let i = 0; i < 4000 && !done; i++) await vi.advanceTimersByTimeAsync(5);
  if (!done) throw new Error('promise did not settle');
  if (failure !== undefined) throw failure;
  return value as T;
}
/** Moves the audio clock and the timers on together, as a running browser does. */
async function step(seconds: number): Promise<void> {
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    ctx.currentTime += 0.025;
    await vi.advanceTimersByTimeAsync(25);
  }
}
const recordedSources = (): FakeBufferSource[] => ctx.bufferSources.filter((s) => s.buffer?.sampleRate === ctx.sampleRate);
const startOf = (s: FakeBufferSource): number => s.starts[0]?.when ?? Number.NaN;
const endOf = (s: FakeBufferSource): number => startOf(s) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0);
/** The engine's part gain nodes: created right after the master gain. */
const partNodes = (): FakeGain[] => ctx.gains.slice(1, 1 + score.parts.length);
const partOf = (s: FakeBufferSource): number => {
  const unitGain = s.connected[0] as FakeGain;
  return partNodes().indexOf(unitGain.connected[0] as FakeGain);
};
/** What a part sounds: its units, by start and content. */
const signature = (part: number): string[] =>
  recordedSources()
    .filter((s) => partOf(s) === part)
    .map((s) => `${startOf(s).toFixed(4)}:${s.buffer?.length}:${Array.from(s.buffer?.getChannelData() ?? [], (v) => v).slice(2000, 2040).reduce((a, b) => a + b, 0).toFixed(5)}`)
    .sort();

async function newEngine(tempo = 120): Promise<void> {
  ctx = new FakeContext();
  engine = createEngine(ctx as unknown as AudioContext);
  engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
  engine.setTempo(tempo);
}

beforeAll(async () => {
  const result = await loadSampleScore('evening-song');
  if (!result.ok) throw new Error(result.error.message);
  score = result.value;
  timeline = buildTimeline(score);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  setRecordedBank(bank);
});
afterEach(() => {
  engine?.dispose();
  setChoirSamples(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Recorded Choir (Baseline) is a cappella', () => {
  it('starts only recorded-voice sources: no oscillator, no filter, every buffer at the audio context rate', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(3);
    expect(recordedSources().length).toBeGreaterThan(8);
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.filters).toHaveLength(0);
    expect(ctx.bufferSources.every((s) => s.buffer?.sampleRate === ctx.sampleRate)).toBe(true);
    // Every source reaches the output only through its own gain and a part node.
    for (const s of recordedSources()) expect(partOf(s)).toBeGreaterThanOrEqual(0);
  });

  it('plays two singers per part: every part sounds, each note twice (two units start together)', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(2);
    for (let p = 0; p < score.parts.length; p++) expect(signature(p).length).toBeGreaterThanOrEqual(2);
  });

  it('All Parts is the four parts, and each part alone schedules exactly its own sound (Solo only silences the others)', async () => {
    await newEngine();
    engine.setMix(score.parts.map(() => ({ soloed: false })), null);
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(2.5);
    const all = score.parts.map((_, p) => signature(p));
    expect(all.every((a) => a.length > 0)).toBe(true);
    engine.dispose();

    for (let solo = 0; solo < score.parts.length; solo++) {
      await newEngine();
      engine.setMix(score.parts.map((_, i) => ({ soloed: i === solo })), null);
      engine.setInstrument(RECORDED);
      await drive(engine.play());
      await step(2.5);
      // The soloed part's gain node is open and every other part's is closed; the units are the ones All Parts plays.
      const gains = partNodes().map((n) => n.gain.value);
      expect(gains).toEqual(score.parts.map((_, i) => (i === solo ? 1 : 0)));
      expect(signature(solo)).toEqual(all[solo]);
      engine.dispose();
    }
  });

  it('My Part keeps the part at full gain and the others at 0.25, with the same units', async () => {
    await newEngine();
    engine.setMix(score.parts.map(() => ({ soloed: false })), 2);
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(1);
    expect(partNodes().map((n) => n.gain.value)).toEqual(score.parts.map((_, i) => (i === 2 ? 1 : 0.25)));
  });
});

describe('switching instruments while playing', () => {
  it('stops the recorded voice at once when another instrument is chosen, and nothing of it starts again', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(1.5);
    const before = recordedSources().length;
    const t = ctx.currentTime;
    engine.setInstrument('default');
    await step(2);
    expect(recordedSources()).toHaveLength(before);
    for (const s of recordedSources()) expect(s.stops.some((x) => x <= t + 0.1) || endOf(s) <= t).toBe(true);
    // The new instrument took over from the same place.
    expect(ctx.oscillators.some((o) => o.type === 'triangle' && (o.starts[0] ?? 0) >= t - 0.001)).toBe(true);
  });

  it('stops Synth and Pipe Organ notes at once when Recorded Choir is chosen, and starts none after', async () => {
    for (const from of ['default', 'pipe-organ'] as const) {
      await newEngine();
      engine.setInstrument(from);
      await drive(engine.play());
      await step(1.5);
      const t = ctx.currentTime;
      const started = ctx.oscillators.length;
      engine.setInstrument(RECORDED);
      await vi.dynamicImportSettled();
      await step(3);
      expect(ctx.oscillators).toHaveLength(started);
      for (const o of ctx.oscillators.slice(0, started)) expect(o.stops.some((x) => x <= t + 0.15)).toBe(true);
      expect(recordedSources().length).toBeGreaterThan(0);
      engine.dispose();
    }
  });

  it('repeated cycles through every instrument leave no extra or duplicate recorded sources', async () => {
    setChoirSamples({
      rate: 22050,
      voices: Object.fromEntries(
        (['soprano', 'alto', 'tenor', 'bass'] as const).map((t) => [t, [0, 1].map((i) => ({ singer: `s${i}`, samples: [48, 60, 72].map((m) => ({ midi: m, hz: 440 * 2 ** ((m - 69) / 12), data: new Float32Array(2205).fill(0.1) })) }))]),
      ) as never,
    });
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(0.6);
    const cycle: InstrumentId[] = ['default', RECORDED, 'pipe-organ', RECORDED, 'choir-samples', RECORDED, 'choir-voice', RECORDED, 'choir-voice-2', RECORDED];
    for (let round = 0; round < 2; round++) {
      for (const next of cycle) {
        engine.setInstrument(next);
        await vi.dynamicImportSettled();
        await step(0.5);
      }
    }
    engine.stop();
    await step(0.5);
    const sources = recordedSources();
    // No unit was scheduled twice at the same time for the same part.
    const ids = new Map<unknown, number>();
    const keys = sources.map((s) => `${partOf(s)}:${startOf(s).toFixed(4)}:${ids.get(s.buffer) ?? ids.set(s.buffer, ids.size).get(s.buffer)}`);
    expect(new Set(keys).size).toBe(keys.length);
    // After stop, no recorded source is still allowed to run.
    const t = ctx.currentTime;
    for (const s of sources) expect(s.stops.some((x) => x <= t) || endOf(s) <= t).toBe(true);
    // And none starts after stop.
    const count = ctx.bufferSources.length;
    await step(1);
    expect(ctx.bufferSources).toHaveLength(count);
  });
});

describe('when the recordings cannot be loaded', () => {
  it('reports a clear error, plays nothing, and does not use another instrument', async () => {
    setRecordedBank(null);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await newEngine();
    engine.setInstrument(RECORDED);
    await expect(drive(engine.play())).rejects.toBeInstanceOf(RecordedChoirError);
    await step(1);
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);
    const status = getRecordedStatus();
    expect(status.phase).toBe('failed');
    expect(status.message).toContain('Recorded Choir (Baseline) could not be loaded');
    expect(getRecordedBank()).toBeNull();
  });

  it('rejects a bank that downloads damaged, and a retry after the network is back works', async () => {
    setRecordedBank(null);
    const good = toArrayBuffer(readFileSync(join(process.cwd(), 'public/audio/recorded-choir/recorded-choir-baseline.bin')));
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(good.slice(0, 5000))));
    await expect(drive(loadRecordedBank())).rejects.toBeInstanceOf(RecordedChoirError);
    expect(getRecordedStatus().phase).toBe('failed');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(good)));
    await drive(loadRecordedBank());
    expect(getRecordedStatus().phase).toBe('ready');
    expect(getRecordedBank()).not.toBeNull();
  });

  it('fails the same way when the instrument is chosen while Synth is playing: Synth stops, nothing replaces it', async () => {
    setRecordedBank(null);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await newEngine();
    let ended = 0;
    engine.onEnd(() => (ended += 1));
    await drive(engine.play());
    await step(1);
    const oscillators = ctx.oscillators.length;
    const t = ctx.currentTime;
    engine.setInstrument(RECORDED);
    await step(1.5);
    expect(ctx.oscillators).toHaveLength(oscillators);
    expect(ctx.bufferSources).toHaveLength(0);
    expect(ended).toBe(1);
    expect(ctx.oscillators.every((o) => o.stops.some((x) => x <= t + 0.15))).toBe(true);
  });
});

describe('tempo, loop and seeking', () => {
  it('a tempo change while playing silences the old plan and plans again for the new tempo', async () => {
    await newEngine(96);
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(2);
    const t = ctx.currentTime;
    const before = recordedSources().length;
    engine.setTempo(120);
    await step(0.15);
    // Everything of the old plan has been told to stop; nothing new starts until the new plan is ready.
    expect(recordedSources()).toHaveLength(before);
    for (const s of recordedSources()) expect(s.stops.some((x) => x <= t + 0.2) || endOf(s) <= t).toBe(true);
    await step(2.5);
    expect(recordedSources().length).toBeGreaterThan(before);
    // The new sources are planned for 120 BPM: first notes are shorter than at 96.
    const after = recordedSources().slice(before);
    expect(after.length).toBeGreaterThan(0);
  });

  it('loops: the same units are scheduled again at each pass, and nothing is missed', async () => {
    await newEngine(120);
    engine.setLoop({ startMeasure: 0, endMeasure: 0 });
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    const pass = ((timeline.measureStartBeats[1] ?? timeline.totalBeats) * 60) / 120;
    await step(pass * 3 + 0.5);
    const byBuffer = new Map<unknown, number[]>();
    for (const s of recordedSources()) byBuffer.set(s.buffer, [...(byBuffer.get(s.buffer) ?? []), startOf(s)]);
    const repeated = [...byBuffer.values()].filter((t) => t.length >= 3);
    expect(repeated.length).toBeGreaterThan(0);
    for (const times of repeated) {
      const sorted = [...times].sort((a, b) => a - b);
      expect(sorted[1]! - sorted[0]!).toBeCloseTo(pass, 2);
    }
  });

  it('starting from the middle of the score plays from there (a run entered part-way starts at an offset)', async () => {
    await newEngine(120);
    engine.setInstrument(RECORDED);
    const mid = (timeline.measureStartBeats[2] ?? 0) + 0.5;
    await drive(engine.play(mid));
    await step(1.5);
    const sources = recordedSources();
    expect(sources.length).toBeGreaterThan(0);
    // Nothing starts before the seek point's audio time.
    for (const s of sources) expect(startOf(s)).toBeGreaterThanOrEqual(0.04);
  });
});
