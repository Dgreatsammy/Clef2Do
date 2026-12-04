import { describe, it, expect } from 'vitest';
import { partGains, OTHER_PART_GAIN } from '../../audio/mix.ts';
import { initialPlaybackState, playbackReducer } from '../playbackState.ts';
import type { PlaybackAction, PlaybackState } from '../playbackState.ts';

function run(state: PlaybackState, ...actions: PlaybackAction[]): PlaybackState {
  return actions.reduce(playbackReducer, state);
}
const gains = (s: PlaybackState) => partGains(s.parts, s.myPart);
const reset = (myPart?: number | null): PlaybackAction => ({ type: 'reset', partCount: 4, measureCount: 8, myPart });
const practice = run(initialPlaybackState, reset(2));

describe('practice-link entry (quieter mix)', () => {
  it('keeps the chosen part at full level and the others at one quarter, with no solo', () => {
    expect(practice.myPart).toBe(2);
    expect(practice.parts.every((p) => !p.soloed)).toBe(true);
    expect(gains(practice)).toEqual([OTHER_PART_GAIN, OTHER_PART_GAIN, 1, OTHER_PART_GAIN]);
    expect(OTHER_PART_GAIN).toBe(0.25);
  });

  it.each([[undefined], [null], [-1], [4], [1.5], [Number.NaN]])('plays all parts normally for myPart %s', (myPart) => {
    const s = run(initialPlaybackState, reset(myPart as number | null | undefined));
    expect(s.myPart).toBeNull();
    expect(s.parts.every((p) => !p.soloed)).toBe(true);
    expect(gains(s)).toEqual([1, 1, 1, 1]);
  });

  it('keeps the same state when the reset is repeated (StrictMode)', () => {
    expect(run(practice, reset(2))).toEqual(practice);
  });

  it('is not changed by tempo, loop, transport, position or failure actions', () => {
    const after = run(
      practice,
      { type: 'engineLoading' },
      { type: 'playing' },
      { type: 'setTempo', bpm: 120 },
      { type: 'setLoopEnabled', enabled: true },
      { type: 'setLoopStart', measure: 2 },
      { type: 'setLoopEnd', measure: 5 },
      { type: 'position', position: { measureIndex: 3, beatIndex: 1 } },
      { type: 'paused' },
      { type: 'stopped' },
      { type: 'failed', message: 'x' },
    );
    expect(after.myPart).toBe(2);
    expect(after.parts).toEqual(practice.parts);
    expect(gains(after)).toEqual([0.25, 0.25, 1, 0.25]);
  });
});

describe('leaving the practice-link mix by manual selection', () => {
  it('My part on the same part isolates it', () => {
    expect(gains(run(practice, { type: 'setMyPart', part: 2 }))).toEqual([0, 0, 1, 0]);
  });

  it('My part on another part isolates that part', () => {
    const s = run(practice, { type: 'setMyPart', part: 0 });
    expect(s.myPart).toBe(0);
    expect(gains(s)).toEqual([1, 0, 0, 0]);
  });

  it('a solo button on the same part isolates it and keeps My part', () => {
    const s = run(practice, { type: 'toggleSolo', part: 2 });
    expect(s.myPart).toBe(2);
    expect(gains(s)).toEqual([0, 0, 1, 0]);
  });

  it('a solo button on another part isolates that part and moves My part', () => {
    const s = run(practice, { type: 'toggleSolo', part: 1 });
    expect(s.myPart).toBe(1);
    expect(gains(s)).toEqual([0, 1, 0, 0]);
  });

  it('two solo buttons leave no My part and sound exactly those parts', () => {
    const s = run(practice, { type: 'toggleSolo', part: 1 }, { type: 'toggleSolo', part: 3 });
    expect(s.myPart).toBeNull();
    expect(gains(s)).toEqual([0, 1, 0, 1]);
  });

  it('All parts restores full level everywhere', () => {
    const s = run(practice, { type: 'setMyPart', part: null });
    expect(s.myPart).toBeNull();
    expect(gains(s)).toEqual([1, 1, 1, 1]);
  });

  it('does not return to the quieter mix after a manual selection and All parts', () => {
    const s = run(practice, { type: 'setMyPart', part: 0 }, { type: 'setMyPart', part: null }, { type: 'setTempo', bpm: 100 });
    expect(gains(s)).toEqual([1, 1, 1, 1]);
  });
});
