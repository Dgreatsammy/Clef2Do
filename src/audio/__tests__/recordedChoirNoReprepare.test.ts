// @vitest-environment happy-dom
// Regression: an ACAPELLA that is ready must never go back to "Preparing the choir" once a Play has started to sound, and must
// not plan or build again for Pause, Resume, Stop then Play or Replay of the same score and tempo. The builder here is a fake that
// delivers a unit per note at a chosen multiple of real time, so a slow phone can be played in a test.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { BankInfo } from '../recordedChoir/bank.ts';
import type { Builder, BuilderJob, BuilderSink } from '../recordedChoir/builder.ts';
import { getRecordedSource, releaseRecordedSource, setRecordedBuilder } from '../recordedChoir/loader.ts';
import { getRecordedStatus, subscribeRecordedStatus } from '../recordedChoir/status.ts';
import { createEngine } from '../engine.ts';
import type { PlaybackEngine, Timeline } from '../types.ts';
import { FakeBufferSource, FakeContext } from './fakeAudio.ts';

vi.setConfig({ testTimeout: 60_000 });
const RECORDED = 'recorded-choir-baseline';
const TICK_MS = 50;

/** Delivers one unit per note, in time order, `speed` seconds of music per second of wall time (all voices together). */
class FakeBuilder implements Builder {
  starts = 0;
  stops = 0;
  disposed = false;
  private active = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly plans = new Map<number, { jobs: readonly BuilderJob[]; rate: number; sink: BuilderSink; built: number; horizon: number; next: number[]; done: boolean[] }>();
  speed: number;
  constructor(speed: number) {
    this.speed = speed;
  }
  start(plan: number, jobs: readonly BuilderJob[], rate: number, sink: BuilderSink): void {
    this.starts += 1;
    this.plans.set(plan, { jobs, rate, sink, built: 0, horizon: Number.POSITIVE_INFINITY, next: jobs.map(() => 0), done: jobs.map(() => false) });
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }
  stop(plan: number): void {
    this.stops += 1;
    this.plans.delete(plan);
  }
  setHorizon(plan: number, seconds: number): void {
    const p = this.plans.get(plan);
    if (p !== undefined) p.horizon = seconds;
  }
  setActive(active: boolean): void {
    this.active = active;
  }
  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.plans.clear();
  }
  private tick(): void {
    if (!this.active) return;
    for (const [id, p] of [...this.plans]) {
      p.built = Math.min(p.horizon + 1, p.built + (this.speed * TICK_MS) / 1000);
      p.jobs.forEach((job, j) => {
        let i = p.next[j] as number;
        while (i < job.notes.length && (job.notes[i] as { start: number; duration: number }).start + (job.notes[i] as { duration: number }).duration <= p.built && (job.notes[i] as { start: number }).start <= p.horizon) {
          const n = job.notes[i] as { start: number; duration: number };
          p.sink.unit(id, { job: j, firstNote: i, noteCount: 1, start: n.start, samples: new Int16Array(Math.max(1, Math.round(n.duration * p.rate))), scale: 1e-4, file: 'fake', kind: 'fake', shift: 0 });
          i += 1;
        }
        p.next[j] = i;
        if (i >= job.notes.length && p.done[j] !== true) {
          p.done[j] = true;
          p.sink.done(id, j);
        }
      });
    }
  }
}

let ctx: FakeContext;
let engine: PlaybackEngine;
let score: Score;
let timeline: Timeline;
let builder: FakeBuilder;
let log: { t: number; phase: string }[] = [];
let clock = 0;
let unsubscribe: () => void;
const fired = new WeakSet<FakeBufferSource>();

const recordedSources = (): FakeBufferSource[] => ctx.bufferSources.filter((s) => s.buffer?.sampleRate === ctx.sampleRate);

async function step(seconds: number, advanceAudio = true): Promise<void> {
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    if (advanceAudio) ctx.currentTime += 0.025;
    clock += 25;
    for (const s of ctx.bufferSources) {
      if (fired.has(s) || s.starts.length === 0 || s.onended === null) continue;
      const natural = (s.starts[0]?.when ?? 0) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0);
      if (ctx.currentTime >= Math.min(natural, ...s.stops)) {
        fired.add(s);
        s.onended();
      }
    }
    await vi.advanceTimersByTimeAsync(25);
  }
}

/** Runs until `promise` settles (up to `limitSeconds` of fake time). */
async function drive<T>(promise: Promise<T>, limitSeconds = 120): Promise<T> {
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
  for (let i = 0; i < limitSeconds * 20 && !done; i++) await step(0.05, false);
  if (!done) throw new Error('promise did not settle');
  if (failure !== undefined) throw failure;
  return value as T;
}

async function setup(speed: number, bpm = 72): Promise<void> {
  builder = new FakeBuilder(speed);
  ctx = new FakeContext();
  setRecordedBuilder(builder, {} as BankInfo);
  engine = createEngine(ctx as unknown as AudioContext);
  engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
  engine.setTempo(bpm);
  engine.setInstrument(RECORDED);
  log = [];
}

/** Times of the status "preparing" that came after `sinceSources` recorded sources existed (i.e. after sound had started). */
const preparingAfterSound = (soundAt: number): number => log.filter((e) => e.phase === 'preparing' && e.t > soundAt).length;

