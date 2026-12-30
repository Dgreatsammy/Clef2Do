// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { LARGE_SCORE_MEASURES, createStepper, isLargeScore, yieldToUi } from '../progress.ts';
import type { Score } from '../../music/types.ts';

afterEach(() => vi.restoreAllMocks());

describe('createStepper', () => {
  it('reports nothing and waits for nothing until the document is large, or without a callback', async () => {
    const seen: string[] = [];
    const small = createStepper((t) => seen.push(t));
    await small.step('a');
    expect(seen).toEqual([]);
    const silent = createStepper(undefined);
    silent.setLarge(true);
    await silent.step('b');
    expect(silent.isLarge()).toBe(true);
  });

  it('a phase always gives the browser a turn; a step within a phase only after 50 ms of work', async () => {
    let clock = 0;
    const waits = vi.spyOn(globalThis, 'requestAnimationFrame');
    const seen: string[] = [];
    const stepper = createStepper((t) => seen.push(t), () => clock);
    stepper.setLarge(true);
    await stepper.step('phase');
    expect(waits).toHaveBeenCalledTimes(1);
    clock += 10;
    await stepper.step('part 1', true);
    clock += 10;
    await stepper.step('part 2', true);
    expect(waits).toHaveBeenCalledTimes(1);
    clock += 40;
    await stepper.step('part 3', true);
    expect(waits).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(['phase', 'part 1', 'part 2', 'part 3']);
  });
});

describe('yieldToUi', () => {
  it('resolves after a frame, and after 60 ms even when no frame ever comes (a hidden tab)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    let done = false;
    void yieldToUi().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(59);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(done).toBe(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('works without requestAnimationFrame', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    await yieldToUi();
    vi.unstubAllGlobals();
  });
});

describe('isLargeScore', () => {
  const score = (measures: number[]): Score => ({ title: null, repeatMeasures: [], parts: measures.map((n) => ({ id: 'p', name: 'p', voice: null, split: null, measures: Array.from({ length: n }) })) }) as unknown as Score;
  it('counts the measures of every part', () => {
    expect(isLargeScore(score([32, 32, 32, 32]))).toBe(false);
    expect(isLargeScore(score([LARGE_SCORE_MEASURES]))).toBe(true);
    expect(isLargeScore(score([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]))).toBe(true);
  });
});
