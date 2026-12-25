// @vitest-environment happy-dom
// ACAPELLA loading and preparation must never wait for ever: a replaced wait ends quietly, a stuck builder fails with a message
// after a time limit, a stuck download is given up, and Try again starts over. These tests use a fake builder that never delivers
// (the situation of a stuck or killed worker), so they need no recordings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import { buildTimeline } from '../timeline.ts';
import type { Timeline } from '../types.ts';
import type { Builder, BuilderJob, BuilderSink } from '../recordedChoir/builder.ts';
import { defaultFetcher, DOWNLOAD_STALL_MS, invalidateRecordedSource, loadRecordedSource, retryRecordedSource } from '../recordedChoir/loader.ts';
import { getRecordedStatus, RecordedCancelled, RecordedChoirError, setRecordedStatus } from '../recordedChoir/status.ts';
import { createRecordedChoirVoice, PREPARE_STALL_MS } from '../recordedChoir/voice.ts';
import { FakeContext, FakeGain } from './fakeAudio.ts';

class SilentBuilder implements Builder {
  started: { plan: number; jobs: readonly BuilderJob[]; sink: BuilderSink }[] = [];
  stopped: number[] = [];
  active: boolean[] = [];
  start(plan: number, jobs: readonly BuilderJob[], _rate: number, sink: BuilderSink): void {
    this.started.push({ plan, jobs, sink });
  }
  stop(plan: number): void {
    this.stopped.push(plan);
  }
  setHorizon(): void {}
  setActive(active: boolean): void {
    this.active.push(active);
  }
  dispose(): void {}
}

let timeline: Timeline;
let voices: ReturnType<typeof voicesOf>;
const voicesOf = (score: { parts: { voice?: unknown }[] }) => score.parts.map((p) => p.voice) as never[];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const result = await loadSampleScore('evening-song');
  if (!result.ok) throw new Error(result.error.message);
  timeline = buildTimeline(result.value);
  voices = voicesOf(result.value);
  setRecordedStatus({ phase: 'idle' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  invalidateRecordedSource();
});

function makeVoice(builder: Builder): ReturnType<typeof createRecordedChoirVoice> {
  const ctx = new FakeContext();
  return createRecordedChoirVoice(ctx as unknown as AudioContext, [new FakeGain(), new FakeGain(), new FakeGain(), new FakeGain()] as never, builder);
}
const request = (bpm: number, stallMs?: number) => ({ timeline, partVoices: voices, bpm, loop: null, fromBeat: 0, stallMs });
const settle = (p: Promise<unknown>): Promise<unknown> => p.then(() => 'resolved', (e: unknown) => e);

describe('preparing the voices never waits for ever', () => {
  it('a wait that a newer plan replaced ends quietly and stops writing progress (the old "stuck at 75%")', async () => {
    const builder = new SilentBuilder();
    const voice = makeVoice(builder);
    const first = settle(voice.prepare(request(72)));
    await vi.advanceTimersByTimeAsync(300);
    const second = settle(voice.prepare(request(90)));
    // The first plan was let go: its wait ends with the quiet cancellation, not a failure.
    expect(await first).toBeInstanceOf(RecordedCancelled);
    expect(builder.stopped).toHaveLength(1);
    // The newer wait goes on alone: the status is its, and it moves on with its own progress.
    setRecordedStatus({ phase: 'preparing', progress: 0.42 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(getRecordedStatus().phase).toBe('preparing');
    expect(getRecordedStatus().progress).toBeLessThan(0.1); // written by the newer prepare only, from its own plan (not the 0.42 set above)
    voice.discard();
    expect(await second).toBeInstanceOf(RecordedCancelled);
    expect(getRecordedStatus().phase).toBe('ready');
    await vi.advanceTimersByTimeAsync(1000);
    expect(getRecordedStatus().phase).toBe('ready'); // no timer is left to flip it back to "Preparing"
  });

  it('fails with a message after the stall limit when the builder delivers nothing, and asks the builder to stop', async () => {
    const builder = new SilentBuilder();
    const voice = makeVoice(builder);
    const result = settle(voice.prepare(request(72, 2000)));
    await vi.advanceTimersByTimeAsync(2500);
    const error = await result;
    expect(error).toBeInstanceOf(RecordedChoirError);
    expect(error).not.toBeInstanceOf(RecordedCancelled);
    expect((error as Error).message).toContain('no progress for 2 seconds');
    expect(getRecordedStatus()).toMatchObject({ phase: 'failed' });
    expect(builder.active.at(-1)).toBe(false);
  });

  it('has a default stall limit of 20 seconds', () => {
    expect(PREPARE_STALL_MS).toBe(20000);
  });

  it('does not fail while units keep arriving', async () => {
    const builder = new SilentBuilder();
    const voice = makeVoice(builder);
    const result = settle(voice.prepare(request(72, 2000)));
    await vi.advanceTimersByTimeAsync(100);
    const { plan, sink, jobs } = builder.started[0] as (typeof builder.started)[number];
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(1500);
      sink.done(plan, i % jobs.length); // a voice finishing counts as progress
    }
    expect(getRecordedStatus().phase).toBe('preparing');
    voice.discard();
    await result;
  });
});

describe('loading the recordings never waits for ever, and Try again starts over', () => {
  it('gives up a download that stops delivering, with a message', async () => {
    const never = new ReadableStream<Uint8Array>({ start() {} });
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(never, { status: 200, headers: { 'content-length': '8257334' } })));
    const result = settle(defaultFetcher('/x.bin', () => undefined, false));
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS + 500);
    expect(((await result) as Error).message).toContain('no data for 20 seconds');
  });

  it('gives up a server that does not answer', async () => {
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))));
    const result = settle(defaultFetcher('/x.bin', () => undefined, false));
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_MS + 500);
    expect(await result).toBeInstanceOf(Error);
  });

  it('reports a failed load, leaves no failure remembered, and a retry loads again', async () => {
    let calls = 0;
    const failing = (): Promise<ArrayBuffer> => {
      calls += 1;
      return Promise.reject(new Error('HTTP 503'));
    };
    await expect(loadRecordedSource(failing)).rejects.toBeInstanceOf(RecordedChoirError);
    expect(getRecordedStatus().phase).toBe('failed');
    expect(getRecordedStatus().message).toContain('ACAPELLA could not be loaded');
    expect(getRecordedStatus().message).toContain('HTTP 503');
    // Try again: a fresh attempt (it fails the same way here, and says so again), not a remembered failure.
    await expect(retryRecordedSource(failing)).rejects.toBeInstanceOf(RecordedChoirError);
    expect(calls).toBe(2);
    expect(getRecordedStatus().phase).toBe('failed');
  });
});
