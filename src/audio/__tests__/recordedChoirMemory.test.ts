// @vitest-environment happy-dom
// ACAPELLA memory: what a plan keeps, that it is let go when it stops being needed, the same limits on a device that reports very little
// memory (a hymn that fits is planned once and reused), and a failed allocation (page, worker or bank) that stops playback, frees the plan and says so, with no other instrument in its place.
// The builder is a fake that delivers units at a chosen multiple of real time; the context is the fake one (its allocation can be made to fail).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runImportPipeline } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { BankInfo } from '../recordedChoir/bank.ts';
import { getRecordedSource, releaseRecordedSource, setRecordedBuilder } from '../recordedChoir/loader.ts';
import { getRecordedStatus, isMemoryFailure, RECORDED_MEMORY_MESSAGE, RecordedChoirError, RecordedMemoryError, subscribeRecordedStatus } from '../recordedChoir/status.ts';
import { createRecordedChoirVoice, FULL_BUILD_BYTES } from '../recordedChoir/voice.ts';
import { createEngine } from '../engine.ts';
import type { PlaybackEngine, Timeline } from '../types.ts';
import { FakeBufferSource, FakeContext, FakeGain } from './fakeAudio.ts';
import { FakeBuilder } from './fakeRecordedBuilder.ts';

vi.setConfig({ testTimeout: 120_000 });
const RECORDED = 'recorded-choir-baseline';

let ctx: FakeContext;
let engine: PlaybackEngine;
let score: Score;
let timeline: Timeline;
let builder: FakeBuilder;
let log: string[] = [];
let ended = 0;
let unsubscribe: () => void;
const fired = new WeakSet<FakeBufferSource>();

/** A context whose `createBuffer` fails the way a browser out of memory does, from the `after`th call on. */
class FailingContext extends FakeContext {
  calls = 0;
  after = Number.POSITIVE_INFINITY;
  override createBuffer(channels: number, length: number, sampleRate: number): ReturnType<FakeContext['createBuffer']> {
    this.calls += 1;
    if (this.calls > this.after) throw new RangeError('Array buffer allocation failed');
    return super.createBuffer(channels, length, sampleRate);
  }
}

