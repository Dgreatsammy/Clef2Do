// @vitest-environment happy-dom
// ACAPELLA review findings (PR #29): every wait is bounded and explained, Pause/Stop/instrument changes end a wait cleanly, a plan is only
// reused when it fits (loop on or off), the builder goes on after Pause, memory is released, and a rolling plan (a score too big to keep
// whole) and a loop over one stay inside their window. The builder is a fake that delivers units at a chosen multiple of real time.
// Times are written as numbers (not the exported constants) so that the limits themselves are what is asserted.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { BankInfo } from '../recordedChoir/bank.ts';
import { getRecordedSource, releaseRecordedSource, setRecordedBuilder } from '../recordedChoir/loader.ts';
import { getRecordedStatus, RecordedChoirError, setRecordedStatus, subscribeRecordedStatus } from '../recordedChoir/status.ts';
import { createRecordedChoirVoice } from '../recordedChoir/voice.ts';
import { createEngine } from '../engine.ts';
import { createScheduler } from '../scheduler.ts';
import type { LoopRange, PlaybackEngine, Timeline } from '../types.ts';
import { FakeBufferSource, FakeContext, FakeGain } from './fakeAudio.ts';
import { FakeBuilder, type FakeBuilderOptions } from './fakeRecordedBuilder.ts';

vi.setConfig({ testTimeout: 60_000 });
const RECORDED = 'recorded-choir-baseline';

let ctx: FakeContext;
let engine: PlaybackEngine;
let score: Score;
let timeline: Timeline;
let builder: FakeBuilder;
let clock = 0;
let log: { t: number; phase: string }[] = [];
let ended = 0;
let unsubscribe: () => void;
const fired = new WeakSet<FakeBufferSource>();

const recordedSources = (): FakeBufferSource[] => ctx.bufferSources.filter((s) => s.buffer?.sampleRate === ctx.sampleRate);
const sounding = (): boolean =>
  recordedSources().some((s) => {
    const start = s.starts[0]?.when ?? Number.POSITIVE_INFINITY;
    const end = start - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0);
    return start <= ctx.currentTime && end > ctx.currentTime && !s.stops.some((x) => x <= ctx.currentTime);
  });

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

/** Steps for `seconds` and returns the longest stretch without any sounding source (audio clock), counted from the first sound. */
async function stepMeasured(seconds: number): Promise<{ longestSilence: number }> {
  let silent = 0;
  let longest = 0;
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    await step(0.025);
    silent = sounding() ? 0 : silent + 0.025;
    longest = Math.max(longest, silent);
    // Playback ended (the error, or the end of the hymn): the silence that matters is the one before it.
    if (ended > 0) break;
  }
  return { longestSilence: longest };
}

/** Runs until `promise` settles (up to `limitSeconds` of fake time). The audio clock does not move. */
async function drive<T>(promise: Promise<T>, limitSeconds = 120): Promise<T> {
  const outcome = await settleWithin(promise, limitSeconds);
  if (outcome === null) throw new Error('promise did not settle');
  if (outcome.failure !== undefined) throw outcome.failure;
  return outcome.value as T;
}
async function settleWithin<T>(promise: Promise<T>, limitSeconds: number): Promise<{ value?: T; failure?: unknown } | null> {
  let result: { value?: T; failure?: unknown } | null = null;
  promise.then(
    (value) => (result = { value }),
    (failure: unknown) => (result = { failure: failure ?? new Error('rejected') }),
  );
  for (let i = 0; i < limitSeconds * 20 && result === null; i++) await step(0.05, false);
  return result;
}

async function setup(speed: number, options: FakeBuilderOptions = {}, bpm = 72): Promise<void> {
  builder = new FakeBuilder(speed, { run: 3, ...options });
  ctx = new FakeContext();
  setRecordedBuilder(builder, {} as BankInfo);
  engine = createEngine(ctx as unknown as AudioContext);
  engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
  engine.setTempo(bpm);
  engine.setInstrument(RECORDED);
  ended = 0;
  engine.onEnd(() => (ended += 1));
  log = [];
}

