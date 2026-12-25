import { describe, it, expect } from 'vitest';
import { initialPlaybackState, playbackReducer } from '../playbackState.ts';
import type { PlaybackAction, PlaybackState } from '../playbackState.ts';

function run(state: PlaybackState, ...actions: PlaybackAction[]): PlaybackState {
  return actions.reduce(playbackReducer, state);
}

const loaded = run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8 });

describe('playbackReducer', () => {
  it('starts idle with the default tempo and nothing highlighted', () => {
    expect(initialPlaybackState).toMatchObject({ status: 'idle', tempo: 80, myPart: null, position: null, error: null });
  });

  it('reset creates one unsoloed entry per part and a loop over the whole score', () => {
    expect(loaded.parts).toEqual([
      { soloed: false },
      { soloed: false },
      { soloed: false },
      { soloed: false },
    ]);
    expect(loaded.loop).toEqual({ enabled: false, startMeasure: 0, endMeasure: 7 });
    expect(loaded.measureCount).toBe(8);
  });

  it('reset clears tempo, mix, loop, position and error when a new score loads', () => {
    const busy = run(
      loaded,
      { type: 'playing' },
      { type: 'setTempo', bpm: 150 },
      { type: 'toggleSolo', part: 1 },
      { type: 'setMyPart', part: 2 },
      { type: 'setLoopEnabled', enabled: true },
      { type: 'position', position: { measureIndex: 3, beatIndex: 1 } },
    );
    expect(busy.tempo).toBe(150);
    const fresh = run(busy, { type: 'reset', partCount: 3, measureCount: 2 });
    expect(fresh).toEqual({
      ...initialPlaybackState,
      parts: [
        { soloed: false },
        { soloed: false },
        { soloed: false },
      ],
      measureCount: 2,
      loop: { enabled: false, startMeasure: 0, endMeasure: 1 },
    });
  });

  it('follows the transport: loading, playing, paused, stopped', () => {
    expect(run(loaded, { type: 'engineLoading' }).status).toBe('loading-engine');
    expect(run(loaded, { type: 'engineLoading' }, { type: 'playing' }).status).toBe('playing');
    expect(run(loaded, { type: 'playing' }, { type: 'paused' }).status).toBe('paused');
    const stopped = run(loaded, { type: 'playing' }, { type: 'position', position: { measureIndex: 1, beatIndex: 0 } }, { type: 'stopped' });
    expect(stopped.status).toBe('idle');
    expect(stopped.position).toBeNull();
  });

  it('keeps the position while paused and ignores late beats after stop', () => {
    const paused = run(loaded, { type: 'playing' }, { type: 'position', position: { measureIndex: 2, beatIndex: 3 } }, { type: 'paused' });
    expect(paused.position).toEqual({ measureIndex: 2, beatIndex: 3 });
    const late = run(paused, { type: 'stopped' }, { type: 'position', position: { measureIndex: 2, beatIndex: 3 } });
    expect(late.position).toBeNull();
  });

  it('records a failure with its message and clears it on the next attempt', () => {
    const failed = run(loaded, { type: 'engineLoading' }, { type: 'failed', message: 'No Web Audio' });
    expect(failed).toMatchObject({ status: 'error', error: 'No Web Audio', position: null });
    expect(run(failed, { type: 'engineLoading' })).toMatchObject({ status: 'loading-engine', error: null });
  });

  it('keeps the mix and tempo after a failure so the score and controls stay usable', () => {
    const state = run(loaded, { type: 'toggleSolo', part: 0 }, { type: 'failed', message: 'x' });
    expect(state.parts[0]?.soloed).toBe(true);
  });

  it('clamps and rounds tempo to 30-240', () => {
    expect(run(loaded, { type: 'setTempo', bpm: 10 }).tempo).toBe(30);
    expect(run(loaded, { type: 'setTempo', bpm: 999 }).tempo).toBe(240);
    expect(run(loaded, { type: 'setTempo', bpm: 100.6 }).tempo).toBe(101);
    expect(run(loaded, { type: 'setTempo', bpm: Number.NaN }).tempo).toBe(80);
  });

  it('toggles solo per part independently, so selecting one never clears another', () => {
    const state = run(loaded, { type: 'toggleSolo', part: 2 }, { type: 'toggleSolo', part: 3 }, { type: 'toggleSolo', part: 1 }, { type: 'toggleSolo', part: 1 });
    expect(state.parts.map((p) => p.soloed)).toEqual([false, false, true, true]);
    const cleared = run(state, { type: 'toggleSolo', part: 2 }, { type: 'toggleSolo', part: 3 });
    expect(cleared.parts.map((p) => p.soloed)).toEqual([false, false, false, false]);
  });

  it('keeps solo selections while tempo, loop and position change, and has no mute action', () => {
    const state = run(
      loaded,
      { type: 'playing' },
      { type: 'toggleSolo', part: 0 },
      { type: 'toggleSolo', part: 2 },
      { type: 'setTempo', bpm: 120 },
      { type: 'position', position: { measureIndex: 1, beatIndex: 1 } },
      { type: 'toggleSolo', part: 3 },
    );
    expect(state.parts.map((p) => p.soloed)).toEqual([true, false, true, true]);
    expect(state).toMatchObject({ status: 'playing', tempo: 120, position: { measureIndex: 1, beatIndex: 1 } });
    expect(state.parts.every((p) => Object.keys(p).join() === 'soloed')).toBe(true);
  });

  it('ignores a part index that does not exist', () => {
    expect(run(loaded, { type: 'toggleSolo', part: 9 })).toEqual(loaded);
    expect(run(loaded, { type: 'setMyPart', part: 9 })).toEqual(loaded);
  });

  it('chooses and clears my part', () => {
    const chosen = run(loaded, { type: 'setMyPart', part: 2 });
    expect(chosen.myPart).toBe(2);
    expect(run(chosen, { type: 'setMyPart', part: null }).myPart).toBeNull();
  });

  it('setMyPart solos only that part, and null clears every solo', () => {
    const mixed = run(loaded, { type: 'toggleSolo', part: 0 }, { type: 'toggleSolo', part: 3 });
    const chosen = run(mixed, { type: 'setMyPart', part: 2 });
    expect(chosen.myPart).toBe(2);
    expect(chosen.parts.map((p) => p.soloed)).toEqual([false, false, true, false]);
    const cleared = run(chosen, { type: 'setMyPart', part: null });
    expect(cleared.myPart).toBeNull();
    expect(cleared.parts.every((p) => !p.soloed)).toBe(true);
  });

  it('toggleSolo keeps myPart in step: one solo sets it, none clears it, several leave it unset', () => {
    const one = run(loaded, { type: 'toggleSolo', part: 1 });
    expect(one.myPart).toBe(1);
    const two = run(one, { type: 'toggleSolo', part: 3 });
    expect(two.myPart).toBeNull();
    expect(run(two, { type: 'toggleSolo', part: 1 }).myPart).toBe(3);
    expect(run(two, { type: 'toggleSolo', part: 1 }, { type: 'toggleSolo', part: 3 }).myPart).toBeNull();
    const mine = run(loaded, { type: 'setMyPart', part: 2 });
    expect(run(mine, { type: 'toggleSolo', part: 2 }).myPart).toBeNull();
    expect(run(mine, { type: 'toggleSolo', part: 0 }).myPart).toBeNull();
  });

  it('reset with a myPart does not solo it', () => {
    const state = run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: 1 });
    expect(state.parts.every((p) => !p.soloed)).toBe(true);
  });

  it('keeps the loop range ordered and inside the score', () => {
    const on = run(loaded, { type: 'setLoopEnabled', enabled: true }, { type: 'setLoopStart', measure: 2 }, { type: 'setLoopEnd', measure: 4 });
    expect(on.loop).toEqual({ enabled: true, startMeasure: 2, endMeasure: 4 });
    expect(run(on, { type: 'setLoopStart', measure: 6 }).loop).toMatchObject({ startMeasure: 6, endMeasure: 6 });
    expect(run(on, { type: 'setLoopEnd', measure: 0 }).loop).toMatchObject({ startMeasure: 0, endMeasure: 0 });
    expect(run(on, { type: 'setLoopEnd', measure: 99 }).loop.endMeasure).toBe(7);
    expect(run(on, { type: 'setLoopStart', measure: -3 }).loop.startMeasure).toBe(0);
  });

  it('survives a score with no measures', () => {
    const empty = run(initialPlaybackState, { type: 'reset', partCount: 0, measureCount: 0 });
    expect(empty.loop).toEqual({ enabled: false, startMeasure: 0, endMeasure: 0 });
    expect(run(empty, { type: 'setLoopEnd', measure: 3 }).loop.endMeasure).toBe(0);
  });
});