async function step(seconds: number, advanceAudio = true): Promise<void> {
  for (let i = 0; i < Math.round(seconds / 0.025); i++) {
    if (advanceAudio) ctx.currentTime += 0.025;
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

async function setup(speed: number, context: FakeContext = new FakeContext(), bpm = 72): Promise<void> {
  builder = new FakeBuilder(speed, { run: 3 });
  ctx = context;
  setRecordedBuilder(builder, {} as BankInfo);
  engine = createEngine(ctx as unknown as AudioContext);
  unsubscribe();
  unsubscribe = subscribeRecordedStatus(() => log.push(getRecordedStatus().phase));
  engine.onEnd(() => {
    ended += 1;
  });
  engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
  engine.setTempo(bpm);
  engine.setInstrument(RECORDED);
  log = [];
  ended = 0;
}

const recordedSources = (): FakeBufferSource[] => ctx.bufferSources.filter((s) => s.buffer?.sampleRate === ctx.sampleRate);
const dests = (): never => [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never;
const request = (bpm: number, extra: object = {}): Parameters<ReturnType<typeof createRecordedChoirVoice>['prepare']>[0] => ({ timeline, partVoices: score.parts.map((p) => p.voice), bpm, loop: null, fromBeat: 0, lead: 2, ...extra });

beforeAll(async () => {
  await Promise.all([import('../recordedChoir/voice.ts'), import('../recordedChoir/loader.ts')]);
  const result = await runImportPipeline(new File([new Uint8Array(readFileSync(join(process.cwd(), 'public/library/lift-every-voice-and-sing-7606a3f0.mxl')))], 'lift.mxl'));
  if (!result.ok) throw new Error(result.error.message);
  score = result.value;
  timeline = buildTimeline(score);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  unsubscribe = (): void => undefined;
  log = [];
  ended = 0;
});
afterEach(() => {
  unsubscribe();
  engine?.dispose();
  releaseRecordedSource();
  Reflect.deleteProperty(navigator, 'deviceMemory');
  vi.useRealTimers();
});

describe('what is kept', () => {
  it('Lift Every Voice and Sing at 72 BPM is built whole and kept; its units are about 41 MB, under the cap', async () => {
    ctx = new FakeContext();
    const voice = createRecordedChoirVoice(ctx as unknown as BaseAudioContext, dests(), new FakeBuilder(30, { run: 3 }));
    await drive(voice.prepare(request(72)));
    for (let i = 0; i < 400; i++) await vi.advanceTimersByTimeAsync(50);
    const bytes = voice.stats().bufferBytes;
    expect(bytes).toBeGreaterThan(30e6);
    expect(bytes).toBeLessThan(FULL_BUILD_BYTES);
    voice.dispose();
  });

  it('the units of a plan are stored as 16-bit samples: the float copy exists only for a unit that is scheduled', async () => {
    await setup(30);
    await drive(engine.play());
    await step(2);
    // Four parts of two singers: at most one float buffer per voice that is sounding, never one per unit built.
    const live = ctx.bufferSources.length;
    expect(live).toBeGreaterThan(0);
    expect(live).toBeLessThan(60);
  });
});

describe('a device that reports very little memory', () => {
  it('keeps the normal limits: Lift (41 MB) is still built whole and kept, so a Replay or a backward seek reuses it (D-109)', async () => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 1, configurable: true });
    await setup(30);
    expect(await drive(engine.play())).toBe(true);
    await step(3);
    expect(recordedSources().length).toBeGreaterThan(8);
    expect(getRecordedStatus().phase).toBe('ready');
    expect(ctx.oscillators.length).toBe(0);
    expect(builder.horizons[0]).toBe(Number.POSITIVE_INFINITY);
    // A backward seek and a Replay plan nothing new and show no "Preparing the choir".
    await step(10);
    log = [];
    engine.pause();
    await drive(engine.play(0));
    await step(1);
    expect(builder.starts).toBe(1);
    expect(log).not.toContain('preparing');
  });

  it('without the signal (or with 2 GB or more) the same hymn is built whole', async () => {
    await setup(30);
    await drive(engine.play());
    expect(builder.horizons[0]).toBe(Number.POSITIVE_INFINITY);
    engine.dispose();
    releaseRecordedSource();
    Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true });
    await setup(30);
    await drive(engine.play());
    expect(builder.horizons[0]).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('lifecycle: a plan is made once and let go promptly', () => {
  it('Solo and My Part changes, a seek inside the built part, Pause and Stop then Play start one plan in all', async () => {
    await setup(30);
    await drive(engine.play());
    await step(12);
    log = [];
    const n = recordedSources().length;
    for (let i = 0; i < score.parts.length; i++) {
      engine.setMix(score.parts.map((_, j) => ({ muted: j !== i, soloed: j === i })) as never, null);
      engine.pause();
      await drive(engine.play());
      await step(0.5);
    }
    engine.setMix(score.parts.map(() => ({ muted: false, soloed: false })) as never, 1);
    // A seek (a Play from another beat inside what is built), forwards and backwards, and a restart.
    for (const beat of [30, 8, 40, 0]) {
      engine.pause();
      await drive(engine.play(beat));
      await step(0.5);
    }
    engine.stop();
    await drive(engine.play());
    await step(1);
    expect(recordedSources().length).toBeGreaterThan(n);
    expect(builder.starts).toBe(1);
    expect(log).not.toContain('preparing');
    expect(ctx.oscillators.length).toBe(0);
  });

  it('30 switches of tempo and score with units built: at most one plan exists, the bytes held never exceed one plan, and dispose frees them all', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(30, { run: 3 });
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, dests(), fake);
    let most = 0;
    let largest = 0;
    for (let i = 0; i < 30; i++) {
      // A new request each time: another tempo (and so another plan) and, every third time, a new timeline object (another score).
      const bpm = [60, 72, 90][i % 3] as number;
      const tl = i % 3 === 0 ? buildTimeline(score) : timeline;
      await drive(voice.prepare({ ...request(bpm), timeline: tl }));
      for (let k = 0; k < 120; k++) await vi.advanceTimersByTimeAsync(50);
      most = Math.max(most, fake.planCount);
      largest = Math.max(largest, voice.stats().bufferBytes);
      // The plan of this request is the only one alive: the earlier ones were freed when this one replaced them.
      expect(fake.planCount).toBe(1);
      expect(voice.stats().bufferBytes).toBeLessThan(FULL_BUILD_BYTES * 1.05);
    }
    expect(most).toBe(1);
    expect(fake.starts).toBe(30);
    expect(fake.stops).toBe(29);
    voice.dispose();
    expect(voice.stats().bufferBytes).toBe(0);
    expect(voice.stats().buffers).toBe(0);
    expect(fake.planCount).toBe(0);
    expect(largest).toBeGreaterThan(0);
  });

  it('a stress run of 30 Plays that are interrupted by Stop, a new score or another instrument leaves nothing held but the last plan', async () => {
    await setup(30);
    for (let i = 0; i < 30; i++) {
      const done = engine.play();
      await step(0.3 + (i % 5) * 0.4);
      if (i % 3 === 0) engine.stop();
      else if (i % 3 === 1) engine.load(timeline, score.parts.length, score.parts.map((p) => p.voice));
      else {
        engine.setTempo(60 + (i % 4) * 12);
        await step(0.4);
        engine.stop();
      }
      await drive(done).catch(() => undefined);
      expect(builder.planCount).toBeLessThanOrEqual(1);
    }
    // Leaving ACAPELLA drops the plan, the builder and the source.
    engine.setInstrument('default');
    await step(0.2);
    expect(builder.planCount).toBe(0);
    expect(builder.disposed).toBe(true);
    expect(getRecordedSource()).toBeNull();
    expect(ctx.oscillators.length).toBe(0);
  });

  it('a long loop does not grow what is held: after many passes the units held are what one loop plan holds', async () => {
    await setup(30);
    engine.setLoop({ startMeasure: 0, endMeasure: 4 });
    await drive(engine.play());
    await step(2);
    log = [];
    const holds: number[] = [];
    for (let minute = 0; minute < 6; minute++) {
      await step(30);
      holds.push(builder.planCount);
    }
    expect(Math.max(...holds)).toBeLessThanOrEqual(2);
    expect(builder.starts).toBeLessThanOrEqual(2);
    expect(log).not.toContain('preparing');
  });

  it('suspend and resume of the context (Pause and Play) never prepares again', async () => {
    await setup(30);
    await drive(engine.play());
    await step(5);
    log = [];
    for (let i = 0; i < 10; i++) {
      engine.pause();
      await step(0.2, false);
      await drive(engine.play());
      await step(0.5);
    }
    expect(builder.starts).toBe(1);
    expect(log).not.toContain('preparing');
  });
});