beforeAll(async () => {
  await Promise.all([import('../recordedChoir/voice.ts'), import('../recordedChoir/loader.ts')]);
  const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(process.cwd(), 'public/library/lift-every-voice-and-sing-7606a3f0.mxl')))], 'lift.mxl'));
  if (!result.ok) throw new Error(result.error.message);
  score = result.value;
  timeline = buildTimeline(score);
});
beforeEach(() => {
  clock = 0;
  ctx = new FakeContext();
  setRecordedStatus({ phase: 'idle' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  unsubscribe = subscribeRecordedStatus(() => log.push({ t: clock, phase: getRecordedStatus().phase }));
});
afterEach(() => {
  unsubscribe();
  engine?.dispose();
  releaseRecordedSource();
  vi.useRealTimers();
});

const phases = (): string[] => log.map((e) => e.phase);
/** How many times the status entered `phase` (a banner appearing), not how often it was rewritten. */
const appearances = (phase: string): number => log.filter((e, i) => e.phase === phase && log[i - 1]?.phase !== phase).length;

describe('item 1: a wait is bounded, and never silent without a message', () => {
  it('a builder that falls to 0.05x after the first sound: the music stops with the "too slow" error and Try again within the catch-up budget', async () => {
    await setup(8);
    await drive(engine.play());
    builder.speed = 0.05;
    log = [];
    const { longestSilence } = await stepMeasured(150);
    // It never says "Preparing the choir" inside the hymn, ends with the error, and the silence before it is bounded (11 s budget).
    expect(phases()).not.toContain('preparing');
    expect(getRecordedStatus().phase).toBe('failed');
    expect(getRecordedStatus().message).toMatch(/too slow/);
    expect(ended).toBeGreaterThan(0);
    expect(longestSilence).toBeLessThan(13);
  });

  it('a builder that delivers units but makes no progress (one voice stuck): ends with the error within the budget, not after minutes', async () => {
    const stuck = new Set<number>();
    await setup(8, { stuck });
    await drive(engine.play());
    stuck.add(0);
    log = [];
    const { longestSilence } = await stepMeasured(100);
    expect(getRecordedStatus().phase).toBe('failed');
    expect(ended).toBeGreaterThan(0);
    expect(longestSilence).toBeLessThan(13);
  });

  it('a builder at 0.4x (slow, but enough): each long wait is explained on screen as catching up, none is longer than the budget, and the hymn ends', async () => {
    await setup(0.4, { run: 1 });
    await drive(engine.play(), 60);
    log = [];
    const { longestSilence } = await stepMeasured(140);
    expect(phases()).not.toContain('preparing');
    expect(phases()).toContain('catching-up');
    expect(getRecordedStatus().phase).not.toBe('failed');
    expect(longestSilence).toBeLessThan(13);
    expect(ended).toBeGreaterThan(0);
  });

  it('the catch-up status clears when the music resumes', async () => {
    await setup(8);
    await drive(engine.play());
    builder.speed = 0.4;
    await step(80);
    builder.speed = 8;
    await step(30);
    expect(getRecordedStatus().phase).toBe('ready');
  });

  it('the first-sound wait: a builder under the floor (0.1x) ends with a "too slow" error and Try again after about 25 s', async () => {
    await setup(0.1);
    const outcome = await settleWithin(engine.play(), 60);
    expect(outcome?.failure).toBeInstanceOf(RecordedChoirError);
    expect((outcome?.failure as Error).message).toMatch(/too slow to prepare the choir in time/);
    expect(clock).toBeGreaterThan(24000);
    expect(clock).toBeLessThan(27000);
    expect(getRecordedStatus().phase).toBe('failed');
    // The preparing bar moved on the way (the wait is shown, not hidden).
    expect(phases()).toContain('preparing');
  });

  it('the first-sound wait: a builder above the floor (0.3x) starts after about 25 s, not after the minutes the whole-hymn estimate asks for', async () => {
    await setup(0.3, { run: 1 });
    await drive(engine.play(), 60);
    expect(clock).toBeGreaterThan(24000);
    expect(clock).toBeLessThan(27000);
    expect(getRecordedStatus().phase).toBe('ready');
  });

  it('a very fast builder is measured as fast: the first sound is not held up for the stall limit (speed read at the horizon)', async () => {
    await setup(200);
    const t0 = clock;
    await drive(engine.play());
    expect(clock - t0).toBeLessThan(3000);
  });

  it('the stall watchdog: a builder that delivers nothing ends the wait after 20 s with "no progress"', async () => {
    await setup(0);
    const outcome = await settleWithin(engine.play(), 60);
    expect((outcome?.failure as Error).message).toMatch(/no progress for 20 seconds/);
    expect(clock).toBeLessThan(21500);
    expect(getRecordedStatus().phase).toBe('failed');
  });

  it('the 4-waits-in-15-s rule: a unit that never arrives ends playback with the error, drops the plan and clears on the next successful Play', async () => {
    // Note 40 of job 0 never arrives although the voice goes on: every catch-up ends at once and the same note is missing again.
    await setup(8, { run: 1, drop: (job, note) => job === 0 && note === 40 });
    await drive(engine.play());
    log = [];
    await step(40);
    expect(getRecordedStatus().phase).toBe('failed');
    expect(getRecordedStatus().message).toMatch(/could not keep up/);
    expect(ended).toBeGreaterThan(0);
    expect(phases()).not.toContain('preparing');
    // The plan was dropped (memory) ...
    expect(builder.planCount).toBe(0);
    // ... and a later Play (here from the start, before the lost note) plans again and clears the failure.
    await drive(engine.play(0));
    expect(getRecordedStatus().phase).toBe('ready');
  });
});

describe('items 2 and 3: Stop, Pause and an instrument change during the first-sound wait', () => {
  it('Stop during the wait clears "Preparing", ends play() with false, keeps the plan and its build, and later never shows an error', async () => {
    await setup(0.5);
    const playing = engine.play();
    let result: boolean | undefined;
    void playing.then((v) => (result = v));
    await step(4, false);
    expect(getRecordedStatus().phase).toBe('preparing');
    engine.stop();
    await step(0.1, false);
    expect(result).toBe(false);
    expect(getRecordedStatus().phase).toBe('ready');
    // Nothing reappears, not even after the stall limit.
    await step(45, false);
    expect(getRecordedStatus().phase).toBe('ready');
    expect(phases().filter((p) => p === 'failed')).toEqual([]);
    expect(builder.starts).toBe(1);
    expect(builder.planCount).toBe(1);
    // The build went on (item 5): a later Play reuses the plan and starts at once.
    expect(builder.active).toBe(true);
    const t0 = clock;
    await drive(engine.play());
    expect(builder.starts).toBe(1);
    // The plan had been built on for the 50 s that passed: this wait is far shorter than the 25 s of a fresh one.
    expect(clock - t0).toBeLessThan(15000);
  });

  it('Pause during the wait does the same', async () => {
    await setup(0.5);
    const playing = engine.play();
    let result: boolean | undefined;
    void playing.then((v) => (result = v));
    await step(3, false);
    engine.pause();
    await step(0.1, false);
    expect(result).toBe(false);
    expect(getRecordedStatus().phase).toBe('ready');
    await step(30, false);
    expect(getRecordedStatus().phase).toBe('ready');
    expect(builder.starts).toBe(1);
  });

  it('a Stop is not followed by the stall error even when the builder never delivers', async () => {
    await setup(0);
    void engine.play();
    await step(5, false);
    engine.stop();
    await step(40, false);
    expect(phases()).not.toContain('failed');
    expect(getRecordedStatus().phase).toBe('ready');
  });

  it('switching to another instrument during the wait: play() resolves false (the page returns to stopped), Preparing clears, nothing sounds', async () => {
    await setup(0.5);
    const playing = engine.play();
    let result: boolean | undefined;
    void playing.then((v) => (result = v));
    await step(3, false);
    expect(getRecordedStatus().phase).toBe('preparing');
    engine.setInstrument('default');
    await step(0.1, false);
    expect(result).toBe(false);
    expect(getRecordedStatus().phase).not.toBe('preparing');
    await step(40);
    expect(recordedSources()).toHaveLength(0);
    expect(getRecordedSource()).toBeNull();
  });

  it('a Play that works resolves true', async () => {
    await setup(8);
    expect(await drive(engine.play())).toBe(true);
  });
});

describe('item 4: a plan is only reused when the loop state fits', () => {
  it('a tempo change at beat X>0 and then Loop over the default range: a new plan (and the plan of the next passes) is made, and the wrap needs no re-plan', async () => {
    await setup(8, { run: 1 });
    await drive(engine.play());
    await step(5);
    engine.setTempo(144);
    await step(6);
    const afterTempo = builder.starts;
    expect(afterTempo).toBe(2);
    engine.setLoop({ startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 });
    await step(4);
    // The plan from X for the first pass and the plan from the region start for the next ones.
    expect(builder.starts).toBe(afterTempo + 2);
    log = [];
    await step(60);
    // The wrap (about 30 s after X) re-planned nothing, was never "Preparing" and never missed a note.
    expect(builder.starts).toBe(afterTempo + 2);
    expect(phases()).not.toContain('preparing');
    expect(phases()).not.toContain('catching-up');
    // The first sources after the wrap start with the notes before X: more than one pass of sources exist.
    expect(recordedSources().length).toBeGreaterThan(300);
  });

  it('the same at voice level: the key includes the loop state', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(8, { run: 1 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, fake);
    const partVoices = score.parts.map((p) => p.voice);
    const region = { startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 };
    const noLoop = { timeline, partVoices, bpm: 96, loop: null, fromBeat: 20, lead: 1 };
    await drive(voice.prepare(noLoop));
    expect(fake.starts).toBe(1);
    await drive(voice.prepare(noLoop));
    expect(fake.starts).toBe(1);
    await drive(voice.prepare({ ...noLoop, loop: region as LoopRange }));
    expect(fake.starts).toBe(3); // a plan from beat 20 and one from the region start
    voice.dispose();
  });

  it('Resume before the beat where a mid-region seek began reuses the plan of the next passes when it is built far enough', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(30, { run: 1 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, fake);
    const partVoices = score.parts.map((p) => p.voice);
    const loop = { startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 };
    const request = { timeline, partVoices, bpm: 72, loop, fromBeat: 30, lead: 1 };
    await drive(voice.prepare(request));
    // Let the builder finish both plans.
    for (let i = 0; i < 400; i++) await vi.advanceTimersByTimeAsync(50);
    expect(fake.starts).toBe(2);
    await drive(voice.prepare({ ...request, fromBeat: 8 }));
    expect(fake.starts).toBe(2);
    voice.dispose();
    expect(fake.planCount).toBe(0);
  });
});

describe('item 5: the builder goes on after Pause and Stop', () => {
  it('a plan that is not finished goes on building while paused, so that Resume has material', async () => {
    await setup(1);
    await drive(engine.play(), 80);
    await step(2);
    const unitsAtPause = builder.units;
    engine.pause();
    expect(builder.active).toBe(true);
    await step(60, false);
    expect(builder.units).toBeGreaterThan(unitsAtPause);
    // Finished: the builder may rest, and Resume starts a plan of nothing.
    const starts = builder.starts;
    await drive(engine.play());
    expect(builder.starts).toBe(starts);
    // Resume of a plan that has not sounded yet may wait (a first-sound wait), once.
    expect(appearances('preparing')).toBeLessThan(2);
  });

  it('Stop leaves the builder on while the plan is unfinished', async () => {
    await setup(1);
    await drive(engine.play(), 80);
    engine.stop();
    expect(builder.active).toBe(true);
  });
});

describe('item 7: a tempo or loop change inside a hymn that has sounded does not show "Preparing"', () => {
  it('a tempo change resumes by itself without the banner, from the same place', async () => {
    await setup(8);
    await drive(engine.play());
    await step(5);
    log = [];
    const before = recordedSources().length;
    engine.setTempo(100);
    await step(10);
    expect(phases()).not.toContain('preparing');
    expect(recordedSources().length).toBeGreaterThan(before + 5);
    expect(getRecordedStatus().phase).toBe('ready');
  });

  it('with a slow builder the tempo change says "Waiting for the choir to catch up" and never "Preparing"', async () => {
    await setup(8);
    await drive(engine.play());
    await step(5);
    builder.speed = 0.6;
    log = [];
    engine.setTempo(100);
    await step(20);
    expect(phases()).not.toContain('preparing');
    expect(phases()).toContain('catching-up');
  });

  it('a loop change resumes by itself without the banner', async () => {
    await setup(8);
    await drive(engine.play());
    await step(5);
    log = [];
    engine.setLoop({ startMeasure: 0, endMeasure: 3 });
    await step(10);
    expect(phases()).not.toContain('preparing');
    expect(sounding() || recordedSources().length > 0).toBe(true);
  });

  it('choosing ACAPELLA while another instrument plays is a first-sound wait: Preparing is allowed, then the choir sounds', async () => {
    await setup(8);
    engine.setInstrument('default');
    await drive(engine.play());
    await step(2);
    builder = new FakeBuilder(8, { run: 3 });
    setRecordedBuilder(builder, {} as BankInfo);
    log = [];
    engine.setInstrument(RECORDED);
    await step(8);
    expect(recordedSources().length).toBeGreaterThan(0);
  });
});

describe('item 8: reuse, staleness and memory', () => {
  it('Solo and My Part changes, Pause and Resume reuse the plan: no new plan, no Preparing', async () => {
    await setup(8);
    await drive(engine.play());
    await step(3);
    log = [];
    engine.setMix(score.parts.map((_, i) => ({ muted: i !== 1, solo: i === 1 })) as never, 1);
    engine.pause();
    await drive(engine.play());
    await step(2);
    engine.setMix(score.parts.map(() => ({ muted: false, solo: false })) as never, null);
    engine.pause();
    await drive(engine.play());
    expect(builder.starts).toBe(1);
    expect(phases()).not.toContain('preparing');
  });

  it('a tempo change while paused frees the old plan at once and the next Play plans afresh', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    engine.pause();
    expect(builder.planCount).toBe(1);
    engine.setTempo(100);
    expect(builder.planCount).toBe(0);
    await drive(engine.play());
    expect(builder.starts).toBe(2);
    expect(builder.planCount).toBe(1);
  });

  it('a loop change while paused frees the old plan at once', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    engine.pause();
    engine.setLoop({ startMeasure: 0, endMeasure: 2 });
    expect(builder.planCount).toBe(0);
    await drive(engine.play());
    // The pass from the paused position, and the plan of the next passes (the position is inside the region).
    const plans = builder.planCount;
    expect(plans).toBeGreaterThan(0);
    engine.pause();
    // Setting the same value again (the page does so on mount) changes nothing.
    engine.setLoop({ startMeasure: 0, endMeasure: 2 });
    expect(builder.planCount).toBe(plans);
  });

  it('a new score while paused: the old plan is gone and nothing of it is reused', async () => {
    await setup(8);
    await drive(engine.play());
    await step(4);
    engine.pause();
    expect(builder.planCount).toBe(1);
    engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
    expect(builder.planCount).toBe(0);
    await drive(engine.play());
    expect(builder.starts).toBe(2);
  });

  it('plan ids are unique over the builder, also across voices (a late unit of an old plan can never reach a new one)', async () => {
    await setup(8);
    await drive(engine.play());
    engine.stop();
    engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
    await drive(engine.play());
    engine.setTempo(90);
    await step(3);
    expect(new Set(builder.ids).size).toBe(builder.ids.length);
    expect(builder.ids.length).toBeGreaterThanOrEqual(3);
  });

  it('memory: buffers return to zero after discard, dispose and a new load (voice level)', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(30, { run: 3 });
    const dests = [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never;
    const partVoices = score.parts.map((p) => p.voice);
    const make = (): ReturnType<typeof createRecordedChoirVoice> => createRecordedChoirVoice(context as unknown as BaseAudioContext, dests, fake);
    const request = { timeline, partVoices, bpm: 72, loop: null, fromBeat: 0, lead: 2 };
    const voice = make();
    await drive(voice.prepare(request));
    for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(50);
    expect(voice.stats().bufferBytes).toBeGreaterThan(30e6);
    voice.discard();
    expect(voice.stats().bufferBytes).toBe(0);
    expect(voice.stats().buffers).toBe(0);
    await drive(voice.prepare(request));
    for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(50);
    expect(voice.stats().bufferBytes).toBeGreaterThan(30e6);
    voice.dispose();
    expect(voice.stats().bufferBytes).toBe(0);
    expect(fake.planCount).toBe(0);
  });
});

