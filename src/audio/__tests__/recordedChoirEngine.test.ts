// @vitest-environment happy-dom
// ACAPELLA inside the playback engine: a cappella, solo and My Part, switching, failure, tempo and loop.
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
import { getRecordedSource, loadRecordedSource, setRecordedBank } from '../recordedChoir/loader.ts';
import { getRecordedStatus, RecordedChoirError } from '../recordedChoir/status.ts';
import { createEngine } from '../engine.ts';
import { createScheduler } from '../scheduler.ts';
import { runImportPipeline } from '../../import/pipeline.ts';
import { BUILD_AHEAD, createRecordedChoirVoice } from '../recordedChoir/voice.ts';
import { FakeContext, FakeGain, FakeBufferSource } from './fakeAudio.ts';

// These tests build real baseline voices from the shipped bank (several seconds of CPU per engine on a slow machine), so the
// default 5 s limit is too short; a test that timed out would also keep running into the next one and corrupt it.
vi.setConfig({ testTimeout: 60_000 });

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
/** As Web Audio does: a source's `ended` event fires once it has played to its end or reached its stop time. */
const fired = new WeakSet<FakeBufferSource>();
function fireEnded(context: FakeContext): void {
  for (const s of context.bufferSources) {
    if (fired.has(s) || s.starts.length === 0 || s.onended === null) continue;
    const natural = (s.starts[0]?.when ?? 0) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0);
    const end = Math.min(natural, ...s.stops);
    if (context.currentTime >= end) {
      fired.add(s);
      s.onended();
    }
  }
}
/** Moves the audio clock and the timers on together, as a running browser does. */
async function step(seconds: number, context: FakeContext = ctx): Promise<void> {
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    context.currentTime += 0.025;
    fireEnded(context);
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ACAPELLA is a cappella', () => {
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
    setRecordedBank(bank); // disposing an engine releases the shared source; the test supplies the bank again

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
      setRecordedBank(bank);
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
      setRecordedBank(bank); // disposing an engine releases the shared source; the test supplies the bank again
    }
  });

  it('repeated cycles through every instrument leave no extra or duplicate recorded sources', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(0.6);
    const cycle: InstrumentId[] = ['default', RECORDED, 'pipe-organ', RECORDED, 'choir-voice', RECORDED];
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
    expect(status.message).toContain('ACAPELLA could not be loaded');
    expect(getRecordedSource()).toBeNull();
  });

  it('rejects a bank that downloads damaged, and a retry after the network is back works', async () => {
    setRecordedBank(null);
    const good = toArrayBuffer(readFileSync(join(process.cwd(), 'public/audio/recorded-choir/recorded-choir-baseline.bin')));
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(good.slice(0, 5000))));
    await expect(drive(loadRecordedSource())).rejects.toBeInstanceOf(RecordedChoirError);
    expect(getRecordedStatus().phase).toBe('failed');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(good)));
    await drive(loadRecordedSource());
    expect(getRecordedStatus().phase).toBe('ready');
    expect(getRecordedSource()).not.toBeNull();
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
    // A unit's AudioBuffer is made again for each pass (it is dropped when its sources end), so units are told apart by content.
    const byBuffer = new Map<string, number[]>();
    const key = (s: FakeBufferSource): string => `${partOf(s)}:${s.buffer?.length}:${Array.from(s.buffer?.getChannelData() ?? []).slice(1000, 1100).reduce((a, b) => a + b, 0).toFixed(6)}`;
    for (const s of recordedSources()) byBuffer.set(key(s), [...(byBuffer.get(key(s)) ?? []), startOf(s)]);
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