describe('a failed allocation', () => {
  it('isMemoryFailure: what a failed allocation looks like in Chromium, Firefox and WebKit, and nothing else', () => {
    expect(isMemoryFailure(new RangeError('Array buffer allocation failed'))).toBe(true);
    expect(isMemoryFailure(new RangeError('Failed to allocate 1073741824 bytes'))).toBe(true);
    expect(isMemoryFailure(new RangeError('allocation size overflow'))).toBe(true);
    expect(isMemoryFailure(new RangeError('out of memory'))).toBe(true);
    expect(isMemoryFailure(new RangeError('Out of memory'))).toBe(true);
    expect(isMemoryFailure(new DOMException('full', 'QuotaExceededError'))).toBe(true);
    expect(isMemoryFailure(new DOMException('Unable to allocate memory for the buffer', 'NotSupportedError'))).toBe(true);
    // What Chromium throws when createBuffer cannot allocate (measured), and what it throws for wrong arguments (not memory).
    expect(isMemoryFailure(new DOMException("Failed to execute 'createBuffer' on 'BaseAudioContext': createBuffer(1, 2147483647, 22050) failed.", 'NotSupportedError'))).toBe(true);
    expect(isMemoryFailure(new DOMException("Failed to execute 'createBuffer' on 'BaseAudioContext': The number of frames provided (0) is less than or equal to the minimum bound (0).", 'NotSupportedError'))).toBe(false);
    expect(isMemoryFailure(new RecordedMemoryError('x'))).toBe(true);
    // The worker relays the message as a string (with or without the name).
    expect(isMemoryFailure('Array buffer allocation failed')).toBe(true);
    expect(isMemoryFailure('RangeError: Array buffer allocation failed')).toBe(true);
  });

  it('isMemoryFailure: a bug that merely mentions memory or an array is not an allocation failure', () => {
    expect(isMemoryFailure(new TypeError("Cannot read properties of undefined (reading 'memory')"))).toBe(false);
    expect(isMemoryFailure(new RangeError('Invalid typed array length: -5'))).toBe(false);
    expect(isMemoryFailure(new RangeError('Invalid typed array length: 4294967296'))).toBe(false);
    expect(isMemoryFailure(new RangeError('Invalid array length'))).toBe(false);
    expect(isMemoryFailure(new RangeError('Invalid array buffer length'))).toBe(false);
    expect(isMemoryFailure(new TypeError('Array buffer allocation failed'))).toBe(false);
    expect(isMemoryFailure(new Error('Out of memory'))).toBe(false);
    expect(isMemoryFailure(new DOMException('nope', 'NotSupportedError'))).toBe(false);
    expect(isMemoryFailure("TypeError: Cannot read properties of undefined (reading 'memory')")).toBe(false);
    expect(isMemoryFailure('Invalid typed array length: -5')).toBe(false);
    expect(isMemoryFailure(new RangeError('Maximum call stack size exceeded'))).toBe(false);
    expect(isMemoryFailure(new Error('no progress for 20 seconds'))).toBe(false);
    expect(isMemoryFailure('this device is too slow to prepare the choir in time')).toBe(false);
    expect(isMemoryFailure(undefined)).toBe(false);
  });

  it('a worker error that looks like a bug (not an allocation) while playing is an ordinary failure: its own message, no memory text', async () => {
    await setup(30);
    await drive(engine.play());
    await step(2);
    builder.fail('Invalid typed array length: -5');
    await step(0.2);
    expect(getRecordedStatus().message).toContain('could not build the voices: Invalid typed array length: -5');
    expect(getRecordedStatus().message).not.toBe(RECORDED_MEMORY_MESSAGE);
    expect(getRecordedStatus().message).not.toMatch(/out of memory/i);
  });

  it('a bug while the first sound is awaited: Play rejects with an ordinary RecordedChoirError, and the usual cleanup runs', async () => {
    await setup(0.5);
    const outcome = drive(engine.play()).then(
      () => null,
      (e: unknown) => e,
    );
    await step(1, false);
    builder.fail("TypeError: Cannot read properties of undefined (reading 'memory')");
    const error = await outcome;
    expect(error).toBeInstanceOf(RecordedChoirError);
    expect(error).not.toBeInstanceOf(RecordedMemoryError);
    expect((error as Error).message).toContain("reading 'memory'");
    expect(getRecordedStatus().message).not.toBe(RECORDED_MEMORY_MESSAGE);
    expect(builder.planCount).toBe(0);
    expect(recordedSources().length).toBe(0);
  });

  it('a failed allocation while planning (createPlan throws): one path reports it, the engine hook is not called', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(30, { run: 3 });
    let stopped = 0;
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, dests(), fake, {}, {}, { onMemoryFailure: () => (stopped += 1) });
    await drive(voice.prepare(request(72)));
    expect(voice.hasPlan()).toBe(true);
    // A new tempo needs a new plan; reading the parts' voices for it throws (after the key was made), like an allocation failing while planning.
    const parts = timeline.parts.length;
    let reads = 0;
    const voices = new Proxy([...score.parts.map((p) => p.voice)], {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key) && ++reads > parts) throw new RangeError('Array buffer allocation failed');
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const outcome = await drive(voice.prepare({ ...request(90), partVoices: voices })).then(
      () => null,
      (e: unknown) => e,
    );
    expect(outcome).toBeInstanceOf(RecordedMemoryError);
    expect(stopped).toBe(0);
    expect(voice.hasPlan()).toBe(false);
    expect(fake.planCount).toBe(0);
    expect(voice.stats().bufferBytes).toBe(0);
    voice.dispose();
  });

  it('a memory failure while PAUSED frees the plan and the builder but keeps the position and does not end playback', async () => {
    await setup(30);
    await drive(engine.play());
    await step(8);
    engine.pause();
    await step(0.2);
    expect(ended).toBe(0);
    builder.fail('Array buffer allocation failed');
    await step(0.5);
    expect(getRecordedStatus()).toMatchObject({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
    expect(builder.planCount).toBe(0);
    expect(builder.disposed).toBe(true);
    // The page is still paused: Pause is not turned into Stop.
    expect(ended).toBe(0);
    // Play again (after Try again) continues from where it was paused, not from the start.
    const beats: number[] = [];
    engine.onBeat((position) => {
      if (position !== null) beats.push(position.measureIndex);
    });
    builder = new FakeBuilder(30, { run: 3 });
    setRecordedBuilder(builder, {} as BankInfo);
    expect(await drive(engine.play())).toBe(true);
    await step(0.5);
    expect(beats.length).toBeGreaterThan(0);
    expect(Math.min(...beats)).toBeGreaterThanOrEqual(1);
  });

  it('while the choir plays: the note that cannot be allocated stops playback, frees the plan and the units, shows the message and keeps the instrument', async () => {
    const context = new FailingContext();
    await setup(30, context);
    await drive(engine.play());
    await step(1);
    expect(recordedSources().length).toBeGreaterThan(0);
    context.after = context.calls + 6;
    await step(6);
    expect(getRecordedStatus().phase).toBe('failed');
    expect(getRecordedStatus().message).toBe(RECORDED_MEMORY_MESSAGE);
    expect(RECORDED_MEMORY_MESSAGE).toMatch(/Try again/);
    expect(RECORDED_MEMORY_MESSAGE).toMatch(/close other tabs/);
    expect(RECORDED_MEMORY_MESSAGE).toMatch(/Synth or Pipe Organ/);
    // Playback ended (the page returns to stopped), the plan and the builder are gone, nothing else sounds.
    expect(ended).toBeGreaterThan(0);
    expect(builder.planCount).toBe(0);
    expect(builder.disposed).toBe(true);
    expect(getRecordedSource()).toBeNull();
    const heard = recordedSources().length;
    await step(5);
    expect(recordedSources().length).toBe(heard);
    expect(ctx.oscillators.length).toBe(0);
  });

  it('the next Play (after Try again) works from a fresh builder and clears the failure', async () => {
    const context = new FailingContext();
    await setup(30, context);
    await drive(engine.play());
    context.after = context.calls + 3;
    await step(6);
    expect(getRecordedStatus().phase).toBe('failed');
    context.after = Number.POSITIVE_INFINITY;
    // Try again loads the recordings again; the test supplies the new builder.
    builder = new FakeBuilder(30, { run: 3 });
    setRecordedBuilder(builder, {} as BankInfo);
    expect(await drive(engine.play())).toBe(true);
    await step(2);
    expect(getRecordedStatus().phase).toBe('ready');
    expect(recordedSources().length).toBeGreaterThan(0);
  });

  it('a worker that reports an allocation error during the hymn is the same: stopped, freed, the same message', async () => {
    await setup(30);
    await drive(engine.play());
    await step(2);
    builder.fail('RangeError: Array buffer allocation failed');
    await step(0.5);
    expect(getRecordedStatus()).toMatchObject({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
    expect(ended).toBeGreaterThan(0);
    expect(builder.planCount).toBe(0);
    expect(ctx.oscillators.length).toBe(0);
  });

  it('a worker error that is not about memory keeps its own message (the stop-and-wait rules are unchanged)', async () => {
    await setup(30);
    await drive(engine.play());
    await step(2);
    builder.fail('the voice could not be built');
    await step(0.2);
    expect(getRecordedStatus().message).toMatch(/could not build the voices: the voice could not be built/);
    expect(getRecordedStatus().message).not.toBe(RECORDED_MEMORY_MESSAGE);
  });

  it('while the first sound is awaited: Play rejects with RecordedMemoryError, nothing is kept, the message is shown', async () => {
    await setup(0.5);
    const done = engine.play();
    const outcome = drive(done).then(
      () => null,
      (e: unknown) => e,
    );
    await step(1, false);
    builder.fail('Array buffer allocation failed');
    const error = await outcome;
    expect(error).toBeInstanceOf(RecordedMemoryError);
    expect(getRecordedStatus()).toMatchObject({ phase: 'failed', message: RECORDED_MEMORY_MESSAGE });
    expect(builder.planCount).toBe(0);
    expect(recordedSources().length).toBe(0);
    expect(ctx.oscillators.length).toBe(0);
  });

  it('voice level: a failure frees both plans at once (bytes and buffers are zero) and a later prepare plans afresh', async () => {
    const context = new FakeContext();
    const fake = new FakeBuilder(30, { run: 3 });
    let stopped = 0;
    const voice = createRecordedChoirVoice(context as unknown as BaseAudioContext, dests(), fake, {}, {}, { onMemoryFailure: () => (stopped += 1) });
    await drive(voice.prepare(request(72, { loop: { startMeasure: 0, endMeasure: 4 }, fromBeat: 6 })));
    for (let i = 0; i < 100; i++) await vi.advanceTimersByTimeAsync(50);
    expect(voice.stats().bufferBytes).toBeGreaterThan(0);
    fake.fail('out of memory');
    expect(voice.stats().bufferBytes).toBe(0);
    expect(voice.stats().buffers).toBe(0);
    expect(voice.hasPlan()).toBe(false);
    expect(fake.planCount).toBe(0);
    expect(stopped).toBe(1);
    // A second report does not repeat the stop.
    fake.fail('out of memory');
    expect(stopped).toBe(1);
    await drive(voice.prepare(request(72)));
    expect(voice.hasPlan()).toBe(true);
    voice.dispose();
  });
});
