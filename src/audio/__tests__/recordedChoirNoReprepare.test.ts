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
import { getRecordedSource, releaseRecordedSource, setRecordedBuilder } from '../recordedChoir/loader.ts';
import { getRecordedStatus, subscribeRecordedStatus } from '../recordedChoir/status.ts';
import { QUIET_BUDGET_MS } from '../recordedChoir/voice.ts';
import { createEngine } from '../engine.ts';
import type { PlaybackEngine, Timeline } from '../types.ts';
import { FakeBufferSource, FakeContext } from './fakeAudio.ts';
import { FakeBuilder } from './fakeRecordedBuilder.ts';

vi.setConfig({ testTimeout: 60_000 });
const RECORDED = 'recorded-choir-baseline';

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
  builder = new FakeBuilder(speed, { run: 3 });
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

  it.each([1, 2])('a builder at %s x real time: no Preparing and no pause once sound has started; the whole hymn plays', async (speed) => {
    await setup(speed);
    // Preparing is allowed before the first sound: the player waits until the builder is far enough ahead for its speed.
    await drive(engine.play(), 400);
    const soundAt = clock;
    log = [];
    const before = recordedSources().length;
    await step(60);
    expect(preparingAfterSound(soundAt)).toBe(0);
    expect(builder.starts).toBe(1);
    expect(recordedSources().length - before).toBeGreaterThan(150);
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
    const second = new FakeBuilder(8, { run: 3 });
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

  it('a builder that falls behind after the start: no Preparing, a visible and bounded catch-up each time, sound resumes and the hymn plays to its end', async () => {
    await setup(8);
    await drive(engine.play());
    const soundAt = clock;
    builder.speed = 0.4;
    const states: { t: number; phase: string }[] = [];
    const stop = subscribeRecordedStatus(() => states.push({ t: clock, phase: getRecordedStatus().phase }));
    // Silence is the time between the end of the last sound and the start of the next one: measured on the audio clock.
    const before = recordedSources().length;
    let silent = 0;
    let longest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      await step(0.025);
      const sounding = recordedSources().some((s) => s.starts.length > 0 && (s.starts[0]?.when ?? 0) <= ctx.currentTime && (s.starts[0]?.when ?? 0) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0) > ctx.currentTime && !s.stops.some((x) => x <= ctx.currentTime));
      silent = sounding ? 0 : silent + 0.025;
      longest = Math.max(longest, silent);
    }
    stop();
    expect(preparingAfterSound(soundAt)).toBe(0);
    // Sound resumed after the slow stretch (not a hymn that stopped), and no silence went on beyond the catch-up budget plus a note.
    expect(recordedSources().length - before).toBeGreaterThan(100);
    expect(longest).toBeLessThan(QUIET_BUDGET_MS / 1000 + 2);
    // Every long silence was explained on screen.
    expect(states.some((e) => e.phase === 'catching-up')).toBe(true);
    expect(states.some((e) => e.phase === 'preparing')).toBe(false);
    builder.speed = 8;
    await step(60);
    expect(getRecordedStatus().phase).toBe('ready');
  });
});