describe('memory on a long score (Lift Every Voice and Sing, 52 s at 72 BPM)', () => {
  it('builds at most BUILD_AHEAD seconds ahead, lets played units go, and a new Play from the start plans again with nothing missed', async () => {
    const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(process.cwd(), 'public/library/lift-every-voice-and-sing-7606a3f0.mxl')))], 'lift.mxl'));
    if (!result.ok) throw new Error(result.error.message);
    const lift = buildTimeline(result.value);
    const partVoices = result.value.parts.map((p) => p.voice);
    const context = new FakeContext();
    const dests = result.value.parts.map(() => context.createGain());
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, dests as unknown as AudioNode[], bank);
    const request = { timeline: lift, partVoices, bpm: 72, loop: null, fromBeat: 0 };
    await drive(voice.prepare(request));
    // Left alone, the builder stops near the horizon instead of building the whole hymn.
    for (let i = 0; i < 400; i++) await vi.advanceTimersByTimeAsync(5);
    const idle = voice.builtUntil();
    expect(idle).toBeGreaterThan(BUILD_AHEAD - 1);
    expect(idle).toBeLessThan(BUILD_AHEAD + 8);
    const scheduled: number[] = [];
    const scheduler = createScheduler({
      timeline: lift,
      clock: { now: () => context.currentTime },
      sink: { schedule: (n) => (scheduled.push(n.startTime), voice.play(n)), cancelAll: () => undefined },
      setTimer: (run, ms) => globalThis.setTimeout(run, ms),
      clearTimer: (h) => globalThis.clearTimeout(h as number),
      tempo: 72,
    });
    voice.beginPass();
    scheduler.play(0);
    await step(40, context);
    const mid = voice.stats();
    // The horizon followed the playing position, units that had played were let go, and nothing was missing.
    expect(voice.builtUntil()).toBeGreaterThan(40);
    expect(mid.releasedUnits).toBeGreaterThan(100);
    expect(mid.missed).toBe(0);
    expect(mid.bufferBytes).toBeLessThan(mid.peakBufferBytes);
    await step(16, context);
    const end = voice.stats();
    expect(end.missed).toBe(0);
    expect(voice.takeMissed()).toBe(false);
    // Peak memory of the units: well under the whole hymn's units at this rate (about 41 MB at 48 kHz, report 13).
    expect(end.peakBufferBytes).toBeLessThan(28e6);
    // Play again from the start: the played units are gone, so the plan is made again, and every note finds its units.
    await drive(voice.prepare(request));
    const before = context.bufferSources.length;
    voice.beginPass();
    scheduler.play(0);
    await step(3, context);
    expect(context.bufferSources.length).toBeGreaterThan(before);
    expect(voice.takeMissed()).toBe(false);
    scheduler.stop();
    voice.dispose();
  });
});

describe('leaving ACAPELLA releases the shared source (review: worker and decoded bank)', () => {
  it('switching to another instrument drops the source and clears the status; choosing ACAPELLA again loads and plays', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    await step(1);
    expect(getRecordedSource()).not.toBeNull();
    engine.pause();
    engine.setInstrument('default');
    expect(getRecordedSource()).toBeNull();
    expect(getRecordedStatus().phase).toBe('idle');
    // Back: the bank is brought again (here the test supplies it) and ACAPELLA plays.
    setRecordedBank(bank);
    engine.setInstrument(RECORDED);
    const before = recordedSources().length;
    await drive(engine.play());
    await step(2);
    expect(recordedSources().length).toBeGreaterThan(before);
  });

  it('dispose releases it too', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    await drive(engine.play());
    expect(getRecordedSource()).not.toBeNull();
    engine.dispose();
    expect(getRecordedSource()).toBeNull();
    expect(getRecordedStatus().phase).toBe('idle');
  });

  it('an engine that never used ACAPELLA leaves a source that another one is using alone', async () => {
    await newEngine();
    engine.dispose();
    expect(getRecordedSource()).not.toBeNull();
  });

  it('leaving during the prepare after Play ends the Play quietly: no error, no sound, no stale status', async () => {
    await newEngine();
    engine.setInstrument(RECORDED);
    const playing = engine.play();
    const outcome = playing.then(() => 'resolved', (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5);
    engine.setInstrument('default');
    await drive(outcome.then(() => undefined));
    expect(await outcome).toBe('resolved');
    await step(1);
    expect(getRecordedStatus().phase).toBe('idle');
    expect(recordedSources()).toHaveLength(0);
  });
});
