// @vitest-environment happy-dom
// Engine behaviour around the lazily loaded Choir Voice chunk: a failed import and switching away and back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSampleScore } from '../../import/pipeline.ts';
import type { Score } from '../../music/types.ts';
import { buildTimeline } from '../timeline.ts';
import type { PlaybackEngine } from '../types.ts';
import { FakeContext } from './fakeAudio.ts';

const chunk = vi.hoisted(() => ({ attempts: 0, failures: 0 }));
/** Fresh module registry per test, so each test's engine and mock factory start clean. */
function mockChunk(): void {
  vi.resetModules();
  vi.doMock('../choirVoice.ts', async () => {
    chunk.attempts += 1;
    if (chunk.failures > 0) {
      chunk.failures -= 1;
      throw new Error('Failed to fetch dynamically imported module');
    }
    return await vi.importActual<typeof import('../choirVoice.ts')>('../choirVoice.ts');
  });
}

async function sample(name: string): Promise<Score> {
  const result = await loadSampleScore(name);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function start(): Promise<{ ctx: FakeContext; engine: PlaybackEngine; score: Score }> {
  mockChunk();
  const { createEngine } = await import('../engine.ts');
  const ctx = new FakeContext();
  const engine = createEngine(ctx as unknown as AudioContext);
  const score = await sample('evening-song');
  engine.load(buildTimeline(score), score.parts.length, score.parts.map((p) => p.voice));
  engine.setTempo(120);
  return { ctx, engine, score };
}
function step(ctx: FakeContext, seconds: number): void {
  for (let i = 0; i < seconds / 0.025; i++) {
    ctx.currentTime += 0.025;
    vi.advanceTimersByTime(25);
  }
}
/** Vibrato oscillators: sine oscillators the engine itself does not use for notes (Synth notes are triangle). */
const lfos = (ctx: FakeContext): FakeContext['oscillators'] => ctx.oscillators.filter((o) => o.type === 'sine');

beforeEach(() => {
  vi.useFakeTimers();
  chunk.attempts = 0;
  chunk.failures = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Choir Voice chunk fails to load', () => {
  it('plays with Synth for that call, keeps Choir Voice selected, and retries the import on the next Play', async () => {
    // The first attempt is made when the instrument is chosen, the second by the first Play; both fail.
    chunk.failures = 2;
    const { ctx, engine } = await start();
    engine.setInstrument('choir-voice');
    await vi.dynamicImportSettled();
    await engine.play();
    step(ctx, 1);
    expect(chunk.attempts).toBe(2);
    expect(ctx.oscillators.some((o) => o.type === 'triangle')).toBe(true);
    expect(ctx.oscillators.some((o) => o.type === 'sawtooth')).toBe(false);

    engine.stop();
    const before = ctx.oscillators.length;
    await engine.play(0);
    step(ctx, 1);
    expect(chunk.attempts).toBe(3);
    expect(ctx.oscillators.slice(before).some((o) => o.type === 'sawtooth')).toBe(true);
    engine.dispose();
  });

  it('keeps retrying on every Play while the chunk stays unavailable, and never throws', async () => {
    chunk.failures = 3;
    const { ctx, engine } = await start();
    engine.setInstrument('choir-voice');
    for (let i = 0; i < 3; i++) {
      await expect(engine.play(0)).resolves.toBeUndefined();
      step(ctx, 0.2);
      engine.stop();
    }
    expect(ctx.oscillators.some((o) => o.type === 'sawtooth')).toBe(false);
    await engine.play(0);
    step(ctx, 0.5);
    expect(ctx.oscillators.some((o) => o.type === 'sawtooth')).toBe(true);
    engine.dispose();
  });
});

describe('switching away from Choir Voice', () => {
  it('disposes the banks and their vibrato oscillators, and recreates them on switching back', async () => {
    const { ctx, engine, score } = await start();
    engine.setInstrument('choir-voice');
    await vi.dynamicImportSettled();
    await engine.play();
    expect(lfos(ctx)).toHaveLength(score.parts.length);
    expect(lfos(ctx).every((o) => o.stops.length === 0)).toBe(true);

    engine.setInstrument('default');
    expect(lfos(ctx).every((o) => o.stops.length === 1)).toBe(true);
    const idle = ctx.oscillators.length;
    step(ctx, 1);
    expect(ctx.oscillators.slice(idle).some((o) => o.type === 'sawtooth')).toBe(false);

    engine.setInstrument('choir-voice');
    expect(lfos(ctx)).toHaveLength(score.parts.length * 2);
    expect(lfos(ctx).slice(score.parts.length).every((o) => o.stops.length === 0)).toBe(true);
    await vi.dynamicImportSettled();
    const before = ctx.oscillators.length;
    step(ctx, 1);
    expect(ctx.oscillators.slice(before).some((o) => o.type === 'sawtooth')).toBe(true);

    engine.setInstrument('pipe-organ');
    expect(lfos(ctx).slice(score.parts.length).every((o) => o.stops.length === 1)).toBe(true);
    engine.dispose();
  });

  it('creates no banks when the engine loads a score while another instrument is selected', async () => {
    const { ctx, engine, score } = await start();
    engine.setInstrument('choir-voice');
    await vi.dynamicImportSettled();
    engine.setInstrument('default');
    const filters = ctx.filters.length;
    engine.load(buildTimeline(score), score.parts.length);
    expect(ctx.filters.length).toBe(filters);
    expect(lfos(ctx).every((o) => o.stops.length === 1)).toBe(true);
    engine.dispose();
  });
});