describe('item 6: a rolling plan and a loop over it stay inside their window', () => {
  const limits = { fullBuildBytes: 5e6, rollingAhead: 8, rollingLead: 4 };

  async function whole(): Promise<number> {
    const context = new FakeContext();
    const fake = new FakeBuilder(60, { run: 3 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, fake);
    await drive(voice.prepare({ timeline, partVoices: score.parts.map((p) => p.voice), bpm: 72, loop: null, fromBeat: 0, lead: 1 }));
    for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(50);
    const bytes = voice.stats().bufferBytes;
    voice.dispose();
    return bytes;
  }

  function rolling(loop: LoopRange | null, fromBeat = 0, speed = 20): { context: FakeContext; fake: FakeBuilder; voice: ReturnType<typeof createRecordedChoirVoice>; request: Parameters<ReturnType<typeof createRecordedChoirVoice>['prepare']>[0]; scheduler: ReturnType<typeof createScheduler> } {
    const context = new FakeContext();
    const fake = new FakeBuilder(speed, { run: 3 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, fake, {}, limits);
    const scheduler = createScheduler({
      timeline,
      clock: { now: () => context.currentTime },
      sink: { schedule: (n) => voice.play(n), cancelAll: () => undefined },
      setTimer: (run, ms) => globalThis.setTimeout(run, ms),
      clearTimer: (h) => globalThis.clearTimeout(h as number),
      tempo: 72,
    });
    scheduler.setLoop(loop);
    return { context, fake, voice, scheduler, request: { timeline, partVoices: score.parts.map((p) => p.voice), bpm: 72, loop, fromBeat } };
  }
  async function run(context: FakeContext, seconds: number): Promise<void> {
    for (let i = 0; i < Math.round(seconds / 0.025); i++) {
      context.currentTime += 0.025;
      for (const s of context.bufferSources) {
        if (fired.has(s) || s.starts.length === 0 || s.onended === null) continue;
        const natural = (s.starts[0]?.when ?? 0) - (s.starts[0]?.offset ?? 0) + (s.buffer?.duration ?? 0);
        if (context.currentTime >= Math.min(natural, ...s.stops)) {
          fired.add(s);
          s.onended();
        }
      }
      await vi.advanceTimersByTimeAsync(25);
    }
  }

  it('is built only a window ahead, played units are let go, and Replay plans again before the first sound', async () => {
    const full = await whole();
    const { context, fake, voice, request, scheduler } = rolling(null);
    await drive(voice.prepare(request));
    // Left alone the builder holds at the horizon (8 s of a 52 s hymn) instead of going on to the end.
    for (let i = 0; i < 300; i++) await vi.advanceTimersByTimeAsync(50);
    expect(voice.builtUntil()).toBeLessThan(14);
    expect(voice.stats().bufferBytes).toBeLessThan(full * 0.35);
    voice.beginPass();
    scheduler.play(0);
    await run(context, 56);
    const end = voice.stats();
    expect(end.missed).toBe(0);
    expect(end.releasedUnits).toBeGreaterThan(20);
    expect(end.peakBufferBytes).toBeLessThan(full * 0.5);
    // Replay: the units of the start were let go, so a new plan is made (before the first sound).
    expect(fake.starts).toBe(1);
    await drive(voice.prepare(request));
    expect(fake.starts).toBe(2);
    voice.dispose();
    expect(voice.stats().bufferBytes).toBe(0);
  });

  it('a loop over a rolling region keeps its memory inside the window over several passes and never misses a note at the wrap', async () => {
    const full = await whole();
    const loop = { startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 };
    const { context, fake, voice, request, scheduler } = rolling(loop);
    await drive(voice.prepare(request));
    voice.beginPass();
    scheduler.play(0);
    await run(context, 52 * 2.6);
    const stats = voice.stats();
    expect(stats.missed).toBe(0);
    expect(stats.releasedUnits).toBeGreaterThan(40);
    // Never the whole region held (about `full` bytes), though it looped twice and more.
    expect(stats.peakBufferBytes).toBeLessThan(full * 0.7);
    // One plan per pass (not a growing set), and at most two alive at once: the pass that plays and the next one.
    expect(fake.planCount).toBeLessThanOrEqual(2);
    expect(fake.starts).toBeGreaterThanOrEqual(3);
    expect(new Set(fake.ids).size).toBe(fake.ids.length);
    scheduler.stop();
    voice.dispose();
    expect(voice.stats().bufferBytes).toBe(0);
    expect(fake.planCount).toBe(0);
  });

  it('a loop over a whole non-rolling score (the usual hymn) still keeps its units and re-plans nothing at the wrap', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(40, { run: 3 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, fake);
    const scheduler = createScheduler({ timeline, clock: { now: () => context.currentTime }, sink: { schedule: (n) => voice.play(n), cancelAll: () => undefined }, setTimer: (r, ms) => globalThis.setTimeout(r, ms), clearTimer: (h) => globalThis.clearTimeout(h as number), tempo: 72 });
    const loop = { startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 };
    scheduler.setLoop(loop);
    await drive(voice.prepare({ timeline, partVoices: score.parts.map((p) => p.voice), bpm: 72, loop, fromBeat: 0 }));
    voice.beginPass();
    scheduler.play(0);
    await run(context, 52 * 2.3);
    expect(voice.stats().missed).toBe(0);
    expect(voice.stats().releasedUnits).toBe(0);
    expect(fake.starts).toBe(1);
    scheduler.stop();
    voice.dispose();
  });

  it('a mid-region seek into a rolling loop replaces the plans (no second loop plan beside the first)', async () => {
    const loop = { startMeasure: 0, endMeasure: timeline.measureStartBeats.length - 1 };
    const { fake, voice, request } = rolling(loop, 30);
    await drive(voice.prepare(request));
    expect(fake.planCount).toBe(2);
    await drive(voice.prepare({ ...request, fromBeat: 60 }));
    expect(fake.planCount).toBe(2);
    await drive(voice.prepare({ ...request, fromBeat: 10 }));
    expect(fake.planCount).toBe(2);
    expect(voice.stats().bufferBytes).toBeLessThan(2.5e7);
    voice.dispose();
    expect(fake.planCount).toBe(0);
  });
});