beforeAll(async () => {
  // The engine imports the instrument's chunk on first use; load it here so that no test waits on a cold transform.
  await Promise.all([import('../recordedChoir/voice.ts'), import('../recordedChoir/loader.ts')]);
  const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(process.cwd(), 'public/library/lift-every-voice-and-sing-7606a3f0.mxl')))], 'lift.mxl'));
  if (!result.ok) throw new Error(result.error.message);
  score = result.value;
  timeline = buildTimeline(score);
});
beforeEach(() => {
  clock = 0;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  unsubscribe = subscribeRecordedStatus(() => log.push({ t: clock, phase: getRecordedStatus().phase }));
});
afterEach(() => {
  unsubscribe();
  engine?.dispose();
  releaseRecordedSource();
  vi.useRealTimers();
});

describe('a ready ACAPELLA does not prepare again', () => {
  it('Pause, Resume, Stop then Play and Replay start no plan and no build, and never show Preparing', async () => {
    await setup(8);
    await drive(engine.play());
    await step(6);
    expect(builder.starts).toBe(1);
    log = [];
    for (let i = 0; i < 5; i++) {
      engine.pause();
      await step(0.3);
      await drive(engine.play());
      await step(1.5);
    }
    engine.stop();
    await drive(engine.play());
    await step(2);
    // Replay of a hymn that has played to its end.
    await step(60);
    engine.stop();
    await drive(engine.play());
    await step(3);
    expect(builder.starts).toBe(1);
    expect(log.filter((e) => e.phase === 'preparing')).toEqual([]);
    expect(builder.disposed).toBe(false);
  });

  it.each([0.3, 0.5, 1])('a builder at %s x real time: no Preparing and no pause once sound has started; the whole hymn plays', async (speed) => {
    await setup(speed);
    // Preparing is allowed before the first sound: the player waits until the builder is far enough ahead for its speed.
    await drive(engine.play(), 400);
    const soundAt = clock;
    log = [];
    const before = recordedSources().length;
    await step(60);
    expect(preparingAfterSound(soundAt)).toBe(0);
    expect(builder.starts).toBe(1);
    expect(recordedSources().length - before).toBeGreaterThan(400);
    // Nothing was stopped early (a pause for a late unit would stop every sounding source), and the status stayed ready.
    expect(recordedSources().filter((s) => s.stops.some((x) => x < (s.starts[0]?.when ?? 0) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0) - 0.01))).toEqual([]);
    expect(getRecordedStatus().phase).toBe('ready');
  });

  it('a context that is suspended and resumed (the clock stops, then goes on) does not prepare again', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    log = [];
    await step(5, false);
    await step(4);
    expect(builder.starts).toBe(1);
    expect(log.filter((e) => e.phase === 'preparing')).toEqual([]);
  });

  it('a tempo change re-plans once (Preparing is allowed there, the sound has stopped); nothing else does', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    engine.setTempo(96);
    await step(0.3);
    expect(recordedSources().every((s) => s.stops.length > 0 || s.starts[0]!.when + s.buffer!.duration <= ctx.currentTime)).toBe(true);
    await step(8);
    expect(builder.starts).toBe(2);
    log = [];
    const sources = recordedSources().length;
    await step(10);
    expect(builder.starts).toBe(2);
    expect(log.filter((e) => e.phase === 'preparing')).toEqual([]);
    expect(recordedSources().length).toBeGreaterThan(sources);
  });

  it('a loop pass reuses the plan: no new build and no Preparing at the wrap', async () => {
    await setup(8, 120);
    engine.setLoop({ startMeasure: 0, endMeasure: 1 });
    await drive(engine.play());
    const soundAt = clock;
    const length = (((timeline.measureStartBeats[2] ?? timeline.totalBeats) - 0) * 60) / 120;
    await step(length * 3 + 1);
    expect(builder.starts).toBe(1);
    expect(preparingAfterSound(soundAt)).toBe(0);
    expect(recordedSources().length).toBeGreaterThan(8);
  });

  it('switching to Synth and back: the source is released, ACAPELLA prepares once (before sound) and then plays without Preparing', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    engine.setInstrument('default');
    await step(1);
    expect(getRecordedSource()).toBeNull();
    expect(builder.disposed).toBe(true);
    // Choosing ACAPELLA again loads the source (here: a new fake one) and plays from the same place.
    const second = new FakeBuilder(8);
    setRecordedBuilder(second, {} as BankInfo);
    engine.setInstrument(RECORDED);
    await step(8);
    expect(second.starts).toBe(1);
    const soundAt = ctx.bufferSources.length;
    log = [];
    await step(10);
    expect(second.starts).toBe(1);
    expect(log.filter((e) => e.phase === 'preparing')).toEqual([]);
    expect(recordedSources().length).toBeGreaterThan(soundAt - 1);
  });

  it('a builder that falls behind after the start: a quiet catch-up (no Preparing), then the hymn goes on', async () => {
    await setup(8);
    await drive(engine.play());
    const soundAt = clock;
    builder.speed = 0.4;
    await step(70);
    expect(preparingAfterSound(soundAt)).toBe(0);
    expect(getRecordedStatus().phase).toBe('ready');
    builder.speed = 8;
    await step(60);
    expect(getRecordedStatus().phase).toBe('ready');
  });
});