describe('playbackReducer reset with a practice-link part (D-039)', () => {
  it('applies a valid myPart and keeps it when the same reset is repeated (StrictMode)', () => {
    const once = run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: 1 });
    expect(once.myPart).toBe(1);
    const twice = run(once, { type: 'setMyPart', part: 3 }, { type: 'reset', partCount: 4, measureCount: 8, myPart: 1 });
    expect(twice.myPart).toBe(1);
  });
  it('ignores a missing, null or out-of-range myPart', () => {
    expect(run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8 }).myPart).toBeNull();
    expect(run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: null }).myPart).toBeNull();
    expect(run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: 4 }).myPart).toBeNull();
    expect(run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: -1 }).myPart).toBeNull();
    expect(run(initialPlaybackState, { type: 'reset', partCount: 4, measureCount: 8, myPart: 1.5 }).myPart).toBeNull();
  });
});

describe('errorCleared (a retry that worked removes the failure that was shown)', () => {
  it('clears the matching failure, and only that one', () => {
    const failed = playbackReducer(loaded, { type: 'failed', message: 'ACAPELLA could not be loaded: x' });
    expect(playbackReducer(failed, { type: 'errorCleared', message: 'ACAPELLA could not be loaded: x' })).toMatchObject({ status: 'idle', error: null });
    expect(playbackReducer(failed, { type: 'errorCleared', message: 'something else' })).toBe(failed);
    const idle = loaded;
    expect(playbackReducer(idle, { type: 'errorCleared', message: 'x' })).toBe(idle);
  });
});
